'use client';

import React, { useMemo, useState } from 'react';
import { Nora, type NoraState } from '../../../components/companion/Nora';
import { FeedbackCard } from '../../../components/practice/FeedbackCard';
import { useGeminiLive } from '../../../lib/live/useGeminiLive';
import { speakNorwegian } from '../../../lib/speech';
import type { CoachFeedback } from '../../../server/schemas';
import '../../../styles/tokens.css';
import styles from './liveLab.module.css';

export interface LiveScenarioOption {
  id: string;
  title: string;
  level: string;
}

export interface LiveLabClientProps {
  scenarios: LiveScenarioOption[];
  liveModel: string;
  maxDurationSec: number;
}

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60)
    .toString()
    .padStart(2, '0');
  const s = (safe % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export default function LiveLabClient({
  scenarios,
  liveModel,
  maxDurationSec
}: LiveLabClientProps) {
  const defaultScenarioId = scenarios[0]?.id ?? 'arbeid-pres-b1';
  const [scenarioId, setScenarioId] = useState<string>(defaultScenarioId);
  const [level, setLevel] = useState<'A2' | 'B1'>('B1');
  const [l1, setL1] = useState<'ru' | 'uk' | 'en'>('ru');
  const [mode, setMode] = useState<'study' | 'exam'>('study');
  const [consentAccepted, setConsentAccepted] = useState<boolean>(false);
  const [showSubtitles, setShowSubtitles] = useState<boolean>(true);

  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<CoachFeedback | null>(null);
  const [evaluatedLearnerText, setEvaluatedLearnerText] = useState<string>('');

  // Teacher benchmark ratings (1-5)
  const [naturalnessRating, setNaturalnessRating] = useState<number>(3);
  const [norwegianRating, setNorwegianRating] = useState<number>(3);
  const [interruptionRating, setInterruptionRating] = useState<number>(3);
  const [teacherNotes, setTeacherNotes] = useState<string>('');

  const live = useGeminiLive(maxDurationSec);
  const isActive =
    live.status === 'connecting' ||
    live.status === 'listening' ||
    live.status === 'thinking' ||
    live.status === 'speaking';

  const noraState: NoraState = useMemo(() => {
    if (live.status === 'speaking') return 'speaking';
    if (live.status === 'thinking' || live.status === 'connecting') return 'thinking';
    if (live.status === 'listening') return 'listening';
    return 'idle';
  }, [live.status]);

  const statusText = useMemo(() => {
    if (live.status === 'connecting') return 'Подключение к экзаменатору…';
    if (live.status === 'listening') return live.muted ? 'Микрофон выключен' : 'Нора слушает';
    if (live.status === 'thinking') return 'Нора думает…';
    if (live.status === 'speaking') return 'Нора говорит';
    if (live.status === 'ended') return 'Звонок завершён';
    if (live.status === 'error') return 'Ошибка соединения';
    return 'Готово к запуску';
  }, [live.status, live.muted]);

  const effectiveShowSubtitles = showSubtitles;
  const learnerTurnsCount = live.transcript.filter((t) => t.speaker === 'user').length;

  async function handleStart() {
    if (!consentAccepted || isActive) return;
    setFeedback(null);
    setEvalError(null);
    setEvaluatedLearnerText('');
    if (mode === 'exam') {
      setShowSubtitles(false);
    }
    await live.start({ scenarioId, level, l1, mode });
  }

  async function handleEvaluate() {
    const cleanTurns = live.transcript
      .filter((t) => t.text.trim().length > 0)
      .slice(0, 40)
      .map((t) => ({ speaker: t.speaker, text: t.text.trim() }));
    if (cleanTurns.length === 0) return;

    setEvaluating(true);
    setEvalError(null);
    try {
      const res = await fetch('/api/live/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenarioId,
          level,
          l1,
          turns: cleanTurns
        })
      });
      if (!res.ok) {
        throw new Error('Не удалось разобрать ответы. Попробуйте позже.');
      }
      const data = (await res.json()) as {
        feedback: CoachFeedback;
        combinedLearnerText: string;
      };
      setFeedback(data.feedback);
      setEvaluatedLearnerText(data.combinedLearnerText);
    } catch (err) {
      setEvalError(
        err instanceof Error && err.message
          ? err.message
          : 'Ошибка при разборе ответов.'
      );
    } finally {
      setEvaluating(false);
    }
  }

  function handleExportJson() {
    const report = {
      exportedAt: new Date().toISOString(),
      model: liveModel,
      interactionId: live.interactionId,
      scenarioId,
      level,
      l1,
      mode,
      transcript: live.transcript,
      feedback,
      teacherEvaluation: {
        naturalness: naturalnessRating,
        norwegianQuality: norwegianRating,
        interruptionHandling: interruptionRating,
        notes: teacherNotes
      }
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `norsklive-live-lab-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.headerTitle}>
            <a href="/practice" className={`t-caption ${styles.backLink}`}>
              ← Практика
            </a>
            <h1 className="t-title">Live Lab · Gemini Live 1</h1>
            <p className={`t-caption ${styles.subtitle}`}>
              Прототип живого голосового экзамена ({liveModel})
            </p>
          </div>
          <span className={`t-callout ${styles.timerBadge}`} aria-label="Таймер звонка">
            {formatDuration(live.remainingSec)}
          </span>
        </header>

        <section className={styles.noticeCard} aria-label="Предупреждение о конфиденциальности">
          <p className={`t-caption ${styles.noticeText}`}>
            Прототип для тестирования преподавателями. Во время звонка аудио передаётся напрямую в
            Google Gemini Developer API (вне EU/EEA). Не используйте реальные персональные данные.
            Для продакшена в ЕС требуется Vertex AI (eu multi-region).
          </p>
        </section>

        <section className={styles.card}>
          <div className={styles.orbStage}>
            <Nora state={noraState} size="lg" />
            <p className={`t-callout ${styles.statusLabel}`} aria-live="polite">
              {statusText}
            </p>
            {live.reconnectNotice ? (
              <p className={`t-caption ${styles.statusLabel}`} role="status">
                Соединение требует переподключения.
              </p>
            ) : null}
          </div>

          <audio ref={live.remoteAudioRef} autoPlay playsInline className={styles.hiddenAudio} />

          {live.error ? (
            <div className={styles.errorBanner} role="alert">
              <span className="t-body">{live.error}</span>
            </div>
          ) : null}

          {!isActive ? (
            <>
              <div className={styles.controlsGrid}>
                <label className={styles.field}>
                  <span className={`t-caption ${styles.fieldLabel}`}>Сценарий</span>
                  <select
                    className={styles.select}
                    value={scenarioId}
                    onChange={(e) => setScenarioId(e.target.value)}
                  >
                    {scenarios.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.title} ({sc.level})
                      </option>
                    ))}
                  </select>
                </label>

                <div className={styles.field}>
                  <span className={`t-caption ${styles.fieldLabel}`}>Уровень</span>
                  <div className={styles.segmented} role="group" aria-label="Уровень">
                    {(['A2', 'B1'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        className={`t-callout ${styles.segmentBtn} ${
                          level === lvl ? styles.segmentBtnActive : ''
                        }`}
                        aria-pressed={level === lvl}
                        onClick={() => setLevel(lvl)}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.field}>
                  <span className={`t-caption ${styles.fieldLabel}`}>Язык пояснений</span>
                  <div className={styles.segmented} role="group" aria-label="Язык пояснений">
                    {(
                      [
                        { id: 'ru', label: 'RU' },
                        { id: 'uk', label: 'UK' },
                        { id: 'en', label: 'EN' }
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`t-callout ${styles.segmentBtn} ${
                          l1 === item.id ? styles.segmentBtnActive : ''
                        }`}
                        aria-pressed={l1 === item.id}
                        onClick={() => setL1(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.field}>
                  <span className={`t-caption ${styles.fieldLabel}`}>Режим</span>
                  <div className={styles.segmented} role="group" aria-label="Режим">
                    <button
                      type="button"
                      className={`t-callout ${styles.segmentBtn} ${
                        mode === 'study' ? styles.segmentBtnActive : ''
                      }`}
                      aria-pressed={mode === 'study'}
                      onClick={() => {
                        setMode('study');
                        setShowSubtitles(true);
                      }}
                    >
                      Учёба
                    </button>
                    <button
                      type="button"
                      className={`t-callout ${styles.segmentBtn} ${
                        mode === 'exam' ? styles.segmentBtnActive : ''
                      }`}
                      aria-pressed={mode === 'exam'}
                      onClick={() => {
                        setMode('exam');
                        setShowSubtitles(false);
                      }}
                    >
                      Экзамен
                    </button>
                  </div>
                </div>
              </div>

              <label className={styles.consentRow}>
                <input
                  type="checkbox"
                  className={styles.consentCheckbox}
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                />
                <span className="t-body">
                  Я понимаю, что это прототип и аудио отправляется в Google Gemini API для оценки
                  качества диалога.
                </span>
              </label>

              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={`t-callout ${
                    live.transcript.length > 0 ? styles.outlineBtn : styles.primaryBtn
                  }`}
                  disabled={!consentAccepted}
                  onClick={() => void handleStart()}
                >
                  Начать звонок
                </button>
                <button
                  type="button"
                  className={`t-callout ${styles.outlineBtn}`}
                  aria-pressed={showSubtitles}
                  onClick={() => setShowSubtitles((prev) => !prev)}
                >
                  {showSubtitles ? 'Скрыть субтитры' : 'Показать субтитры'}
                </button>
              </div>
            </>
          ) : (
            <div className={styles.actionRow}>
              <button
                type="button"
                className={`t-callout ${styles.dangerBtn}`}
                onClick={() => live.stop()}
              >
                Завершить звонок
              </button>
              <button
                type="button"
                className={`t-callout ${styles.outlineBtn}`}
                aria-pressed={live.muted}
                onClick={() => live.toggleMute()}
              >
                {live.muted ? 'Включить микрофон' : 'Выключить микрофон'}
              </button>
              <button
                type="button"
                className={`t-callout ${styles.outlineBtn}`}
                aria-pressed={showSubtitles}
                onClick={() => setShowSubtitles((prev) => !prev)}
              >
                {showSubtitles ? 'Скрыть субтитры' : 'Показать субтитры'}
              </button>
            </div>
          )}
        </section>

        {effectiveShowSubtitles && live.transcript.length > 0 ? (
          <section className={styles.card} aria-label="Расшифровка диалога">
            <h2 className={`t-callout ${styles.sectionTitle}`}>Расшифровка</h2>
            <ul className={styles.transcriptList}>
              {live.transcript.map((turn) => (
                <li
                  key={turn.id}
                  className={`${styles.transcriptItem} ${
                    turn.speaker === 'user' ? styles.transcriptUser : ''
                  }`}
                >
                  <span className={`t-caption ${styles.transcriptSpeaker}`}>
                    {turn.speaker === 'user' ? 'Вы' : 'Нора'}
                  </span>
                  <p
                    lang="nb"
                    className={`t-body ${styles.transcriptText} ${
                      !turn.isFinal ? styles.transcriptInterim : ''
                    }`}
                  >
                    {turn.text}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {!isActive && live.transcript.length > 0 ? (
          <section className={styles.card} aria-label="Разбор и оценка преподавателя">
            <h2 className={`t-callout ${styles.sectionTitle}`}>Разбор ошибок</h2>
            {evalError ? (
              <div className={styles.errorBanner} role="alert">
                <span className="t-body">{evalError}</span>
              </div>
            ) : null}

            {feedback ? (
              <FeedbackCard
                feedback={feedback}
                learnerText={evaluatedLearnerText}
                l1={l1}
                onNext={() => setFeedback(null)}
                onSpeak={(text) => {
                  void speakNorwegian(text);
                }}
              />
            ) : (
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={`t-callout ${styles.primaryBtn}`}
                  disabled={evaluating || learnerTurnsCount === 0}
                  onClick={() => void handleEvaluate()}
                >
                  {evaluating ? 'Разбираем…' : 'Разобрать ошибки'}
                </button>
              </div>
            )}

            <h3 className={`t-callout ${styles.sectionTitle}`}>Оценка преподавателя (1–5)</h3>
            <div className={styles.ratingGrid}>
              <label className={styles.field}>
                <span className={`t-caption ${styles.fieldLabel}`}>Естественность диалога</span>
                <select
                  className={styles.ratingSelect}
                  value={naturalnessRating}
                  onChange={(e) => setNaturalnessRating(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.field}>
                <span className={`t-caption ${styles.fieldLabel}`}>Качество Bokmål</span>
                <select
                  className={styles.ratingSelect}
                  value={norwegianRating}
                  onChange={(e) => setNorwegianRating(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.field}>
                <span className={`t-caption ${styles.fieldLabel}`}>Паузы и перебивания</span>
                <select
                  className={styles.ratingSelect}
                  value={interruptionRating}
                  onChange={(e) => setInterruptionRating(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className={styles.field}>
              <span className={`t-caption ${styles.fieldLabel}`}>Комментарий преподавателя</span>
              <textarea
                className={styles.textarea}
                value={teacherNotes}
                onChange={(e) => setTeacherNotes(e.target.value)}
                placeholder="Заметки о произношении, уровне A2/B1, задержках..."
              />
            </label>

            <div className={styles.actionRow}>
              <button
                type="button"
                className={`t-callout ${styles.outlineBtn}`}
                onClick={handleExportJson}
              >
                Экспортировать JSON
              </button>
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
