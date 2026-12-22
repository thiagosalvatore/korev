import type { Repo, Result, SendOptions } from '../shared/model';
import {
  AUTO_TEAM_ID,
  autoTeam,
  DEFAULT_TEAM_ID,
  loadout,
  type Team,
} from '../shared/teams';
import { approveTypedCommands } from './command-approval';
import type { Context } from './context';
import { isPersonalTeam, teamForMission } from './team-files';

const TEAM_NOT_FOUND =
  'This team is gone, or it belongs to another repository. Choose another team.';

export interface MissionTeam {
  id: string;
  copy: Team;
}

export interface MissionChoices {
  team?: string;
  picksModel: boolean;
  worksAlone?: boolean;
}

function auto(ctx: Context): MissionTeam {
  return { id: AUTO_TEAM_ID, copy: autoTeam(ctx.store.state.settings) };
}

function approveYourChecks(ctx: Context, team: MissionTeam, repos: Repo[]) {
  if (!isPersonalTeam(team.id)) return;
  const checks = team.copy.checks.map(({ name, run }) => ({
    name,
    value: run,
  }));
  for (const repo of repos) approveTypedCommands(ctx, repo.id, checks);
}

export async function pickTeam(
  ctx: Context,
  chosen: string | null | undefined,
  repoIds: string[],
): Promise<Result<MissionTeam | null>> {
  if (!chosen) return { ok: true, value: null };
  const { repos, settings } = ctx.store.state;
  const isDefault = chosen === DEFAULT_TEAM_ID;
  const id = isDefault ? (settings.defaultTeam ?? AUTO_TEAM_ID) : chosen;
  const places = { home: ctx.deps.home, repos, settings };
  const found = await teamForMission(places, id, repoIds);
  if (!found.ok) return found;
  if (!found.value)
    return isDefault
      ? { ok: true, value: auto(ctx) }
      : { ok: false, message: TEAM_NOT_FOUND };
  const team = { id, copy: found.value };
  approveYourChecks(
    ctx,
    team,
    repos.filter((repo) => repoIds.includes(repo.id)),
  );
  return { ok: true, value: team };
}

export function plansFirst(team: MissionTeam | null): boolean {
  return team?.copy.addAgents === 'always-ask';
}

export function leadTask(
  ctx: Context,
  task: SendOptions,
  team: MissionTeam | null,
  { picksModel, worksAlone }: Omit<MissionChoices, 'team'>,
): SendOptions {
  if (!team) return task;
  return {
    ...task,
    ...(!picksModel && loadout(team.copy.lead, ctx.store.state.settings)),
    planMode: task.planMode || (plansFirst(team) && !worksAlone),
  };
}
