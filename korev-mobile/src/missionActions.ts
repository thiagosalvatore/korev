import type { KorevApi } from '../../korev-desktop/src/shared/api';
import type { Mission } from '../../korev-desktop/src/shared/missions';
import type { Workspace } from '../../korev-desktop/src/shared/model';
import { workspaceLabel } from '../../korev-desktop/src/shared/workspaces';
import { attempt } from './attempt';
import { confirm } from './confirm';
import { succeeded } from './haptics';
import type { HistoryEntry } from './history';

export function archiveWarning(mission: Mission): string | null {
  if (mission.kind === 'question' || mission.status === 'merged') return null;
  const open = mission.workspaces.filter((workspace) => !workspace.archivedAt);
  return [
    mission.status === 'working' ? 'Its agents stop.' : null,
    open.length > 1 ? `Korev archives its ${open.length} workspaces.` : null,
    'You can reopen it from History.',
  ]
    .filter(Boolean)
    .join(' ');
}

// The lead goes first: archiving a running worker wakes its lead.
async function archiveWorkspaces(api: KorevApi, workspaces: Workspace[]) {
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
  mission: Mission,
): Promise<boolean> {
  const warning = archiveWarning(mission);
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
    : await archiveWorkspaces(
        api,
        mission.workspaces.filter((workspace) => !workspace.archivedAt),
      );
  return succeeded(archived);
}

export async function reopen(
  api: KorevApi,
  { ask, workspaces }: HistoryEntry,
): Promise<boolean> {
  if (ask)
    return succeeded(
      await attempt('Korev could not reopen the question', () =>
        api.restoreAskChat(ask.id),
      ),
    );
  for (const workspace of workspaces) {
    const reopened = await attempt(
      `Korev could not reopen ${workspaceLabel(workspace)}`,
      () => api.restoreWorkspace(workspace.id),
    );
    if (!reopened) return false;
  }
  return succeeded(true);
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
