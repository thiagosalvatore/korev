import type { Mission } from '../../shared/missions';
import type { Repo } from '../../shared/model';
import { RepoAvatar } from '../RepoAvatar';

export function MissionRepos({
  mission,
  repos,
}: {
  mission: Mission;
  repos: Repo[];
}) {
  const shown = repos.filter((repo) => mission.repoIds.includes(repo.id));
  return (
    <span
      className="flex flex-none gap-1"
      title={shown.map((repo) => repo.name).join(', ')}
    >
      {shown.map((repo) => (
        <RepoAvatar key={repo.id} repo={repo} />
      ))}
    </span>
  );
}
