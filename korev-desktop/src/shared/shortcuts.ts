import { LOADOUT_SIZE, type AppCommand } from './model';

export type MenuCommand = [
  label: string,
  accelerator: string,
  command: AppCommand,
];

export type MenuEntry = MenuCommand | null;

export interface Shortcut {
  keys: string;
  label: string;
}

export interface ShortcutGroup {
  title: string;
  shortcuts: Shortcut[];
}

const WORKSPACE_COUNT = 9;
const SELECT_WORKSPACE_PREFIX = 'select-workspace-';

export const SETTINGS_COMMAND: MenuCommand = [
  'Settings…',
  'CmdOrCtrl+,',
  'show-settings',
];

export const FILE_ENTRIES: MenuEntry[] = [
  ['New Workspace', 'CmdOrCtrl+N', 'new-workspace'],
  ['New Chat', 'CmdOrCtrl+T', 'new-chat'],
  ['Review Pull Request…', 'CmdOrCtrl+Shift+R', 'review-pr'],
  ['Close Tab', 'CmdOrCtrl+W', 'close-tab'],
  null,
  ['Archive Workspace', 'CmdOrCtrl+Shift+A', 'archive-workspace'],
  ['Open In…', 'CmdOrCtrl+O', 'open-in'],
];

export const VIEW_ENTRIES: MenuEntry[] = [
  ['Command Palette', 'CmdOrCtrl+K', 'show-palette'],
  ['Quick Open File', 'CmdOrCtrl+P', 'quick-open'],
  ['Search in Files', 'CmdOrCtrl+Shift+F', 'search-files'],
  null,
  ['Toggle Left Sidebar', 'CmdOrCtrl+B', 'toggle-sidebar'],
  ['Toggle Right Sidebar', 'CmdOrCtrl+Alt+B', 'toggle-panel'],
  ['Toggle Terminal', 'CmdOrCtrl+J', 'toggle-terminal'],
  ['Toggle Zen Mode', 'CmdOrCtrl+.', 'toggle-zen'],
  ['Toggle Grid View', 'CmdOrCtrl+G', 'toggle-grid'],
  ['Toggle Agent Board', 'CmdOrCtrl+Shift+B', 'toggle-board'],
  ['Toggle Theme', 'CmdOrCtrl+Alt+T', 'toggle-theme'],
  null,
  ['Open Diff View', 'CmdOrCtrl+Shift+D', 'open-diff'],
];

export const WORKSPACE_ENTRIES: MenuEntry[] = [
  ['Previous Workspace', 'CmdOrCtrl+Alt+Up', 'previous-workspace'],
  ['Next Workspace', 'CmdOrCtrl+Alt+Down', 'next-workspace'],
  null,
  ...Array.from(
    { length: WORKSPACE_COUNT },
    (_, index): MenuCommand => [
      `Workspace ${index + 1}`,
      `CmdOrCtrl+${index + 1}`,
      `${SELECT_WORKSPACE_PREFIX}${index + 1}` as AppCommand,
    ],
  ),
  null,
  ['Start or Stop Run Script', 'CmdOrCtrl+R', 'run-script'],
  ['Create PR', 'CmdOrCtrl+Shift+P', 'create-pr'],
  ['Merge PR', 'CmdOrCtrl+Shift+M', 'merge-pr'],
  ['Fix Errors', 'CmdOrCtrl+Shift+X', 'fix-errors'],
];

export const CHAT_ENTRIES: MenuEntry[] = [
  ['Focus Chat Input', 'CmdOrCtrl+L', 'focus-composer'],
  ['Cancel Agent', 'CmdOrCtrl+Shift+Backspace', 'cancel-agent'],
  null,
  ['Toggle Hands-Free Mode', 'CmdOrCtrl+Shift+H', 'toggle-hands-free'],
];

const KEY_SYMBOLS: Record<string, string> = {
  CmdOrCtrl: '⌘',
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Backspace: '⌫',
  Up: '↑',
  Down: '↓',
};

export function acceleratorKeys(accelerator: string): string {
  return accelerator
    .split('+')
    .map((key) => KEY_SYMBOLS[key] ?? key)
    .join('');
}

function isWorkspaceSwitch(command: MenuCommand): boolean {
  return command[2].startsWith(SELECT_WORKSPACE_PREFIX);
}

function menuShortcuts(entries: MenuEntry[]): Shortcut[] {
  return entries
    .filter((entry): entry is MenuCommand => entry !== null)
    .filter((entry) => !isWorkspaceSwitch(entry))
    .map(([label, accelerator]) => ({
      label,
      keys: acceleratorKeys(accelerator),
    }));
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Korev',
    shortcuts: menuShortcuts([SETTINGS_COMMAND]),
  },
  { title: 'File', shortcuts: menuShortcuts(FILE_ENTRIES) },
  { title: 'View', shortcuts: menuShortcuts(VIEW_ENTRIES) },
  {
    title: 'Workspace',
    shortcuts: [
      { keys: `⌘1–${WORKSPACE_COUNT}`, label: 'Switch to workspace' },
      ...menuShortcuts(WORKSPACE_ENTRIES),
    ],
  },
  { title: 'Chat', shortcuts: menuShortcuts(CHAT_ENTRIES) },
  {
    title: 'Composer',
    shortcuts: [
      { keys: '⇧Tab', label: 'Toggle plan mode' },
      { keys: '⌘⇧E', label: 'Toggle fast mode' },
      { keys: '⌘⇧S', label: 'Start or stop voice input' },
      { keys: '⌘⇧/', label: 'Cycle effort level' },
      { keys: `⌃⌘1–${LOADOUT_SIZE}`, label: 'Pick a loadout model' },
      { keys: '⌘;', label: 'Insert snippet' },
      { keys: '⌘U', label: 'Add attachment' },
    ],
  },
  {
    title: 'Elsewhere',
    shortcuts: [
      { keys: '⌘F', label: 'Find in terminal' },
      {
        keys: '⌘I',
        label: 'Create from a branch, PR or issue (new workspace)',
      },
    ],
  },
];
