import { useState } from 'react';
import {
  Button,
  cn,
  Input,
  LoadingRing,
  Select,
  Tabs,
} from '../../design-system';
import { timeAgo } from '../../shared/format';
import { inStatusOrder, missionLine } from '../../shared/mission-labels';
import {
  finishedAt,
  isLaneFolder,
  type Mission,
  type MissionStatus,
} from '../../shared/missions';
import type { AppState } from '../../shared/model';
import { NO_DRAG } from '../layout';
import type { MissionsLayout } from '../ui-store';
import { MissionCard } from './MissionCard';
import { MissionIcon } from './MissionIcon';
import { openMission, openMissionPage } from './navigation';
import { Page } from './Page';
import { SideBySide } from './SideBySide';

interface AllMissionsProps {
  state: AppState;
  missions: Mission[];
}

interface MissionFilter {
  text: string;
  repoId: string;
  folder: string;
}

const LAYOUTS: { id: MissionsLayout; label: string }[] = [
  { id: 'board', label: 'Board' },
  { id: 'list', label: 'List' },
  { id: 'side-by-side', label: 'Side by side' },
];

const NO_FILTER: MissionFilter = { text: '', repoId: '', folder: '' };
const HISTORY_ON_BOARD = 6;
const HISTORY_IN_LIST = 50;

const WORKING_ORDER: MissionStatus[] = [
  'working',
  'in-review',
  'waiting',
  'idle',
];
const DONE_ORDER: MissionStatus[] = ['answered', 'idle', 'merged', 'archived'];

const COLUMNS: {
  label: string;
  dot?: string;
  order: MissionStatus[];
  holds(mission: Mission): boolean;
}[] = [
  {
    label: 'Needs you',
    dot: 'bg-warning',
    order: ['needs-you'],
    holds: ({ status }) => status === 'needs-you',
  },
  {
    label: 'Working',
    order: WORKING_ORDER,
    holds: ({ status, kind }) =>
      WORKING_ORDER.includes(status) &&
      !(kind === 'question' && status === 'idle'),
  },
  {
    label: 'Ready to merge',
    dot: 'bg-success',
    order: ['ready-to-merge'],
    holds: ({ status }) => status === 'ready-to-merge',
  },
  {
    label: 'Done',
    dot: 'bg-fg-4',
    order: DONE_ORDER,
    holds: ({ status, kind }) =>
      DONE_ORDER.includes(status) && !(kind === 'build' && status === 'idle'),
  },
];

function folderNames({
  workspaceFolders,
  workspaces,
}: AppState): Map<string, string> {
  return new Map(
    workspaceFolders
      .filter((folder) => !isLaneFolder(workspaces, folder))
      .map(({ id, name }) => [id, name]),
  );
}

function matching(
  { state, missions }: AllMissionsProps,
  { text, repoId, folder }: MissionFilter,
): Mission[] {
  const folders = folderNames(state);
  const repoNames = new Map(state.repos.map(({ id, name }) => [id, name]));
  const wanted = text.trim().toLowerCase();
  return missions.filter(
    (mission) =>
      [mission.title, ...mission.repoIds.map((id) => repoNames.get(id))]
        .join(' ')
        .toLowerCase()
        .includes(wanted) &&
      (!repoId || mission.repoIds.includes(repoId)) &&
      (!folder || folders.get(mission.folderId ?? '') === folder),
  );
}

function withoutGoneChoices(
  state: AppState,
  { text, repoId, folder }: MissionFilter,
): MissionFilter {
  const hasRepo = state.repos.some(({ id }) => id === repoId);
  const hasFolder = [...folderNames(state).values()].includes(folder);
  return {
    text,
    repoId: hasRepo ? repoId : '',
    folder: hasFolder ? folder : '',
  };
}

function missionCost({ workspaces }: Mission): number {
  return workspaces.reduce((sum, { costUsd = 0 }) => sum + costUsd, 0);
}

function dollars(cost: number): string {
  return cost ? `$${cost.toFixed(2)}` : '';
}

