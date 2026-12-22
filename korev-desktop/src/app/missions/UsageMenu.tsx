import { useCallback, useRef, useState } from 'react';
import { Button, cn } from '../../design-system';
import {
  AGENT_LABELS,
  type AgentKind,
  type AppState,
} from '../../shared/model';
import { accountName } from '../chat/ClaudeAccountPicker';
import { isCurrent, LimitRow } from '../chat/ContextMeter';
import { PANEL, useDismiss } from '../ui/Menu';

function currentUsage({ planLimits, settings }: AppState) {
  const now = Date.now();
  return Object.entries(planLimits)
    .map(([key, limits]) => {
      const [agent, account] = key.split(':');
      const label = AGENT_LABELS[agent as AgentKind];
      return {
        key,
        label:
          account && settings.claudeAccounts.length
            ? `${label} · ${accountName(settings, account)}`
            : label,
        limits: limits.filter((limit) => isCurrent(limit, now)),
      };
    })
    .filter(({ limits }) => limits.length);
}

export function UsageMenu({ state }: { state: AppState }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(root, open, close);
  const usage = currentUsage(state);
  if (!usage.length) return null;
  const highest = Math.max(
    ...usage.flatMap(({ limits }) =>
      limits.map(({ usedPercent }) => usedPercent),
    ),
  );
  return (
    <div ref={root} className="relative">
      <Button
        size="sm"
        variant="ghost"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Usage {Math.round(highest)}%
      </Button>
      {open ? (
        <div
          role="dialog"
          aria-label="Usage"
          className={cn(
            PANEL,
            'right-0 bottom-[calc(100%+4px)] flex w-60 flex-col gap-4 p-3',
          )}
        >
          {usage.map(({ key, label, limits }) => (
            <section key={key} className="flex flex-col gap-3">
              <h2 className="m-0 text-sm font-medium text-fg-1">{label}</h2>
              {limits.map((limit) => (
                <LimitRow key={limit.label} limit={limit} />
              ))}
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}
