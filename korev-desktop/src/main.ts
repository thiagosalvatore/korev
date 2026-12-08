import {
  app,
  autoUpdater,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  safeStorage,
  screen,
  shell,
  Tray,
  type WebContents,
} from 'electron';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { spawn as spawnPty } from 'node-pty';
import {
  eventChannel,
  type DesktopApi,
  type KorevEvents,
  type QuitChoice,
} from './shared/api';
import { parseKorevLink, type NewWorkspaceLink } from './shared/korev-link';
import type { AppCommand, Result, WindowBounds } from './shared/model';
import trayIconUrl from '../assets/trayTemplate@2x.png?inline';
import { appMenuTemplate } from './main/app-menu';
import {
  canOpenExternally,
  isAppUrl,
  isWebUrl,
  type AppOrigin,
} from './main/app-origin';
import { runProcess } from './main/command-runner';
import { errorMessage, type Notice } from './main/context';
import { nodeFileSystem } from './main/file-system';
import { registerIpcHandlers } from './main/ipc';
import { createKorev, type Korev } from './main/korev';
import { childEnv, resolveLoginEnv } from './main/login-path';
import { notifyPhones } from './main/phone-notifications';
import { createQuitGate, type QuitGate } from './main/quit-gate';
import { createDictation, WHISPER_MODELS } from './main/dictation';
import { createRemoteAccess, remoteAccessFiles } from './main/remote-access';
import {
  canReplaceBundle,
  fetchRelease,
  updateFeedUrl,
  type Release,
} from './main/updates';
import { tailnetStarter } from './main/tailnet';
import { createListeningWindow } from './main/listening-window';
import { menuBarTemplate, menuBarTitle } from './main/menu-bar';
import { loadWhisper } from './main/whisper';
import { restorableBounds } from './main/window-bounds';

const DEFAULT_WINDOW_SIZE = { width: 1440, height: 900 };
const MIN_WINDOW_SIZE = { width: 960, height: 600 };
const TRAFFIC_LIGHT_POSITION = { x: 16, y: 16 };
const DEV_ICON_PATH = '../../assets/icon.png';
const DEV_USER_DATA_DIR = 'Korev Dev';
const COMMAND_EVENT = 'command';
const FALLBACK_LANGUAGE = 'en-US';
const FINISHED_SOUND = '/System/Library/Sounds/Glass.aiff';
const SOUND_EXTENSIONS = ['mp3', 'm4a', 'aac', 'wav', 'aiff', 'aif', 'caf'];
const TAILNET_STATE_DIR = 'tailscale';
const TAILNET_BINARY = 'korev-tailnet';
const TAILNET_BIN_DIR = 'tailnet/bin';
const SIGNER_BINARY = 'korev-sign';
const SIGNER_BIN_DIR = 'signer/bin';
const CLI_DIR = 'cli';
const UNPACKED_ASAR_DIR = 'app.asar.unpacked';
const TAILNET_HOSTNAME_PREFIX = 'korev-';
const MODELS_DIR = 'models';
const UPDATE_CHECK_INTERVAL_MS = 60 * 60_000;
const BUNDLE_FROM_EXE = '../../..';
const TRAY_ICON_SCALE = 2;
const NO_TRAY_COUNT = -1;

const appOrigin: AppOrigin = {
  devServerUrl: MAIN_WINDOW_VITE_DEV_SERVER_URL,
  rendererDirectory: path.join(
    __dirname,
    `../renderer/${MAIN_WINDOW_VITE_NAME}`,
  ),
};

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

function useSeparateDevData() {
  if (app.isPackaged || app.commandLine.hasSwitch('user-data-dir')) return;
  app.setPath('userData', path.join(app.getPath('appData'), DEV_USER_DATA_DIR));
}

useSeparateDevData();

if (!app.requestSingleInstanceLock()) {
  app.exit();
}

let korevApp: Korev | null = null;
let quitGate: QuitGate | null = null;
let installOnQuit = false;

const PRELOAD_PATH = path.join(__dirname, 'preload.cjs');

function loadRenderer(window: BrowserWindow, hash?: string) {
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    const url = new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    if (hash) url.hash = hash;
    void window.loadURL(url.toString());
    return;
  }
  void window.loadFile(
    path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    { hash },
  );
}

const listeningWindow = createListeningWindow({
  preload: PRELOAD_PATH,
  load: loadRenderer,
});

function mainWindow(): BrowserWindow | undefined {
  return BrowserWindow.getAllWindows().find(
    (window) => !listeningWindow.owns(window),
  );
}

function korevCliDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, UNPACKED_ASAR_DIR, CLI_DIR)
    : path.resolve(__dirname, '..', '..', CLI_DIR);
}

