import type { ReactNode } from 'react';
import { cn, Icon, IconButton, Kbd, type IconName } from '../../design-system';
import type { Mission, MissionStatus } from '../../shared/missions';
import type { AppState, Repo } from '../../shared/model';
import { DRAG_REGION, NO_DRAG } from '../layout';
import { setUi, useUi, type MissionRoute } from '../ui-store';
import { missionLine } from '../../shared/mission-labels';
import { MissionIcon } from './MissionIcon';
import { MissionRowMenu } from './MissionMenu';
import { MissionRepos, missionRepoNames } from './MissionRepos';
import { openMission, openMissionPage } from './navigation';
import { isOnPage, sidebarGroups, type SidebarGroup } from './sidebar-groups';
import { UsageMenu } from './UsageMenu';

const ROW =
  'flex w-full cursor-pointer rounded-md border-0 bg-transparent px-2 text-left hover:bg-hover aria-[current=page]:bg-active';

const ENTRIES: { label: string; icon: IconName; page: MissionRoute }[] = [
  { label: 'Home', icon: 'inbox', page: { kind: 'home' } },
  {
    label: 'Pull requests',
    icon: 'git-pull-request',
    page: { kind: 'pull-requests' },
  },
  { label: 'Scheduled', icon: 'clock', page: { kind: 'scheduled' } },
  {
    label: 'All missions',
    icon: 'layers',
    page: { kind: 'missions', layout: 'board' },
  },
];

const SETTINGS = {
  label: 'Settings',
  icon: 'settings',
  page: { kind: 'settings', section: 'general' },
} as const;

function NavRow({
  label,
  icon,
  page,
  count = 0,
}: (typeof ENTRIES)[number] & { count?: number }) {
  const current = useUi((ui) => ui.missionPage.kind === page.kind);
  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      className={cn(
        ROW,
        'h-control-md items-center gap-2.5 text-sm font-medium text-fg-2 aria-[current=page]:text-fg-1',
      )}
      onClick={() => openMissionPage(page)}
    >
      <Icon name={icon} size={15} />
      <span className="flex-1">{label}</span>
      {count ? (
        <span aria-hidden="true" className="text-xs text-warning-text">
          {count}
        </span>
      ) : null}
    </button>
  );
}

function MissionRow({ mission, repos }: { mission: Mission; repos: Repo[] }) {
  const current = useUi(({ missionPage }) => isOnPage(mission, missionPage));
  return (
    <div className="group relative">
      <button
        type="button"
        title={missionRepoNames(mission, repos)}
        aria-current={current ? 'page' : undefined}
        className={cn(ROW, 'gap-2.5 py-1.5 group-hover:bg-hover')}
        onClick={() => openMission(mission.id)}
      >
        <MissionIcon mission={mission} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-fg-1">
            {mission.title}
          </span>
          <span className="block truncate text-xs text-fg-3">
            {missionLine(mission)}
          </span>
        </span>
        <span className="self-center">
          <MissionRepos mission={mission} repos={repos} />
        </span>
      </button>
      <MissionRowMenu
        mission={mission}
        className="absolute inset-y-0 right-1.5 flex items-center opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 has-[[role=menu]]:opacity-100"
      />
    </div>
  );
}

function toggleGroup(status: MissionStatus) {
  setUi(({ unfoldedGroups }) => ({
    unfoldedGroups: unfoldedGroups.includes(status)
      ? unfoldedGroups.filter((unfolded) => unfolded !== status)
      : [...unfoldedGroups, status],
  }));
}

function GroupSection({
  group: { label, status, missions, rows, unfolded },
  repos,
}: {
  group: SidebarGroup;
  repos: Repo[];
}) {
  const hidden = missions.length - rows.length;
  return (
    <section>
      <h2 className="m-0 px-2 pt-3.5 pb-1 text-xs font-medium text-fg-3">
        {label} <span className="ml-0.5">{missions.length}</span>
      </h2>
      {rows.map((mission) => (
        <MissionRow key={mission.id} mission={mission} repos={repos} />
      ))}
      {hidden || unfolded ? (
        <button
          type="button"
          className={cn(ROW, 'py-1 pl-8.5 text-xs text-fg-3 hover:text-fg-1')}
          onClick={() => toggleGroup(status)}
        >
          {unfolded ? 'Show fewer' : `Show ${hidden} more`}
        </button>
      ) : null}
    </section>
  );
}

export function MissionSidebar({
  state,
  missions,
  children,
}: {
  state: AppState;
  missions: Mission[];
  children?: ReactNode;
}) {
  const page = useUi((ui) => ui.missionPage);
  const unfoldedGroups = useUi((ui) => ui.unfoldedGroups);
  const needsYou = missions.filter(
    ({ status }) => status === 'needs-you',
  ).length;
  return (
    <aside className="flex w-sidebar flex-none flex-col bg-frame">
      <div
        className={cn(
          'flex h-12 flex-none items-center justify-end px-2',
          DRAG_REGION,
        )}
      >
        <IconButton
          icon="panel-left"
          label="Hide sidebar"
          size="sm"
          className={NO_DRAG}
          onClick={() => setUi({ sidebar: false })}
        />
      </div>
      <nav aria-label="Pages" className="flex flex-col gap-px px-2">
        <button
          type="button"
          aria-label="Search"
          className={cn(
            ROW,
            'h-control-md items-center gap-2.5 text-sm font-medium text-fg-2',
          )}
          onClick={() => setUi({ palette: 'all' })}
        >
          <Icon name="search" size={15} />
          <span className="flex-1">Search</span>
          <Kbd>⌘K</Kbd>
        </button>
        {ENTRIES.map((entry) => (
          <NavRow
            key={entry.label}
            {...entry}
            count={entry.page.kind === 'home' ? needsYou : 0}
          />
        ))}
      </nav>
      <nav
        aria-label="Missions"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
      >
        {sidebarGroups(missions, page, unfoldedGroups).map((group) => (
          <GroupSection key={group.status} group={group} repos={state.repos} />
        ))}
        {missions.length ? null : (
          <p className="m-0 px-2 py-4 text-xs text-fg-3">
            Your missions will show here, with the ones that need you first.
          </p>
        )}
      </nav>
      {children}
      <div className="flex items-center gap-1 p-2">
        <NavRow {...SETTINGS} />
        <UsageMenu state={state} />
      </div>
    </aside>
  );
}
