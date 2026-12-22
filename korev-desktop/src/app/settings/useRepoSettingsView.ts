import { useCallback, useEffect, useState } from 'react';
import type { Repo } from '../../shared/model';
import type { RepoSettingsView } from '../../shared/repo-settings';
import { api } from '../bridge';

export function useRepoSettingsView(repo: Repo) {
  const [view, setView] = useState<RepoSettingsView | null>(null);
  const reload = useCallback(
    () => void api.repoConfig(repo.id).then(setView),
    [repo.id],
  );
  const savedJson = JSON.stringify(repo);
  useEffect(reload, [reload, savedJson]);
  return [view, reload] as const;
}
