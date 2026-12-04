import type { BriefingTrack } from './explainer';

export const BRIEFING_RATES = [1, 1.25, 1.5] as const;
const WORDS_PER_MINUTE = 160;
export const VOICE_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.universalaccess?SpokenContent';

export interface SpeechOptions {
  rate: number;
  language?: string;
}

export interface SpeechEngine {
  speak(text: string, options: SpeechOptions, onDone: () => void): void;
  stop(): void;
}

export interface PlayerState {
  track: number;
  sentence: number;
  playing: boolean;
  rate: number;
}

export interface BriefingPlayer {
  state(): PlayerState;
  subscribe(listener: (state: PlayerState) => void): () => void;
  play(): void;
  pause(): void;
  jump(track: number): void;
  next(): void;
  previous(): void;
  setRate(rate: number): void;
}

const SENTENCE = /[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g;

export function sentences(text: string): string[] {
  return (text.match(SENTENCE) ?? [])
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export function minutesToListen(tracks: BriefingTrack[], rate: number): number {
  const words = tracks
    .map((track) => track.text)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE / rate));
}

export function nextRate(rate: number): number {
  const index = BRIEFING_RATES.findIndex((entry) => entry === rate);
  return BRIEFING_RATES[(index + 1) % BRIEFING_RATES.length];
}

const STOPPED: PlayerState = { track: 0, sentence: 0, playing: false, rate: 1 };

export function createBriefingPlayer(
  tracks: BriefingTrack[],
  engine: SpeechEngine,
  language?: string,
): BriefingPlayer {
  const script = tracks.map((track) => sentences(track.text));
  const listeners = new Set<(state: PlayerState) => void>();
  let current = STOPPED;
  let utterance = 0;

  function set(patch: Partial<PlayerState>) {
    current = { ...current, ...patch };
    for (const listener of listeners) listener(current);
  }

  function silence() {
    utterance += 1;
    engine.stop();
  }

  function following(): Partial<PlayerState> | null {
    const { track, sentence } = current;
    if (sentence + 1 < script[track].length) return { sentence: sentence + 1 };
    const nextTrack = script.findIndex(
      (lines, index) => index > track && lines.length,
    );
    return nextTrack < 0 ? null : { track: nextTrack, sentence: 0 };
  }

  function advance() {
    const step = following();
    if (!step) return set({ track: 0, sentence: 0, playing: false });
    set(step);
    speak();
  }

  function speak() {
    const text = script[current.track][current.sentence];
    if (text === undefined) return advance();
    const spoken = ++utterance;
    engine.speak(text, { rate: current.rate, language }, () => {
      if (spoken === utterance) advance();
    });
  }

  function play() {
    if (current.playing) return;
    set({ playing: true });
    speak();
  }

  function pause() {
    if (!current.playing) return;
    silence();
    set({ playing: false });
  }

  function jump(track: number) {
    if (track < 0 || track >= tracks.length || track === current.track) return;
    set({ track, sentence: 0 });
    if (!current.playing) return;
    silence();
    speak();
  }

  return {
    state: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    play,
    pause,
    jump,
    next: () => jump(current.track + 1),
    previous: () => jump(current.track - 1),
    setRate: (rate) => set({ rate }),
  };
}
