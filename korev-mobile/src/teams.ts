import type { Settings } from '../../korev-desktop/src/shared/model';
import {
  AUTO_TEAM_ID,
  teamFor,
  teamsFor,
  type TeamEntry,
} from '../../korev-desktop/src/shared/teams';

export function teamsForRepos(
  teams: TeamEntry[],
  repoIds: string[],
): TeamEntry[] {
  return teamsFor(teams, repoIds).filter(({ team }) => team);
}

export function pickedTeam(
  teams: TeamEntry[],
  repoIds: string[],
  chosenId: string | null,
  settings: Settings,
): TeamEntry | undefined {
  return (
    [chosenId, settings.defaultTeam, AUTO_TEAM_ID]
      .map((id) => teamFor(teams, id, repoIds))
      .find((entry) => entry?.team) ?? undefined
  );
}
