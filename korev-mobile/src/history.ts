import type { AppState, Workspace } from '../../korev-desktop/src/shared/model';

export function archivedWorkspaces(state: AppState): Workspace[] {
  return state.workspaces
    .filter((workspace) => workspace.archivedAt)
    .sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
}
