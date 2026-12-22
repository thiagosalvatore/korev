import { expect, it, vi } from 'vitest';
import type { KorevApi } from '../../korev-desktop/src/shared/api';
import { RefusedByMacError, UnsupportedMethodError } from './connection';
import { archiveMissionProbe, macAnswers } from './newerMac';

vi.mock('expo/fetch', () => ({ fetch: vi.fn() }));
vi.mock('expo-device', () => ({}));
vi.mock('expo-secure-store', () => ({}));
vi.mock('./korev', () => ({ useConnection: vi.fn() }));

function macThatFailsWith(...errors: Error[]) {
  const archiveMission = vi.fn(async () => {
    throw errors.shift() ?? new Error('Asked once too often');
  });
  return { archiveMission } as unknown as KorevApi;
}

it('asks an older Mac again after a network error', async () => {
  const api = macThatFailsWith(
    new Error('Network request failed'),
    new UnsupportedMethodError('Korev has no archiveMission.'),
  );
  await macAnswers(api, archiveMissionProbe);
  expect(await macAnswers(api, archiveMissionProbe)).toBe(false);
});

it('remembers that a Mac has the method, also when it refuses the call', async () => {
  const api = macThatFailsWith(new RefusedByMacError('Workspace not found'));
  await macAnswers(api, archiveMissionProbe);
  expect(await macAnswers(api, archiveMissionProbe)).toBe(true);
  expect(api.archiveMission).toHaveBeenCalledOnce();
});
