'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, Check } from 'lucide-react';
import './topicSheet.css';
import { scenariosByModule, type ScenarioTopic } from '../../content/scenarios';
import type { PathL1 } from '../../lib/path/storage';
import { getMessages } from '../../lib/i18n';

export interface TopicSheetProps {
  open: boolean;
  onClose: () => void;
  selectedTopic?: string;
  onSelectTopic: (topicId: string) => void;
  targetLevel?: 'A2' | 'B1' | 'B2';
  l1?: PathL1;
  isExamMode?: boolean;
  onChangeMode?: (examMode: boolean) => void;
  onApplyCustomText?: (text: string) => void;
  onFinishSession?: () => void;
}


export interface ExamTopicItem {
  id: ScenarioTopic;
  titleRu: string;
  titleUk: string;
  titleEn: string;
}

export const EXAM_TOPICS: readonly ExamTopicItem[] = [
  { id: 'arbeid', titleRu: 'Работа', titleUk: 'Робота', titleEn: 'Work' },
  { id: 'bolig', titleRu: 'Жильё', titleUk: 'Житло', titleEn: 'Housing' },
  { id: 'helse', titleRu: 'Врач', titleUk: 'Лікар', titleEn: 'Doctor' },
  { id: 'familie', titleRu: 'Семья', titleUk: 'Сім’я', titleEn: 'Family' },
  { id: 'handel', titleRu: 'Магазин', titleUk: 'Магазин', titleEn: 'Shop' },
  { id: 'transport', titleUk: 'Транспорт', titleRu: 'Транспорт', titleEn: 'Transport' },
  { id: 'fritid', titleRu: 'Свободное время', titleUk: 'Вільний час', titleEn: 'Free time' }
];

export function getLocalizedTopicTitle(topicId: string, l1: PathL1 = 'ru'): string {
  const found = EXAM_TOPICS.find((t) => t.id === topicId);
  const t = getMessages(l1);
  if (!found) return t.topics.arbeid;
  return t.topics[found.id];
}

export function countScenariosForTopic(topicId: string, level: string = 'B1'): number {
  const norskproveScenarios = scenariosByModule.norskprove || [];
  const normalizedLevel = level === 'A2' ? 'A2' : 'B1';
  const matches = norskproveScenarios.filter(
    (s) => s.topic === topicId && s.level === normalizedLevel
  );
  return matches.length;
}

export function formatScenarioCount(count: number, l1: PathL1 = 'ru'): string {
  return getMessages(l1).topicSheet.scenarioCount(count);
}

const SWIPE_CLOSE_THRESHOLD_PX = 80;

