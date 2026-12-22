import { useEffect, useRef, useState } from 'react';
import type { AppState, Settings } from '../../../shared/model';
import {
  AUTO_TEAM_ID,
  autoTeam,
  DEFAULT_TEAM_ID,
  loadout,
  teamFor,
  type Team,
  type TeamEntry,
} from '../../../shared/teams';
import type { useModelChoice } from '../../hooks';
import { useTeamUi } from './team-store';

type ShowModel = ReturnType<typeof useModelChoice>['show'];

export function pickedTeam(
  teams: TeamEntry[] | null,
  repoIds: string[] | null,
  chosen: string | null,
  settings: Settings,
): TeamEntry | null {
  const ids = [chosen, settings.defaultTeam, AUTO_TEAM_ID];
  const found = ids.map((id) => teamFor(teams ?? [], id, repoIds));
  return found.find(Boolean) ?? null;
}

function leadModel(teamId: string, { lead }: Team, settings: Settings) {
  const model = loadout(lead, settings);
  return { model, key: JSON.stringify([teamId, model]) };
}

export interface PickedTeam {
  teamId: string | null;
  sentId: string;
  pick: (teamId: string) => void;
}

export function usePickedTeam(
  state: AppState,
  repoIds: string[],
  building: boolean,
  showModel: ShowModel,
): PickedTeam {
  const [chosen, pick] = useState<string | null>(null);
  const { teams } = useTeamUi();
  const picked = pickedTeam(teams, repoIds, chosen, state.settings);
  const auto = leadModel(
    AUTO_TEAM_ID,
    autoTeam(state.settings),
    state.settings,
  );
  const pickedLead =
    picked?.team && leadModel(picked.id, picked.team, state.settings);
  const lead = building ? pickedLead : auto;
  const shownKey = useRef(auto.key);
  useEffect(() => {
    if (!lead || shownKey.current === lead.key) return;
    shownKey.current = lead.key;
    showModel(lead.model);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.key]);
  const isUsable = teamFor(teams ?? [], chosen, repoIds) !== null;
  return {
    teamId: chosen,
    sentId: chosen && isUsable ? chosen : DEFAULT_TEAM_ID,
    pick,
  };
}
