import { useSyncExternalStore } from 'react';
import type { DiffComment } from '../shared/comments';
import type { MissionStatus } from '../shared/missions';
import type { DraftTask } from '../shared/mission-plan';
import {
  EMPTY_INBOX_FILTER,
  type InboxFilter,
  type InboxViewId,
  type TerminalKind,
  type TerminalPreset,
  type TurnRange,
} from '../shared/model';

export type MainTab =
  | { kind: 'chat'; sessionId: string }
  | { kind: 'diff'; file: string | null; range?: TurnRange | null }
  | { kind: 'file'; file: string; line?: number | null; editing?: boolean }
  | { kind: 'search' }
  | { kind: 'comments' }
  | { kind: 'terminal'; id: string; preset: TerminalPreset; input?: string }
  | { kind: 'browser'; id: string; url: string };

export type DiffLayout = 'unified' | 'split';

export type PaletteMode = false | 'all' | 'files';

export type PrPickerPurpose = 'explain' | 'review';

export const GIT_PANEL_TABS = ['files', 'changes', 'pr', 'artifacts'] as const;

export type GitPanelTab = (typeof GIT_PANEL_TABS)[number];

export type QuitPrompt = 'closed' | 'asking' | 'waiting';

export type Page =
  | { kind: 'workspace' }
  | {
      kind: 'new-workspace';
      repoId: string | null;
      linkId?: number;
      unattended?: boolean;
    }
  | {
      kind: 'ask';
      askChatId: string | null;
      repoIds: string[];
      prefill?: string;
    }
  | { kind: 'settings'; section: string }
  | { kind: 'grid' }
  | { kind: 'runs' }
  | { kind: 'board' }
  | { kind: 'automations' }
  | { kind: 'queue' }
  | { kind: 'pull-requests' };

export type MissionsLayout = 'board' | 'list' | 'side-by-side';

export type MissionRoute =
  | {
      kind: 'home';
      mode?: 'build' | 'ask';
      repoIds?: string[];
      prefill?: string;
      worksAlone?: boolean;
    }
  | { kind: 'mission'; id: string; focus?: boolean }
  | { kind: 'review'; id: string; briefingAt?: number }
  | { kind: 'pull-request'; repoId: string; number: number }
  | { kind: 'missions'; layout: MissionsLayout }
  | { kind: 'pull-requests' }
  | { kind: 'scheduled' }
  | { kind: 'settings'; section: string };

export type MissionPane = 'chat' | 'work';

export type GridLayout = '2x1' | '1x2' | '2x2';

export type BoardLayout = 'status' | 'task';

export interface WorkspacePane {
  workspaceId: string;
  tabKey: string;
}

export interface AskPane {
  askChatId: string | null;
}

export type GridPane = WorkspacePane | AskPane;

export const GRID_PANES = 4;

export interface GridUi {
  layout: GridLayout;
  panes: (GridPane | null)[];
  focused: number;
}

export type { DiffComment };

export interface PlanDraft {
  shown: string;
  tasks: DraftTask[];
}

export interface WorkspaceUi {
  extraTabs: MainTab[];
  activeKey: string | null;
  workKey?: string | null;
  terminalTab: TerminalKind | null;
  comments: DiffComment[];
  runScriptId?: string | null;
  viewed?: Record<string, string>;
  prUrl?: string | null;
  planDraft?: PlanDraft;
}

export type DiffTab = Extract<MainTab, { kind: 'diff' }>;

export function tabKey(tab: MainTab): string {
  if (tab.kind === 'chat') return `chat:${tab.sessionId}`;
  if (tab.kind === 'file') return `file:${tab.file}`;
  if (tab.kind === 'search') return 'search';
  if (tab.kind === 'comments') return 'comments';
  if (tab.kind === 'terminal') return `terminal:${tab.id}`;
  if (tab.kind === 'browser') return `browser:${tab.id}`;
  return tab.range ? `diff:${tab.range.to}` : 'diff';
}

export type ExplainerMode = 'explainer' | 'chat';

export interface ExplainerUi {
  mode: ExplainerMode;
  step: number;
  understood: number[];
  writtenAt?: string;
}

