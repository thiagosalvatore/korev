import type { AppState } from '../../../shared/model';

export interface TeamPickerProps {
  state: AppState;
  repoIds: string[];
  team: string | null;
  onChange: (team: string | null) => void;
}

export function TeamPicker(_props: TeamPickerProps) {
  return null;
}
