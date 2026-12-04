import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  createBriefingPlayer,
  type SpeechEngine,
} from '../../shared/briefingPlayer';
import type { BriefingTrack } from '../../shared/explainer';

const NOVELTY_VOICES = new Set([
  'Albert',
  'Bad News',
  'Bahh',
  'Bells',
  'Boing',
  'Bubbles',
  'Cellos',
  'Fred',
  'Good News',
  'Jester',
  'Junior',
  'Kathy',
  'Organ',
  'Ralph',
  'Superstar',
  'Trinoids',
  'Whisper',
  'Wobble',
  'Zarvox',
]);
const ELOQUENCE_VOICE = /\(.*\(/;

function voiceRank({ name }: SpeechSynthesisVoice): number {
  if (name.includes('(Premium)')) return 0;
  if (name.includes('(Enhanced)')) return 1;
  if (NOVELTY_VOICES.has(name)) return 4;
  if (ELOQUENCE_VOICE.test(name)) return 3;
  return 2;
}

export function bestVoice(
  voices: SpeechSynthesisVoice[],
  language: string,
): SpeechSynthesisVoice | null {
  const exact = voices.filter((voice) => voice.lang === language);
  const base = `${language.split('-')[0]}-`;
  const spoken = exact.length
    ? exact
    : voices.filter((voice) => voice.lang.startsWith(base));
  return spoken.toSorted((a, b) => voiceRank(a) - voiceRank(b))[0] ?? null;
}

function voiceLanguages(): string[] {
  const languages = speechSynthesis.getVoices().map((voice) => voice.lang);
  return [...new Set(languages)].sort();
}

export function useVoiceLanguages(): string[] {
  const [languages, setLanguages] = useState(voiceLanguages);
  useEffect(() => {
    const refresh = () => setLanguages(voiceLanguages());
    speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, []);
  return languages;
}

export function languageName(code: string): string {
  return (
    new Intl.DisplayNames(undefined, { type: 'language' }).of(code) ?? code
  );
}

let speaking: SpeechSynthesisUtterance | null = null;

const browserSpeech: SpeechEngine = {
  speak(text, { rate, language }, onDone) {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    if (language) {
      utterance.lang = language;
      utterance.voice = bestVoice(speechSynthesis.getVoices(), language);
    }
    utterance.onend = onDone;
    utterance.onerror = onDone;
    speaking = utterance;
    speechSynthesis.speak(speaking);
  },
  stop() {
    speaking = null;
    speechSynthesis.cancel();
  },
};

export function useBriefingPlayer(tracks: BriefingTrack[], language?: string) {
  const player = useMemo(
    () => createBriefingPlayer(tracks, browserSpeech, language),
    [tracks, language],
  );
  const state = useSyncExternalStore(player.subscribe, player.state);
  useEffect(() => () => player.pause(), [player]);
  return { player, state };
}