function bundledBinary(binDir: string, binary: string): string {
  const appDir = app.isPackaged
    ? path.join(process.resourcesPath, UNPACKED_ASAR_DIR)
    : app.getAppPath();
  return path.join(
    appDir,
    binDir,
    `${process.platform}-${process.arch}`,
    binary,
  );
}

const remote = createRemoteAccess({
  ...remoteAccessFiles(app.getPath('userData')),
  api: () => korevApp?.api ?? {},
  startTailnet: tailnetStarter({
    binary: bundledBinary(TAILNET_BIN_DIR, TAILNET_BINARY),
    stateDir: path.join(app.getPath('userData'), TAILNET_STATE_DIR),
    hostname: TAILNET_HOSTNAME_PREFIX + hostname().split('.')[0],
  }),
  onChange: () => korevApp?.emitState(),
});

const dictation = createDictation({
  modelsDir: path.join(app.getPath('userData'), MODELS_DIR),
  models: WHISPER_MODELS,
  download: fetch,
  loadModel: loadWhisper,
  onChange: () => korevApp?.emitState(),
});

function emit<E extends keyof KorevEvents>(event: E, payload: KorevEvents[E]) {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(eventChannel(event), payload);
  }
  remote.broadcast(event, payload);
  if (event !== 'state') return;
  quitGate?.agentsChanged();
  if (korevApp) syncMenuBar(korevApp);
}