export function TopicSheet({
  open,
  onClose,
  selectedTopic = 'arbeid',
  onSelectTopic,
  targetLevel = 'B1',
  l1 = 'ru',
  isExamMode = false,
  onChangeMode,
  onApplyCustomText,
  onFinishSession
}: TopicSheetProps) {
  const t = getMessages(l1);
  const [customText, setCustomText] = useState('');
  const [isCustomExpanded, setIsCustomExpanded] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const previouslyFocusedElementRef = useRef<HTMLElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  // Store previously focused element and restore it on close
  useEffect(() => {
    if (open) {
      setDragOffsetY(0);
      previouslyFocusedElementRef.current = document.activeElement as HTMLElement | null;
      // Focus close button on mount
      setTimeout(() => {
        closeBtnRef.current?.focus();
      }, 0);
    } else if (previouslyFocusedElementRef.current) {
      previouslyFocusedElementRef.current.focus();
      previouslyFocusedElementRef.current = null;
    }
  }, [open]);

  // Focus trap & Escape key handler
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab' && sheetRef.current) {
        const focusableElements = sheetRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        const focusable = Array.from(focusableElements).filter(
          (el) => !el.hasAttribute('disabled') && el.offsetParent !== null
        );

        if (focusable.length === 0) return;

        const firstElement = focusable[0];
        const lastElement = focusable[focusable.length - 1];

        if (event.shiftKey) {
          if (document.activeElement === firstElement) {
            event.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            event.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  const handleSelectTopicItem = useCallback(
    (topicId: ScenarioTopic) => {
      onSelectTopic(topicId);
      onClose();
    },
    [onSelectTopic, onClose]
  );

  const handleCustomSubmit = useCallback(() => {
    const trimmed = customText.trim();
    if (!trimmed) return;
    if (onApplyCustomText) {
      onApplyCustomText(trimmed);
    }
    setCustomText('');
    onClose();
  }, [customText, onApplyCustomText, onClose]);

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const body = sheetRef.current?.querySelector('.topic-sheet-body');
    if (body && body.scrollTop > 0) {
      touchStartYRef.current = null;
      return;
    }
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? touchStartYRef.current;
    const delta = currentY - touchStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(delta);
    } else {
      setDragOffsetY(0);
    }
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (touchStartYRef.current === null) return;
      const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
      const delta = endY - touchStartYRef.current;
      touchStartYRef.current = null;
      if (delta >= SWIPE_CLOSE_THRESHOLD_PX) {
        setDragOffsetY(0);
        onClose();
      } else {
        setDragOffsetY(0);
      }
    },
    [onClose]
  );

  if (!open) return null;

  return (
    <div
      className="topic-sheet-backdrop topic-sheet-scrim"
      data-testid="topicSheetBackdrop"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={sheetRef}
        className="topic-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="topicSheetTitle"
        style={dragOffsetY > 0 ? { transform: `translateY(${dragOffsetY}px)` } : undefined}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="topic-sheet-header">
          <h2 id="topicSheetTitle" className="topic-sheet-title t-title">
            {t.topicSheet.title}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn-text topic-sheet-close-btn t-callout"
            onClick={onClose}
            aria-label={t.common.close}
          >
            <X size={20} strokeWidth={1.75} color="currentColor" aria-hidden="true" />
            <span>{t.common.close}</span>
          </button>
        </div>

        <div className="topic-sheet-body">
          {/* List of 7 exam topics as large rows (>= 56px) */}
          <div
            className="topic-sheet-list"
            role="list"
            aria-label={t.topicSheet.topicsListLabel}
          >
            {EXAM_TOPICS.map((topic) => {
              const isSelected = selectedTopic === topic.id;
              const count = countScenariosForTopic(topic.id, targetLevel);
              const countLabel = formatScenarioCount(count, l1);
              const title = getLocalizedTopicTitle(topic.id, l1);

              return (
                <div key={topic.id} role="listitem">
                  <button
                    type="button"
                    aria-label={title}
                    className={`topic-row ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => handleSelectTopicItem(topic.id)}
                    data-topic={topic.id}
                  >
                    <div className="topic-row-info">
                      <span className="topic-row-title t-callout">{title}</span>
                      <span className="topic-row-count t-caption" aria-hidden="true">
                        {countLabel}
                      </span>
                    </div>
                    {isSelected ? (
                      <span className="topic-row-check" aria-hidden="true">
                        <Check size={20} strokeWidth={2} color="currentColor" />
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            })}
          </div>

          {/* «Своя тема» collapsible / textarea block up to 4 000 chars */}
          <div className="topic-custom-section">
            <button
              type="button"
              className="btn-text topic-custom-toggle-btn t-callout"
              onClick={() => setIsCustomExpanded((prev) => !prev)}
              aria-expanded={isCustomExpanded}
              aria-controls="topicCustomContent"
            >
              {t.topicSheet.customTopic}
            </button>

            {isCustomExpanded ? (
              <div id="topicCustomContent" className="topic-custom-content">
                <label htmlFor="topicCustomText" className="sr-only">
                  {t.topicSheet.customLabel}
                </label>
                <textarea
                  id="topicCustomText"
                  className="topic-custom-textarea t-body"
                  rows={4}
                  maxLength={4000}
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  placeholder={t.topicSheet.customPlaceholder}
                />
                <div className="topic-custom-meta">
                  <p className="topic-custom-note t-caption">
                    {t.topicSheet.customPrivacyNote}
                  </p>
                  <span className="topic-custom-counter t-caption">
                    {customText.length} / 4000
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-outline topic-custom-apply-btn t-callout"
                  disabled={!customText.trim()}
                  onClick={handleCustomSubmit}
                >
                  {t.topicSheet.customApply}
                </button>
              </div>
            ) : null}
          </div>

          {/* Two-option control «Учёба | Экзамен» (default «Учёба») */}
          <div className="topic-mode-control-wrap">
            <span className="topic-mode-label t-caption">{t.topicSheet.practiceMode}</span>
            <div
              className="topic-mode-control segmented-control"
              role="radiogroup"
              aria-label={t.topicSheet.practiceMode}
            >
              <button
                type="button"
                role="radio"
                aria-checked={!isExamMode}
                className={`topic-mode-btn t-callout ${!isExamMode ? 'is-active' : ''}`}
                onClick={() => onChangeMode && onChangeMode(false)}
              >
                {t.practice.modeStudy}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={isExamMode}
                className={`topic-mode-btn t-callout ${isExamMode ? 'is-active' : ''}`}
                onClick={() => onChangeMode && onChangeMode(true)}
              >
                {t.practice.modeExam}
              </button>
            </div>
          </div>

          {/* Optional finish practice button when called from practice screen */}
          {onFinishSession ? (
            <div className="topic-finish-section">
              <button
                type="button"
                className="btn-outline topic-finish-btn t-callout"
                onClick={() => {
                  onClose();
                  onFinishSession();
                }}
              >
                {isExamMode ? t.topicSheet.finishPart : t.topicSheet.finishPractice}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

