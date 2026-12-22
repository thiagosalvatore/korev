import { timeAgo } from '../../shared/format';
import { missionGroups, missionLine } from '../../shared/mission-labels';
import type { Mission } from '../../shared/missions';
import type { AppCommand, AppState } from '../../shared/model';
import { prNumberOf } from '../../shared/pr-links';
import { openAsk, openKorevChat, openSettings } from '../actions';
import type { PaletteItem } from '../CommandPalette';
import { SETTINGS_PAGES } from '../settings/pages';
import { openProject } from '../Sidebar';
import { setUi, type MissionRoute } from '../ui-store';
import { runCommand } from '../useCommands';
import { openMission, openMissionPage } from './navigation';
import { workspaceOnScreen } from './shown-workspace';

type ActionLook = Pick<PaletteItem, 'label' | 'icon' | 'hint'>;

const COMMANDS: (ActionLook & { command: AppCommand })[] = [
  {
    label: 'New mission',
    icon: 'square-pen',
    hint: '⌘N',
    command: 'new-workspace',
  },
  {
    label: 'Hands-free mode',
    icon: 'audio-lines',
    hint: '⌘⇧H',
    command: 'toggle-hands-free',
  },
];

const MISSION_COMMANDS: typeof COMMANDS = [
  {
    label: 'New chat in this mission',
    icon: 'message-square-plus',
    hint: '⌘T',
    command: 'new-chat',
  },
  {
    label: 'Open the changes',
    icon: 'git-compare',
    hint: '⌘⇧D',
    command: 'open-diff',
  },
  {
    label: 'Quick open file',
    icon: 'file-search',
    hint: '⌘P',
    command: 'quick-open',
  },
  {
    label: 'Search in files',
    icon: 'search',
    hint: '⌘⇧F',
    command: 'search-files',
  },
  {
    label: 'Create PR',
    icon: 'git-pull-request-arrow',
    hint: '⌘⇧P',
    command: 'create-pr',
  },
  {
    label: 'Archive this mission',
    icon: 'archive',
    hint: '⌘⇧A',
    command: 'archive-workspace',
  },
];

const PAGES: (ActionLook & { page: MissionRoute })[] = [
  {
    label: 'Board',
    icon: 'square-kanban',
    hint: '⌘⇧B',
    page: { kind: 'missions', layout: 'board' },
  },
  {
    label: 'List of all missions',
    icon: 'layers',
    page: { kind: 'missions', layout: 'list' },
  },
  {
    label: 'Side by side',
    icon: 'layout-grid',
    hint: '⌘G',
    page: { kind: 'missions', layout: 'side-by-side' },
  },
  {
    label: 'Pull requests',
    icon: 'git-pull-request',
    page: { kind: 'pull-requests' },
  },
  { label: 'Scheduled', icon: 'calendar-clock', page: { kind: 'scheduled' } },
];

function action(look: ActionLook, run: () => void): PaletteItem {
  return { ...look, id: `action:${look.label}`, section: 'Actions', run };
}

function missionItem(state: AppState, mission: Mission): PaletteItem {
  const { workspaces, startedAt } = mission;
  const prNumbers = workspaces.flatMap(({ prs }) =>
    prs.map(({ url }) => prNumberOf(url)),
  );
  const repoNames = state.repos
    .filter(({ id }) => mission.repoIds.includes(id))
    .map(({ name }) => name);
  return {
    id: `mission:${mission.id}`,
    label: mission.title,
    detail: [
      missionLine(mission),
      ...repoNames,
      ...prNumbers.map((number) => `#${number}`),
      startedAt && timeAgo(startedAt),
    ]
      .filter(Boolean)
      .join(' · '),
    keywords: workspaces.map(({ branch }) => branch).join(' '),
    icon: mission.kind === 'question' ? 'message-square' : 'layers',
    section: mission.status === 'archived' ? 'History' : 'Missions',
    prNumbers,
    run: () => openMission(mission.id),
  };
}

function settingsItems(state: AppState): PaletteItem[] {
  const item = (label: string, section: string): PaletteItem => ({
    id: `settings:${section}`,
    label,
    icon: 'settings',
    section: 'Settings',
    run: () => openSettings(section),
  });
  return [
    ...SETTINGS_PAGES.map(({ id, label }) => item(`${label} settings`, id)),
    ...state.repos.map(({ id, name }) =>
      item(`${name} settings`, `repo:${id}`),
    ),
  ];
}

export function missionPaletteItems(
  state: AppState,
  all: Mission[],
  route: MissionRoute,
): PaletteItem[] {
  const shown = workspaceOnScreen(state, route);
  const commands =
    shown && !shown.archivedAt ? [...MISSION_COMMANDS, ...COMMANDS] : COMMANDS;
  const open = missionGroups(all).flatMap((group) => group.missions);
  const history = all
    .filter(({ status }) => status === 'archived')
    .toReversed();
  return [
    ...open.map((mission) => missionItem(state, mission)),
    ...commands.map(({ command, ...look }) =>
      action(look, () => runCommand(state, command)),
    ),
    action({ label: 'Ask', icon: 'message-circle-question' }, () =>
      openAsk(null),
    ),
    action({ label: 'Ask Korev', icon: 'bot-message-square' }, () => {
      void openKorevChat();
    }),
    ...PAGES.map(({ page, ...look }) =>
      action(look, () => openMissionPage(page)),
    ),
    action({ label: 'Add repository', icon: 'folder-plus' }, () => {
      void openProject();
    }),
    action({ label: 'Go back to the current Korev', icon: 'undo-2' }, () =>
      setUi({ newUi: false }),
    ),
    ...settingsItems(state),
    ...history.map((mission) => missionItem(state, mission)),
  ];
}
