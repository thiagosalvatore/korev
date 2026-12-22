import type { AppState } from '../../../shared/model';
import { NotBuiltYet, Page } from '../Page';

export interface PullRequestPageProps {
  state: AppState;
  repoId: string;
  number: number;
}

export function PullRequestPage({ number }: PullRequestPageProps) {
  return (
    <Page title={`Pull request #${number}`}>
      <NotBuiltYet />
    </Page>
  );
}
