import { useEffect, useRef, useState } from 'react';
import {
  accountModels,
  applyChatUpdate,
  chatClaudeAccount,
  fitModel,
  type AppState,
  type ChatItem,
  type ChatUpdate,
  type ModelChoice,
  type ModelSetting,
} from '../shared/model';
import { api, on } from './bridge';

export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    const stop = on('state', setState);
    void api
      .getState()
      .then((initial) => setState((current) => current ?? initial));
    return stop;
  }, []);
  return state;
}

export function useModelChoice(state: AppState) {
  const { settings } = state;
  const [agent, setAgent] = useState(settings.defaultAgent);
  const [model, setModel] = useState(settings.defaultModels[agent]);
  const [effort, setEffort] = useState(settings.defaultEffort[agent]);
  const [claudeAccount, setClaudeAccount] = useState<string | null>();
  const account = chatClaudeAccount({ agent, claudeAccount }, settings);
  function choose(choice: ModelChoice) {
    if (choice.agent !== agent) setEffort(settings.defaultEffort[choice.agent]);
    setAgent(choice.agent);
    setModel(choice.id);
  }
  function show(loadout: Pick<ModelSetting, 'agent' | 'model' | 'effort'>) {
    setAgent(loadout.agent);
    setModel(loadout.model);
    setEffort(loadout.effort);
  }
  function chooseAccount(picked: string | null | undefined) {
    const fitted = fitModel(
      accountModels(
        state,
        agent,
        chatClaudeAccount({ agent, claudeAccount: picked }, settings),
      ),
      { agent, model, effort },
      settings.defaultModels[agent],
    );
    setClaudeAccount(picked);
    setModel(fitted.model);
    setEffort(fitted.effort);
  }
  return {
    agent,
    model,
    effort,
    claudeAccount,
    account,
    setEffort,
    choose,
    show,
    chooseAccount,
  };
}

export function useTranscript(sessionId: string): ChatItem[] | null {
  const [items, setItems] = useState<ChatItem[] | null>(null);
  useEffect(() => {
    let loaded: ChatItem[] | null = null;
    const pending: ChatUpdate[] = [];
    const stop = on('chat', (update) => {
      if (update.sessionId !== sessionId) return;
      if (!loaded) {
        pending.push(update);
        return;
      }
      loaded = applyChatUpdate(loaded, update);
      setItems(loaded);
    });
    setItems(null);
    void api.transcript(sessionId).then((initial) => {
      loaded = pending.reduce(applyChatUpdate, initial);
      setItems(loaded);
    });
    return stop;
  }, [sessionId]);
  return items;
}

export function useFocusNowAndOnReturn(markSeen: () => void, deps: unknown[]) {
  useEffect(() => {
    markSeen();
    window.addEventListener('focus', markSeen);
    return () => window.removeEventListener('focus', markSeen);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function usePolling(
  callback: () => void,
  intervalMs: number | null,
  deps: unknown[],
) {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  useEffect(() => {
    latest.current();
    if (intervalMs === null) return;
    const timer = setInterval(() => latest.current(), intervalMs);
    return () => clearInterval(timer);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const update = () => setMatches(list.matches);
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

const repoGithubUrls = new Map<string, Promise<string | null>>();

function repoGithubUrl(repoId: string): Promise<string | null> {
  const cached = repoGithubUrls.get(repoId);
  if (cached) return cached;
  const url = api.repoGithubUrl(repoId).catch(() => null);
  repoGithubUrls.set(repoId, url);
  return url;
}

export function useRepoGithubUrl(repoId: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!repoId) return;
    let current = true;
    void repoGithubUrl(repoId).then((found) => {
      if (current) setUrl(found);
    });
    return () => {
      current = false;
    };
  }, [repoId]);
  return url;
}
