import type { AppState } from '../../../shared/model';
import { AUTO_TEAM_ID } from '../../../shared/teams';
import { AutoPage } from './AutoPage';
import { TEAM_SECTION, useFreshTeams } from './team-store';
import { TeamList } from './TeamList';
import { TeamPage } from './TeamPage';

export interface TeamsSettingsProps {
  state: AppState;
  section: string;
}

export function TeamsSettings({ state, section }: TeamsSettingsProps) {
  const { teams, drafts } = useFreshTeams(state);
  if (!teams) return null;
  const key = section.startsWith(TEAM_SECTION)
    ? section.slice(TEAM_SECTION.length)
    : null;
  const entry = teams.find(({ id }) => id === key) ?? null;
  if (key === AUTO_TEAM_ID) return <AutoPage state={state} />;
  if (!key || (!entry && !drafts[key]))
    return <TeamList state={state} teams={teams} drafts={drafts} />;
  return (
    <TeamPage key={key} state={state} teams={teams} id={key} entry={entry} />
  );
}
