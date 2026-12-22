import { useState } from 'react';
import type { Mission } from '../../shared/missions';
import type { AppState } from '../../shared/model';
import type { MissionRoute } from '../ui-store';
import { Page } from './Page';
import { StartBox } from './StartBox';

type HomeRoute = Extract<MissionRoute, { kind: 'home' }>;

export interface HomePageProps {
  state: AppState;
  missions: Mission[];
  start: HomeRoute;
}

function useRestartKey(start: HomeRoute): number {
  const [seen, setSeen] = useState({ start, times: 0 });
  if (seen.start === start) return seen.times;
  setSeen({ start, times: seen.times + 1 });
  return seen.times + 1;
}

export function HomePage({ state, start }: HomePageProps) {
  const restartKey = useRestartKey(start);
  return (
    <Page>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 pt-3 pb-10">
        <h1 className="m-0 mb-5 type-h2 text-fg-1">What do you want to do?</h1>
        <StartBox key={restartKey} state={state} start={start} />
      </div>
    </Page>
  );
}
