import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn, Icon, Switch } from '../../design-system';
import type { AppState } from '../../shared/model';
import { settingRow } from '../../shared/settings-registry';
import {
  toggleCompactNav,
  toggleHideIdleRepos,
  toggleWideChat,
} from '../actions';
import {
  ACCENT_SWATCHES,
  accentStyle,
  applyAccent,
  DARK_THEMES,
  isAccentColor,
  LIGHT_THEMES,
} from '../appearance';
import { useUi } from '../ui-store';
import { Row, update } from './controls';
import { EXTRA_ROWS } from './layout';

function ThemeCard({
  mode,
  id,
  label,
  accent,
  selected,
  onSelect,
}: {
  mode: 'dark' | 'light';
  id: string;
  label: string;
  accent: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      className="group flex cursor-pointer flex-col gap-1.5 border-0 bg-transparent p-0 text-left"
      onClick={onSelect}
    >
      <div
        data-theme={mode}
        data-palette={id}
        style={accentStyle(accent, mode === 'light')}
        className={cn(
          'flex h-16 w-full overflow-hidden rounded-lg border border-border-2 bg-app outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-(--dur-fast)',
          selected ? 'outline-accent' : 'group-hover:outline-border-strong',
        )}
      >
        <div className="flex w-1/3 flex-col gap-1.5 border-r border-border-1 bg-surface p-2">
          <div className="h-1.5 w-full rounded-full bg-active" />
          <div className="h-1.5 w-2/3 rounded-full bg-fg-4" />
          <div className="h-1.5 w-3/4 rounded-full bg-fg-4" />
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-2">
          <div className="h-1.5 w-3/4 rounded-full bg-fg-1" />
          <div className="h-1.5 w-1/2 rounded-full bg-fg-3" />
          <div className="mt-auto ml-auto h-2.5 w-7 rounded-sm bg-accent" />
        </div>
      </div>
      <span
        className={cn(
          'text-xs text-fg-2 group-hover:text-fg-1',
          selected && 'font-medium text-fg-1',
        )}
      >
        {label}
      </span>
    </button>
  );
}

function ThemePicker<Id extends string>({
  title,
  description,
  mode,
  themes,
  value,
  accent,
  onChange,
}: {
  title: string;
  description: string;
  mode: 'dark' | 'light';
  themes: { id: Id; label: string }[];
  value: Id;
  accent: string;
  onChange: (id: Id) => void;
}) {
  return (
    <div className="border-b border-border-1 py-4">
      <div className="text-sm font-medium text-fg-1">{title}</div>
      <div className="mt-0.5 text-xs text-fg-3">{description}</div>
      <div
        role="radiogroup"
        aria-label={title}
        className="mt-3 grid grid-cols-4 gap-3"
      >
        {themes.map((theme) => (
          <ThemeCard
            key={theme.id}
            mode={mode}
            id={theme.id}
            label={theme.label}
            accent={accent}
            selected={theme.id === value}
            onSelect={() => onChange(theme.id)}
          />
        ))}
      </div>
    </div>
  );
}

const ACCENT_COMMIT_MS = 250;

function previewAccent(accent: string) {
  const root = document.documentElement;
  applyAccent(root, accent, root.dataset.theme === 'light');
}

