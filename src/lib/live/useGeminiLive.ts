'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type LiveCallStatus =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error'
  | 'ended';

export interface LiveTranscriptTurn {
  id: string;
  speaker: 'user' | 'ai';
  text: string;
  isFinal: boolean;
  timestampMs: number;
}

export interface StartLiveCallOptions {
  scenarioId: string;
  level: 'A2' | 'B1' | 'B2';
  l1: 'ru' | 'uk' | 'en';
  mode: 'study' | 'exam';
}

export interface UseGeminiLiveResult {
  status: LiveCallStatus;
  error: string | null;
  muted: boolean;
  remainingSec: number;
  interactionId: string | null;
  transcript: LiveTranscriptTurn[];
  reconnectNotice: boolean;
  remoteAudioRef: React.RefObject<HTMLAudioElement | null>;
  start: (options: StartLiveCallOptions) => Promise<void>;
  stop: () => void;
  toggleMute: () => void;
  reset: () => void;
}

interface DataChannelEventPayload {
  event_type?: string;
  type?: string;
  role?: string;
  speaker?: string;
  text?: string;
  delta?: string;
  transcript?: string;
  transcription_type?: string;
  status?: string;
}

function resolveSpeaker(payload: DataChannelEventPayload): 'user' | 'ai' {
  const raw = (payload.speaker || payload.role || '').toLowerCase();
  if (raw === 'user' || raw === 'candidate' || raw === 'input') return 'user';
  return 'ai';
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs: number = 1500): Promise<void> {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onStateChange);
      clearTimeout(timer);
      resolve();
    };
    const onStateChange = () => {
      if (pc.iceGatheringState === 'complete') {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onStateChange);
  });
}

