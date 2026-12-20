'use client';

import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import {
  DEFAULT_PATH_PREFS,
  daysUntilExam,
  logPathEvent,
  readPathEvents,
  readPathPrefs,
  writeExamDate,
  writePathPrefs,
  type PathL1,
  type PathPrefs,
  type TargetCefrLevel
} from '../../lib/path/storage';
import { getMessages } from '../../lib/i18n';
import {
  countDueToday,
  countKnownWords,
  readWordsProgress
} from '../../lib/words/progress';
import { Nora } from '../companion/Nora';
import { FirstRun, getLocalizedDatePlaceholder } from './FirstRun';
import { TopicSheet, getLocalizedTopicTitle } from '../practice/TopicSheet';
import './path.css';

export interface PathHomeProps {
  authEnabled?: boolean;
  userEmail?: string | null;
  visibleWordIds?: readonly string[];
  limitReached?: boolean;
}

const DEFAULT_VISIBLE_WORD_IDS: readonly string[] = [];

export function computePathProgressPercent(
  knownWordsCount: number,
  totalWordsCount: number,
  completedEventsCount: number
): number {
  const wordsRatio =
    totalWordsCount > 0 ? Math.min(1, Math.max(0, knownWordsCount / totalWordsCount)) : 0;
  const practiceRatio = Math.min(1, Math.max(0, completedEventsCount / 10));
  if (totalWordsCount > 0) {
    return Math.round((wordsRatio * 0.6 + practiceRatio * 0.4) * 100);
  }
  return Math.round(practiceRatio * 100);
}

export interface ExamTopicOption {
  id: string;
  titleRu: string;
  titleUk: string;
  titleEn: string;
}

export const EXAM_TOPIC_OPTIONS: readonly ExamTopicOption[] = [
  { id: 'arbeid', titleRu: 'Работа', titleUk: 'Робота', titleEn: 'Work' },
  { id: 'bolig', titleRu: 'Жильё', titleUk: 'Житло', titleEn: 'Housing' },
  { id: 'helse', titleRu: 'Врач', titleUk: 'Лікар', titleEn: 'Doctor' },
  { id: 'familie', titleRu: 'Семья', titleUk: 'Сім’я', titleEn: 'Family' },
  { id: 'handel', titleRu: 'Магазин', titleUk: 'Магазин', titleEn: 'Shop' },
  { id: 'transport', titleRu: 'Транспорт', titleUk: 'Транспорт', titleEn: 'Transport' },
  { id: 'fritid', titleRu: 'Свободное время', titleUk: 'Вільний час', titleEn: 'Free time' }
];

export function getTopicTitle(topicId?: string, l1: PathL1 = 'ru'): string {
  return getLocalizedTopicTitle(topicId || 'arbeid', l1);
}


