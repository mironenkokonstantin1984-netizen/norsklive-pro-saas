'use client';

import React, { useState, useEffect, useCallback } from 'react';
import './profile.css';
import {
  DEFAULT_PATH_PREFS,
  readPathPrefs,
  writePathPrefs,
  type PathL1,
  type PathPrefs,
  type TargetCefrLevel
} from '../../lib/path/storage';
import {
  DEFAULT_PRACTICE_PREFS,
  loadPracticePrefs,
  savePracticePrefs,
  applyPracticePrefsToDocument,
  type PracticePrefs
} from '../../lib/prefs';
import { applyDocumentLang } from '../../lib/documentLang';
import { getMessages } from '../../lib/i18n';
import { getLocalizedDatePlaceholder } from '../path/FirstRun';
import { chooseVoice, speakNorwegian } from '../../lib/speech';
import { useNorwegianVoices } from '../../lib/useNorwegianVoices';

export interface ProfilePageProps {
  authEnabled?: boolean;
  userEmail?: string | null;
}

export function ProfilePage({
  authEnabled = false,
  userEmail = null
}: ProfilePageProps) {
  const [pathPrefs, setPathPrefs] = useState<PathPrefs>(() => ({ ...DEFAULT_PATH_PREFS }));
  const [practicePrefs, setPracticePrefs] = useState<PracticePrefs>(() => ({
    ...DEFAULT_PRACTICE_PREFS
  }));
  const voice = useNorwegianVoices();

  useEffect(() => {
    const loadedPath = readPathPrefs();
    setPathPrefs(loadedPath);
    applyDocumentLang(loadedPath.l1);
    const loadedPractice = loadPracticePrefs();
    setPracticePrefs(loadedPractice);
    applyPracticePrefsToDocument(loadedPractice);

    if (!authEnabled || !userEmail || typeof globalThis.fetch !== 'function') {
      return;
    }

    let cancelled = false;
    globalThis
      .fetch('/api/profile')
      .then(async (res) => {
        if (!res || res.status !== 200 || cancelled) return;
        const remote = (await res.json()) as {
          l1?: unknown;
          targetLevel?: unknown;
          examDate?: unknown;
        };
        const patch: Partial<PathPrefs> = {};
        if (remote.l1 === 'ru' || remote.l1 === 'uk' || remote.l1 === 'en') {
          patch.l1 = remote.l1 as PathL1;
        }
        if (
          remote.targetLevel === 'A2' ||
          remote.targetLevel === 'B1' ||
          remote.targetLevel === 'B2'
        ) {
          patch.targetLevel = remote.targetLevel as TargetCefrLevel;
        }
        if (typeof remote.examDate === 'string') {
          patch.examDate = remote.examDate;
        } else if (remote.examDate === null) {
          patch.examDate = undefined;
        }
        if (Object.keys(patch).length === 0 || cancelled) return;

        setPathPrefs((prev) => {
          const next = { ...prev, ...patch };
          writePathPrefs(next);
          if (patch.l1) {
            applyDocumentLang(patch.l1);
          }
          return next;
        });
      })
      .catch(() => {
        // Best-effort profile sync; keep local preferences on network failure.
      });

    return () => {
      cancelled = true;
    };
  }, [authEnabled, userEmail]);

  const handleUpdatePath = useCallback(
    (patch: Partial<PathPrefs>) => {
      setPathPrefs((prev) => {
        const next = { ...prev, ...patch };
        writePathPrefs(next);
        if (patch.l1) {
          applyDocumentLang(patch.l1);
        }
        return next;
      });

      if (!authEnabled || !userEmail || typeof globalThis.fetch !== 'function') {
        return;
      }

      const apiPatch: {
        l1?: PathL1;
        targetLevel?: TargetCefrLevel;
        examDate?: string | null;
      } = {};
      if ('l1' in patch && patch.l1) apiPatch.l1 = patch.l1;
      if ('targetLevel' in patch && patch.targetLevel) apiPatch.targetLevel = patch.targetLevel;
      if ('examDate' in patch) apiPatch.examDate = patch.examDate ? patch.examDate : null;

      if (Object.keys(apiPatch).length > 0) {
        void globalThis
          .fetch('/api/profile', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(apiPatch)
          })
          .catch(() => {
            // Best-effort profile persistence.
          });
      }
    },
    [authEnabled, userEmail]
  );

  const handleUpdatePractice = useCallback(
    (patch: Partial<PracticePrefs>) => {
      setPracticePrefs((prev) => {
        const next = { ...prev, ...patch };
        savePracticePrefs(next);
        applyPracticePrefsToDocument(next);
        return next;
      });
    },
    []
  );

  const l1: PathL1 = pathPrefs.l1 || 'ru';
  const t = getMessages(l1);

  return (
    <div className="profile-page" data-testid="profilePage">
      <div className="profile-column">
        {/* HEADER */}
        <header className="profile-header">
          <a href="/" className="profile-back-btn" aria-label={t.common.back}>
            ‹
          </a>
          <h1 className="profile-header-title t-title">{t.profile.title}</h1>
        </header>

        <main className="profile-content">
          {/* GROUP 1: Язык и уровень */}
          <section className="profile-group" aria-labelledby="langLevelGroupHeading">
            <h2 id="langLevelGroupHeading" className="profile-group-heading t-callout">
              {t.profile.langLevelGroup}
            </h2>

            {/* Language of explanations */}
            <div className="profile-setting-row">
              <span className="profile-setting-label t-body">{t.profile.explanationLang}</span>
              <div
                className="profile-segmented-control"
                role="radiogroup"
                aria-label={t.profile.explanationLang}
              >
                <button
                  type="button"
                  role="radio"
                  data-l1="ru"
                  aria-checked={l1 === 'ru'}
                  className={`profile-seg-btn t-callout ${l1 === 'ru' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePath({ l1: 'ru' })}
                >
                  Русский
                </button>
                <button
                  type="button"
                  role="radio"
                  data-l1="uk"
                  aria-checked={l1 === 'uk'}
                  className={`profile-seg-btn t-callout ${l1 === 'uk' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePath({ l1: 'uk' })}
                >
                  Українська
                </button>
                <button
                  type="button"
                  role="radio"
                  data-l1="en"
                  aria-checked={l1 === 'en'}
                  className={`profile-seg-btn t-callout ${l1 === 'en' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePath({ l1: 'en' })}
                >
                  English
                </button>
              </div>
            </div>

            {/* Target level */}
            <div className="profile-setting-row">
              <span className="profile-setting-label t-body">{t.profile.targetLevel}</span>
              <div
                className="profile-segmented-control"
                role="radiogroup"
                aria-label={t.profile.targetLevel}
              >
                <button
                  type="button"
                  role="radio"
                  data-level="A2"
                  aria-checked={pathPrefs.targetLevel === 'A2'}
                  className={`profile-seg-btn t-callout ${pathPrefs.targetLevel === 'A2' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePath({ targetLevel: 'A2' })}
                >
                  A2
                </button>
                <button
                  type="button"
                  role="radio"
                  data-level="B1"
                  aria-checked={pathPrefs.targetLevel === 'B1'}
                  className={`profile-seg-btn t-callout ${pathPrefs.targetLevel === 'B1' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePath({ targetLevel: 'B1' })}
                >
                  B1
                </button>
                <button
                  type="button"
                  role="radio"
                  data-level="B2"
                  aria-checked={pathPrefs.targetLevel === 'B2'}
                  className={`profile-seg-btn t-callout ${pathPrefs.targetLevel === 'B2' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePath({ targetLevel: 'B2' })}
                >
                  B2
                </button>
              </div>
            </div>

            {/* Exam date */}
            <div className="profile-setting-row profile-date-row">
              <label htmlFor="examDateInput" className="profile-setting-label t-body">
                {t.profile.examDateLabel(getLocalizedDatePlaceholder(l1))}
              </label>
              <div className="profile-date-input-wrap">
                <input
                  type="date"
                  id="examDateInput"
                  className="profile-date-input t-body"
                  value={pathPrefs.examDate || ''}
                  onChange={(e) => handleUpdatePath({ examDate: e.target.value })}
                />
                {pathPrefs.examDate ? (
                  <button
                    type="button"
                    className="btn-text profile-clear-date-btn t-caption"
                    onClick={() => handleUpdatePath({ examDate: '' })}
                  >
                    {t.common.clear}
                  </button>
                ) : null}
              </div>
            </div>
          </section>

          {/* GROUP 2: Практика */}
          <section className="profile-group" aria-labelledby="practiceGroupHeading">
            <h2 id="practiceGroupHeading" className="profile-group-heading t-callout">
              {t.profile.practiceGroup}
            </h2>

            <div className="profile-setting-row profile-switch-row">
              <span id="autoSendSwitchLabel" className="profile-setting-label t-body">
                {t.profile.autoSendLabel}
              </span>
              <button
                type="button"
                role="switch"
                id="autoSendSwitch"
                aria-labelledby="autoSendSwitchLabel"
                aria-checked={practicePrefs.autoSend}
                className={`profile-switch ${practicePrefs.autoSend ? 'is-on' : ''}`}
                onClick={() => handleUpdatePractice({ autoSend: !practicePrefs.autoSend })}
              >
                <span className="profile-switch-track" aria-hidden="true">
                  <span className="profile-switch-thumb" />
                </span>
                <span className="t-caption">
                  {practicePrefs.autoSend ? t.common.on : t.common.off}
                </span>
              </button>
            </div>
          </section>

          {/* GROUP 3: Голос */}
          <section className="profile-group" aria-labelledby="voiceGroupHeading">
            <h2 id="voiceGroupHeading" className="profile-group-heading t-callout">
              {t.profile.voiceGroup}
            </h2>

            {/* Voice row */}
            <div className="profile-setting-row" id="voiceRow">
              <span className="profile-setting-label t-body" id="voiceLabel">
                {t.profile.examinerVoice}
              </span>

              {voice.status === 'none' ? (
                <p className="t-caption">{t.profile.noVoiceFound}</p>
              ) : voice.status === 'loading' ? (
                <p className="t-caption">{t.profile.searchingVoices}</p>
              ) : (
                <div className="profile-voice-controls">
                  <p className="t-caption" id="voiceCurrent">
                    {voice.selectedName}
                  </p>
                  {voice.voices.length > 1 ? (
                    <div
                      className="profile-voice-options"
                      role="radiogroup"
                      aria-labelledby="voiceLabel"
                    >
                      {voice.voices.map((v) => (
                        <button
                          key={v.name}
                          type="button"
                          role="radio"
                          aria-checked={v.name === voice.selectedName}
                          className={`profile-seg-btn t-callout ${v.name === voice.selectedName ? 'is-active' : ''}`}
                          onClick={() => chooseVoice(v.name)}
                        >
                          {v.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    id="voiceTestBtn"
                    className="btn-outline profile-voice-test-btn t-callout"
                    onClick={() =>
                      void speakNorwegian('Hei, jeg heter Nora. Hvordan har du det i dag?', {
                        rate: practicePrefs.tempo
                      })
                    }
                  >
                    {t.profile.testVoice}
                  </button>
                </div>
              )}
            </div>

            {/* Tempo 0.8 / 1.0 */}
            <div className="profile-setting-row">
              <span className="profile-setting-label t-body">{t.profile.speechTempo}</span>
              <div
                className="profile-segmented-control"
                role="radiogroup"
                aria-label={t.profile.speechTempo}
              >
                <button
                  type="button"
                  role="radio"
                  data-tempo="0.8"
                  aria-checked={practicePrefs.tempo === 0.8}
                  className={`profile-seg-btn t-callout ${practicePrefs.tempo === 0.8 ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePractice({ tempo: 0.8 })}
                >
                  0.8
                </button>
                <button
                  type="button"
                  role="radio"
                  data-tempo="1.0"
                  aria-checked={practicePrefs.tempo === 1.0}
                  className={`profile-seg-btn t-callout ${practicePrefs.tempo === 1.0 ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePractice({ tempo: 1.0 })}
                >
                  1.0
                </button>
              </div>
            </div>

            {/* Examiner subtitles */}
            <div className="profile-setting-row profile-switch-row">
              <span id="subtitlesSwitchLabel" className="profile-setting-label t-body">
                {t.profile.subtitlesLabel}
              </span>
              <button
                type="button"
                role="switch"
                id="subtitlesSwitch"
                aria-labelledby="subtitlesSwitchLabel"
                aria-checked={practicePrefs.subtitles}
                className={`profile-switch ${practicePrefs.subtitles ? 'is-on' : ''}`}
                onClick={() => handleUpdatePractice({ subtitles: !practicePrefs.subtitles })}
              >
                <span className="profile-switch-track" aria-hidden="true">
                  <span className="profile-switch-thumb" />
                </span>
                <span className="t-caption">
                  {practicePrefs.subtitles ? t.common.on : t.common.off}
                </span>
              </button>
            </div>
          </section>

          {/* GROUP 4: Вид */}
          <section className="profile-group" aria-labelledby="viewGroupHeading">
            <h2 id="viewGroupHeading" className="profile-group-heading t-callout">
              {t.profile.appearanceGroup}
            </h2>

            {/* Text size (3 steps) */}
            <div className="profile-setting-row">
              <span className="profile-setting-label t-body">{t.profile.textSize}</span>
              <div
                className="profile-segmented-control"
                role="radiogroup"
                aria-label={t.profile.textSize}
              >
                <button
                  type="button"
                  role="radio"
                  data-size="sm"
                  aria-checked={practicePrefs.textSize === 'sm'}
                  className={`profile-seg-btn t-callout ${practicePrefs.textSize === 'sm' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePractice({ textSize: 'sm' })}
                >
                  {t.profile.sizeSm}
                </button>
                <button
                  type="button"
                  role="radio"
                  data-size="md"
                  aria-checked={practicePrefs.textSize === 'md'}
                  className={`profile-seg-btn t-callout ${practicePrefs.textSize === 'md' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePractice({ textSize: 'md' })}
                >
                  {t.profile.sizeMd}
                </button>
                <button
                  type="button"
                  role="radio"
                  data-size="lg"
                  aria-checked={practicePrefs.textSize === 'lg'}
                  className={`profile-seg-btn t-callout ${practicePrefs.textSize === 'lg' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePractice({ textSize: 'lg' })}
                >
                  {t.profile.sizeLg}
                </button>
              </div>
            </div>

            {/* Increased contrast */}
            <div className="profile-setting-row profile-switch-row">
              <span id="contrastSwitchLabel" className="profile-setting-label t-body">
                {t.profile.contrastLabel}
              </span>
              <button
                type="button"
                role="switch"
                id="contrastSwitch"
                aria-labelledby="contrastSwitchLabel"
                aria-checked={practicePrefs.contrast}
                className={`profile-switch ${practicePrefs.contrast ? 'is-on' : ''}`}
                onClick={() => handleUpdatePractice({ contrast: !practicePrefs.contrast })}
              >
                <span className="profile-switch-track" aria-hidden="true">
                  <span className="profile-switch-thumb" />
                </span>
                <span className="t-caption">
                  {practicePrefs.contrast ? t.common.on : t.common.off}
                </span>
              </button>
            </div>

            {/* Theme (light, dark, system) */}
            <div className="profile-setting-row">
              <span className="profile-setting-label t-body">{t.profile.themeLabel}</span>
              <div
                className="profile-segmented-control"
                role="radiogroup"
                aria-label={t.profile.themeLabel}
              >
                <button
                  type="button"
                  role="radio"
                  data-theme="light"
                  aria-checked={practicePrefs.theme === 'light'}
                  className={`profile-seg-btn t-callout ${practicePrefs.theme === 'light' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePractice({ theme: 'light' })}
                >
                  {t.profile.themeLight}
                </button>
                <button
                  type="button"
                  role="radio"
                  data-theme="dark"
                  aria-checked={practicePrefs.theme === 'dark'}
                  className={`profile-seg-btn t-callout ${practicePrefs.theme === 'dark' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePractice({ theme: 'dark' })}
                >
                  {t.profile.themeDark}
                </button>
                <button
                  type="button"
                  role="radio"
                  data-theme="system"
                  aria-checked={!practicePrefs.theme || practicePrefs.theme === 'system'}
                  className={`profile-seg-btn t-callout ${!practicePrefs.theme || practicePrefs.theme === 'system' ? 'is-active' : ''}`}
                  onClick={() => handleUpdatePractice({ theme: 'system' })}
                >
                  {t.profile.themeSystem}
                </button>
              </div>
            </div>
          </section>

          {/* GROUP 5: Аккаунт */}
          <section className="profile-group" aria-labelledby="accountGroupHeading">
            <h2 id="accountGroupHeading" className="profile-group-heading t-callout">
              {t.profile.accountGroup}
            </h2>

            <div className="profile-setting-row profile-account-row">
              <div className="profile-account-info">
                <span className="profile-setting-label t-body">{t.profile.emailLabel}</span>
                <span className="profile-account-value t-caption">
                  {authEnabled && userEmail
                    ? userEmail
                    : authEnabled
                      ? t.profile.notSignedIn
                      : t.profile.guestMode}
                </span>
              </div>

              {authEnabled ? (
                userEmail ? (
                  <form method="post" action="/auth/signout">
                    <button type="submit" className="btn-outline profile-action-btn t-callout">
                      {t.common.signOut}
                    </button>
                  </form>
                ) : (
                  <a href="/login" className="btn-outline profile-action-btn t-callout">
                    {t.common.signIn}
                  </a>
                )
              ) : null}
            </div>

            <div className="profile-setting-row">
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="btn-text profile-delete-btn t-callout"
              >
                {t.profile.deleteSoon}
              </button>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
