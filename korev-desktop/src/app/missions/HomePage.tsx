import { useEffect, useState } from 'react';
import { timeAgo } from '../../shared/format';
import { missionLine } from '../../shared/mission-labels';
import { finishedAt, type Mission } from '../../shared/missions';
import type { AppState, Repo } from '../../shared/model';
import type { MissionRoute } from '../ui-store';
import { AddedRepositories } from './AddedRepositories';
import { HomeSection } from './HomeSection';
import { MissionCard } from './MissionCard';
import { MissionIcon } from './MissionIcon';
import { MissionRepos } from './MissionRepos';
import { NeedsYouItem, ReadyItem } from './NeedsYou';
import { openMission, openMissionPage } from './navigation';
import { Page } from './Page';
import { StartBox } from './StartBox';

type HomeRoute = Extract<MissionRoute, { kind: 'home' }>;

interface MissionsProps {
  state: AppState;
  missions: Mission[];
}

export interface HomePageProps extends MissionsProps {
  start: HomeRoute;
}

const WORKING_SHOWN = 3;
const FINISHED_SHOWN = 5;

const PLAIN_HOME: HomeRoute = { kind: 'home' };

function asksForSomething({ mode, repoIds, worksAlone }: HomeRoute): boolean {
  return Boolean(mode || repoIds?.length || worksAlone);
}

function useStartRequest(start: HomeRoute) {
  const [request, setRequest] = useState({ start, id: 0 });
  const isNew = asksForSomething(start) && start !== request.start;
  const current = isNew ? { start, id: request.id + 1 } : request;
  if (isNew) setRequest(current);
  useEffect(() => {
    if (asksForSomething(start)) openMissionPage(PLAIN_HOME);
  }, [start]);
  return current;
}

function startOfYesterday(): string {
  const day = new Date();
  day.setDate(day.getDate() - 1);
  day.setHours(0, 0, 0, 0);
  return day.toISOString();
}

function finishedSinceYesterday(state: AppState, missions: Mission[]) {
  const since = startOfYesterday();
  return missions
    .map((mission) => ({ mission, at: finishedAt(state, mission) ?? '' }))
    .filter(({ at }) => at >= since)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, FINISHED_SHOWN);
}

function FinishedRow({
  mission,
  at,
  repos,
}: {
  mission: Mission;
  at: string;
  repos: Repo[];
}) {
  return (
    <button
      type="button"
      className="-mx-2 flex w-[calc(100%+16px)] cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent px-2 py-1.5 text-left hover:bg-hover"
      onClick={() => openMission(mission.id)}
    >
      <MissionIcon mission={mission} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-fg-2">
          {mission.title}
        </span>
        <span className="block truncate text-xs text-fg-3">
          {missionLine(mission)} · {timeAgo(at)}
        </span>
      </span>
      <MissionRepos mission={mission} repos={repos} />
    </button>
  );
}

function RunningAndFinished({ state, missions }: MissionsProps) {
  const working = missions.filter(({ status }) => status === 'working');
  const finished = finishedSinceYesterday(state, missions);
  const hidden = working.length - WORKING_SHOWN;
  return (
    <aside
      aria-label="Running and finished work"
      className="flex min-w-0 flex-col gap-8 @4xl:pt-12"
    >
      <HomeSection
        title="Working now"
        count={working.length}
        link={{
          label: 'Open the board',
          open: () => openMissionPage({ kind: 'missions', layout: 'board' }),
        }}
      >
        <div className="mt-2.5 flex flex-col gap-2.5">
          {working.slice(0, WORKING_SHOWN).map((mission) => (
            <MissionCard key={mission.id} state={state} mission={mission} />
          ))}
        </div>
        {working.length ? null : (
          <p className="m-0 text-sm text-fg-2">No agent is working.</p>
        )}
        {hidden > 0 ? (
          <p className="mt-2.5 mb-0 text-xs text-fg-3">
            {hidden} more on the board
          </p>
        ) : null}
      </HomeSection>
      <HomeSection
        title="Since yesterday"
        link={{
          label: 'All history',
          open: () => openMissionPage({ kind: 'missions', layout: 'list' }),
        }}
      >
        {finished.map(({ mission, at }) => (
          <FinishedRow
            key={mission.id}
            mission={mission}
            at={at}
            repos={state.repos}
          />
        ))}
        {finished.length ? null : (
          <p className="m-0 text-sm text-fg-2">Nothing finished yet.</p>
        )}
      </HomeSection>
    </aside>
  );
}

function WaitingForYou({ state, missions }: MissionsProps) {
  const needsYou = missions.filter(({ status }) => status === 'needs-you');
  const ready = missions.filter(({ status }) => status === 'ready-to-merge');
  return (
    <>
      <HomeSection
        title={needsYou.length ? 'Needs you' : 'Nothing needs you'}
        count={needsYou.length}
      >
        {needsYou.map((mission) => (
          <NeedsYouItem key={mission.id} state={state} mission={mission} />
        ))}
        {needsYou.length ? null : (
          <p className="m-0 text-sm text-fg-2">
            Korev tells you when a mission needs an answer.
          </p>
        )}
      </HomeSection>
      {ready.length ? (
        <HomeSection title="Ready to merge" count={ready.length}>
          {ready.map((mission) => (
            <ReadyItem key={mission.id} state={state} mission={mission} />
          ))}
        </HomeSection>
      ) : null}
    </>
  );
}

export function HomePage({ state, missions, start }: HomePageProps) {
  const request = useStartRequest(start);
  return (
    <Page>
      <div className="@container min-h-0 flex-1 overflow-y-auto px-8 pt-3 pb-10">
        <div className="mx-auto grid max-w-[1760px] grid-cols-[minmax(0,1fr)] items-start gap-8 @4xl:grid-cols-[minmax(0,1fr)_clamp(300px,28%,430px)] @4xl:gap-12">
          <div className="flex min-w-0 flex-col gap-8">
            <div>
              <h1 className="m-0 mb-5 type-h2 text-fg-1">
                What do you want to do?
              </h1>
              <StartBox key={request.id} state={state} start={request.start} />
            </div>
            <AddedRepositories state={state} />
            <WaitingForYou state={state} missions={missions} />
          </div>
          <RunningAndFinished state={state} missions={missions} />
        </div>
      </div>
    </Page>
  );
}
