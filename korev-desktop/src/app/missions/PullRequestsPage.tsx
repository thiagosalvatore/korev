import type { AppState } from '../../shared/model';
import { NotBuiltYet, Page } from './Page';

export function PullRequestsPage(_props: { state: AppState }) {
  return (
    <Page title="Pull requests">
      <NotBuiltYet />
    </Page>
  );
}