export interface UiState {
  newUi: boolean;
  missionPage: MissionRoute;
  missionPane: MissionPane | null;
  workHidden: boolean;
  workOpened: boolean;
  chatShare: number | null;
  archivingMission: string | null;
  renamingMission: string | null;
  sideBySide: (string | null)[];
  unfoldedGroups: MissionStatus[];
  addedRepoIds: string[];
  pageBeforeSettings: MissionRoute;
  page: Page;
  workspaceId: string | null;
  sidebar: boolean;
  panel: boolean;
  terminal: boolean;
  gitTab: GitPanelTab;
  collapsedRepos: string[];
  expandedRepos: string[];
  collapsedFolders: string[];
  historyOpen: boolean;
  collapsedLinked: string[];
  collapsedAsks: string[];
  collapsedReviews: string[];
  hiddenNavEntries: string[];
  compactNav: boolean;
  hideIdleRepos: boolean;
  workspaces: Record<string, WorkspaceUi>;
  explainers: Record<string, ExplainerUi>;
  prDrafts: Record<string, DiffComment[]>;
  prPicker: PrPickerPurpose | null;
  grid: GridUi;
  palette: PaletteMode;
  diffLayout: DiffLayout;
  wideChat: boolean;
  updateOpen: boolean;
  quit: QuitPrompt;
  approvalsLater: string[];
  handsFree: boolean;
  prFilter: InboxFilter;
  prView: InboxViewId;
  boardLayout: BoardLayout;
  swimlaneFolds: Record<string, boolean>;
  boardTarget: string | null;
  mergeDialog: string | null;
}

const STORAGE_KEY = 'korev:ui';

const INITIAL: UiState = {
  newUi: false,
  missionPage: { kind: 'home' },
  missionPane: null,
  workHidden: false,
  workOpened: false,
  chatShare: null,
  archivingMission: null,
  renamingMission: null,
  sideBySide: [],
  unfoldedGroups: [],
  addedRepoIds: [],
  pageBeforeSettings: { kind: 'home' },
  page: { kind: 'workspace' },
  workspaceId: null,
  sidebar: true,
  panel: true,
  terminal: true,
  gitTab: 'changes',
  collapsedRepos: [],
  expandedRepos: [],
  collapsedFolders: [],
  historyOpen: false,
  collapsedLinked: [],
  collapsedAsks: [],
  collapsedReviews: [],
  hiddenNavEntries: [],
  compactNav: false,
  hideIdleRepos: false,
  workspaces: {},
  explainers: {},
  prDrafts: {},
  prPicker: null,
  grid: {
    layout: '2x2',
    panes: Array<GridPane | null>(GRID_PANES).fill(null),
    focused: 0,
  },
  palette: false,
  diffLayout: 'unified',
  wideChat: false,
  updateOpen: false,
  quit: 'closed',
  approvalsLater: [],
  handsFree: false,
  prFilter: EMPTY_INBOX_FILTER,
  prView: 'review',
  boardLayout: 'status',
  swimlaneFolds: {},
  boardTarget: null,
  mergeDialog: null,
};

export const EMPTY_WORKSPACE_UI: WorkspaceUi = {
  extraTabs: [],
  activeKey: null,
  terminalTab: null,
  comments: [],
};

export const EMPTY_EXPLAINER_UI: ExplainerUi = {
  mode: 'explainer',
  step: 0,
  understood: [],
};

function knownGitTab(tab: string | undefined): GitPanelTab {
  return GIT_PANEL_TABS.find((known) => known === tab) ?? INITIAL.gitTab;
}

function load(): UiState {
  try {
    const saved = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? 'null',
    ) as Partial<UiState> | null;
    return {
      ...INITIAL,
      ...saved,
      gitTab: knownGitTab(saved?.gitTab),
      palette: false,
      workOpened: false,
      archivingMission: null,
      renamingMission: null,
      prPicker: null,
      updateOpen: false,
      quit: 'closed',
      approvalsLater: [],
      handsFree: false,
      prFilter: EMPTY_INBOX_FILTER,
      prView: 'review',
      boardTarget: null,
      mergeDialog: null,
    };
  } catch {
    return INITIAL;
  }
}

let state: UiState = load();
const listeners = new Set<() => void>();

export function getUi(): UiState {
  return state;
}

export function setUi(
  update: Partial<UiState> | ((current: UiState) => Partial<UiState>),
) {
  const patch = typeof update === 'function' ? update(state) : update;
  state = { ...state, ...patch };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  listeners.forEach((listener) => listener());
}

export function updateWorkspaceUi(
  workspaceId: string,
  update: (current: WorkspaceUi) => Partial<WorkspaceUi>,
) {
  setUi((current) => {
    const existing = current.workspaces[workspaceId] ?? EMPTY_WORKSPACE_UI;
    return {
      workspaces: {
        ...current.workspaces,
        [workspaceId]: { ...existing, ...update(existing) },
      },
    };
  });
}

export function updateExplainerUi(
  sessionId: string,
  update: (current: ExplainerUi) => Partial<ExplainerUi>,
) {
  setUi((current) => {
    const existing = current.explainers[sessionId] ?? EMPTY_EXPLAINER_UI;
    return {
      explainers: {
        ...current.explainers,
        [sessionId]: { ...existing, ...update(existing) },
      },
    };
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUi<T>(select: (ui: UiState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

export function resetUiForTests() {
  state = INITIAL;
}
