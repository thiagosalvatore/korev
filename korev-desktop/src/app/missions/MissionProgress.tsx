import { cn } from '../../design-system';
import type { MissionTask, MissionTaskStatus } from '../../shared/missions';

const COLORS: Record<MissionTaskStatus, string> = {
  done: 'bg-success',
  merged: 'bg-success',
  'ready-to-merge': 'bg-success',
  'in-review': 'bg-success',
  working: 'bg-running',
  'needs-you': 'bg-warning',
  stopped: 'bg-warning',
  failed: 'bg-danger',
  waiting: 'bg-active',
  paused: 'bg-active',
  idle: 'bg-active',
};

export function MissionProgress({ tasks }: { tasks: MissionTask[] }) {
  if (!tasks.length) return null;
  return (
    <div className="flex gap-0.5" aria-hidden="true">
      {tasks.map((task) => (
        <span
          key={task.id}
          className={cn('h-1 flex-1 rounded-full', COLORS[task.status])}
        />
      ))}
    </div>
  );
}
