import { useFocusEffect } from 'expo-router';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  applyChatUpdate,
  type AppState,
  type ChatItem,
  type ChatUpdate,
  type ModelChoice,
  type Settings,
} from '../../korev-desktop/src/shared/model';
import {
  autoTeam,
  loadout,
  type TeamAgent,
  type TeamEntry,
} from '../../korev-desktop/src/shared/teams';
import {
  currentAnswers,
  forgetCaughtUp,
  subscribeAnswers,
  withAnswered,
  withAnsweredItems,
} from './answered';
import type { ConnectionStatus } from './connection';
import { useConnection } from './korev';

export function useConnectionStatus(): ConnectionStatus {
  const connection = useConnection();
  return useSyncExternalStore(connection.onStatus, connection.status);
}

function useAnswers() {
  return useSyncExternalStore(subscribeAnswers, currentAnswers);
}

export function useAppState(): AppState | null {
  const connection = useConnection();
  const answers = useAnswers();
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    let received = 0;
    const accept = (next: AppState) => {
      forgetCaughtUp(next);
      setState(next);
    };
    const stopState = connection.on('state', (next) => {
      received++;
      accept(next);
    });
    const refresh = () => {
      const before = received;
      void connection.api
        .getState()
        .then((fresh) => {
          if (received === before) accept(fresh);
        })
        .catch(() => undefined);
    };
    const stopConnect = connection.onConnect(refresh);
    refresh();
    return () => {
      stopState();
      stopConnect();
    };
  }, [connection]);
  return useMemo(() => state && withAnswered(state, answers), [state, answers]);
}

export function useTranscript(sessionId: string): ChatItem[] | null {
  const connection = useConnection();
  const answer = useAnswers().get(sessionId);
  const [items, setItems] = useState<ChatItem[] | null>(null);
  useEffect(() => {
    let loaded: ChatItem[] | null = null;
    let pending: ChatUpdate[] = [];
    let request = 0;
    const stopChat = connection.on('chat', (update) => {
      if (update.sessionId !== sessionId) return;
      if (!loaded) {
        pending.push(update);
        return;
      }
      loaded = applyChatUpdate(loaded, update);
      setItems(loaded);
    });
    const refresh = () => {
      const mine = ++request;
      loaded = null;
      pending = [];
      void connection.api
        .transcript(sessionId)
        .then((initial) => {
          if (mine !== request) return;
          loaded = pending.reduce(applyChatUpdate, initial);
          setItems(loaded);
        })
        .catch(() => undefined);
    };
    const stopConnect = connection.onConnect(refresh);
    setItems(null);
    refresh();
    return () => {
      stopChat();
      stopConnect();
    };
  }, [connection, sessionId]);
  return useMemo(
    () => items && withAnsweredItems(items, answer),
    [items, answer],
  );
}

export function useMarkRead(id: string, unread: boolean) {
  const { api } = useConnection();
  useFocusEffect(
    useCallback(() => {
      if (unread) void api.markRead(id).catch(() => undefined);
    }, [api, id, unread]),
  );
}

export function useReconnect() {
  const connection = useConnection();
  const [refreshing, setRefreshing] = useState(false);
  useEffect(
    () => connection.onConnect(() => setRefreshing(false)),
    [connection],
  );
  function refresh() {
    setRefreshing(true);
    connection.open();
  }
  return { refreshing, refresh };
}

type Loadout = Pick<TeamAgent, 'agent' | 'model' | 'effort'>;

export function useModelChoice(settings: Settings, lead?: TeamAgent) {
  const [chosen, setChosen] = useState<Loadout | null>(null);
  const base = lead ?? autoTeam(settings).lead;
  const { agent, model, effort } = chosen ?? loadout(base, settings);
  function choose(choice: ModelChoice) {
    setChosen({
      agent: choice.agent,
      model: choice.id,
      effort:
        choice.agent === agent ? effort : settings.defaultEffort[choice.agent],
    });
  }
  return { agent, model, effort, choose, reset: () => setChosen(null) };
}

export function usePendingAction({ holdOnSuccess = false } = {}) {
  const running = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  async function run(key: string, action: () => Promise<boolean | void>) {
    if (running.current) return;
    running.current = true;
    setPending(key);
    const succeeded = await action();
    if (holdOnSuccess && succeeded) return;
    running.current = false;
    setPending(null);
  }
  return { pending, run };
}

const repoGithubUrls = new Map<string, Promise<string | null>>();

export function useRepoGithubUrl(repoId: string | null): string | null {
  const { api } = useConnection();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!repoId) return;
    let current = true;
    let lookup = repoGithubUrls.get(repoId);
    if (!lookup) {
      lookup = api.repoGithubUrl(repoId).catch(() => null);
      repoGithubUrls.set(repoId, lookup);
    }
    void lookup.then((found) => {
      if (current) setUrl(found);
    });
    return () => {
      current = false;
    };
  }, [api, repoId]);
  return url;
}

export function useTeams(): TeamEntry[] {
  const connection = useConnection();
  const [teams, setTeams] = useState<TeamEntry[]>([]);
  useEffect(() => {
    let current = true;
    // An older Mac has no teams, so the picker stays hidden.
    const load = () =>
      void connection.api.teams().then(
        (found) => current && setTeams(found),
        () => undefined,
      );
    load();
    const stop = connection.onConnect(load);
    return () => {
      current = false;
      stop();
    };
  }, [connection]);
  return teams;
}
