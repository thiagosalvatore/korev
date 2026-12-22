import type { AppState } from '../../shared/model';
import { NotBuiltYet, Page } from './Page';

export function ScheduledPage(_props: { state: AppState }) {
  return (
    <Page title="Scheduled">
      <NotBuiltYet />
    </Page>
  );
}
