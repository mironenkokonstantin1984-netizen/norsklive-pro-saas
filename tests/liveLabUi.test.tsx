// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import LiveLabClient from '../src/app/lab/live/LiveLabClient';

describe('LiveLabClient UI (/lab/live)', () => {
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

  it('liveLab.module.css uses var(--token) only without hardcoded hex/rgb or px font-size', () => {
    const cssPath = path.resolve(process.cwd(), 'src/app/lab/live/liveLab.module.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');

    expect(stripped.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull();
    expect(stripped.match(/\brgba?\([^)]+\)/gi)).toBeNull();
    expect(stripped.match(/font-size:\s*\d+px/gi)).toBeNull();
  });
});
