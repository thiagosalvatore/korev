import { useState } from 'react';
import { Button, Icon, Input, Select } from '../../design-system';
import {
  COORDINATOR_HINT,
  KEEP_PLANNING_HINT,
  LANES_LEGEND,
  laneDrafts,
  lanesToSplit,
  planLanes,
  splitLabel,
  type ChatItem,
  type LaneDraft,
  type LaneRepo,
  type PermissionResponse,
  type PermissionStatus,
  type PlanLane,
} from '../../shared/model';
import { planFileName } from '../../shared/message';
import { toast } from '../ui/toast';
import { copyMarkdown, Markdown } from './Markdown';
import { PlanChip } from './PlanChip';

type PermissionItem = Extract<ChatItem, { kind: 'permission' }>;

export interface PermissionCardProps {
  item: PermissionItem;
  laneRepos?: LaneRepo[];
  awayFromChat?: boolean;
  autoFocus?: boolean;
  onRespond(response: PermissionResponse): void;
  onHandoff?(): void;
}

const CHANGE_PLAN_AWAY_HINT =
  'To change the plan, open the mission and send feedback.';

const STATUS_LABELS: Record<Exclude<PermissionStatus, 'pending'>, string> = {
  allowed: 'Approved',
  denied: 'Denied',
  expired: 'No longer waiting',
  'handed-off': 'Handed off to a new tab',
};

function ResolvedPlan({ plan, summary }: { plan: string; summary: string }) {
  return (
    <PlanChip
      name={planFileName(plan)}
      markdown={plan}
      className="flex min-w-0 items-center gap-2 rounded-sm border-0 bg-transparent p-0 text-fg-3 hover:text-fg-1"
    >
      <span className="font-medium text-fg-2">Plan</span>
      <Icon name="file-text" size={13} />
      <span className="truncate font-mono text-xs">{summary}</span>
    </PlanChip>
  );
}

function Resolved({ item }: { item: PermissionItem }) {
  const label = item.status === 'pending' ? '' : STATUS_LABELS[item.status];
  return (
    <div className="flex items-center gap-2 px-1.5 text-sm text-fg-3">
      <Icon
        name={item.status === 'allowed' ? 'circle-check' : 'circle-slash'}
        size={13}
      />
      {item.plan !== null ? (
        <ResolvedPlan plan={item.plan} summary={item.summary} />
      ) : (
        <>
          <span className="font-medium text-fg-2">
            {item.questions ? 'Question' : item.tool}
          </span>
          <span className="truncate font-mono text-xs">{item.summary}</span>
        </>
      )}
      <span className="text-xs">· {label}</span>
    </div>
  );
}

function Shell({
  title,
  icon,
  children,
}: {
  title: string;
  icon: 'shield-question' | 'list-checks' | 'message-circle-question';
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={title}
      className="rounded-lg border border-warning/40 bg-surface p-3.5 shadow-1"
    >
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg-1">
        <Icon name={icon} size={15} className="text-warning-text" />
        {title}
      </div>
      {children}
    </div>
  );
}

function ToolApproval({
  item,
  awayFromChat,
  autoFocus = !awayFromChat,
  onRespond,
}: PermissionCardProps) {
  return (
    <Shell title={`Allow ${item.tool}?`} icon="shield-question">
      {item.detail ? (
        <pre className="m-0 mb-3 max-h-56 overflow-auto rounded-md border border-border-1 bg-inset p-2 font-mono text-xs whitespace-pre-wrap text-fg-2">
          {item.detail}
        </pre>
      ) : null}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="primary"
          autoFocus={autoFocus}
          onClick={() => onRespond({ allow: true })}
        >
          Allow
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onRespond({ allow: false })}
        >
          Deny
        </Button>
      </div>
    </Shell>
  );
}

