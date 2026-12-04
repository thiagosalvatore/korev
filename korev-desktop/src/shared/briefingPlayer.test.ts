import { describe, expect, it } from 'vitest';
import {
  createBriefingPlayer,
  sentences,
  type SpeechEngine,
} from './briefingPlayer';

function fakeEngine() {
  const spoken: { text: string; rate: number; language?: string }[] = [];
  let finish: (() => void) | null = null;
  const engine: SpeechEngine = {
    speak(text, options, onDone) {
      spoken.push({ text, ...options });
      finish = onDone;
    },
    stop() {
      finish = null;
    },
  };
  return {
    engine,
    spoken,
    finishSentence: () => finish?.(),
    said: () => spoken.map((entry) => entry.text),
  };
}

const TRACKS = [
  { title: 'What this PR does', text: 'Invoices show tax. Customers asked.' },
  { title: 'Edge cases', text: 'Zero prices still get a line.' },
];

describe('sentences', () => {
  it('splits spoken text after each full stop, question and exclamation', () => {
    expect(sentences('It works. Does it scale? Yes!  Mostly')).toEqual([
      'It works.',
      'Does it scale?',
      'Yes!',
      'Mostly',
    ]);
  });
});

describe('createBriefingPlayer', () => {
  it('reads every sentence of every chapter, then stops at the start', () => {
    const fake = fakeEngine();
    const player = createBriefingPlayer(TRACKS, fake.engine, 'pt-BR');

    player.play();
    fake.finishSentence();
    fake.finishSentence();
    fake.finishSentence();

    expect(fake.said()).toEqual([
      'Invoices show tax.',
      'Customers asked.',
      'Zero prices still get a line.',
    ]);
    expect(fake.spoken[0].language).toBe('pt-BR');
    expect(player.state()).toMatchObject({ track: 0, playing: false });
  });

  it('resumes after a pause from the sentence it stopped in', () => {
    const fake = fakeEngine();
    const player = createBriefingPlayer(TRACKS, fake.engine);

    player.play();
    fake.finishSentence();
    player.pause();
    fake.finishSentence();
    player.play();

    expect(fake.said()).toEqual([
      'Invoices show tax.',
      'Customers asked.',
      'Customers asked.',
    ]);
  });

  it('skips between chapters without leaving the briefing', () => {
    const fake = fakeEngine();
    const player = createBriefingPlayer(TRACKS, fake.engine);

    player.play();
    player.next();
    player.next();
    player.previous();
    player.previous();

    expect(fake.said()).toEqual([
      'Invoices show tax.',
      'Zero prices still get a line.',
      'Invoices show tax.',
    ]);
    expect(player.state().track).toBe(0);
  });

  it('reads the next sentence at the new speed', () => {
    const fake = fakeEngine();
    const player = createBriefingPlayer(TRACKS, fake.engine);

    player.play();
    player.setRate(1.5);
    fake.finishSentence();

    expect(fake.spoken.map((entry) => entry.rate)).toEqual([1, 1.5]);
  });
});