function showMainWindow() {
  if (!korevApp) return;
  void app.dock?.show();
  const window = mainWindow();
  if (!window) {
    createWindow(korevApp);
    return;
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

const pendingLinks: NewWorkspaceLink[] = [];

function openLink(url: string) {
  const link = parseKorevLink(url);
  if (!link) return;
  pendingLinks.push(link);
  showMainWindow();
  mainWindow()?.webContents.send(eventChannel('open-link'), null);
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  openLink(url);
});

function goBackground() {
  mainWindow()?.close();
  app.dock?.hide();
}

let tray: Tray | null = null;
let trayCount = NO_TRAY_COUNT;

function trayIcon() {
  const image = nativeImage.createEmpty();
  image.addRepresentation({
    scaleFactor: TRAY_ICON_SCALE,
    dataURL: trayIconUrl,
  });
  image.setTemplateImage(true);
  return image;
}

function removeTray() {
  tray?.destroy();
  tray = null;
}

function syncMenuBar(korev: Korev) {
  if (!korev.settings().keepRunningInBackground) {
    removeTray();
    return;
  }
  if (!tray) {
    tray = new Tray(trayIcon());
    trayCount = NO_TRAY_COUNT;
  }
  const running = korev.runningAgents();
  if (running === trayCount) return;
  trayCount = running;
  tray.setTitle(menuBarTitle(running));
  tray.setContextMenu(
    Menu.buildFromTemplate(
      menuBarTemplate({
        running,
        open: showMainWindow,
        quit: () => quitGate?.requestQuit(),
      }),
    ),
  );
}

function sendToFocusedWindow(command: AppCommand) {
  BrowserWindow.getFocusedWindow()?.webContents.send(
    eventChannel(COMMAND_EVENT),
    command,
  );
}

function installAppMenu() {
  const template = appMenuTemplate({
    appName: app.name,
    isDevelopment: !app.isPackaged,
    send: sendToFocusedWindow,
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const shownNotices = new Set<Notification>();

function showNotice(korev: () => Korev | null, notice: Notice) {
  if (!korev()?.settings().notifications || !Notification.isSupported()) return;
  const notification = new Notification({
    title: notice.title,
    body: notice.body,
    silent: true,
  });
  shownNotices.add(notification);
  notification.on('close', () => shownNotices.delete(notification));
  notification.on('click', () => {
    shownNotices.delete(notification);
    showMainWindow();
    const window = mainWindow();
    if (!window) return;
    if (notice.askChatId)
      window.webContents.send(eventChannel('focus-ask'), notice.askChatId);
    else
      window.webContents.send(
        eventChannel('focus-workspace'),
        notice.workspaceId,
      );
  });
  notification.show();
}

function playSound(file: string) {
  if (process.platform !== 'darwin') {
    shell.beep();
    return;
  }
  execFile('afplay', [file || FINISHED_SOUND], (error) => {
    if (!error) return;
    console.warn(error.message);
    // A moved or unreadable custom file should not silence notifications.
    if (file) playSound('');
  });
}

let sleepBlocker: number | null = null;
const awakeReasons = { agentsRunning: false, handsFree: false };

function applySleepBlocker() {
  const on = awakeReasons.agentsRunning || awakeReasons.handsFree;
  if (on && sleepBlocker === null) {
    sleepBlocker = powerSaveBlocker.start('prevent-app-suspension');
  }
  if (!on && sleepBlocker !== null) {
    powerSaveBlocker.stop(sleepBlocker);
    sleepBlocker = null;
  }
}

function keepAwake(on: boolean) {
  awakeReasons.agentsRunning = on;
  applySleepBlocker();
}

function setHandsFree(on: boolean) {
  awakeReasons.handsFree = on;
  applySleepBlocker();
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.setBackgroundThrottling(!on);
  }
  if (on) listeningWindow.open();
  else listeningWindow.close();
}

async function chooseDirectory(): Promise<string | null> {
  const window = BrowserWindow.getFocusedWindow();
  const options: Electron.OpenDialogOptions = {
    properties: ['openDirectory'],
    buttonLabel: 'Open project',
  };
  const result = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

async function chooseSoundFile(): Promise<string | null> {
  const window = BrowserWindow.getFocusedWindow();
  const options: Electron.OpenDialogOptions = {
    properties: ['openFile'],
    filters: [{ name: 'Audio', extensions: SOUND_EXTENSIONS }],
    buttonLabel: 'Use sound',
  };
  const result = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

function downloadUpdate(): Promise<Result> {
  return new Promise((resolve) => {
    const settle = (result: Result) => {
      autoUpdater.off('update-downloaded', onDownloaded);
      autoUpdater.off('update-not-available', onNotAvailable);
      autoUpdater.off('error', onError);
      resolve(result);
    };
    const onDownloaded = () => settle({ ok: true, value: undefined });
    const onNotAvailable = () =>
      settle({ ok: false, message: 'No update is available' });
    const onError = (error: Error) =>
      settle({
        ok: false,
        message: `Could not install the update: ${errorMessage(error)}`,
      });
    autoUpdater.once('update-downloaded', onDownloaded);
    autoUpdater.once('update-not-available', onNotAvailable);
    autoUpdater.once('error', onError);
    autoUpdater.setFeedURL({
      url: updateFeedUrl(process.arch),
      serverType: 'json',
    });
    autoUpdater.checkForUpdates();
  });
}

async function installUpdate(release: Release): Promise<Result> {
  const bundle = path.resolve(app.getPath('exe'), BUNDLE_FROM_EXE);
  if (!(await canReplaceBundle(bundle))) {
    await shell.openExternal(release.url);
    return { ok: true, value: undefined };
  }
  const downloaded = await downloadUpdate();
  if (downloaded.ok) {
    installOnQuit = true;
    quitGate?.requestQuit();
  }
  return downloaded;
}

function watchForUpdates(korev: Korev) {
  if (!app.isPackaged) return;
  void korev.showWhatsNew();
  void korev.api.checkForUpdates();
  setInterval(() => void korev.api.checkForUpdates(), UPDATE_CHECK_INTERVAL_MS);
}

async function createKorevApp(): Promise<Korev> {
  const login = await resolveLoginEnv(runProcess, process.env);
  const env = childEnv(process.env, login);
  const korev = await createKorev({
    run: runProcess,
    env,
    shell: process.env.SHELL,
    home: homedir(),
    userDataPath: app.getPath('userData'),
    signer: bundledBinary(SIGNER_BIN_DIR, SIGNER_BINARY),
    cliDir: korevCliDir(),
    fs: nodeFileSystem,
    secrets: {
      seal: (text) => safeStorage.encryptString(text),
      open: (sealed) => safeStorage.decryptString(sealed),
    },
    spawnPty,
    emit,
    notify: (notice) => {
      showNotice(() => korevApp, notice);
      void notifyPhones(
        remote,
        korevApp?.settings().phoneNotificationsUrl ?? '',
        notice,
      );
    },
    playSound,
    isWindowFocused: () => BrowserWindow.getFocusedWindow() !== null,
    setBadge: (count) => app.setBadgeCount(count),
    keepAwake,
    systemLanguage: app.getPreferredSystemLanguages()[0] ?? FALLBACK_LANGUAGE,
    now: () => new Date(),
    newId: () => randomUUID(),
    chooseDirectory,
    chooseSoundFile,
    openPath: async (target) => {
      const problem = await shell.openPath(target);
      if (problem) console.warn(problem);
    },
    showFileMenu: (file) =>
      Menu.buildFromTemplate([
        {
          label: 'Reveal in Finder',
          click: () => shell.showItemInFolder(file),
        },
        {
          label: 'Open with Default App',
          click: () => void shell.openPath(file),
        },
      ]).popup(),
    openExternal: async (url) => {
      if (canOpenExternally(url)) await shell.openExternal(url);
    },
    applyTheme: (theme) => {
      nativeTheme.themeSource = theme;
    },
    remote,
    dictation,
    appVersion: app.getVersion(),
    fetchRelease,
    installUpdate,
  });
  korevApp = korev;
  nativeTheme.themeSource = korev.settings().theme;
  return korev;
}

const QUIT_BUTTONS: { label: string; choice: QuitChoice }[] = [
  { label: 'Quit when done', choice: 'wait' },
  { label: 'Quit now', choice: 'quit' },
  { label: 'Cancel', choice: 'cancel' },
];
const WAIT_BUTTON = QUIT_BUTTONS.findIndex(({ choice }) => choice === 'wait');
const CANCEL_BUTTON = QUIT_BUTTONS.findIndex(
  ({ choice }) => choice === 'cancel',
);

function askQuitNatively(running: number): QuitChoice {
  const index = dialog.showMessageBoxSync({
    type: 'warning',
    message: `${running} agent${running === 1 ? ' is' : 's are'} still working`,
    detail:
      'Quit now to stop them. Their chats keep everything up to now.\n\nOr let Korev quit by itself once they finish.',
    buttons: QUIT_BUTTONS.map(({ label }) => label),
    defaultId: WAIT_BUTTON,
    cancelId: CANCEL_BUTTON,
  });
  return QUIT_BUTTONS[index]?.choice ?? 'cancel';
}

function askQuit(running: number, gate: QuitGate) {
  const window = mainWindow();
  if (!window) {
    app.focus({ steal: true });
    setImmediate(() => gate.choose(askQuitNatively(running)));
    return;
  }
  window.show();
  window.focus();
  const command: AppCommand = 'confirm-quit';
  window.webContents.send(eventChannel(COMMAND_EVENT), command);
}

const BROWSER_PARTITION = 'persist:korev-browser';
const BLANK_PAGE = 'about:blank';

function hardenBrowserTab(contents: WebContents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) void contents.loadURL(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!isWebUrl(url)) event.preventDefault();
  });
}

function hardenWebContents(contents: WebContents) {
  if (contents.getType() === 'webview') {
    hardenBrowserTab(contents);
    return;
  }
  contents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url, appOrigin)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    params.partition = BROWSER_PARTITION;
    if (!isWebUrl(params.src) && params.src !== BLANK_PAGE)
      event.preventDefault();
  });
}

