import type { Mission } from '../../../shared/missions';
import type { AppState } from '../../../shared/model';
import { NotBuiltYet, Page } from '../Page';

export interface ReviewPageProps {
  state: AppState;
  mission: Mission;
}

export function ReviewPage({ mission }: ReviewPageProps) {
  return (
    <Page title={`Review ${mission.title}`}>
      <NotBuiltYet />
    </Page>
  );
}
