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

export interface LiveEventState {
  status: LiveCallStatus;
  error: string | null;
  reconnectNotice: boolean;
  transcript: LiveTranscriptTurn[];
  activeTranscriptIds: { user: string | null; ai: string | null };
  turnSeq: number;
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
  source?: string;
  role?: string;
  speaker?: string;
  transcript_id?: string;
  text?: string;
  delta?: string;
  transcript?: string;
  transcription_type?: string;
  status?: string;
}

function resolveSpeaker(payload: DataChannelEventPayload): 'user' | 'ai' {
  const raw = (payload.source || payload.speaker || payload.role || '').toLowerCase();
  if (raw === 'user' || raw === 'candidate' || raw === 'input') return 'user';
  return 'ai';
}

function resolveTranscriptId(
  payload: DataChannelEventPayload,
  speaker: 'user' | 'ai',
  state: LiveEventState,
  allowCreate: boolean
): { id: string | null; nextSeq: number } {
  const explicitId =
    typeof payload.transcript_id === 'string' && payload.transcript_id.trim().length > 0
      ? payload.transcript_id.trim()
      : null;
  if (explicitId) {
    return { id: explicitId, nextSeq: state.turnSeq };
  }
  const activeId = state.activeTranscriptIds[speaker];
  if (activeId) {
    return { id: activeId, nextSeq: state.turnSeq };
  }
  if (!allowCreate) {
    return { id: null, nextSeq: state.turnSeq };
  }
  const nextSeq = state.turnSeq + 1;
  return { id: `turn-${nextSeq}`, nextSeq };
}

/**
 * Pure reducer handling both official Live Interactions wire events (`output.transcript.*`,
 * `interaction.*`, `output.audio.*`, `error`) and legacy `transcript.*` events.
 */
