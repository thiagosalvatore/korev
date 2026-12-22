import type { Settings } from '../shared/model';
import { DEFAULT_AUTO_TEAM, ONE_AGENT_TEAM_ID } from '../shared/teams';

type SavedSettings = Partial<Settings>;

function autoTeamFrom({ autoTeam, defaultPlanMode }: SavedSettings) {
  const choices = { ...DEFAULT_AUTO_TEAM, ...autoTeam };
  const asksByDefault = choices.addAgents === DEFAULT_AUTO_TEAM.addAgents;
  if (!defaultPlanMode || !asksByDefault) return choices;
  return { ...choices, addAgents: 'always-ask' as const };
}

function defaultTeamFrom({ defaultTeam, orchestration }: SavedSettings) {
  if (defaultTeam) return defaultTeam;
  return orchestration === false ? ONE_AGENT_TEAM_ID : null;
}

export function withoutOldSettings(saved: SavedSettings): SavedSettings {
  const reviewModel = saved.reviewModel ?? saved.explainModel ?? null;
  return {
    ...saved,
    defaultPlanMode: undefined,
    orchestration: undefined,
    createPrWith: undefined,
    autoTeam: autoTeamFrom(saved),
    defaultTeam: defaultTeamFrom(saved),
    reviewModel,
    explainModel: reviewModel,
  };
}
