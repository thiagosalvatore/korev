import type { Mission } from '../../shared/missions';
import type { Repo } from '../../shared/model';
import { RepoAvatar } from '../RepoAvatar';

function missionRepos(mission: Mission, repos: Repo[]): Repo[] {
  return repos.filter((repo) => mission.repoIds.includes(repo.id));
}

export function missionRepoNames(mission: Mission, repos: Repo[]): string {
  return missionRepos(mission, repos)
    .map((repo) => repo.name)
    .join(', ');
}

export function MissionRepos({
  mission,
  repos,
}: {
  mission: Mission;
  repos: Repo[];
}) {
  return (
    <span
      className="flex flex-none gap-1"
      title={missionRepoNames(mission, repos)}
    >
      {missionRepos(mission, repos).map((repo) => (
        <RepoAvatar key={repo.id} repo={repo} />
      ))}
    </span>
  );
}
