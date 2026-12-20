import { hashPortableProjectContents, parsePortableProjectFile, serializePortableProjectFile } from './projectFileFormat';
import type { TrackerBackend } from './TrackerBackend';

export interface SaveResult {
  ok: boolean;
  hash?: string;
  message: string;
  code?: 'editorial-policy' | 'invalid' | 'stale-disk' | 'missing-file' | 'lock-lost' | 'lock-busy' | 'lock-corrupt' | 'transient-io' | 'unknown';
}

export interface RecoveryApi {
  readCurrentProject?(token: string, instanceId?: string): Promise<string>;
  confirmRetry?(message: string): boolean | Promise<boolean>;
}

// Retry the already serialized candidate, never the command that created it.
export async function saveCandidate(api: RecoveryApi, token: string, contents: string,
  write: () => Promise<SaveResult>, instanceId?: string): Promise<SaveResult> {
  for (;;) {
    let result: SaveResult;
    try {
      result = await write();
    } catch (error) {
      result = { ok: false, code: 'unknown', message: error instanceof Error ? error.message : 'No save confirmation received.' };
    }
    if (result.ok && result.hash) return result;
    if (result.code === 'transient-io' && await api.confirmRetry?.(result.message)) continue;
    if (result.code && result.code !== 'unknown') return result;

    // A lost IPC reply may follow a successful replacement. Matching the entire
    // serialized file also proves its revision and the new activity ID.
    if (api.readCurrentProject) {
      try {
        if (await api.readCurrentProject(token, instanceId) === contents) {
          return { ok: true, hash: await hashPortableProjectContents(contents), message: 'Verified saved project.' };
        }
      } catch { /* The attempted edit remains available for recovery. */ }
    }
    return { ok: false, code: 'unknown', message: 'Save outcome unconfirmed. Check the original before retrying. ' + (result.message || '') };
  }
}

export async function saveDetachedCopy(backend: TrackerBackend,
  saveAs: (contents: string) => Promise<{ cancelled: boolean; fileToken?: string; hash?: string }>) {
  if (!backend.hasPendingRecovery()) throw new Error('No pending edit to recover.');
  const file = parsePortableProjectFile(backend.recoveryContents());
  delete file.managedFolderLayout;
  const contents = serializePortableProjectFile(file);
  const result = await saveAs(contents);
  if (result.cancelled) return;
  if (!result.fileToken || !result.hash || result.hash !== await hashPortableProjectContents(contents)) {
    throw new Error('The conflict copy could not be verified.');
  }
  await backend.close(true);
  return { contents, fileToken: result.fileToken, hash: result.hash };
}
