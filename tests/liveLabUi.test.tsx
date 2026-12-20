// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import LiveLabClient from '../src/app/lab/live/LiveLabClient';
import { PracticeScreen } from '../src/components/practice/PracticeScreen';

describe('LiveLabClient UI (/lab/live)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('gates Start button behind prototype privacy consent checkbox and toggles subtitles', () => {
    render(
      <LiveLabClient
        scenarios={[{ id: 'arbeid-pres-b1', title: 'Arbeid', level: 'B1' }]}
        liveModel="gemini-live-1"
        maxDurationSec={300}
      />
    );

    expect(screen.getByRole('link', { name: '← Практика' }).getAttribute('href')).toBe('/practice');

    const startBtn = screen.getByRole('button', { name: 'Начать звонок' }) as HTMLButtonElement;
    expect(startBtn.disabled).toBe(true);

    const consentCheckbox = screen.getByRole('checkbox');
    fireEvent.click(consentCheckbox);
    expect(startBtn.disabled).toBe(false);

    const subtitleToggle = screen.getByRole('button', { name: 'Скрыть субтитры' });
    expect(subtitleToggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(subtitleToggle);
    expect(screen.getByRole('button', { name: 'Показать субтитры' }).getAttribute('aria-pressed')).toBe(
      'false'
    );

    // Switching to Exam mode hides subtitles by default
    fireEvent.click(screen.getByRole('button', { name: 'Учёба' }));
    expect(screen.getByRole('button', { name: 'Скрыть субтитры' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Экзамен' }));
    expect(screen.getByRole('button', { name: 'Показать субтитры' })).toBeTruthy();
  });

  it('liveLab.module.css uses var(--token) only without hardcoded hex/rgb or px font-size, and every referenced token exists in tokens.css', () => {
    const cssPath = path.resolve(process.cwd(), 'src/app/lab/live/liveLab.module.css');
    const tokensPath = path.resolve(process.cwd(), 'src/styles/tokens.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    const tokensCss = fs.readFileSync(tokensPath, 'utf-8');
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');

    expect(stripped.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull();
    expect(stripped.match(/\brgba?\([^)]+\)/gi)).toBeNull();
    expect(stripped.match(/font-size:\s*\d+px/gi)).toBeNull();

    const definedTokens = new Set(
      [...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1])
    );
    const referencedTokens = [...stripped.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1]);
    expect(referencedTokens.length).toBeGreaterThan(0);

    const missing = [...new Set(referencedTokens.filter((tok) => !definedTokens.has(tok)))];
    expect(missing, `Undefined CSS tokens in liveLab.module.css: ${missing.join(', ')}`).toEqual(
      []
    );
  });

  it('PracticeScreen shows /lab/live link only when liveLabEnabled is true', () => {
    render(<PracticeScreen authEnabled={false} liveLabEnabled={false} />);
    expect(screen.queryByRole('link', { name: 'Живой разговор (Beta)' })).toBeNull();
    cleanup();

    render(<PracticeScreen authEnabled={false} liveLabEnabled={true} />);
    const liveLink = screen.getByRole('link', { name: 'Живой разговор (Beta)' });
    expect(liveLink.getAttribute('href')).toBe('/lab/live');
  });
});
