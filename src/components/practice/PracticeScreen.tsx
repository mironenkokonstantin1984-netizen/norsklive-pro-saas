'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Mic, Square, Loader2, ArrowDown } from 'lucide-react';
import './practice.css';
import {
  useStudioState
} from '../studio/useStudioState';
import type { CoachFeedback, Correction } from '../../server/schemas';
import type { Scenario, ScenarioTopic, ModuleKey } from '../../content/scenarios/types';
import {
  useSpeechRecognition,
  MIC_MESSAGES,
  MIC_RECORDING_HINT
} from '../../lib/useSpeechRecognition';
import {
  DEFAULT_PRACTICE_PREFS,
  loadPracticePrefs,
  applyPracticePrefsToDocument,
  type PracticePrefs
} from '../../lib/prefs';
import { applyDocumentLang } from '../../lib/documentLang';
import { writePathPrefs, type PathL1 } from '../../lib/path/storage';
import { getMessages } from '../../lib/i18n';
import { VoiceNotice } from '../studio/VoiceNotice';
import { FeedbackCard } from './FeedbackCard';
import { TopicSheet } from './TopicSheet';
import { useChatAutoScroll } from '../studio/useChatAutoScroll';
import { ScenarioIllustration } from '../../content/scenarios/images';
import {
  savePracticeResult,
  calculatePracticeScores,
  extractImprovements,
  extractStumbledWords,
  type PracticeResultData,
  type PracticeTurnSummary
} from '../../lib/practice/resultData';

export const COACH_UNAVAILABLE_MESSAGE = 'Не получилось получить ответ. Ваш ответ сохранён.';

export const NO_SPEECH_SUPPORT_MESSAGE =
  'Распознавание речи не поддерживается в этом браузере. Вы можете отвечать текстом.';

export const NO_MIC_PERMISSION_MESSAGE =
  'Доступ к микрофону заблокирован. Разрешите его в настройках браузера.';

export const EMPTY_HISTORY_MESSAGE = 'История диалога пуста.';

export const TOPIC_NAMES_RU: Record<ScenarioTopic, string> = {
  arbeid: 'Работа',
  bolig: 'Жильё',
  helse: 'Врач',
  familie: 'Семья',
  handel: 'Магазин',
  transport: 'Транспорт',
  fritid: 'Свободное время'
};

export function getShortTopicName(
  scenario?: Scenario,
  module?: ModuleKey,
  l1: PathL1 = 'ru'
): string {
  const t = getMessages(l1);
  if (scenario?.id?.startsWith('custom-') || scenario?.avatar === 'custom') {
    return t.modules.custom;
  }
  if (scenario?.topic && t.topics[scenario.topic]) {
    return t.topics[scenario.topic];
  }
  if (module === 'jobbintervju') return t.modules.jobbintervju;
  if (module === 'pensum') return t.modules.pensum;
  return t.topics.arbeid;
}

export interface PracticeScreenProps {
  authEnabled?: boolean;
  userEmail?: string | null;
  showDrafts?: boolean;
  liveLabEnabled?: boolean;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function PracticeScreen({
  authEnabled = false,
  userEmail: _userEmail = null,
  showDrafts,
  liveLabEnabled = false
}: PracticeScreenProps) {
  const [isExamModeState, setIsExamModeState] = useState(false);
  const {
    state,
    dispatch,
    speakWithOrb,
    setSpeechRate,
    handleUserSubmission,
    dismissLimitCard,
    retryLastSubmission,
    selectScenario,
    applyCustomSource
  } = useStudioState({ authEnabled, showDrafts, examMode: isExamModeState });

  const uiL1: PathL1 = state.l1Lang === 'ua' ? 'uk' : state.l1Lang;
  const t = getMessages(uiL1);

  const [prefs, setPrefs] = useState<PracticePrefs>(() => ({ ...DEFAULT_PRACTICE_PREFS }));
  const [showTranslation, setShowTranslation] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showTextInput, setShowTextInput] = useState(false);
  const [answerText, setAnswerText] = useState('');
  const [liveText, setLiveText] = useState('');
  const [examListenedCount, setExamListenedCount] = useState(0);
  const [examAnnouncement, setExamAnnouncement] = useState('');
  const [isTopicSheetOpen, setIsTopicSheetOpen] = useState(false);
  const [showFeedbackCard, setShowFeedbackCard] = useState(false);
  const prevCoachingCountRef = useRef(state.coachingHistory.length);

