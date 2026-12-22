import { router } from 'expo-router';

export function openNewMission(repoId?: string) {
  router.push({ pathname: '/new', params: repoId ? { repoId } : {} });
}
