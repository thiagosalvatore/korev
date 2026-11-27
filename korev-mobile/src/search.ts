import { fuzzyRank } from '../../korev-desktop/src/shared/fuzzy';
import type {
  AppState,
  ChatMatch,
  Workspace,
} from '../../korev-desktop/src/shared/model';
import { workspaceLabel } from '../../korev-desktop/src/shared/workspaces';

// Same as the Mac's command palette.
export const SEARCH_DELAY_MS = 150;
export const CHAT_SEARCH_MIN_CHARS = 2;

export interface ChatResult {
  sessionId: string;
  title: string;
  detail: string;
  open:
    | { kind: 'workspace'; workspaceId: string }
    | { kind: 'ask'; askChatId: string };
}

function prNumbers(workspace: Workspace): string {
  return workspace.prs
    .map((pr) => ` · #${pr.url.slice(pr.url.lastIndexOf('/') + 1)}`)
    .join('');
}

export interface WorkspaceResult {
  workspace: Workspace;
  detail: string;
}

// The phone cannot restore an archived workspace, so it searches only active ones.
export function searchWorkspaces(
  state: AppState,
  query: string,
): WorkspaceResult[] {
  const needle = query.trim();
  if (!needle) return [];
  const repoName = (repoId: string) =>
    state.repos.find((repo) => repo.id === repoId)?.name ?? '';
  const byKey = new Map<string, WorkspaceResult>(
    state.workspaces
      .filter((workspace) => !workspace.archivedAt)
      .map((workspace) => {
        const detail = `${repoName(workspace.repoId)} · ${workspace.branch}${prNumbers(workspace)}`;
        return [
          `${workspaceLabel(workspace)} ${detail}`,
          { workspace, detail },
        ];
      }),
  );
  return fuzzyRank(needle, [...byKey.keys()]).flatMap(
    (key) => byKey.get(key) ?? [],
  );
}

export function chatResults(
  state: AppState,
  matches: ChatMatch[],
): ChatResult[] {
  return matches.flatMap((match): ChatResult[] => {
    if (match.owner.kind === 'ask')
      return [
        {
          sessionId: match.sessionId,
          title: match.title,
          detail: match.snippet,
          open: { kind: 'ask', askChatId: match.owner.id },
        },
      ];
    const workspace = state.workspaces.find(
      (entry) => entry.id === match.owner.id && !entry.archivedAt,
    );
    if (!workspace) return [];
    return [
      {
        sessionId: match.sessionId,
        title: match.title,
        detail: `${workspace.branch} · ${match.snippet}`,
        open: { kind: 'workspace', workspaceId: workspace.id },
      },
    ];
  });
}