function LaneList({
  drafts,
  repos,
  onChange,
}: {
  drafts: LaneDraft[];
  repos: LaneRepo[];
  onChange(drafts: LaneDraft[]): void;
}) {
  const repoOptions = repos.map((repo) => ({
    value: repo.id,
    label: repo.name,
  }));
  const update = (index: number, change: Partial<LaneDraft>) =>
    onChange(
      drafts.map((draft, at) =>
        at === index ? { ...draft, ...change } : draft,
      ),
    );
  return (
    <fieldset className="m-0 mb-3 flex flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 text-sm font-medium text-fg-1">
        {LANES_LEGEND}
      </legend>
      {drafts.map((draft, index) => (
        <div key={index} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.split}
            aria-label={`Split off ${draft.name}`}
            onChange={(event) => update(index, { split: event.target.checked })}
          />
          <Input
            aria-label="Lane name"
            value={draft.name}
            disabled={!draft.split}
            className="flex-1"
            onChange={(event) => update(index, { name: event.target.value })}
          />
          {draft.repoId ? (
            <Select
              ariaLabel={`Repository for ${draft.name}`}
              options={repoOptions}
              value={draft.repoId}
              disabled={!draft.split}
              onChange={(repoId) => update(index, { repoId })}
            />
          ) : null}
        </div>
      ))}
      {drafts.every((draft) => draft.split) ? (
        <p className="m-0 text-xs text-fg-3">{COORDINATOR_HINT}</p>
      ) : null}
    </fieldset>
  );
}

export interface PlanReviewProps {
  plan: string;
  showPlan: boolean;
  laneRepos?: LaneRepo[];
  awayFromChat?: boolean;
  onApprove(lanes: PlanLane[], unattended?: boolean): void;
  onHandoff?(): void;
}

export function PlanReview({
  plan,
  showPlan,
  laneRepos = [],
  awayFromChat,
  onApprove,
  onHandoff,
}: PlanReviewProps) {
  const lanes = planLanes(plan, laneRepos.length ? 1 : 2);
  const [drafts, setDrafts] = useState(() => laneDrafts(lanes, laneRepos));
  const split = lanesToSplit(drafts);
  return (
    <Shell title="Plan ready for review" icon="list-checks">
      {showPlan ? (
        <div className="mb-3 max-h-96 overflow-auto rounded-md border border-border-1 bg-raised p-3">
          <Markdown text={plan} />
        </div>
      ) : null}
      {lanes.length ? (
        <LaneList drafts={drafts} repos={laneRepos} onChange={setDrafts} />
      ) : null}
      <p className="m-0 mb-2 text-xs text-fg-3">
        {awayFromChat ? CHANGE_PLAN_AWAY_HINT : KEEP_PLANNING_HINT}
      </p>
      <div className="flex gap-2">
        {split.length ? (
          <Button
            size="sm"
            variant="primary"
            icon="git-fork"
            onClick={() => onApprove(split)}
          >
            {splitLabel(split.length)}
          </Button>
        ) : null}
        {split.length ? (
          <Button
            size="sm"
            variant="secondary"
            icon="moon"
            title="Each lane starts without plan mode or questions and ends in a draft pull request"
            onClick={() => onApprove(split, true)}
          >
            Split off unattended
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={split.length ? 'secondary' : 'primary'}
          icon="check"
          onClick={() => onApprove([])}
        >
          {lanes.length ? 'Approve here' : 'Approve plan'}
        </Button>
        {onHandoff ? (
          <Button
            size="sm"
            variant="secondary"
            icon="forward"
            title="Implement this plan in a new tab, with a fresh context"
            onClick={onHandoff}
          >
            Hand off
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          icon="copy"
          onClick={async () => {
            await copyMarkdown(plan);
            toast('Copied the plan');
          }}
        >
          Copy plan
        </Button>
      </div>
    </Shell>
  );
}

function PlanApproval({
  item,
  laneRepos,
  awayFromChat,
  onRespond,
  onHandoff,
}: PermissionCardProps) {
  return (
    <PlanReview
      awayFromChat={awayFromChat}
      plan={item.plan ?? ''}
      showPlan
      laneRepos={laneRepos}
      onHandoff={onHandoff}
      onApprove={(lanes, unattended) =>
        onRespond({ allow: true, lanes, unattended })
      }
    />
  );
}

export function PermissionCard(props: PermissionCardProps) {
  const { item } = props;
  if (item.status !== 'pending') return <Resolved item={item} />;
  if (item.plan !== null) return <PlanApproval {...props} />;
  if (item.questions) return null;
  return <ToolApproval {...props} />;
}
