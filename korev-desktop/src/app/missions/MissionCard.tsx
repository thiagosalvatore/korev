import type { ReactNode } from 'react';
import { cn } from '../../design-system';
import type { Mission } from '../../shared/missions';
import type { Repo } from '../../shared/model';
import { missionLine } from '../../shared/mission-labels';
import { MissionProgress } from './MissionProgress';
import { MissionRepos } from './MissionRepos';
import { openMission } from './navigation';

export function MissionCard({
  mission,
  repos,
  children,
}: {
  mission: Mission;
  repos: Repo[];
  children?: ReactNode;
}) {
  return (
    <article
      className={cn(
        'relative flex flex-col gap-2 rounded-lg border bg-surface p-3.5 hover:bg-raised',
        mission.status === 'needs-you'
          ? 'border-warning/50'
          : 'border-transparent',
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-sm font-semibold text-fg-1 after:absolute after:inset-0 after:rounded-lg focus-visible:shadow-none focus-visible:after:shadow-focus"
          onClick={() => openMission(mission.id)}
        >
          {mission.title}
        </button>
        <MissionRepos mission={mission} repos={repos} />
      </div>
      <p className="m-0 line-clamp-2 text-sm text-fg-2">
        {missionLine(mission)}
      </p>
      <MissionProgress tasks={mission.tasks} />
      {children ? (
        <div className="relative z-1 flex items-center gap-2">{children}</div>
      ) : null}
    </article>
  );
}
