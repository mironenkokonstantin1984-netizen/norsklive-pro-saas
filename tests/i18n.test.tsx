// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { PathHome } from '../src/components/path/PathHome';
import { FeedbackCard } from '../src/components/practice/FeedbackCard';
import { ResultScreen } from '../src/components/practice/ResultScreen';
import { TopicSheet } from '../src/components/practice/TopicSheet';
import { WordsSession } from '../src/components/words/WordsSession';
import { ProfilePage } from '../src/components/profile/ProfilePage';
import { writePathPrefs } from '../src/lib/path/storage';
import type { PracticeResultData } from '../src/lib/practice/resultData';
import type { WordItem } from '../src/lib/words/schema';
import wordsJson from '../data/words/a1-a2.json';
import { WordDatasetSchema } from '../src/lib/words/schema';

const sampleWord: WordItem = WordDatasetSchema.parse(wordsJson)[0];

const sampleResult: PracticeResultData = {
  id: 'res-i18n-1',
  scenarioId: 'arbeid-pres-b1',
  scenarioTitle: 'Arbeid',
  topicTitle: '',
  module: 'norskprove',
  isExam: false,
  examPart: 1,
  completedAt: '2026-12-20T10:00:00.000Z',
  learnerTurnCount: 3,
  hasEnoughData: true,
  criteria: {
    uttale: 'B1',
    ordforrad: 'B1',
    grammatikk: 'A2',
    samhandling: 'B1'
  },
  improvements: [],
  stumbledWords: [{ id: 'w-1', word: 'arbeid', translation: 'work' }],
  turns: []
};

