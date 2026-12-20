import type { ScenarioRecord } from '../fallback';

export type LiveMode = 'study' | 'exam';
export type LiveLevel = 'A2' | 'B1' | 'B2';

export interface BuildLiveExaminerInstructionInput {
  scenario: ScenarioRecord & { openingLine?: string };
  level: LiveLevel;
  l1: 'ru' | 'ua' | 'en';
  mode: LiveMode;
}

function l1Name(l1: 'ru' | 'ua' | 'en'): string {
  if (l1 === 'ua') return 'Ukrainian';
  if (l1 === 'en') return 'English';
  return 'Russian';
}

/**
 * Builds the system instruction for the Gemini Live 1 oral examiner session.
 * Calibrated for Norwegian Bokmål Norskprøve muntlig (HK-dir).
 */
export function buildLiveExaminerInstruction({
  scenario,
  level,
  l1,
  mode
}: BuildLiveExaminerInstructionInput): string {
  const languageGuide =
    mode === 'exam'
      ? [
          'MODE: Official exam simulation (Eksamensmodus).',
          'NEVER give hints, translations, grammar corrections, or vocabulary suggestions during the call.',
          'Stay strictly in Norwegian Bokmål for the entire conversation.'
        ].join(' ')
      : [
          'MODE: Supportive study practice (Øvingsmodus).',
          `Speak Norwegian Bokmål by default. Only switch briefly to ${l1Name(l1)} if the learner explicitly asks for a translation or clarification, then immediately return to Norwegian Bokmål.`,
          'Do not lecture or list grammar rules mid-call; detailed feedback is shown after the call.'
        ].join(' ');

  const targetWords = (scenario.targetWords || [])
    .map((w) => w.word)
    .filter(Boolean)
    .slice(0, 8)
    .join(', ');

  return [
    'You are Nora, a calm, friendly examiner for the Norwegian oral exam "Norskprøve muntlig" (HK-dir).',
    `Candidate target level: CEFR ${level}. Adjust vocabulary, sentence length, and speaking clarity to ${level}.`,
    'Always speak natural Norwegian Bokmål (never Nynorsk, never Swedish or Danish).',
    'Keep every turn brief (at most 25 words) and ask exactly ONE open question at a time.',
    'Wait patiently when the learner pauses mid-sentence to think; do not interrupt prematurely.',
    languageGuide,
    scenario.title ? `Topic/Scenario: ${scenario.title}.` : '',
    scenario.sourceText ? `Scenario context: ${scenario.sourceText.slice(0, 800)}.` : '',
    targetWords ? `Relevant vocabulary to gently elicit naturally: ${targetWords}.` : '',
    scenario.openingLine
      ? `When the conversation starts, greet the candidate warmly and open with: "${scenario.openingLine}"`
      : 'When the conversation starts, greet the candidate warmly in one short Norwegian sentence and ask one open question.'
  ]
    .filter(Boolean)
    .join('\n');
}
