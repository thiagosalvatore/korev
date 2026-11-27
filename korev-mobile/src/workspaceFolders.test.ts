import { describe, expect, it, vi } from 'vitest';
import type { AppState, Workspace } from '../../korev-desktop/src/shared/model';
import { demoWorld } from './demoContent';
import { folderMoves, NEW_FOLDER, NO_FOLDER } from './workspaceFolders';

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('./chooseOption', () => ({ chooseOption: vi.fn() }));
vi.mock('./haptics', () => ({ succeeded: vi.fn() }));
vi.mock('./attempt', () => ({ attempt: vi.fn() }));

const { state } = demoWorld(Date.now());
const [workspace] = state.workspaces;
const otherRepo = state.repos.find((repo) => repo.id !== workspace.repoId)!;

const withFolders: AppState = {
  ...state,
  workspaceFolders: [
    { id: 'design', repoId: workspace.repoId, name: 'Design' },
    { id: 'infra', repoId: workspace.repoId, name: 'Infra' },
    { id: 'elsewhere', repoId: otherRepo.id, name: 'Elsewhere' },
  ],
};

describe('folderMoves', () => {
  it('offers the folders of the repository and a new folder', () => {
    expect(folderMoves(withFolders, workspace)).toEqual({
      keys: ['design', 'infra', NEW_FOLDER],
      labels: {
        design: 'Design',
        infra: 'Infra',
        [NO_FOLDER]: 'No folder',
        [NEW_FOLDER]: 'New folder…',
      },
    });
  });

  it('leaves out the current folder and offers to take the workspace out', () => {
    const inDesign: Workspace = { ...workspace, folderId: 'design' };
    expect(folderMoves(withFolders, inDesign).keys).toEqual([
      'infra',
      NO_FOLDER,
      NEW_FOLDER,
    ]);
  });
});
