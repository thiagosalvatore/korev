import { useEffect, useState } from 'react';
import { Button } from '../../design-system';
import type { AppState, Repo, RepoCheck } from '../../shared/model';
import { FILE_LAYERS } from '../../shared/repo-settings';
import { api } from '../bridge';
import { useRepoSettingsView } from '../settings/useRepoSettingsView';
import { reportFailure, toast } from '../ui/toast';
import { setUi, useUi } from '../ui-store';
import { counted, settled } from './checks/check-times';
import { FindChecks } from './checks/FindChecks';
import { HomeSection } from './HomeSection';

function stopAsking(repoId: string) {
  setUi(({ addedRepoIds }) => ({
    addedRepoIds: addedRepoIds.filter((id) => id !== repoId),
  }));
}

function ChecksOffer({ repo }: { repo: Repo }) {
  const [view] = useRepoSettingsView(repo);
  const [finding, setFinding] = useState(false);
  const hasChecks =
    view !== null &&
    (view.checks.length > 0 || FILE_LAYERS.includes(view.sources.checks));
  useEffect(() => {
    if (hasChecks) stopAsking(repo.id);
  }, [hasChecks, repo.id]);
  if (!view || hasChecks) return null;

  async function add(checks: RepoCheck[]) {
    const saved = await settled(
      api.saveRepoSettings(repo.id, { checks }, 'app'),
    );
    if (!reportFailure(saved)) return;
    toast(
      `Added ${counted(checks.length, 'check')} to ${repo.name}`,
      'success',
    );
    stopAsking(repo.id);
  }

  return (
    <HomeSection title={`${repo.name} is added`}>
      <p className="m-0 text-sm text-fg-2">
        Korev can look for its test and lint commands and show you a list. It
        adds only what you pick, and runs nothing now. You can also do this
        later in Settings.
      </p>
      <div className="mt-3 flex gap-1.5">
        <Button size="sm" variant="primary" onClick={() => setFinding(true)}>
          Find checks
        </Button>
        <Button size="sm" variant="ghost" onClick={() => stopAsking(repo.id)}>
          Not now
        </Button>
      </div>
      {finding ? (
        <FindChecks
          repo={repo}
          current={[]}
          onAdd={(checks) => void add(checks)}
          onClose={() => setFinding(false)}
        />
      ) : null}
    </HomeSection>
  );
}

export function AddedRepositories({ state }: { state: AppState }) {
  const addedRepoIds = useUi((ui) => ui.addedRepoIds);
  return state.repos
    .filter(({ id }) => addedRepoIds.includes(id))
    .map((repo) => <ChecksOffer key={repo.id} repo={repo} />);
}
