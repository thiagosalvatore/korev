import {
  missions,
  type Mission,
} from '../../korev-desktop/src/shared/missions';
import type {
  AppState,
  AskChat,
  Workspace,
} from '../../korev-desktop/src/shared/model';
import { workspaceLabel } from '../../korev-desktop/src/shared/workspaces';

export interface HistoryEntry {
  id: string;
  title: string;
  repoIds: string[];
  archivedAt: string;
  workspaces: Workspace[];
  ask: AskChat | null;
}

function lastArchived(workspaces: Workspace[]): string {
  return workspaces
    .map((workspace) => workspace.archivedAt ?? '')
    .reduce((last, at) => (at > last ? at : last), '');
}

function archivedMission(mission: Mission): HistoryEntry {
  const { id, title, repoIds, workspaces, ask } = mission;
  const archivedAt = ask?.archivedAt ?? lastArchived(workspaces);
  return { id, title, repoIds, archivedAt, workspaces, ask };
}

function archivedWorkspace(workspace: Workspace): HistoryEntry {
  return {
    id: workspace.id,
    title: workspaceLabel(workspace),
    repoIds: [workspace.repoId],
    archivedAt: lastArchived([workspace]),
    workspaces: [workspace],
    ask: null,
  };
}

export function history(state: AppState): HistoryEntry[] {
  return missions(state)
    .flatMap((mission) =>
      mission.status === 'archived'
        ? [archivedMission(mission)]
        : mission.workspaces
            .filter((workspace) => workspace.archivedAt)
            .map(archivedWorkspace),
    )
    .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}