  // Check if learner navigated from home with custom topic
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const custom = window.sessionStorage.getItem('norsklive_custom_topic');
    if (custom) {
      window.sessionStorage.removeItem('norsklive_custom_topic');
      applyCustomSource(custom);
    }
  }, [applyCustomSource]);

  const historySheetRef = useRef<HTMLDivElement | null>(null);
  const chatStreamRef = useRef<HTMLDivElement | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const shouldFocusTextareaRef = useRef(false);
  const textareaRefCallback = useCallback((node: HTMLTextAreaElement | null) => {
    textareaRef.current = node;
    if (node && shouldFocusTextareaRef.current) {
      shouldFocusTextareaRef.current = false;
      node.focus();
    }
  }, []);

  const openAndFocusTextInput = useCallback(() => {
    if (textareaRef.current) {
      textareaRef.current.focus();
    } else {
      shouldFocusTextareaRef.current = true;
    }
    setShowTextInput(true);
  }, []);
  const wasRecordingRef = useRef(false);

  // Client hydration flag
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  // Check browser speech recognition capability after hydration
  const [isSpeechSupported, setIsSpeechSupported] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const supported = Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition
    );
    setIsSpeechSupported(supported);
    if (!supported) {
      setShowTextInput(true);
    }
  }, []);

  // Load preferences and set document attributes
  const didInitUrlRef = useRef(false);
  useEffect(() => {
    const loaded = loadPracticePrefs();
    setPrefs(loaded);
    applyPracticePrefsToDocument(loaded);
    setSpeechRate(loaded.tempo);

    if (typeof window !== 'undefined' && !didInitUrlRef.current) {
      didInitUrlRef.current = true;
      const params = new URLSearchParams(window.location.search);
      const modeParam = params.get('mode');
      if (modeParam === 'exam' || loaded.examMode) {
        setIsExamModeState(true);
      }
      const scenarioParam = params.get('scenario');
      if (scenarioParam) {
        const allScenarios = Object.values(state.scenarios).flat();
        const match = allScenarios.find((s) => s.id === scenarioParam);
        if (match) {
          selectScenario(match);
        }
      }
    }
  }, [setSpeechRate, selectScenario, state.scenarios]);

  // Keep <html lang> synchronized with learner L1
  useEffect(() => {
    applyDocumentLang(state.l1Lang);
  }, [state.l1Lang]);

  // Speech recognition integration
  const onTranscriptChange = useCallback(
    (text: string) => {
      setAnswerText(text);
      if (text) {
        openAndFocusTextInput();
      }
    },
    [openAndFocusTextInput]
  );

  const onSubmitTranscript = useCallback(
    (transcript: string) => {
      void handleUserSubmission(transcript);
      setAnswerText('');
      shouldFocusTextareaRef.current = false;
      setShowTextInput(false);
    },
    [handleUserSubmission]
  );

  const onRecordingChange = useCallback(
    (isRecording: boolean) => {
      dispatch({ type: 'SET_RECORDING', isRecording });
    },
    [dispatch]
  );

  const onSpeakingChange = useCallback(
    (isSpeaking: boolean) => {
      dispatch({ type: 'SET_SPEAKING', isSpeaking });
    },
    [dispatch]
  );

  const onStatusChange = useCallback(
    (text: string) => {
      dispatch({ type: 'SET_MIC_STATUS', text });
    },
    [dispatch]
  );

  const onUnsupported = useCallback(() => {
    openAndFocusTextInput();
  }, [openAndFocusTextInput]);

  const { toggleMic } = useSpeechRecognition({
    inputText: answerText,
    onTranscriptChange,
    onSubmitTranscript,
    onRecordingChange,
    onSpeakingChange,
    onStatusChange,
    onLiveTextChange: setLiveText,
    onUnsupported,
    autoSend: prefs.autoSend
  });

  // Focus textarea when recording stops so learner can review
  useEffect(() => {
    if (wasRecordingRef.current && !state.isRecording) {
      openAndFocusTextInput();
    }
    wasRecordingRef.current = state.isRecording;
  }, [state.isRecording, openAndFocusTextInput]);

  // When speech recognition is not supported or mic permission is denied, show text input
  useEffect(() => {
    if (!isSpeechSupported || state.micStatusText === MIC_MESSAGES.notAllowed) {
      setShowTextInput(true);
    }
  }, [isSpeechSupported, state.micStatusText]);

  // Auto scroll hook
  const { showNewMessages, announcement, jumpToNewest } = useChatAutoScroll({
    streamRef: chatStreamRef,
    chatHistory: state.chatHistory,
    limitCardVisible: Boolean(state.quotaExceeded && !state.limitCardDismissed),
    errorCardVisible: Boolean(state.coachError)
  });

  // Reset exam listen count when new examiner line arrives
  const latestAiReply = useMemo(() => {
    return [...state.chatHistory].reverse().find((m) => m.sender === 'ai');
  }, [state.chatHistory]);

  const latestAiText = latestAiReply?.norsk;
  useEffect(() => {
    setExamListenedCount(0);
  }, [latestAiText]);

  // Handle listening to examiner speech
  const handleListen = useCallback(() => {
    if (!latestAiReply?.norsk) return;
    if (isExamModeState && examListenedCount >= 1) return;

    setExamListenedCount((prev) => prev + 1);
    speakWithOrb(latestAiReply.norsk);
  }, [latestAiReply, isExamModeState, examListenedCount, speakWithOrb]);

  const handleOpenTextInput = useCallback(() => {
    openAndFocusTextInput();
  }, [openAndFocusTextInput]);

  // Handle submitting learner's response
  const handleSendAnswer = useCallback(() => {
    const textToSubmit = textareaRef.current?.value || answerText;
    const trimmed = textToSubmit.trim();
    if (!trimmed || state.isThinking) return;

    void handleUserSubmission(trimmed);
    setAnswerText('');
    shouldFocusTextareaRef.current = false;
    setShowTextInput(false);
  }, [answerText, state.isThinking, handleUserSubmission]);

  // Keyboard navigation inside History bottom sheet and materials drawer (Esc to close)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showHistory) setShowHistory(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showHistory]);


  // Determine current exam part name if exam mode
  const examPartName = useMemo(() => {
    if (state.examPart === 1) return t.practice.examPart1;
    if (state.examPart === 2) return t.practice.examPart2;
    if (state.examPart === 3) return t.practice.examPart3;
    return t.practice.examPartOther(state.examPart);
  }, [state.examPart, t]);

  // Picture scenario for Exam Mode Part 2 when current scenario has no illustration
  const examPictureScenario = useMemo(() => {
    const norskproveScenarios = state.scenarios.norskprove || [];
    const normalizedLevel = state.userLevel === 'A2' ? 'A2' : 'B1';
    const topic = state.currentScenario?.topic;
    return (
      norskproveScenarios.find(
        (s) => s.part === 'picture' && s.level === normalizedLevel && s.topic === topic && s.image
      ) ||
      norskproveScenarios.find((s) => s.part === 'picture' && s.level === normalizedLevel && s.image) ||
      norskproveScenarios.find((s) => s.part === 'picture' && s.image) ||
      null
    );
  }, [state.scenarios.norskprove, state.userLevel, state.currentScenario?.topic]);

  const activeScenarioImage = isExamModeState
    ? state.examPart === 2
      ? state.currentScenario?.image || examPictureScenario?.image
      : undefined
    : state.currentScenario?.image;

  // Reset exam announcement when exiting exam mode or switching scenario
  useEffect(() => {
    setExamAnnouncement('');
  }, [isExamModeState, state.currentScenario?.id]);

  // Auto-advance exam parts after 2 learner turns in Part 1 -> Part 2, and 2 more turns -> Part 3
  useEffect(() => {
    if (!isExamModeState || state.isThinking || state.coachError || state.quotaExceeded) {
      return;
    }
    const lastMsg = state.chatHistory[state.chatHistory.length - 1];
    if (!lastMsg || lastMsg.sender !== 'ai') {
      return;
    }
    const userTurns = state.chatHistory.filter((m) => m.sender === 'user').length;
    if (state.examPart === 1 && userTurns >= 2) {
      dispatch({ type: 'SET_EXAM_PART', examPart: 2 });
      setExamAnnouncement(t.practice.examPartTransition(t.practice.examPart2));
    } else if (state.examPart === 2 && userTurns >= 4) {
      dispatch({ type: 'SET_EXAM_PART', examPart: 3 });
      setExamAnnouncement(t.practice.examPartTransition(t.practice.examPart3));
    }
  }, [
    isExamModeState,
    state.isThinking,
    state.coachError,
    state.quotaExceeded,
    state.chatHistory,
    state.examPart,
    dispatch,
    t
  ]);

  // Short topic name in header
  const shortTopicName = useMemo(() => {
    return getShortTopicName(state.currentScenario, state.currentModule, uiL1);
  }, [state.currentScenario, state.currentModule, uiL1]);

  // Nora companion orb status
  const noraStatus = useMemo(() => {
    if (state.isThinking) return 'thinking';
    if (state.isRecording) return 'listening';
    if (state.isSpeaking) return 'speaking';
    return 'idle';
  }, [state.isThinking, state.isRecording, state.isSpeaking]);

  const noraStatusText = useMemo(() => {
    if (state.isThinking) return t.practice.noraThinking;
    if (state.isRecording) return t.practice.noraListening;
    if (state.isSpeaking) return t.practice.noraSpeaking;
    return t.practice.noraIdle;
  }, [state.isThinking, state.isRecording, state.isSpeaking, t]);

  // MicButton label
  const micButtonLabel = useMemo(() => {
    if (state.isThinking) return t.practice.micThinking;
    if (state.isRecording) return t.practice.micDone;
    return t.practice.micSpeak;
  }, [state.isThinking, state.isRecording, t]);

  const hasPriorTurns = state.chatHistory.length > 1;

  // Render subtitles highlighting if examiner line is playing
  const renderExaminerSpeech = (text: string) => {
    if (!prefs.subtitles || !state.activeSpeech || state.activeSpeech.text !== text) {
      return text;
    }
    const words = text.split(/(\s+)/);
    let cumulative = 0;
    return words.map((chunk, idx) => {
      const isWhitespace = /^\s+$/.test(chunk);
      if (isWhitespace) {
        cumulative += chunk.length;
        return chunk;
      }
      const start = cumulative;
      const end = start + chunk.length;
      cumulative += chunk.length;
      const isActive =
        state.activeSpeech!.charIndex >= start && state.activeSpeech!.charIndex <= end;
      return (
        <span
          key={idx}
          className={`practice-subtitles-word ${isActive ? 'is-active' : ''}`}
        >
          {chunk}
        </span>
      );
    });
  };

  const latestUserReply = useMemo(() => {
    return [...state.chatHistory].reverse().find((m) => m.sender === 'user');
  }, [state.chatHistory]);

  const latestFeedback =
    state.coachingHistory.length > 0 ? state.coachingHistory[0] : null;

  const latestCoachFeedback: CoachFeedback | null = useMemo(() => {
    if (!latestFeedback) return null;
    if ('status' in latestFeedback) return latestFeedback as CoachFeedback;
    const corr = latestFeedback as Correction;
    const level =
      corr.cefr_estimate === 'A2' || corr.cefr_estimate === 'B2' ? corr.cefr_estimate : 'B1';
    return {
      status: 'has_errors',
      praise_l1: corr.samhandling_status || 'Хороший аргумент!',
      level_estimate: level,
      errors: [
        {
          quote: corr.original || '',
          fix: corr.natural_bokmal || '',
          type: 'other',
          rule_name_l1: 'Грамматика',
          explanation_l1: corr.grammar_rule_l1 || ''
        }
      ],
      better_version: corr.b2_upgrade
    };
  }, [latestFeedback]);

  useEffect(() => {
    if (state.coachingHistory.length > prevCoachingCountRef.current) {
      if (!isExamModeState) {
        setShowFeedbackCard(true);
      }
    }
    prevCoachingCountRef.current = state.coachingHistory.length;
  }, [state.coachingHistory.length, isExamModeState]);

  const handleNextFeedback = useCallback(() => {
    setShowFeedbackCard(false);
  }, []);

  const handleRepeatFeedback = useCallback(() => {
    setShowFeedbackCard(false);
    if (latestUserReply?.norsk) {
      setAnswerText(latestUserReply.norsk);
    }
    openAndFocusTextInput();
  }, [latestUserReply, openAndFocusTextInput]);

  const finishSessionAndShowResult = useCallback(() => {
    const feedbacks: CoachFeedback[] = [];
    for (const c of state.coachingHistory) {
      if ('status' in c) {
        feedbacks.push(c as CoachFeedback);
      }
    }

    const learnerTurns = state.chatHistory.filter((m) => m.sender === 'user');
    const hasEnoughData = learnerTurns.length >= 3;

    const targetWords = state.currentScenario?.targetWords || [];
    const criteria = calculatePracticeScores(
      feedbacks,
      state.usedWords.length,
      targetWords.length
    );
    const improvements = extractImprovements(feedbacks);
    const stumbledWords = extractStumbledWords(feedbacks, targetWords);

    const turns: PracticeTurnSummary[] = state.chatHistory.map((m) => ({
      sender: m.sender,
      text: m.norsk,
      time: m.time
    }));

    const resultData: PracticeResultData = {
      id: `session-${Date.now()}`,
      scenarioId: state.currentScenario?.id || 'standard',
      scenarioTitle: state.currentScenario?.title || t.practice.pageTitle,
      topicTitle: shortTopicName,
      module: state.currentModule,
      isExam: isExamModeState,
      examPart: state.examPart,
      completedAt: new Date().toISOString(),
      learnerTurnCount: learnerTurns.length,
      hasEnoughData,
      criteria,
      improvements,
      stumbledWords,
      turns
    };

    savePracticeResult(resultData);

    if (authEnabled && typeof globalThis.fetch === 'function') {
      void globalThis
        .fetch('/api/sessions/finish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scoreJson: {
              criteria,
              learnerTurnCount: learnerTurns.length,
              hasEnoughData,
              isExam: isExamModeState,
              examPart: state.examPart
            }
          }),
          keepalive: true
        })
        .catch(() => {
          // Best-effort server session completion.
        });
    }

    if (typeof window !== 'undefined') {
      window.location.assign('/practice/result');
    }
  }, [authEnabled, state, isExamModeState, shortTopicName, t.practice.pageTitle]);

  return (
    <div
      className={`practice-shell ${!isExamModeState && showFeedbackCard ? 'has-feedback-open' : ''}`}
      data-testid="practiceScreen"
      data-hydrated={mounted ? 'true' : undefined}
    >
      {/* Accessible h1 */}
      <h1 className="visually-hidden">{t.practice.pageTitle}</h1>

      {/* TOP HEADER */}
      <header className="practice-header topbar" role="banner">
        <a href="/" className="practice-back-btn" aria-label={t.common.back}>
          ‹
        </a>

        <div className="practice-header-center">
          <button
            type="button"
            className="practice-header-title practice-header-title-btn t-callout"
            onClick={() => setIsTopicSheetOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isTopicSheetOpen}
            aria-label={t.practice.selectTopicLabel}
          >
            {shortTopicName} · {isExamModeState ? t.practice.modeExam : t.practice.modeStudy}
          </button>
          {isExamModeState && (
            <span className="practice-header-part t-caption">{examPartName}</span>
          )}
        </div>

        <div className="practice-header-right">
          <div className="practice-header-timer t-caption" aria-label={t.practice.timerLabel}>
            {formatTimer(state.timerSeconds)}
          </div>
        </div>
      </header>


      {/* MAIN CONVERSATION COLUMN */}
      <main className="practice-main" role="main" id="chatStream" ref={chatStreamRef}>
        {/* Prior chat history turns (stream continuity & counts for e2e tests) */}
        <div className="practice-stream-history">
          {state.chatHistory.map((item, idx) => {
            if (item === latestAiReply) return null;
            return (
              <div
                key={idx}
                className={`practice-history-msg ${item.sender === 'ai' ? 'msg-ai' : 'msg-user'}`}
              >
                {item.sender === 'ai' && <span className="msg-norsk">{item.norsk}</span>}
                {item.sender === 'user' && <span className="msg-user-text">{item.norsk}</span>}
              </div>
            );
          })}
        </div>

        {/* Companion Orb Row */}
        <div className="practice-companion-row">
          <div className="practice-orb-wrap" aria-live="polite">
            <div
              className={`practice-orb ${noraStatus}`}
              data-testid="noraOrb"
              aria-hidden="true"
            />
            <span className="practice-mic-status t-caption">{noraStatusText}</span>
          </div>
        </div>

        {/* Missing Norwegian Voice Notice */}
        <VoiceNotice />

        {/* Browser without speech recognition support notice */}
        {!isSpeechSupported && (
          <div className="practice-state-card hint" role="note">
            <p className="t-body">{t.practice.noSpeechSupport}</p>
          </div>
        )}

        {/* Microphone permission blocked notice */}
        {state.micStatusText === MIC_MESSAGES.notAllowed && (
          <div className="practice-state-card error" role="alert">
            <p className="t-body">{t.practice.noMicPermission}</p>
          </div>
        )}

        {/* Coach unavailable calm error card */}
        {state.coachError && (
          <div className="practice-state-card error" role="alert" data-testid="coachErrorCard">
            <p className="t-body">{t.practice.coachUnavailable}</p>
            <button
              type="button"
              className="practice-outline-btn coach-retry-btn t-callout"
              onClick={retryLastSubmission}
            >
              {t.practice.retry}
            </button>
          </div>
        )}

        {/* Quota limit card */}
        {state.quotaExceeded && !state.limitCardDismissed && (
          <div
            className="practice-state-card hint daily-limit-card"
            role="region"
            aria-labelledby="dailyLimitCardTitle"
            data-testid="dailyLimitCard"
          >
            <h3 id="dailyLimitCardTitle" className="t-callout">
              {t.practice.limitTitle}
            </h3>
            <p className="t-body">{t.practice.limitBody(state.quotaExceeded.limit)}</p>
            <button
              type="button"
              className="practice-outline-btn t-callout"
              onClick={dismissLimitCard}
            >
              {t.practice.limitDismiss}
            </button>
          </div>
        )}

        {/* EXAMINER BLOCK */}
        {latestAiReply && (
          <section
            className={`practice-examiner-block msg-ai ${!isExamModeState && showFeedbackCard ? 'is-collapsed' : ''}`}
            aria-label={t.practice.examinerRegion}
          >
            {/* Image illustration if scenario has image (or exam Part 2 picture fallback) */}
            {activeScenarioImage && (
              <div className="practice-image-wrap" data-testid="scenarioImageWrapper">
                <ScenarioIllustration
                  src={activeScenarioImage.src}
                  alt={activeScenarioImage.alt_nb}
                  className="practice-image"
                />
              </div>
            )}

            <div className="practice-examiner-header">
              <span className="practice-examiner-badge t-caption">{t.practice.examinerBadge}</span>
              {latestAiReply.isExample && (
                <span className="msg-example-label t-caption" data-testid="exampleAnswerLabel">
                  {t.practice.exampleAnswer}
                </span>
              )}
            </div>

            <p className="practice-examiner-speech msg-norsk t-speech" lang="nb">
              «{renderExaminerSpeech(latestAiReply.norsk)}»
            </p>

            {/* Translation disclosure (learning mode only) */}
            {!isExamModeState && showTranslation && (
              <p className="practice-examiner-translation t-body">
                {latestAiReply.l1 || t.practice.translationUnavailable}
              </p>
            )}

            {/* Actions under examiner line */}
            <div className="practice-examiner-actions">
              {!isExamModeState && (
                <button
                  type="button"
                  className="practice-text-btn t-callout"
                  onClick={() => setShowTranslation((prev) => !prev)}
                  aria-expanded={showTranslation}
                >
                  {t.practice.translation}
                </button>
              )}

              <button
                type="button"
                className="practice-text-btn t-callout"
                onClick={handleListen}
                disabled={isExamModeState && examListenedCount >= 1}
                aria-label={t.common.listen}
              >
                {t.common.listen}
              </button>

              {hasPriorTurns && (
                <button
                  type="button"
                  className="practice-text-btn t-callout"
                  onClick={() => setShowHistory(true)}
                  aria-label={t.practice.history}
                >
                  {t.practice.history}
                </button>
              )}
            </div>
          </section>
        )}

        {/* LEARNER BLOCK & DOCK */}
        <section className="practice-learner-block" aria-label={t.practice.learnerRegion}>
          {/* Live recording status announcement */}
          <div className="visually-hidden" aria-live="polite">
            {state.isRecording ? MIC_RECORDING_HINT : ''}
          </div>

          {!isExamModeState && showFeedbackCard && latestCoachFeedback ? (
            <div className="practice-feedback-dock voice-dock">
              <FeedbackCard
                feedback={latestCoachFeedback}
                learnerText={latestUserReply?.norsk}
                l1={uiL1}
                onNext={handleNextFeedback}
                onRepeat={handleRepeatFeedback}
                onSpeak={speakWithOrb}
              />
            </div>
          ) : (
            <>
              {/* Editable text response card */}
              {showTextInput && (
                <div className="practice-answer-card">
                  <label htmlFor="userSpeechInput" className="practice-examiner-badge t-caption">
                    {t.practice.answerLabel}
                  </label>
                  <textarea
                    ref={textareaRefCallback}
                    id="userSpeechInput"
                    className="practice-answer-input t-body"
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    placeholder={t.practice.answerPlaceholder}
                    lang="nb"
                    rows={3}
                  />
                  <button
                    type="button"
                    id="sendSpeechBtn"
                    className="practice-filled-btn t-callout"
                    onClick={handleSendAnswer}
                    disabled={state.isThinking}
                  >
                    {t.practice.send}
                  </button>
                </div>
              )}

              {/* Dock with MicButton (72 px) and text answer toggle */}
              <div className="practice-dock voice-dock">
                <button
                  type="button"
                  id="micToggleBtn"
                  className={`practice-mic-button ${state.isRecording ? 'is-recording' : ''}`}
                  onClick={toggleMic}
                  disabled={state.isThinking}
                  aria-label={micButtonLabel}
                  aria-pressed={state.isRecording}
                >
                  {state.isThinking ? (
                    <Loader2 size={28} className="animate-spin" aria-hidden="true" />
                  ) : state.isRecording ? (
                    <Square size={26} aria-hidden="true" />
                  ) : (
                    <Mic size={28} aria-hidden="true" />
                  )}
                </button>
                <span id="micButtonLabel" className="practice-mic-status t-callout">
                  {micButtonLabel}
                </span>
                <span id="micStatusText" className="practice-mic-status-detail t-caption">
                  {state.micStatusText}
                </span>

                {liveText ? (
                  <p id="micLiveText" className="practice-mic-live t-body" lang="nb">
                    {liveText}
                  </p>
                ) : null}

                {!showTextInput && (
                  <button
                    type="button"
                    className="practice-text-btn t-callout"
                    onClick={handleOpenTextInput}
                  >
                    {t.practice.writeAnswer}
                  </button>
                )}

                {liveLabEnabled ? (
                  <a href="/lab/live" className="practice-text-btn t-callout">
                    {t.practice.liveVoiceBeta}
                  </a>
                ) : null}
              </div>
            </>
          )}
        </section>

        {/* Floating "Новые сообщения" scroll button */}
        {showNewMessages && (
          <button
            type="button"
            className="chat-scroll-btn practice-new-messages-btn t-callout"
            onClick={jumpToNewest}
          >
            <ArrowDown size={16} strokeWidth={2} aria-hidden="true" />
            <span>{t.practice.newMessages}</span>
          </button>
        )}
        <div className="visually-hidden" aria-live="polite">
          {announcement}
        </div>
        <div
          className="visually-hidden"
          aria-live="polite"
          data-testid="examPartAnnouncement"
        >
          {examAnnouncement}
        </div>
      </main>

      {/* TOPIC SELECTION SHEET */}
      <TopicSheet
        open={isTopicSheetOpen}
        onClose={() => setIsTopicSheetOpen(false)}
        selectedTopic={state.currentScenario?.topic || 'arbeid'}
        onSelectTopic={(topicId) => {
          writePathPrefs({ selectedTopic: topicId });
          const scs = state.scenarios[state.currentModule] || [];
          const match =
            scs.find(
              (s) => s.topic === topicId && (s.level === state.userLevel || !s.level)
            ) || scs.find((s) => s.topic === topicId);
          if (match) {
            selectScenario(match);
          }
        }}
        targetLevel={state.userLevel === 'A2' ? 'A2' : 'B1'}
        l1={uiL1}
        isExamMode={isExamModeState}
        onChangeMode={(examMode) => {
          setIsExamModeState(examMode);
        }}
        onApplyCustomText={(rawText) => {
          applyCustomSource(rawText);
        }}
        onFinishSession={finishSessionAndShowResult}
      />


      {/* HISTORY BOTTOM SHEET */}
      {showHistory && (
        <div
          className="practice-sheet-scrim"
          onClick={() => setShowHistory(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="practiceHistoryTitle"
        >
          <div
            className="practice-sheet-content"
            ref={historySheetRef}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="practice-sheet-header">
              <h2 id="practiceHistoryTitle" className="t-callout">
                {t.practice.historyTitle}
              </h2>
              <button
                type="button"
                className="practice-text-btn t-callout"
                onClick={() => setShowHistory(false)}
                aria-label={t.practice.closeHistory}
              >
                {t.common.close}
              </button>
            </div>

            <div className="practice-history-list">
              {state.chatHistory.length === 0 ? (
                <p className="t-body">{t.practice.emptyHistory}</p>
              ) : (
                state.chatHistory.map((item, idx) => (
                  <div key={idx} className="practice-history-item">
                    <span className="practice-history-sender t-caption">
                      {item.sender === 'ai' ? t.practice.examinerBadge : t.practice.senderYou}
                    </span>
                    <p className="practice-history-text t-body" lang="nb">
                      {item.norsk}
                    </p>
                    {item.l1 && <p className="practice-history-trans t-caption">{item.l1}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
