import { useEffect, useRef, useState } from 'react';
import type { AppState, Settings } from '../../../shared/model';
import {
  AUTO_TEAM_ID,
  autoTeam,
  DEFAULT_TEAM_ID,
  loadout,
  teamFor,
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
  const { id, team } = building
    ? (picked ?? { id: null, team: null })
    : { id: AUTO_TEAM_ID, team: autoTeam(state.settings) };
  const shownModelOf = useRef(AUTO_TEAM_ID);
  useEffect(() => {
    if (!team || shownModelOf.current === id) return;
    shownModelOf.current = id;
    showModel(loadout(team.lead, state.settings));
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const isUsable = teamFor(teams ?? [], chosen, repoIds) !== null;
  return {
    teamId: chosen,
    sentId: chosen && isUsable ? chosen : DEFAULT_TEAM_ID,
    pick,
  };
}
