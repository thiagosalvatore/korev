import type { Mission } from '../../shared/missions';
import { ChatAndWork } from './ChatAndWork';
import { NotBuiltYet, Page } from './Page';

export function MissionPage({ mission }: { mission: Mission | undefined }) {
  if (!mission)
    return (
      <Page title="Mission">
        <p className="m-0 p-5 text-sm text-fg-3">This mission is gone.</p>
      </Page>
    );
  return (
    <Page title={mission.title}>
      <ChatAndWork chat={<NotBuiltYet />} work={<NotBuiltYet />} />
    </Page>
  );
}