export function extractLearnerFirstName(email?: string | null): string | null {
  if (!email) return null;
  const username = email.split('@')[0];
  if (!username) return null;
  const raw = username.split(/[._-]/)[0];
  if (!raw) return null;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function getPathTransition(
  targetLevel: TargetCefrLevel = 'B1',
  l1: PathL1 = 'ru'
): string {
  return getMessages(l1).pathHome.transition(targetLevel);
}

export function PathHome({
  authEnabled = false,
  userEmail = null,
  visibleWordIds = DEFAULT_VISIBLE_WORD_IDS,
  limitReached = false
}: PathHomeProps = {}) {
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [prefs, setPrefs] = useState<PathPrefs>(() => ({ ...DEFAULT_PATH_PREFS }));
  const [dueTodayWordsCount, setDueTodayWordsCount] = useState<number>(0);
  const [knownWordsCount, setKnownWordsCount] = useState<number>(0);
  const [completedEventsCount, setCompletedEventsCount] = useState<number>(0);

  // Modal / sheet states
  const [isFirstRunActive, setIsFirstRunActive] = useState<boolean>(false);
  const [firstRunInitialStep, setFirstRunInitialStep] = useState<1 | 2 | 3 | 4>(1);
  const [isTopicSheetOpen, setIsTopicSheetOpen] = useState<boolean>(false);
  const [isDateSheetOpen, setIsDateSheetOpen] = useState<boolean>(false);
  const [dateSheetValue, setDateSheetValue] = useState<string>('');

  const wordIdsKey = visibleWordIds.join(',');

  useEffect(() => {
    const loaded = readPathPrefs();
    setPrefs(loaded);
    setDateSheetValue(loaded.examDate || '');
    const progress = readWordsProgress();
    setDueTodayWordsCount(countDueToday(new Date(), visibleWordIds, progress));
    setKnownWordsCount(countKnownWords(progress, visibleWordIds));
    const events = readPathEvents();
    const completed = events.filter(
      (ev) => ev.name === 'intro_practice_done' || ev.name === 'practice_finished'
    ).length;
    setCompletedEventsCount(completed);
    setHydrated(true);
  }, [wordIdsKey]);

  const l1 = prefs.l1 || 'ru';
  const t = getMessages(l1);
  const daysLeft = prefs.examDate ? daysUntilExam(prefs.examDate) : null;
  const userFirstName = extractLearnerFirstName(userEmail);
  const topicTitle = getTopicTitle(prefs.selectedTopic, l1);
  const progressPercent = computePathProgressPercent(
    knownWordsCount,
    visibleWordIds.length,
    completedEventsCount
  );

  // Resume card handlers
  const handleResumeIntro = () => {
    setFirstRunInitialStep(3);
    setIsFirstRunActive(true);
  };

  const handleDismissIntro = () => {
    const updated = writePathPrefs({ introDismissed: true });
    setPrefs(updated);
  };

  // Topic sheet handler
  const handleSelectTopic = (topicId: string) => {
    const updated = writePathPrefs({ selectedTopic: topicId });
    setPrefs(updated);
    setIsTopicSheetOpen(false);
  };

  // Date sheet handlers
  const handleSaveExamDate = () => {
    const nextPrefs = writeExamDate(dateSheetValue || null);
    setPrefs(nextPrefs);
    setIsDateSheetOpen(false);
  };

  const handleClearExamDate = () => {
    setDateSheetValue('');
    const nextPrefs = writeExamDate(null);
    setPrefs(nextPrefs);
    setIsDateSheetOpen(false);
  };

  return (
    <main className="path-page">
      {hydrated && (!prefs.onboarded || isFirstRunActive) ? (
        <FirstRun
          initialPrefs={prefs}
          initialStep={firstRunInitialStep}
          onSkip={(next) => {
            setPrefs(next);
            setIsFirstRunActive(false);
          }}
          onFinish={(next) => {
            setPrefs(next);
            setIsFirstRunActive(false);
          }}
        />
      ) : null}

      <div className="path-column">
        <div className="path-topbar">
          <span className="path-brand t-callout">NorskLive Pro</span>
          <div className="path-topbar-actions">
            <a
              href="/profile"
              className="path-profile-btn"
              aria-label={t.common.profile}
            >
              <User size={20} strokeWidth={1.75} color="currentColor" aria-hidden="true" />
            </a>
            {(authEnabled && userEmail) || userEmail ? (
              <div className="path-auth-controls">
                <span className="path-user-email t-caption">{userEmail}</span>
                <form method="post" action="/auth/signout">
                  <button type="submit" className="btn-text path-signout-btn t-callout">
                    {t.common.signOut}
                  </button>
                </form>
              </div>
            ) : null}
          </div>
        </div>

        <header className="path-header">
          <div className="path-greeting-row">
            <Nora state="idle" size="sm" />
            <span className="path-greeting t-callout">
              {userFirstName ? t.pathHome.greetingNamed(userFirstName) : t.pathHome.greeting}
            </span>
          </div>
          <h1 className="path-title t-title">{t.pathHome.title}</h1>
        </header>

        {/* Soft resume card if intro practice was skipped and not dismissed */}
        {prefs.onboarded && !prefs.introDone && !prefs.introDismissed ? (
          <section className="path-card path-resume-card" aria-labelledby="resumeIntroTitle">
            <div className="path-resume-content">
              <h2 id="resumeIntroTitle" className="path-card-title t-callout">
                {t.pathHome.resumeTitle}
              </h2>
              <p className="path-card-text t-body">{t.pathHome.resumeBody}</p>
            </div>
            <div className="path-resume-actions">
              <button
                type="button"
                className="btn-outline path-resume-start-btn t-callout"
                onClick={handleResumeIntro}
              >
                {t.pathHome.resumeStart}
              </button>
              <button
                type="button"
                className="btn-text path-resume-dismiss-btn t-callout"
                onClick={handleDismissIntro}
              >
                {t.pathHome.resumeDismiss}
              </button>
            </div>
          </section>
        ) : null}

        {/* Daily limit reached notification if limitReached=true */}
        {limitReached ? (
          <section className="path-card path-limit-card" aria-labelledby="pathLimitTitle" data-testid="dailyLimitCard">
            <h2 id="pathLimitTitle" className="path-card-title t-callout">
              {t.pathHome.limitTitle}
            </h2>
            <p className="path-card-text t-body">{t.pathHome.limitBody}</p>
          </section>
        ) : null}

        {/* Block 1: Practice */}
        <section className="path-card path-card-practice" aria-labelledby="pathPracticeHeading">
          <h2 id="pathPracticeHeading" className="sr-only">
            {t.pathHome.practiceHeading}
          </h2>
          <div className="path-actions">
            <a
              href="/practice"
              className="path-primary-link t-callout"
              onClick={() => logPathEvent('practice_started')}
            >
              {t.pathHome.startPractice}
            </a>
          </div>
          <div className="path-topic-row">
            <span className="path-topic-label t-body">
              {t.pathHome.topicPrefix(topicTitle)}
            </span>
            <span className="path-topic-separator">·</span>
            <button
              type="button"
              className="btn-text path-topic-change-btn t-callout"
              onClick={() => setIsTopicSheetOpen(true)}
            >
              {t.pathHome.changeTopic}
            </button>
          </div>
        </section>

        {/* Block 2: Words */}
        <section className="path-card path-card-words" id="pathWordsCard" aria-labelledby="pathWordsHeading">
          <h2 id="pathWordsHeading" className="sr-only">
            {t.pathHome.wordsHeading}
          </h2>
          <div className="path-words-row">
            <p className="path-words-count t-body" data-testid="wordsTodayCount">
              {t.pathHome.wordsToday(dueTodayWordsCount)}
            </p>
            <span data-testid="wordsKnownCount" className="sr-only">
              {t.pathHome.wordsKnown(knownWordsCount)}
            </span>
            <a href="/words" className="path-outline-link t-callout">
              {t.pathHome.repeatWords}
            </a>
          </div>
        </section>

        {/* Block 3: Path */}
        <section className="path-card path-card-path" aria-labelledby="pathProgressHeading">
          <div className="path-progress-header">
            <h2 id="pathProgressHeading" className="path-card-title t-callout">
              {t.pathHome.myPathPrefix(getPathTransition(prefs.targetLevel, l1))}
            </h2>
            <div
              className="path-progress-bar-wrap"
              role="progressbar"
              aria-label={t.pathHome.progressLabel}
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="path-progress-bar-fill" style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
          {daysLeft !== null ? (
            <div className="path-exam-summary">
              <p className="path-exam-countdown t-body">
                {t.pathHome.daysUntilExam(daysLeft)}
              </p>
              <button
                type="button"
                className="btn-text path-exam-edit-btn t-callout"
                onClick={() => {
                  setDateSheetValue(prefs.examDate || '');
                  setIsDateSheetOpen(true);
                }}
              >
                {t.pathHome.editDate}
              </button>
            </div>
          ) : (
            <div className="path-exam-summary">
              <button
                type="button"
                className="btn-text path-exam-edit-btn t-callout"
                onClick={() => {
                  setDateSheetValue('');
                  setIsDateSheetOpen(true);
                }}
              >
                {t.pathHome.setDate}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Topic selection sheet */}
      <TopicSheet
        open={isTopicSheetOpen}
        onClose={() => setIsTopicSheetOpen(false)}
        selectedTopic={prefs.selectedTopic || 'arbeid'}
        onSelectTopic={handleSelectTopic}
        targetLevel={prefs.targetLevel || 'B1'}
        l1={l1}
        isExamMode={false}
        onChangeMode={(examMode) => {
          if (examMode && typeof window !== 'undefined') {
            window.location.assign('/practice?mode=exam');
          }
        }}
        onApplyCustomText={(text) => {
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem('norsklive_custom_topic', text);
            window.location.assign('/practice');
          }
        }}
      />

      {/* Date edit sheet */}
      {isDateSheetOpen ? (
        <div
          className="firstrun-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dateSheetTitle"
        >
          <div className="firstrun-sheet">
            <div className="firstrun-top-row">
              <h2 id="dateSheetTitle" className="firstrun-title t-title">
                {t.pathHome.dateSheetTitle}
              </h2>
              <button
                type="button"
                className="btn-text firstrun-skip-btn t-callout"
                onClick={() => setIsDateSheetOpen(false)}
              >
                {t.common.close}
              </button>
            </div>
            <label className="path-exam-field t-caption" htmlFor="dateSheetInput">
              <span>{t.pathHome.dateSheetField(getLocalizedDatePlaceholder(l1))}</span>
              <input
                id="dateSheetInput"
                type="date"
                className="path-date-input t-body"
                value={dateSheetValue}
                onChange={(e) => setDateSheetValue(e.target.value)}
              />
            </label>
            <div className="firstrun-actions firstrun-actions-split">
              <button
                type="button"
                className="btn-text firstrun-secondary-btn t-callout"
                onClick={handleClearExamDate}
              >
                {t.common.clear}
              </button>
              <button
                type="button"
                className="btn-outline firstrun-secondary-btn t-callout"
                onClick={handleSaveExamDate}
              >
                {t.common.save}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
