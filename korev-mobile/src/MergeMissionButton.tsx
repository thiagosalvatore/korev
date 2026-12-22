import { router } from 'expo-router';
import type { Mission } from '../../korev-desktop/src/shared/missions';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { mergeActionLabel } from './missionMerge';
import { mergeMissionProbe, useMacAnswers } from './newerMac';
import { Button } from './ui';

export function useMergeMissionButton(state: AppState, mission: Mission) {
  const canMerge = useMacAnswers(mergeMissionProbe);
  const label = canMerge ? mergeActionLabel(state, mission) : null;
  if (!label) return null;
  return (
    <Button
      large
      label={label}
      onPress={() =>
        router.push({ pathname: '/merge/[id]', params: { id: mission.id } })
      }
    />
  );
}