function FilterBar({
  state,
  open,
  filter,
  onChange,
}: {
  state: AppState;
  open: Mission[];
  filter: MissionFilter;
  onChange(filter: MissionFilter): void;
}) {
  const folders = [...new Set(folderNames(state).values())].sort();
  const cost = dollars(
    open.reduce((sum, mission) => sum + missionCost(mission), 0),
  );
  const count = `${open.length} open ${open.length === 1 ? 'mission' : 'missions'}`;
  return (
    <div className="flex flex-none items-center gap-2 border-b border-border-1 px-5 py-2">
      <Input
        type="search"
        className="w-60 min-w-0"
        aria-label="Filter missions"
        placeholder="Filter missions"
        value={filter.text}
        onChange={(event) => onChange({ ...filter, text: event.target.value })}
      />
      <Select
        className="min-w-0"
        ariaLabel="Repository"
        options={[
          { value: '', label: 'All repositories' },
          ...state.repos.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        value={filter.repoId}
        onChange={(repoId) => onChange({ ...filter, repoId })}
      />
      {folders.length ? (
        <Select
          className="min-w-0"
          ariaLabel="Folder"
          options={[{ value: '', label: 'All folders' }, ...folders]}
          value={filter.folder}
          onChange={(folder) => onChange({ ...filter, folder })}
        />
      ) : null}
      <span className="ml-auto flex-none text-xs text-fg-3">
        {[count, cost].filter(Boolean).join(' · ')}
      </span>
    </div>
  );
}

function Board({
  state,
  open,
  history,
}: {
  state: AppState;
  open: Mission[];
  history: Mission[];
}) {
  const shown = [...open, ...history.slice(0, HISTORY_ON_BOARD)];
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[repeat(4,minmax(262px,1fr))] gap-4 overflow-x-auto px-5 pt-3.5">
      {COLUMNS.map(({ label, dot, order, holds }) => {
        const cards = inStatusOrder(shown.filter(holds), order);
        const older = history.filter(holds).slice(HISTORY_ON_BOARD).length;
        return (
          <section
            key={label}
            aria-label={label}
            className="flex min-h-0 flex-col"
          >
            <h2 className="m-0 flex flex-none items-center gap-2 pb-2.5 text-sm font-medium text-fg-1">
              {dot ? (
                <span className={cn('size-1.5 rounded-full', dot)} />
              ) : (
                <LoadingRing size={11} className="text-fg-3" />
              )}
              {label}
              <span className="text-xs font-normal text-fg-3">
                {cards.length + older}
              </span>
            </h2>
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pb-5">
              {cards.map((mission) => (
                <MissionCard key={mission.id} state={state} mission={mission} />
              ))}
              {cards.length ? null : (
                <p className="m-0 text-sm text-fg-3">Nothing here</p>
              )}
              {older ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="self-start"
                  onClick={() =>
                    openMissionPage({ kind: 'missions', layout: 'list' })
                  }
                >
                  {older} more in the list
                </Button>
              ) : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

const CELL = 'border-b border-border-1 px-2 py-2.5 text-left font-normal';

function MissionTable({
  state,
  missions,
  label,
}: AllMissionsProps & { label: string }) {
  if (!missions.length)
    return <p className="m-0 px-2 py-3 text-sm text-fg-2">Nothing matches.</p>;
  const showCost = missions.some(missionCost);
  const repoNames = new Map(state.repos.map(({ id, name }) => [id, name]));
  return (
    <table
      aria-label={label}
      className="w-full table-fixed border-collapse text-sm text-fg-2"
    >
      <thead className="text-xs text-fg-3">
        <tr>
          <th className={cn(CELL, 'w-2/5')}>Mission</th>
          <th className={CELL}>Status</th>
          <th className={CELL}>Repository</th>
          <th className={cn(CELL, 'w-28')}>Started</th>
          {showCost ? <th className={cn(CELL, 'w-20')}>Cost</th> : null}
        </tr>
      </thead>
      <tbody>
        {missions.map((mission) => {
          const finished = finishedAt(state, mission);
          return (
            <tr key={mission.id}>
              <td className={CELL}>
                <button
                  type="button"
                  className="flex max-w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left font-medium text-fg-1 hover:underline"
                  onClick={() => openMission(mission.id)}
                >
                  <MissionIcon mission={mission} />
                  <span className="truncate">{mission.title}</span>
                </button>
              </td>
              <td className={cn(CELL, 'truncate')}>
                {missionLine(mission)}
                {finished ? ` · ${timeAgo(finished)}` : ''}
              </td>
              <td className={cn(CELL, 'truncate')}>
                {mission.repoIds
                  .flatMap((id) => repoNames.get(id) ?? [])
                  .join(' + ')}
              </td>
              <td className={CELL}>
                {mission.startedAt ? timeAgo(mission.startedAt) : ''}
              </td>
              {showCost ? (
                <td className={CELL}>{dollars(missionCost(mission))}</td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function List({
  state,
  open,
  history,
}: {
  state: AppState;
  open: Mission[];
  history: Mission[];
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? history : history.slice(0, HISTORY_IN_LIST);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-8">
      <MissionTable
        label="Open missions"
        state={state}
        missions={inStatusOrder(open)}
      />
      <h2 className="mt-8 mb-1 text-sm font-semibold text-fg-1">History</h2>
      <MissionTable label="History" state={state} missions={shown} />
      {shown.length < history.length ? (
        <Button
          size="sm"
          variant="ghost"
          className="mt-2"
          onClick={() => setShowAll(true)}
        >
          Show {history.length - shown.length} more
        </Button>
      ) : null}
    </div>
  );
}

function newestHistoryFirst({ state, missions }: AllMissionsProps): Mission[] {
  const time = (mission: Mission) => finishedAt(state, mission) ?? '';
  return missions
    .filter(({ status }) => status === 'archived')
    .sort((a, b) => time(b).localeCompare(time(a)));
}

export function AllMissionsPage({
  state,
  missions,
  layout,
}: AllMissionsProps & { layout: MissionsLayout }) {
  const [chosen, setFilter] = useState(NO_FILTER);
  const filter = withoutGoneChoices(state, chosen);
  const shown = matching({ state, missions }, filter);
  const open = shown.filter(({ status }) => status !== 'archived');
  const history = newestHistoryFirst({ state, missions: shown });
  const Layout = layout === 'list' ? List : Board;
  return (
    <Page
      title="All missions"
      actions={
        <div className={cn('flex items-center gap-2', NO_DRAG)}>
          <Tabs
            variant="pill"
            tabs={LAYOUTS}
            value={layout}
            onChange={(id) =>
              openMissionPage({
                kind: 'missions',
                layout: id as MissionsLayout,
              })
            }
          />
          <Button
            size="sm"
            variant="primary"
            icon="plus"
            onClick={() => openMissionPage({ kind: 'home' })}
          >
            New mission
          </Button>
        </div>
      }
    >
      {layout === 'side-by-side' ? (
        <SideBySide state={state} missions={missions} />
      ) : (
        <>
          <FilterBar
            state={state}
            open={open}
            filter={filter}
            onChange={setFilter}
          />
          <Layout state={state} open={open} history={history} />
        </>
      )}
    </Page>
  );
}
