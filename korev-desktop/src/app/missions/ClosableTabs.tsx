import type { ReactNode } from 'react';
import { cn, Icon, LoadingRing, type IconName } from '../../design-system';

export interface ClosableTab {
  key: string;
  label: string;
  icon?: IconName;
  running?: boolean;
  problem?: string;
  onClose?: () => void;
}

export function ClosableTabs({
  label,
  tabs,
  selected,
  onSelect,
  children,
}: {
  label: string;
  tabs: ClosableTab[];
  selected: string;
  onSelect: (key: string) => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-[38px] flex-none items-stretch border-b border-border-1 px-1.5">
      <div
        role="tablist"
        aria-label={label}
        className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none]"
      >
        {tabs.map((tab) => (
          <div
            key={tab.key}
            className="group relative flex flex-none items-stretch"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab.key === selected}
              className={cn(
                'flex cursor-pointer items-center gap-1.5 border-0 bg-transparent px-2.5 text-sm font-medium text-fg-3 hover:text-fg-1 aria-selected:text-fg-1 aria-selected:after:absolute aria-selected:after:inset-x-2 aria-selected:after:bottom-0 aria-selected:after:h-0.5 aria-selected:after:bg-accent',
                tab.onClose && 'pr-1',
              )}
              onClick={() => onSelect(tab.key)}
            >
              {tab.running ? <LoadingRing size={13} /> : null}
              {tab.icon && !tab.running ? (
                <Icon name={tab.icon} size={13} />
              ) : null}
              <span className="max-w-40 truncate">{tab.label}</span>
              {tab.problem ? (
                <span title={tab.problem} aria-label={tab.problem} role="img">
                  <Icon
                    name="triangle-alert"
                    size={13}
                    className="text-danger-text"
                  />
                </span>
              ) : null}
            </button>
            {tab.onClose ? (
              <button
                type="button"
                aria-label={`Close ${tab.label}`}
                className="my-auto mr-1 flex size-5 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-fg-4 opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-fg-1 focus-visible:opacity-100"
                onClick={tab.onClose}
              >
                <Icon name="x" size={12} />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}
