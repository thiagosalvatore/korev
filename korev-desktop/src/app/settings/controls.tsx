import { useEffect, useState, type ReactNode } from 'react';
import { cn, Input, Select, Switch } from '../../design-system';
import type { Settings } from '../../shared/model';
import {
  settingOptions,
  settingRow,
  type ShownSettingKey,
} from '../../shared/settings-registry';
import { api } from '../bridge';

export function update(patch: Partial<Settings>) {
  void api.updateSettings(patch);
}

export function Row({
  title,
  description,
  nested,
  children,
}: {
  title: string;
  description?: ReactNode;
  nested?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-6 border-b border-border-1 py-4 last:border-b-0',
        nested && 'pl-6',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-fg-1">{title}</div>
        {description ? (
          <div className="mt-0.5 text-xs text-fg-3">{description}</div>
        ) : null}
      </div>
      <div className="flex-none">{children}</div>
    </div>
  );
}

export function BlockRow({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="border-b border-border-1 py-4 last:border-b-0">
      <div className="text-sm font-medium text-fg-1">{title}</div>
      <div className="mt-0.5 mb-3 text-xs text-fg-3">{description}</div>
      {children}
    </div>
  );
}

export function TextSetting({
  value,
  placeholder,
  mono,
  className = 'w-72',
  onSave,
}: {
  value: string;
  placeholder?: string;
  mono?: boolean;
  className?: string;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <Input
      className={className}
      mono={mono}
      value={draft}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => draft !== value && onSave(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
      }}
    />
  );
}

function SelectSetting({
  name,
  label,
  value,
}: {
  name: ShownSettingKey;
  label: string;
  value: unknown;
}) {
  const options = settingOptions(name);
  return (
    <Select
      ariaLabel={label}
      className="w-56"
      options={options.map((option) => ({
        value: String(option.value),
        label: option.label,
      }))}
      value={String(value)}
      onChange={(picked) => {
        const option = options.find((entry) => String(entry.value) === picked);
        if (option) update({ [name]: option.value });
      }}
    />
  );
}

function SettingControl({
  name,
  settings,
}: {
  name: ShownSettingKey;
  settings: Settings;
}) {
  const row = settingRow(name);
  const value = settings[name];
  if (row.control === 'switch')
    return (
      <Switch
        checked={value as boolean}
        onChange={(checked) => update({ [name]: checked })}
      />
    );
  if (row.control === 'select')
    return <SelectSetting name={name} label={row.label} value={value} />;
  return (
    <TextSetting
      value={value as string}
      placeholder={row.placeholder}
      mono={row.mono}
      onSave={(text) => update({ [name]: text.trim() })}
    />
  );
}

export function SettingRow({
  name,
  settings,
}: {
  name: ShownSettingKey;
  settings: Settings;
}) {
  const row = settingRow(name);
  return (
    <Row title={row.label} description={row.description} nested={row.nested}>
      <SettingControl name={name} settings={settings} />
    </Row>
  );
}
