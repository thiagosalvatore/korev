import type { ReactNode } from 'react';
import { cn, Icon, IconButton, Kbd, type IconName } from '../../design-system';
import { findMission, type Mission } from '../../shared/missions';
import type { Repo } from '../../shared/model';
import { DRAG_REGION, NO_DRAG } from '../layout';
import { setUi, useUi, type MissionRoute } from '../ui-store';
import { MISSION_GROUPS, missionLine } from '../../shared/mission-labels';
import { MissionIcon } from './MissionIcon';
import { MissionRepos } from './MissionRepos';
import { openMission, openMissionPage } from './navigation';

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
  const current = useUi(
    ({ missionPage }) =>
      missionPage.kind === 'mission' &&
      findMission([mission], missionPage.id) !== undefined,
  );
  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      className={cn(ROW, 'gap-2.5 py-1.5')}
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
  );
}

export function MissionSidebar({
  missions,
  repos,
  children,
}: {
  missions: Mission[];
  repos: Repo[];
  children?: ReactNode;
}) {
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
        {MISSION_GROUPS.map(({ label, status }) => {
          const group = missions.filter((mission) => mission.status === status);
          if (!group.length) return null;
          return (
            <section key={status}>
              <h2 className="m-0 px-2 pt-3.5 pb-1 text-xs font-medium text-fg-3">
                {label} <span className="ml-0.5">{group.length}</span>
              </h2>
              {group.map((mission) => (
                <MissionRow key={mission.id} mission={mission} repos={repos} />
              ))}
            </section>
          );
        })}
      </nav>
      {children}
      <div className="p-2">
        <NavRow {...SETTINGS} />
      </div>
    </aside>
  );
}
