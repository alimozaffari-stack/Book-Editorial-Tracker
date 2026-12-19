import { preparePortableProjectOpen } from './projectFileFormat';
import { BackendKind } from './TrackerBackend';

export type SharedProjectLockState = {
  canEdit: boolean;
  fileToken: string;
  lock: { editorLabel: string; acquiredAt: string; heartbeatAt: string } | null;
};

export function buildSharedProjectLockStateForPortableMode(
  mode: Extract<BackendKind, 'local-file' | 'shared-folder'>,
  fileToken: string,
  canEdit: boolean,
  sharedLock: SharedProjectLockState['lock'] = null,
): SharedProjectLockState {
  if (mode !== 'shared-folder') {
    return { canEdit: false, fileToken: '', lock: null };
  }
  return { canEdit, fileToken, lock: sharedLock };
}

// A failed heartbeat can leave our lock intact even after editing stops.
export async function releaseOwnedLock(
  api: Pick<NonNullable<Window['editorialTracker']>, 'readSharedProjectLock' | 'releaseSharedProjectLock'>,
  token: string, instanceId: string,
) {
  const current = await api.readSharedProjectLock(token);
  if (!current.ok) throw new Error(current.message || 'Cannot check the shared lock. Retry Close project.');
  if (current.lock?.instanceId !== instanceId) return;
  const result = await api.releaseSharedProjectLock(token, instanceId);
  if (!result.ok) throw new Error((result.message || 'Shared lock release failed.') + ' Retry Close project.');
}

// A picker or read-only snapshot may predate another editor's last save.
export async function openUnderSharedLock<T>(
  api: Pick<NonNullable<Window['editorialTracker']>, 'readCurrentProject' | 'verifySharedProjectLock' | 'releaseSharedProjectLock'>,
  fileToken: string,
  instanceId: string,
  open: (contents: string, originalHash: string) => Promise<T>,
): Promise<T> {
  try {
    const contents = await api.readCurrentProject(fileToken, instanceId);
    const { originalHash } = await preparePortableProjectOpen(contents);
    const ownership = await api.verifySharedProjectLock(fileToken, instanceId);
    if (!ownership.ok) throw new Error(ownership.message || 'Shared ownership changed during opening.');
    return await open(contents, originalHash);
  } catch (error) {
    // The main process only releases a matching owner under its operation guard.
    await api.releaseSharedProjectLock(fileToken, instanceId).catch(() => undefined);
    throw error;
  }
}
