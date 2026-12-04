import { useEffect, useState } from 'react';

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