function AccentSwatch({
  label,
  selected,
  onClick,
  children,
}: {
  label: string;
  selected: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      className={cn(
        'relative flex size-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-(--dur-fast) hover:outline-border-strong',
        selected && 'outline-fg-1 hover:outline-fg-1',
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function AccentPicker({ accent }: { accent: string }) {
  const [draft, setDraft] = useState(accent);
  const pending = useRef<{
    timer: ReturnType<typeof setTimeout>;
    color: string;
  }>(null);
  useEffect(() => setDraft(accent), [accent]);
  useEffect(
    () => () => {
      if (!pending.current) return;
      clearTimeout(pending.current.timer);
      update({ accentColor: pending.current.color });
    },
    [],
  );

  const choose = (color: string) => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
    setDraft(color);
    previewAccent(color);
    update({ accentColor: color });
  };
  const drag = (color: string) => {
    if (pending.current) clearTimeout(pending.current.timer);
    setDraft(color);
    previewAccent(color);
    pending.current = {
      color,
      timer: setTimeout(() => {
        pending.current = null;
        update({ accentColor: color });
      }, ACCENT_COMMIT_MS),
    };
  };
  const custom =
    isAccentColor(draft) &&
    !ACCENT_SWATCHES.some(({ color }) => color === draft.toLowerCase());

  return (
    <div
      role="radiogroup"
      aria-label="Accent color"
      className="flex items-center gap-2.5"
    >
      <AccentSwatch
        label="Theme default"
        selected={!isAccentColor(draft)}
        onClick={() => choose('')}
      >
        <span className="flex size-6 items-center justify-center rounded-full border border-border-2 bg-raised text-fg-3">
          <Icon name="rotate-ccw" size={12} />
        </span>
      </AccentSwatch>
      {ACCENT_SWATCHES.map((swatch) => (
        <AccentSwatch
          key={swatch.color}
          label={swatch.label}
          selected={draft.toLowerCase() === swatch.color}
          onClick={() => choose(swatch.color)}
        >
          <span
            className="size-6 rounded-full"
            style={{ background: swatch.color }}
          />
        </AccentSwatch>
      ))}
      <label
        title="Custom color"
        className={cn(
          'relative flex size-6 cursor-pointer items-center justify-center rounded-full border border-border-2 bg-raised text-fg-3 outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-(--dur-fast) hover:outline-border-strong',
          custom && 'border-transparent text-fg-on-accent outline-fg-1',
        )}
        style={custom ? { background: draft } : undefined}
      >
        <Icon name="pipette" size={12} />
        <input
          type="color"
          aria-label="Custom color"
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          value={isAccentColor(draft) ? draft : ACCENT_SWATCHES[0].color}
          onChange={(event) => drag(event.target.value)}
        />
      </label>
    </div>
  );
}

export function DarkThemeRow({ state }: { state: AppState }) {
  const { label, description } = settingRow('darkTheme');
  return (
    <ThemePicker
      title={label}
      description={description}
      mode="dark"
      themes={DARK_THEMES}
      value={state.settings.darkTheme}
      accent={state.settings.accentColor}
      onChange={(darkTheme) => update({ darkTheme })}
    />
  );
}

export function LightThemeRow({ state }: { state: AppState }) {
  const { label, description } = settingRow('lightTheme');
  return (
    <ThemePicker
      title={label}
      description={description}
      mode="light"
      themes={LIGHT_THEMES}
      value={state.settings.lightTheme}
      accent={state.settings.accentColor}
      onChange={(lightTheme) => update({ lightTheme })}
    />
  );
}

export function AccentRow({ state }: { state: AppState }) {
  const { label, description } = settingRow('accentColor');
  return (
    <Row title={label} description={description}>
      <AccentPicker accent={state.settings.accentColor} />
    </Row>
  );
}

export function CompactNavRow() {
  const compact = useUi((ui) => ui.compactNav);
  const { label, description } = EXTRA_ROWS.compactNav;
  return (
    <Row title={label} description={description}>
      <Switch checked={compact} onChange={toggleCompactNav} />
    </Row>
  );
}

export function HideIdleReposRow() {
  const hidden = useUi((ui) => ui.hideIdleRepos);
  const { label, description } = EXTRA_ROWS.hideIdleRepos;
  return (
    <Row title={label} description={description}>
      <Switch checked={hidden} onChange={toggleHideIdleRepos} />
    </Row>
  );
}

export function WideChatRow() {
  const wide = useUi((ui) => ui.wideChat);
  const { label, description } = EXTRA_ROWS.wideChat;
  return (
    <Row title={label} description={description}>
      <Switch checked={wide} onChange={toggleWideChat} />
    </Row>
  );
}
