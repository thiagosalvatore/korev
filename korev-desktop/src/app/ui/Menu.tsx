import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { cn, Icon, Input, Kbd, type IconName } from '../../design-system';
import { NO_DRAG } from '../layout';

export interface MenuItem {
  id: string;
  label: ReactNode;
  ariaLabel?: string;
  icon?: IconName;
  iconClassName?: string;
  hint?: string;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  section?: string;
  keepOpen?: boolean;
  searchText?: string;
  onSelect: () => void;
}

export interface MenuSearch {
  label: string;
  empty: string;
}

export interface MenuProps {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  items: MenuItem[];
  align?: 'left' | 'right';
  side?: 'top' | 'bottom';
  width?: number;
  label: string;
  search?: MenuSearch;
}

export const PANEL =
  'absolute z-50 max-h-[60vh] min-w-48 animate-fade-fast overflow-y-auto rounded-md bg-raised p-1 shadow-pop';

const POSITION_AREAS = {
  bottom: {
    left: '[position-area:bottom_span-right]',
    right: '[position-area:bottom_span-left]',
  },
  top: {
    left: '[position-area:top_span-right]',
    right: '[position-area:top_span-left]',
  },
} as const;

export function useDismiss(
  root: RefObject<HTMLElement | null>,
  open: boolean,
  dismiss: () => void,
) {
  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      dismiss();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', escape, true);
    };
  }, [root, open, dismiss]);
}

function matchingItems(items: MenuItem[], query: string): MenuItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = (item.searchText ?? '').toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function Menu({
  trigger,
  items,
  align = 'left',
  side = 'bottom',
  width,
  label,
  search,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);
  useDismiss(root, open, close);
  const visible = search ? matchingItems(items, query) : items;

  function choose(item: MenuItem) {
    if (!item.keepOpen) close();
    item.onSelect();
  }

  function onSearchKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    const first = visible.find((item) => !item.disabled);
    if (event.key !== 'Enter' || !first) return;
    event.preventDefault();
    choose(first);
  }

  useEffect(() => {
    if (open && root.current)
      panel.current?.showPopover?.({ source: root.current });
    if (open) searchBox.current?.focus();
  }, [open]);

  let lastSection: string | undefined;
  return (
    <div ref={root} className="relative inline-flex">
      {trigger({ open, toggle: () => (open ? close() : setOpen(true)) })}
      {open ? (
        <div
          ref={panel}
          popover="manual"
          role="menu"
          aria-label={label}
          className={cn(
            PANEL,
            'fixed inset-auto m-0 my-1 border-0 [position-try-fallbacks:flip-block]',
            NO_DRAG,
            POSITION_AREAS[side][align],
          )}
          style={width ? { width } : undefined}
        >
          {search ? (
            <Input
              type="search"
              icon="search"
              className="mb-1"
              aria-label={search.label}
              placeholder={search.label}
              ref={searchBox}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onSearchKey}
            />
          ) : null}
          {search && !visible.length ? (
            <div className="px-2 py-1.5 text-sm text-fg-3">{search.empty}</div>
          ) : null}
          {visible.map((item) => {
            const header =
              item.section && item.section !== lastSection
                ? item.section
                : null;
            lastSection = item.section;
            return (
              <div key={item.id}>
                {header ? (
                  <div className="px-2 pt-2 pb-1 type-overline text-fg-4">
                    {header}
                  </div>
                ) : null}
                <button
                  type="button"
                  role={item.keepOpen ? 'menuitemcheckbox' : 'menuitem'}
                  aria-checked={
                    item.keepOpen ? Boolean(item.checked) : undefined
                  }
                  aria-label={item.ariaLabel}
                  disabled={item.disabled}
                  className={cn(
                    'flex h-7 w-full cursor-pointer items-center gap-2 rounded-sm border-0 bg-transparent px-2 text-left text-sm text-fg-1 hover:bg-hover disabled:cursor-default disabled:opacity-40',
                    item.danger && 'text-danger-text',
                  )}
                  onClick={() => choose(item)}
                >
                  {item.icon ? (
                    <Icon
                      name={item.icon}
                      size={14}
                      className={item.iconClassName ?? 'text-fg-3'}
                    />
                  ) : null}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.checked ? (
                    <Icon name="check" size={14} className="text-accent-text" />
                  ) : null}
                  {item.hint ? <Kbd>{item.hint}</Kbd> : null}
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