export function useGeminiLive(initialMaxDurationSec: number = 300): UseGeminiLiveResult {
  const [status, setStatus] = useState<LiveCallStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [remainingSec, setRemainingSec] = useState<number>(initialMaxDurationSec);
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<LiveTranscriptTurn[]>([]);
  const [reconnectNotice, setReconnectNotice] = useState<boolean>(false);

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const interactionIdRef = useRef<string | null>(null);
  const activeTranscriptIdRef = useRef<{ user: string | null; ai: string | null }>({
    user: null,
    ai: null
  });
  const turnSeqRef = useRef<number>(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cleanupMediaAndPeer = useCallback(() => {
    clearTimer();
    const dc = dcRef.current;
    dcRef.current = null;
    if (dc) {
      try {
        if (dc.readyState === 'open') {
          dc.send(JSON.stringify({ event_type: 'interaction.complete' }));
        }
        dc.close();
      } catch {
        // Ignore close errors
      }
    }

    const pc = pcRef.current;
    pcRef.current = null;
    if (pc) {
      try {
        pc.close();
      } catch {
        // Ignore close errors
      }
    }

    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      });
    }

    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
  }, [clearTimer]);

  const stop = useCallback(() => {
    const activeId = interactionIdRef.current;
    interactionIdRef.current = null;
    cleanupMediaAndPeer();

    if (activeId && typeof globalThis.fetch === 'function') {
      void globalThis
        .fetch('/api/live/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ interactionId: activeId }),
          keepalive: true
        })
        .catch(() => {
          // Best-effort server cleanup
        });
    }

    setMuted(false);
    setReconnectNotice(false);
    setStatus((prev) => (prev === 'idle' ? 'idle' : 'ended'));
  }, [cleanupMediaAndPeer]);

  const handleDataMessage = useCallback((rawData: string) => {
    let payload: DataChannelEventPayload;
    try {
      payload = JSON.parse(rawData) as DataChannelEventPayload;
    } catch {
      return;
    }

    const eventType = payload.event_type || payload.type || '';
    if (!eventType) return;

    if (eventType === 'output.audio.start') {
      setStatus('speaking');
      return;
    }

    if (eventType === 'output.audio.stop' || eventType === 'output.interrupted') {
      setStatus('listening');
      return;
    }

    if (eventType === 'interaction.status_update') {
      const next = (payload.status || '').toLowerCase();
      if (next === 'thinking' || next === 'processing') {
        setStatus('thinking');
      } else if (next === 'speaking') {
        setStatus('speaking');
      } else if (next === 'idle' || next === 'listening') {
        setStatus('listening');
      }
      return;
    }

    if (eventType === 'interaction.requires_reconnection') {
      setReconnectNotice(true);
      return;
    }

    if (eventType === 'transcript.start') {
      const speaker = resolveSpeaker(payload);
      turnSeqRef.current += 1;
      const turnId = `turn-${turnSeqRef.current}`;
      activeTranscriptIdRef.current[speaker] = turnId;
      const initialText = payload.text || payload.transcript || '';
      setTranscript((prev) => [
        ...prev,
        {
          id: turnId,
          speaker,
          text: initialText,
          isFinal: false,
          timestampMs: Date.now()
        }
      ]);
      return;
    }

    if (eventType === 'transcript.delta') {
      const speaker = resolveSpeaker(payload);
      const chunk = payload.delta ?? payload.text ?? payload.transcript ?? '';
      if (!chunk) return;
      const isInterim = payload.transcription_type === 'interim';
      const existingId = activeTranscriptIdRef.current[speaker];

      if (!existingId) {
        turnSeqRef.current += 1;
        const turnId = `turn-${turnSeqRef.current}`;
        activeTranscriptIdRef.current[speaker] = turnId;
        setTranscript((prev) => [
          ...prev,
          {
            id: turnId,
            speaker,
            text: chunk,
            isFinal: false,
            timestampMs: Date.now()
          }
        ]);
        return;
      }

      setTranscript((prev) =>
        prev.map((item) => {
          if (item.id !== existingId) return item;
          if (isInterim) {
            return { ...item, text: chunk, isFinal: false };
          }
          return { ...item, text: `${item.text}${chunk}`, isFinal: false };
        })
      );
      return;
    }

    if (eventType === 'transcript.stop') {
      const speaker = resolveSpeaker(payload);
      const finalText = payload.text || payload.transcript;
      const existingId = activeTranscriptIdRef.current[speaker];
      activeTranscriptIdRef.current[speaker] = null;
      if (!existingId) return;

      setTranscript((prev) =>
        prev
          .map((item) =>
            item.id === existingId
              ? {
                  ...item,
                  text: typeof finalText === 'string' && finalText.trim() ? finalText : item.text,
                  isFinal: true
                }
              : item
          )
          .filter((item) => item.text.trim().length > 0)
      );
    }
  }, []);

  const start = useCallback(
    async (options: StartLiveCallOptions) => {
      setError(null);
      setTranscript([]);
      setReconnectNotice(false);
      setStatus('connecting');
      activeTranscriptIdRef.current = { user: null, ai: null };

      try {
        if (
          typeof navigator === 'undefined' ||
          !navigator.mediaDevices ||
          typeof navigator.mediaDevices.getUserMedia !== 'function'
        ) {
          throw new Error('Микрофон недоступен в этом браузере.');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
        streamRef.current = stream;

        const sessionRes = await globalThis.fetch('/api/live/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options)
        });

        if (!sessionRes.ok) {
          throw new Error('Не удалось запустить голосовой экзамен. Попробуйте позже.');
        }

        const sessionData = (await sessionRes.json()) as {
          interactionId: string;
          maxDurationSec: number;
        };

        interactionIdRef.current = sessionData.interactionId;
        setInteractionId(sessionData.interactionId);
        const duration =
          typeof sessionData.maxDurationSec === 'number' && sessionData.maxDurationSec > 0
            ? sessionData.maxDurationSec
            : initialMaxDurationSec;
        setRemainingSec(duration);

        const pc = new RTCPeerConnection();
        pcRef.current = pc;

        stream.getAudioTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });

        pc.ontrack = (event) => {
          const audioEl = remoteAudioRef.current;
          if (!audioEl) return;
          const remoteStream = event.streams[0];
          if (remoteStream) {
            audioEl.srcObject = remoteStream;
            void audioEl.play().catch(() => {
              // Autoplay may be blocked until user interacts
            });
          }
        };

        const dc = pc.createDataChannel('events');
        dcRef.current = dc;
        dc.onmessage = (event) => {
          if (typeof event.data === 'string') {
            handleDataMessage(event.data);
          }
        };
        dc.onopen = () => {
          setStatus('listening');
        };
        dc.onclose = () => {
          setStatus((prev) => (prev === 'connecting' || prev === 'ended' ? prev : 'ended'));
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitForIceGathering(pc);

        const localSdp = pc.localDescription?.sdp || offer.sdp;
        if (!localSdp) {
          throw new Error('Не удалось подготовить WebRTC-соединение.');
        }

        const webrtcRes = await globalThis.fetch('/api/live/webrtc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            interactionId: sessionData.interactionId,
            sdp: localSdp
          })
        });

        if (!webrtcRes.ok) {
          throw new Error('Не удалось установить голосовое соединение.');
        }

        const answerData = (await webrtcRes.json()) as { sdp: string; type?: 'answer' };
        await pc.setRemoteDescription({
          type: 'answer',
          sdp: answerData.sdp
        });

        setStatus('listening');
        clearTimer();
        timerRef.current = setInterval(() => {
          setRemainingSec((prev) => {
            if (prev <= 1) {
              stop();
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Ошибка при запуске голосового режима.';
        setError(message);
        cleanupMediaAndPeer();
        const activeId = interactionIdRef.current;
        interactionIdRef.current = null;
        if (activeId && typeof globalThis.fetch === 'function') {
          void globalThis
            .fetch('/api/live/complete', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ interactionId: activeId }),
              keepalive: true
            })
            .catch(() => {});
        }
        setStatus('error');
      }
    },
    [initialMaxDurationSec, handleDataMessage, clearTimer, cleanupMediaAndPeer, stop]
  );

  const toggleMute = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    setMuted((prev) => {
      const next = !prev;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !next;
      });
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    setError(null);
    setTranscript([]);
    setInteractionId(null);
    setReconnectNotice(false);
    setRemainingSec(initialMaxDurationSec);
    setMuted(false);
    setStatus('idle');
  }, [initialMaxDurationSec]);

  useEffect(() => {
    const onPageHide = () => {
      if (interactionIdRef.current) {
        stop();
      }
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      if (interactionIdRef.current) {
        stop();
      } else {
        cleanupMediaAndPeer();
      }
    };
  }, [stop, cleanupMediaAndPeer]);

  return {
    status,
    error,
    muted,
    remainingSec,
    interactionId,
    transcript,
    reconnectNotice,
    remoteAudioRef,
    start,
    stop,
    toggleMute,
    reset
  };
}
