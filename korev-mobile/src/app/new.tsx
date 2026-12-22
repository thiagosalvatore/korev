import { useLocalSearchParams } from 'expo-router';
import { useAppState } from '../hooks';
import { Loading } from '../Offline';
import { StartForm } from '../StartForm';

export default function NewMissionScreen() {
  const { repoId } = useLocalSearchParams<{ repoId?: string }>();
  const state = useAppState();
  if (!state) return <Loading />;
  return <StartForm state={state} repoId={repoId} />;
}
