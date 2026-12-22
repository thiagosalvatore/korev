import { useState } from 'react';
import { Button, Icon } from '../../../design-system';
import {
  COST_LIMIT_STEP,
  costLimitOf,
  costText,
  limitText,
  missionCost,
  type CostLimitAnswer,
} from '../../../shared/mission-cost';
import { STOPPED_AT_LIMIT } from '../../../shared/mission-labels';
import type { MissionPause, Workspace } from '../../../shared/model';
import { api } from '../../bridge';
import { reportFailure } from '../../ui/toast';

const ANSWERS: {
  answer: CostLimitAnswer;
  label: string;
  variant: 'primary' | 'secondary' | 'ghost';
}[] = [
  {
    answer: 'add',
    label: `Add ${limitText(COST_LIMIT_STEP)} and continue`,
    variant: 'primary',
  },
  {
    answer: 'no-limit',
    label: 'Continue without a limit',
    variant: 'secondary',
  },
  { answer: 'stop', label: 'Stop here', variant: 'ghost' },
];

interface CostLimitProps {
  pause: MissionPause;
  workspaces: Workspace[];
}

export function CostLimitQuestion({ pause, workspaces }: CostLimitProps) {
  const isStopped = pause.by === 'stopped-at-limit';
  const [isAnswering, setAnswering] = useState(false);
  const cost = missionCost(workspaces);
  const limit = costLimitOf(workspaces[0]) ?? 0;
  return (
    <div className="flex flex-col items-start gap-2.5 text-sm">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-fg-1">
          {isStopped
            ? STOPPED_AT_LIMIT
            : `This mission reached the ${limitText(limit)} limit you set`}
        </span>
        <span className="text-fg-2">
          All agents are paused and their work is saved. Cost until now:{' '}
          {costText(cost)}. One turn can go over the limit.
          {cost.isPartial
            ? ' Some turns did not report a cost. Codex and Antigravity never do.'
            : ''}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {ANSWERS.filter(({ answer }) => !(isStopped && answer === 'stop')).map(
          ({ answer, label, variant }) => (
            <Button
              key={answer}
              size="sm"
              variant={variant}
              disabled={isAnswering}
              onClick={() => {
                setAnswering(true);
                void api
                  .answerCostLimit(workspaces[0].id, answer)
                  .then(reportFailure)
                  .finally(() => setAnswering(false));
              }}
            >
              {label}
            </Button>
          ),
        )}
      </div>
    </div>
  );
}

export function CostLimitBar(props: CostLimitProps) {
  return (
    <div className="mb-2 flex gap-2.5 rounded-lg bg-raised px-3.5 py-3">
      <Icon
        name="circle-pause"
        size={15}
        className="mt-0.5 flex-none text-fg-3"
      />
      <CostLimitQuestion {...props} />
    </div>
  );
}