export function applyLiveDataChannelEvent(
  prev: LiveEventState,
  rawData: string,
  nowMs: number = Date.now()
): LiveEventState {
  let payload: DataChannelEventPayload;
  try {
    payload = JSON.parse(rawData) as DataChannelEventPayload;
  } catch {
    return prev;
  }

  const eventType = payload.event_type || payload.type || '';
  if (!eventType) return prev;

  if (eventType === 'output.audio.start') {
    return { ...prev, status: 'speaking' };
  }

  if (eventType === 'output.audio.stop' || eventType === 'output.interrupted') {
    return { ...prev, status: 'listening' };
  }

  if (eventType === 'interaction.status_update') {
    const next = (payload.status || '').toLowerCase();
    if (
      next === 'thinking' ||
      next === 'processing' ||
      next === 'in_progress' ||
      next === 'requires_action'
    ) {
      return { ...prev, status: 'thinking' };
    }
    if (next === 'speaking') {
      return { ...prev, status: 'speaking' };
    }
    if (next === 'idle' || next === 'listening') {
      return { ...prev, status: 'listening' };
    }
    if (next === 'completed' || next === 'cancelled') {
      return { ...prev, status: 'ended' };
    }
    if (next === 'failed') {
      return {
        ...prev,
        status: 'error',
        error: 'Соединение с экзаменатором прервалось. Попробуйте начать звонок снова.'
      };
    }
    return prev;
  }

  if (eventType === 'interaction.completed' || eventType === 'interaction.cancelled') {
    return { ...prev, status: 'ended' };
  }

  if (eventType === 'interaction.requires_reconnection') {
    return { ...prev, reconnectNotice: true };
  }

  if (eventType === 'error') {
    return {
      ...prev,
      status: 'error',
      error: 'Соединение с экзаменатором прервалось. Попробуйте начать звонок снова.'
    };
  }

  if (eventType === 'output.transcript.start' || eventType === 'transcript.start') {
    const speaker = resolveSpeaker(payload);
    const hasExplicitId =
      typeof payload.transcript_id === 'string' && payload.transcript_id.trim().length > 0;
    const nextSeq = hasExplicitId ? prev.turnSeq : prev.turnSeq + 1;
    const turnId = hasExplicitId ? payload.transcript_id!.trim() : `turn-${nextSeq}`;
    const initialText = payload.text || payload.transcript || '';

    const exists = prev.transcript.some((item) => item.id === turnId);
    const transcript = exists
      ? prev.transcript.map((item) =>
          item.id === turnId ? { ...item, text: initialText || item.text, isFinal: false } : item
        )
      : [
          ...prev.transcript,
          {
            id: turnId,
            speaker,
            text: initialText,
            isFinal: false,
            timestampMs: nowMs
          }
        ];

    return {
      ...prev,
      turnSeq: nextSeq,
      activeTranscriptIds: { ...prev.activeTranscriptIds, [speaker]: turnId },
      transcript
    };
  }

  if (eventType === 'output.transcript.delta' || eventType === 'transcript.delta') {
    const speaker = resolveSpeaker(payload);
    const chunk = payload.delta ?? payload.text ?? payload.transcript ?? '';
    if (!chunk) return prev;
    const isInterim = payload.transcription_type === 'interim';
    const { id: turnId, nextSeq } = resolveTranscriptId(payload, speaker, prev, true);
    if (!turnId) return prev;

    const existing = prev.transcript.find((item) => item.id === turnId);
    const transcript = existing
      ? prev.transcript.map((item) => {
          if (item.id !== turnId) return item;
          if (isInterim) {
            return { ...item, text: chunk, isFinal: false };
          }
          return { ...item, text: `${item.text}${chunk}`, isFinal: false };
        })
      : [
          ...prev.transcript,
          {
            id: turnId,
            speaker,
            text: chunk,
            isFinal: false,
            timestampMs: nowMs
          }
        ];

    return {
      ...prev,
      turnSeq: nextSeq,
      activeTranscriptIds: { ...prev.activeTranscriptIds, [speaker]: turnId },
      transcript
    };
  }

  if (eventType === 'output.transcript.stop' || eventType === 'transcript.stop') {
    const speaker = resolveSpeaker(payload);
    const finalText = payload.text || payload.transcript;
    const { id: turnId } = resolveTranscriptId(payload, speaker, prev, false);
    if (!turnId) return prev;

    const nextActive =
      prev.activeTranscriptIds[speaker] === turnId
        ? { ...prev.activeTranscriptIds, [speaker]: null }
        : prev.activeTranscriptIds;

    const exists = prev.transcript.some((item) => item.id === turnId);
    const transcript = (
      exists
        ? prev.transcript.map((item) =>
            item.id === turnId
              ? {
                  ...item,
                  text:
                    typeof finalText === 'string' && finalText.trim()
                      ? finalText
                      : item.text,
                  isFinal: true
                }
              : item
          )
        : typeof finalText === 'string' && finalText.trim()
          ? [
              ...prev.transcript,
              {
                id: turnId,
                speaker,
                text: finalText,
                isFinal: true,
                timestampMs: nowMs
              }
            ]
          : prev.transcript
    ).filter((item) => item.text.trim().length > 0);

    return {
      ...prev,
      activeTranscriptIds: nextActive,
      transcript
    };
  }

  return prev;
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

function createInitialEventState(): LiveEventState {
  return {
    status: 'idle',
    error: null,
    reconnectNotice: false,
    transcript: [],
    activeTranscriptIds: { user: null, ai: null },
    turnSeq: 0
  };
}

function errorMessageForStatus(status: number): string {
  if (status === 402) {
    return 'Дневной лимит запросов исчерпан. Попробуйте завтра.';
  }
  if (status === 429) {
    return 'Слишком много запросов. Подождите немного и попробуйте снова.';
  }
  if (status === 503) {
    return 'Голосовой режим сейчас недоступен. Проверьте настройки Live API (требуется Paid tier) или попробуйте позже.';
  }
  return 'Не удалось установить голосовое соединение.';
}

export function useGeminiLive(initialMaxDurationSec: number = 300): UseGeminiLiveResult {
  const [eventState, setEventState] = useState<LiveEventState>(createInitialEventState);
  const [muted, setMuted] = useState<boolean>(false);
  const [remainingSec, setRemainingSec] = useState<number>(initialMaxDurationSec);
  const [interactionId, setInteractionId] = useState<string | null>(null);

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const interactionIdRef = useRef<string | null>(null);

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
    setEventState((prev) => ({
      ...prev,
      reconnectNotice: false,
      status: prev.status === 'idle' ? 'idle' : 'ended'
    }));
  }, [cleanupMediaAndPeer]);

  const handleDataMessage = useCallback((rawData: string) => {
    setEventState((prev) => applyLiveDataChannelEvent(prev, rawData));
  }, []);

  const start = useCallback(
    async (options: StartLiveCallOptions) => {
      setEventState({
        ...createInitialEventState(),
        status: 'connecting'
      });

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

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed') {
            setEventState((prev) => ({
              ...prev,
              status: 'error',
              error: 'Соединение с экзаменатором прервалось. Попробуйте начать звонок снова.'
            }));
            cleanupMediaAndPeer();
          } else if (pc.connectionState === 'closed') {
            setEventState((prev) => ({
              ...prev,
              reconnectNotice: false,
              status: prev.status === 'idle' || prev.status === 'error' ? prev.status : 'ended'
            }));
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
          setEventState((prev) => ({ ...prev, status: 'listening' }));
        };
        dc.onclose = () => {
          setEventState((prev) => ({
            ...prev,
            status: prev.status === 'connecting' || prev.status === 'ended' ? prev.status : 'ended'
          }));
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitForIceGathering(pc);

        const localSdp = pc.localDescription?.sdp || offer.sdp;
        if (!localSdp) {
          throw new Error('Не удалось подготовить WebRTC-соединение.');
        }

        // Single stateless request creates the Live interaction and completes SDP exchange
        // inside one serverless invocation (safe on multi-instance Vercel).
        const webrtcRes = await globalThis.fetch('/api/live/webrtc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...options,
            sdp: localSdp
          })
        });

        if (!webrtcRes.ok) {
          throw new Error(errorMessageForStatus(webrtcRes.status));
        }

        const answerData = (await webrtcRes.json()) as {
          interactionId: string;
          maxDurationSec?: number;
          sdp: string;
          type?: 'answer';
        };

        interactionIdRef.current = answerData.interactionId;
        setInteractionId(answerData.interactionId);
        const duration =
          typeof answerData.maxDurationSec === 'number' && answerData.maxDurationSec > 0
            ? answerData.maxDurationSec
            : initialMaxDurationSec;
        setRemainingSec(duration);

        await pc.setRemoteDescription({
          type: 'answer',
          sdp: answerData.sdp
        });

        setEventState((prev) => ({ ...prev, status: 'listening' }));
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
        setEventState((prev) => ({
          ...prev,
          status: 'error',
          error: message
        }));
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
    setEventState(createInitialEventState());
    setInteractionId(null);
    setRemainingSec(initialMaxDurationSec);
    setMuted(false);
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
    status: eventState.status,
    error: eventState.error,
    muted,
    remainingSec,
    interactionId,
    transcript: eventState.transcript,
    reconnectNotice: eventState.reconnectNotice,
    remoteAudioRef,
    start,
    stop,
    toggleMute,
    reset
  };
}
