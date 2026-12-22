import type { KorevApi } from '../../korev-desktop/src/shared/api';
import type { Mission } from '../../korev-desktop/src/shared/missions';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { workspaceLabel } from '../../korev-desktop/src/shared/workspaces';
import { attempt } from './attempt';
import { confirm } from './confirm';
import { succeeded } from './haptics';
import type { HistoryEntry } from './history';
import { archiveOrder, archiveWarning } from './missionArchive';
import { archiveMissionProbe, macAnswers } from './newerMac';

async function archiveWorkspaces(api: KorevApi, mission: Mission) {
  const workspaces = archiveOrder(mission);
  if (await macAnswers(api, archiveMissionProbe))
    return attempt('Korev could not archive the mission', () =>
      api.archiveMission(workspaces.map(({ id }) => id)),
    );
  for (const workspace of workspaces) {
    const archived = await attempt(
      `Korev could not archive ${workspaceLabel(workspace)}`,
      () => api.archiveWorkspace(workspace.id),
    );
    if (!archived) return false;
  }
  return true;
}

export async function archiveMission(
  api: KorevApi,
  state: AppState,
  mission: Mission,
): Promise<boolean> {
  const warning = archiveWarning(state, mission);
  if (
    warning &&
    !(await confirm(`Archive ${mission.title}?`, warning, 'Archive'))
  )
    return false;
  const { ask } = mission;
  const archived = ask
    ? await attempt('Korev could not archive the question', () =>
        api.archiveAskChat(ask.id),
      )
    : await archiveWorkspaces(api, mission);
  return succeeded(archived);
}

export async function reopenQuestion(
  api: KorevApi,
  askChatId: string,
): Promise<boolean> {
  return succeeded(
    await attempt('Korev could not reopen the question', () =>
      api.restoreAskChat(askChatId),
    ),
  );
}

export async function reopen(
  api: KorevApi,
  { ask, workspaces }: HistoryEntry,
): Promise<boolean> {
  if (ask) return reopenQuestion(api, ask.id);
  if (await macAnswers(api, archiveMissionProbe))
    return succeeded(
      await attempt('Korev could not reopen the mission', () =>
        api.restoreMission(workspaces.map(({ id }) => id)),
      ),
    );
  const reopened: boolean[] = [];
  for (const workspace of workspaces)
    reopened.push(
      await attempt(`Korev could not reopen ${workspaceLabel(workspace)}`, () =>
        api.restoreWorkspace(workspace.id),
      ),
    );
  return succeeded(reopened.includes(true));
}

export async function deleteForever(
  api: KorevApi,
  { title, ask, workspaces }: HistoryEntry,
): Promise<boolean> {
  return succeeded(
    await attempt(`Korev could not delete ${title}`, async () => {
      if (ask) return api.deleteAskChat(ask.id);
      for (const workspace of workspaces)
        await api.deleteWorkspace(workspace.id);
    }),
  );
}
