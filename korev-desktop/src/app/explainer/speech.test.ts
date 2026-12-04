import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BriefingTrack } from '../../shared/explainer';
import {
  bestVoice,
  briefingPlayerFor,
  isNaturalVoice,
  nowPlaying,
  stopBriefing,
} from './speech';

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

  it('counts only premium and enhanced voices as natural', () => {
    const [compact, enhanced, premium] = voices(
      ['pt-BR', 'Luciana'],
      ['pt-BR', 'Luciana (Enhanced)'],
      ['pt-BR', 'Fernanda (Premium)'],
    );

    expect(isNaturalVoice(compact)).toBe(false);
    expect(isNaturalVoice(enhanced)).toBe(true);
    expect(isNaturalVoice(premium)).toBe(true);
    expect(isNaturalVoice(null)).toBe(false);
  });
});

describe('briefingPlayerFor', () => {
  const tracks: BriefingTrack[] = [
    { title: 'What changed', text: 'One. Two.' },
    { title: 'How it works', text: 'Three.' },
  ];

  beforeEach(() => {
    stopBriefing();
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        constructor(readonly text: string) {}
      },
    );
    vi.stubGlobal('speechSynthesis', {
      speak: vi.fn(),
      cancel: vi.fn(),
      getVoices: () => [],
    });
  });

  it('keeps the position when the same briefing opens again', () => {
    const first = briefingPlayerFor('session-1', 'Add install steps', tracks);
    first.play();
    first.next();
    first.pause();

    const reopened = briefingPlayerFor(
      'session-1',
      'Add install steps',
      structuredClone(tracks),
    );

    expect(reopened).toBe(first);
    expect(reopened.state().track).toBe(1);
  });

  it('stops the playing briefing when another one starts', () => {
    const first = briefingPlayerFor('session-1', 'Add install steps', tracks);
    first.play();

    const second = briefingPlayerFor('session-2', 'Fix the CLI', tracks);
    second.play();

    expect(first.state().playing).toBe(false);
    expect(nowPlaying()?.sessionId).toBe('session-2');
  });
});
