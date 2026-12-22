import type { TeamEntry } from '../../korev-desktop/src/shared/teams';
import { PickerButton } from './PickerSheet';

export function TeamPicker({
  teams,
  picked,
  onChange,
}: {
  teams: TeamEntry[];
  picked: TeamEntry;
  onChange: (team: TeamEntry) => void;
}) {
  function pick(id: string) {
    const team = teams.find((entry) => entry.id === id);
    if (team) onChange(team);
  }

  return (
    <PickerButton
      label="Team"
      value={picked.name}
      title="Choose a team"
      options={teams.map((entry) => ({
        key: entry.id,
        label: entry.name,
        description: entry.team?.description,
        selected: entry.id === picked.id,
      }))}
      onSelect={pick}
    />
  );
}
