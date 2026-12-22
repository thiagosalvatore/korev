import type { Mission } from '../../shared/missions';
import type { Repo } from '../../shared/model';
import { MissionCard } from './MissionCard';
import { Page } from './Page';

export function AllMissionsPage({
  missions,
  repos,
}: {
  missions: Mission[];
  repos: Repo[];
}) {
  return (
    <Page title="All missions">
      <div className="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(262px,1fr))] gap-3 overflow-y-auto p-5">
        {missions.map((mission) => (
          <MissionCard key={mission.id} mission={mission} repos={repos} />
        ))}
      </div>
    </Page>
  );
}
