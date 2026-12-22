import { useEffect, useState } from 'react';
import type { Mission } from '../../shared/missions';
import type { AppState } from '../../shared/model';
import type { MissionRoute } from '../ui-store';
import { openMissionPage } from './navigation';
import { Page } from './Page';
import { StartBox } from './StartBox';

type HomeRoute = Extract<MissionRoute, { kind: 'home' }>;

export interface HomePageProps {
  state: AppState;
  missions: Mission[];
  start: HomeRoute;
}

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

export function HomePage({ state, start }: HomePageProps) {
  const request = useStartRequest(start);
  return (
    <Page>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 pt-3 pb-10">
        <h1 className="m-0 mb-5 type-h2 text-fg-1">What do you want to do?</h1>
        <StartBox key={request.id} state={state} start={request.start} />
      </div>
    </Page>
  );
}