function rememberBounds(window: BrowserWindow, korev: Korev) {
  window.on('close', () => {
    const windowBounds: WindowBounds = window.getNormalBounds();
    void korev.updateSettings({ windowBounds });
  });
}

const createWindow = (korev: Korev) => {
  const savedBounds = restorableBounds(
    korev.settings().windowBounds,
    screen.getAllDisplays().map((display) => display.workArea),
  );
  const mainWindow = new BrowserWindow({
    ...DEFAULT_WINDOW_SIZE,
    ...savedBounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: TRAFFIC_LIGHT_POSITION,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });
  rememberBounds(mainWindow, korev);
  mainWindow.on('closed', () => setHandsFree(false));
  loadRenderer(mainWindow);
};

app.on('web-contents-created', (_event, contents) =>
  hardenWebContents(contents),
);

function showDevDockIcon() {
  if (app.isPackaged) return;
  app.dock?.setIcon(path.join(__dirname, DEV_ICON_PATH));
}

app.whenReady().then(async () => {
  showDevDockIcon();
  installAppMenu();
  const korev = await createKorevApp();
  const gate = createQuitGate({
    runningAgents: korev.runningAgents,
    stayResident: () =>
      korev.settings().keepRunningInBackground && korev.hasBackgroundWork(),
    background: goBackground,
    ask: (running) => askQuit(running, gate),
    quit: () => (installOnQuit ? autoUpdater.quitAndInstall() : app.quit()),
  });
  quitGate = gate;
  const desktopApi: DesktopApi = {
    chooseQuit: gate.choose,
    setHandsFree,
    showListening: listeningWindow.show,
    takeLinks: async () => pendingLinks.splice(0),
  };
  registerIpcHandlers(ipcMain, { ...korev.api, ...desktopApi }, (url) =>
    isAppUrl(url, appOrigin),
  );
  let shuttingDown = false;
  app.on('before-quit', (event) => {
    if (shuttingDown) return;
    if (!gate.shouldQuit()) {
      event.preventDefault();
      return;
    }
    shuttingDown = true;
    event.preventDefault();
    void Promise.all([
      korev.shutdown(),
      remote.close(),
      dictation.close(),
    ]).finally(() => app.quit());
  });
  powerMonitor.on('shutdown', () => gate.choose('quit'));
  app.on('second-instance', showMainWindow);
  app.on('activate', showMainWindow);
  createWindow(korev);
  syncMenuBar(korev);
  void remote.apply(korev.settings());
  watchForUpdates(korev);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
