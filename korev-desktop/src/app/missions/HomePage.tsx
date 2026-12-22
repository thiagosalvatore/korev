import type { Mission } from '../../shared/missions';
import type { AppState } from '../../shared/model';
import type { MissionRoute } from '../ui-store';
import { NotBuiltYet, Page } from './Page';

export interface HomePageProps {
  state: AppState;
  missions: Mission[];
  start: Extract<MissionRoute, { kind: 'home' }>;
}

export function HomePage(_props: HomePageProps) {
  return (
    <Page title="Home">
      <NotBuiltYet />
    </Page>
  );
}
