import type { Settings } from '../../korev-desktop/src/shared/model';
import {
  AUTO_TEAM_ID,
  type TeamEntry,
} from '../../korev-desktop/src/shared/teams';

export function teamsForRepos(
  teams: TeamEntry[],
  repoIds: string[],
): TeamEntry[] {
  return teams.filter(
    ({ team, repoId }) => team && (!repoId || repoIds.includes(repoId)),
  );
}

export function pickedTeam(
  teams: TeamEntry[],
  chosenId: string | null,
  settings: Settings,
): TeamEntry | undefined {
  const withId = (wanted: string | null) =>
    teams.find(({ id }) => id === wanted);
  return (
    withId(chosenId) ?? withId(settings.defaultTeam) ?? withId(AUTO_TEAM_ID)
  );
}