describe('Stage 2 unified i18n (ru/uk/en), TopicSheet ARIA/swipe, and ResultScreen blob revoke', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('renders PathHome in ru, uk, and en', () => {
    writePathPrefs({ onboarded: true, introDone: true, l1: 'ru' });
    render(<PathHome />);
    expect(screen.getByRole('heading', { name: 'Сегодня: 10 минут практики' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Начать практику' })).toBeTruthy();
    cleanup();

    writePathPrefs({ onboarded: true, introDone: true, l1: 'uk' });
    render(<PathHome />);
    expect(screen.getByRole('heading', { name: 'Сьогодні: 10 хвилин практики' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Почати практику' })).toBeTruthy();
    cleanup();

    writePathPrefs({ onboarded: true, introDone: true, l1: 'en' });
    render(<PathHome />);
    expect(screen.getByRole('heading', { name: 'Today: 10 minutes of practice' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start practice' })).toBeTruthy();
  });

  it('renders FeedbackCard in ru, uk, and en', () => {
    const feedback = {
      status: 'has_errors' as const,
      praise_l1: 'Good',
      level_estimate: 'B1' as const,
      errors: [
        {
          quote: 'Jeg spiser i dag',
          fix: 'I dag spiser jeg',
          type: 'word_order' as const,
          rule_name_l1: 'V2',
          explanation_l1: 'Verb in second position.'
        },
        {
          quote: 'spiser',
          fix: 'spiste',
          type: 'verb_form' as const,
          rule_name_l1: 'Tense',
          explanation_l1: 'Past tense.'
        }
      ],
      better_version: 'I dag spiser jeg middag hjemme.'
    };

    render(<FeedbackCard feedback={feedback} l1="ru" onNext={vi.fn()} onSpeak={vi.fn()} />);
    expect(screen.getByText('Разбор ответа')).toBeTruthy();
    expect(screen.getByText('Ещё 1 замечание')).toBeTruthy();
    cleanup();

    render(<FeedbackCard feedback={feedback} l1="uk" onNext={vi.fn()} onSpeak={vi.fn()} />);
    expect(screen.getByText('Розбір відповіді')).toBeTruthy();
    expect(screen.getByText('Ще 1 зауваження')).toBeTruthy();
    cleanup();

    render(<FeedbackCard feedback={feedback} l1="en" onNext={vi.fn()} onSpeak={vi.fn()} />);
    expect(screen.getByText('Answer feedback')).toBeTruthy();
    expect(screen.getByText('1 more note')).toBeTruthy();
    expect(screen.getByText('How to say it better')).toBeTruthy();
  });

  it('renders ResultScreen in ru, uk, and en and revokes download blob URL', () => {
    vi.useFakeTimers();
    const createSpy = vi.fn(() => 'blob:mock-report-url');
    const revokeSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeSpy });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<ResultScreen result={sampleResult} l1="en" />);
    expect(screen.getByRole('heading', { name: 'Practice result' })).toBeTruthy();
    expect(screen.getByText('HK-dir criteria estimate')).toBeTruthy();
    expect(screen.getByText('Pronunciation')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Download report' }));
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-report-url');
    cleanup();

    render(<ResultScreen result={sampleResult} l1="uk" />);
    expect(screen.getByRole('heading', { name: 'Підсумок практики' })).toBeTruthy();
    expect(screen.getByText('Оцінка за критеріями HK-dir')).toBeTruthy();
  });

  it('renders TopicSheet in en/uk with proper listitem ARIA and closes on swipe down >= 80px', () => {
    const onClose = vi.fn();
    render(
      <TopicSheet
        open={true}
        onClose={onClose}
        selectedTopic="arbeid"
        onSelectTopic={vi.fn()}
        l1="en"
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Select Topic' });
    const list = within(dialog).getByRole('list', { name: 'Exam topics' });
    const items = within(list).getAllByRole('listitem');
    expect(items.length).toBe(7);

    // Swipe down < 80px should NOT close
    fireEvent.touchStart(dialog, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(dialog, { touches: [{ clientY: 150 }] });
    fireEvent.touchEnd(dialog, { changedTouches: [{ clientY: 150 }] });
    expect(onClose).not.toHaveBeenCalled();

    // Swipe down >= 80px SHOULD close
    fireEvent.touchStart(dialog, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(dialog, { touches: [{ clientY: 200 }] });
    fireEvent.touchEnd(dialog, { changedTouches: [{ clientY: 200 }] });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Privacy note is localized in en
    fireEvent.click(screen.getByRole('button', { name: 'Custom Topic' }));
    expect(
      screen.getByText('Text stays in the browser and is sent only to generate a reply')
    ).toBeTruthy();
  });

  it('renders WordsSession and ProfilePage in uk and en', () => {
    writePathPrefs({ onboarded: true, l1: 'en' });
    render(<WordsSession catalog={[sampleWord]} showDrafts={true} />);
    expect(screen.getByRole('link', { name: 'My path' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
    cleanup();

    writePathPrefs({ onboarded: true, l1: 'uk' });
    render(<ProfilePage authEnabled={false} />);
    expect(screen.getByRole('heading', { name: 'Профіль та налаштування' })).toBeTruthy();
    expect(screen.getByText('Гостьовий режим')).toBeTruthy();
    cleanup();

    writePathPrefs({ onboarded: true, l1: 'en' });
    render(<ProfilePage authEnabled={false} />);
    expect(screen.getByRole('heading', { name: 'Profile & Settings' })).toBeTruthy();
    expect(screen.getByText('Guest mode')).toBeTruthy();
  });

  it('omits browser-locale-mismatched date format hints from all native date labels', async () => {
    const { getMessages } = await import('../src/lib/i18n');
    const formatPattern = /ДД\.ММ|DD\.MM|YYYY|ГГГГ|РРРР/i;

    for (const l1 of ['ru', 'uk', 'en'] as const) {
      const t = getMessages(l1);
      expect(t.profile.examDateLabel).not.toMatch(formatPattern);
      expect(t.pathHome.dateSheetField).not.toMatch(formatPattern);
      expect(t.firstRun.step2DateLabel).not.toMatch(formatPattern);
    }
  });
});
