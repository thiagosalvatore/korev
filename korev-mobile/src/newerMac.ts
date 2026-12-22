import { useEffect, useState } from 'react';
import type { KorevApi } from '../../korev-desktop/src/shared/api';
import { RefusedByMacError, UnsupportedMethodError } from './connection';
import { useConnection } from './korev';

type Probe = (api: KorevApi) => Promise<unknown>;

const scriptsProbe: Probe = (api) => api.scriptOutput('', 'setup');
export const workspaceEditsProbe: Probe = (api) => api.renameWorkspace('', '');
export const archiveAskProbe: Probe = (api) => api.archiveAskChat('');
export const startFromAskProbe: Probe = (api) => api.startFromAsk('');
export const archiveMissionProbe: Probe = (api) => api.archiveMission([]);
export const mergeMissionProbe: Probe = (api) => api.mergeMission('', []);
export const moveMissionProbe: Probe = (api) => api.moveMission('', null);
export const pauseMissionProbe: Probe = (api) => api.pauseMission('');

const probes = new WeakMap<KorevApi, Map<Probe, Promise<boolean>>>();

export function macAnswers(api: KorevApi, probe: Probe): Promise<boolean> {
  const known = probes.get(api) ?? new Map<Probe, Promise<boolean>>();
  probes.set(api, known);
  const cached = known.get(probe);
  if (cached) return cached;
  const answer = probe(api).then(
    () => true,
    (error: unknown) => {
      if (error instanceof UnsupportedMethodError) return false;
      if (!(error instanceof RefusedByMacError)) known.delete(probe);
      return true;
    },
  );
  known.set(probe, answer);
  return answer;
}

export function useMacAnswers(probe: Probe): boolean {
  const { api } = useConnection();
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    let current = true;
    void macAnswers(api, probe).then(
      (answer) => current && setAnswered(answer),
    );
    return () => {
      current = false;
    };
  }, [api, probe]);
  return answered;
}

export function useNewerMac(): boolean {
  return useMacAnswers(scriptsProbe);
}
