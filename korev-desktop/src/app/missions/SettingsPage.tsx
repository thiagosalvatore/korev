import type { AppState } from '../../shared/model';
import { NotBuiltYet, Page } from './Page';

export interface SettingsPageProps {
  state: AppState;
  section: string;
}

export function SettingsPage(_props: SettingsPageProps) {
  return (
    <Page title="Settings">
      <NotBuiltYet />
    </Page>
  );
}
