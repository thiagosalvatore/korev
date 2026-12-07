import { shell, type MenuItemConstructorOptions } from 'electron';
import { CHANGELOG_URL } from '../shared/links';
import type { AppCommand } from '../shared/model';
import {
  CHAT_ENTRIES,
  FILE_ENTRIES,
  SETTINGS_COMMAND,
  VIEW_ENTRIES,
  WORKSPACE_ENTRIES,
  type MenuEntry,
} from '../shared/shortcuts';

export interface AppMenuOptions {
  appName: string;
  isDevelopment: boolean;
  send(command: AppCommand): void;
}

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' };
const FORCE_RELOAD_ACCELERATOR = 'CmdOrCtrl+Alt+Shift+R';

function items(
  entries: MenuEntry[],
  send: (command: AppCommand) => void,
): MenuItemConstructorOptions[] {
  return entries.map((entry) =>
    entry
      ? { label: entry[0], accelerator: entry[1], click: () => send(entry[2]) }
      : SEPARATOR,
  );
}

function appSubmenu(options: AppMenuOptions): MenuItemConstructorOptions[] {
  return [
    { role: 'about' },
    { label: 'Check for Updates…', click: () => options.send('check-updates') },
    SEPARATOR,
    ...items([SETTINGS_COMMAND], options.send),
    SEPARATOR,
    { role: 'services' },
    SEPARATOR,
    { role: 'hide' },
    { role: 'hideOthers' },
    { role: 'unhide' },
    SEPARATOR,
    { role: 'quit' },
  ];
}

function developmentItems(
  isDevelopment: boolean,
): MenuItemConstructorOptions[] {
  if (!isDevelopment) return [];
  return [
    SEPARATOR,
    { role: 'forceReload', accelerator: FORCE_RELOAD_ACCELERATOR },
    { role: 'toggleDevTools' },
  ];
}

export function appMenuTemplate(
  options: AppMenuOptions,
): MenuItemConstructorOptions[] {
  const { send } = options;
  return [
    { label: options.appName, submenu: appSubmenu(options) },
    { label: 'File', submenu: items(FILE_ENTRIES, send) },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        ...items(VIEW_ENTRIES, send),
        SEPARATOR,
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        ...developmentItems(options.isDevelopment),
      ],
    },
    { label: 'Workspace', submenu: items(WORKSPACE_ENTRIES, send) },
    { label: 'Chat', submenu: items(CHAT_ENTRIES, send) },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        {
          label: 'Korev Release Notes',
          click: () => void shell.openExternal(CHANGELOG_URL),
        },
      ],
    },
  ];
}
