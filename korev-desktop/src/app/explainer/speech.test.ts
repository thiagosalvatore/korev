import { describe, expect, it } from 'vitest';
import { bestVoice } from './speech';

function voices(...entries: [lang: string, name: string][]) {
  return entries.map(([lang, name]) => ({
    lang,
    name,
  })) as SpeechSynthesisVoice[];
}

describe('bestVoice', () => {
  it('skips the novelty and robotic voices macOS lists first', () => {
    const installed = voices(
      ['en-US', 'Albert'],
      ['en-US', 'Bad News'],
      ['en-US', 'Eddy (English (United States))'],
      ['en-US', 'Samantha'],
      ['pt-BR', 'Luciana'],
    );

    expect(bestVoice(installed, 'en-US')?.name).toBe('Samantha');
    expect(bestVoice(installed, 'en-BR')?.name).toBe('Samantha');
  });

  it('prefers a premium voice, then an enhanced one', () => {
    const installed = voices(
      ['en-US', 'Samantha'],
      ['en-US', 'Ava (Enhanced)'],
      ['en-US', 'Zoe (Premium)'],
    );

    expect(bestVoice(installed, 'en-US')?.name).toBe('Zoe (Premium)');
  });
});
