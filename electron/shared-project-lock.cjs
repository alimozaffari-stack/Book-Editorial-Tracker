const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { saveValidatedProject, writeProjectFileAtomically } = require('./project-file-policy.cjs');
const { clearEditorialDeletionReceipts } = require('./editorial-save-transition.cjs');

const LOCK_FORMAT = 'book-editorial-tracker-lock';
const LOCK_VERSION = 1;
const HEARTBEAT_INTERVAL_MS = 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function isSafeText(value, maxLength = 120) {
  return typeof value === 'string'
    && value.trim().length > 0
    && value.trim().length <= maxLength
    && !/[\x00-\x1F\x7F]/.test(value);
}

function lockFilePath(filePath) {
  return `${filePath}.lock`;
}

function parseLock(value) {
  let candidate;
  try {
    candidate = JSON.parse(value);
  } catch {
    throw new Error('Shared lock file is not valid JSON.');
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('Shared lock file is invalid.');
  if (candidate.format !== LOCK_FORMAT || candidate.version !== LOCK_VERSION) throw new Error('Shared lock format is unsupported.');
  // Older writers allowed 120. Never mistake an existing owner for an abandoned lock.
  if (!isSafeText(candidate.editorLabel, 120)) throw new Error('Shared lock editor label is invalid.');
  if (!isSafeText(candidate.instanceId, 80)) throw new Error('Shared lock instance id is invalid.');
  if (typeof candidate.acquiredAt !== 'string' || !candidate.acquiredAt) throw new Error('Shared lock acquired timestamp is invalid.');
  if (typeof candidate.heartbeatAt !== 'string' || !candidate.heartbeatAt) throw new Error('Shared lock heartbeat timestamp is invalid.');
  if (Number.isNaN(Date.parse(candidate.acquiredAt)) || Number.isNaN(Date.parse(candidate.heartbeatAt))) throw new Error('Shared lock timestamp is invalid.');
  return candidate;
}

function readLockFile(filePath) {
  const sourcePath = lockFilePath(filePath);
  if (!fs.existsSync(sourcePath)) return { ok: true, lock: null };
  try {
    return { ok: true, lock: parseLock(fs.readFileSync(sourcePath, 'utf8')) };
  } catch {
    return { ok: false, message: 'Existing lock file is not readable. Stay read-only. Verify all editors have closed Tracker and preserve the lock for manual recovery.' };
  }
}

function createSharedProjectLockPolicy(options) {
  const resolveFilePath = options.resolveFilePath;
  const now = options.now || nowIso;

  const resolvePath = (fileToken) => {
    const filePath = resolveFilePath(fileToken);
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
      throw new Error('Invalid shared project token.');
    }
    return filePath;
  };

  // Serialize short synchronous mutations across cooperating processes. A crash
  // can leave the guard behind. Never expire it while another writer may exist.
  const guarded = operation => async (fileToken, ...args) => {
    const filePath = resolvePath(fileToken);
    const guard = lockFilePath(filePath) + '.operation';
    try {
      fs.mkdirSync(guard);
    } catch {
      return { ok: false, code: 'lock-busy', message: 'Shared file operation unavailable. Stay read-only and check for an active editor or interrupted operation.' };
    }
    try {
      return operation(fileToken, ...args);
    } finally {
      try { fs.rmdirSync(guard); } catch { /* Further mutations will be refused. */ }
    }
  };

  function unchanged(filePath, observed) {
    const latest = readLockFile(filePath);
    return latest.ok && latest.lock && observed &&
      ['instanceId', 'acquiredAt', 'heartbeatAt', 'editorLabel'].every(key => latest.lock[key] === observed[key]);
  }

  function acquireSharedProjectLock(fileToken, editorLabel, instanceId) {
    const filePath = resolvePath(fileToken);
    const lockPath = lockFilePath(filePath);
    const nowValue = now();
    const details = {
      format: LOCK_FORMAT,
      version: LOCK_VERSION,
      instanceId: String(instanceId || '').trim(),
      editorLabel: String(editorLabel || '').trim(),
      acquiredAt: nowValue,
      heartbeatAt: nowValue,
    };
    if (!isSafeText(details.instanceId, 80)) return { ok: false, message: 'Invalid lock owner.' };
    if (!isSafeText(details.editorLabel, 80)) return { ok: false, message: 'Invalid editor label.' };

    try {
      writeProjectFileAtomically(lockPath, JSON.stringify(details), { createNew: true });
      clearEditorialDeletionReceipts(filePath);
      return { ok: true, lock: details };
    } catch {
      const current = readLockFile(filePath);
      if (!current.ok) return current;
      return { ok: false, lock: current.lock, message: current.lock
        ? 'The shared project is currently in use.' : 'The shared lock could not be acquired.' };
    }
  }

  function heartbeatSharedProjectLock(fileToken, instanceId) {
    const filePath = resolvePath(fileToken);
    const lockPath = lockFilePath(filePath);
    const current = readLockFile(filePath);
    if (!current.ok) return { ok: false, message: current.message };
    if (!current.lock) return { ok: false, message: 'No lock exists for this project.' };
    if (current.lock.instanceId !== instanceId) return { ok: false, message: 'This instance does not own the lock.' };
    const nextLock = { ...current.lock, heartbeatAt: now() };
    try {
      writeProjectFileAtomically(lockPath, JSON.stringify(nextLock), {
        beforeReplace() {
          if (!unchanged(filePath, current.lock)) throw new Error('Shared ownership changed.');
        },
      });
      return { ok: true, lock: nextLock };
    } catch {
      return { ok: false, message: 'Shared heartbeat failed or ownership changed. Reopen the project.' };
    }
  }

  function verifySharedProjectLock(fileToken, instanceId) {
    const filePath = resolvePath(fileToken);
    const current = readLockFile(filePath);
    if (!current.ok) return { ok: false, code: 'lock-corrupt', message: current.message };
    if (!current.lock) return { ok: false, code: 'lock-lost', message: 'No shared lock exists for this project.' };
    if (current.lock.instanceId !== instanceId) return { ok: false, code: 'lock-lost', message: 'This instance no longer owns the shared lock.' };
    return { ok: true, lock: current.lock };
  }

  function releaseSharedProjectLock(fileToken, instanceId) {
    const filePath = resolvePath(fileToken);
    const lockPath = lockFilePath(filePath);
    const current = readLockFile(filePath);
    if (!current.ok) return { ok: false, message: current.message };
    if (!current.lock) return { ok: false, message: 'No lock exists for this project.' };
    if (current.lock.instanceId !== instanceId) return { ok: false, message: 'This instance does not own the lock.' };
    if (!unchanged(filePath, current.lock)) return { ok: false, message: 'Shared ownership changed.' };
    fs.unlinkSync(lockPath);
    clearEditorialDeletionReceipts(filePath);
    return { ok: true };
  }

  async function readSharedProjectLock(fileToken) {
    const filePath = resolvePath(fileToken);
    const current = readLockFile(filePath);
    if (!current.ok) return { ok: false, message: current.message };
    return { ok: true, lock: current.lock };
  }

  function forceUnlockSharedProjectLock(fileToken, instanceId, confirmationText, observed, confirmed) {
    const filePath = resolvePath(fileToken);
    const lockPath = lockFilePath(filePath);
    const current = readLockFile(filePath);
    if (!current.ok) return { ok: false, message: current.message };
    if (!current.lock) return { ok: false, message: 'No lock exists for this project.' };
    if (confirmationText !== 'FORCE UNLOCK') return { ok: false, message: 'Type FORCE UNLOCK to remove a stale lock.' };
    if (confirmed !== true || !observed || current.lock.instanceId === instanceId) {
      return { ok: false, message: 'Check with every editor before recovering a lock.' };
    }
    const age = Date.parse(now()) - Math.max(Date.parse(current.lock.acquiredAt), Date.parse(current.lock.heartbeatAt));
    if (!Number.isFinite(age) || age < 5 * HEARTBEAT_INTERVAL_MS) {
      return { ok: false, message: 'This lock is recent. Wait at least five minutes after the last heartbeat and check with the editor.' };
    }
    if (!unchanged(filePath, observed)) return { ok: false, message: 'The lock changed. Reopen read-only to inspect the current owner.' };
    fs.renameSync(lockPath, lockPath + '.abandoned-' + crypto.randomUUID());
    clearEditorialDeletionReceipts(filePath);
    return { ok: true };
  }

  function saveSharedProjectFile(fileToken, instanceId, expectedHash, expectedProjectRevision, contents) {
    if (!Number.isInteger(expectedProjectRevision) || expectedProjectRevision < 0) {
      return { ok: false, code: 'invalid', message: 'Invalid project revision.' };
    }
    return saveValidatedProject({
      filePath: resolvePath(fileToken), owner: `${fileToken}:${instanceId}`, expectedHash,
      expectedRevision: expectedProjectRevision, contents,
      checkOwner: () => verifySharedProjectLock(fileToken, instanceId),
    });
  }

  return {
    acquireSharedProjectLock: guarded(acquireSharedProjectLock),
    heartbeatSharedProjectLock: guarded(heartbeatSharedProjectLock),
    verifySharedProjectLock,
    releaseSharedProjectLock: guarded(releaseSharedProjectLock),
    readSharedProjectLock,
    forceUnlockSharedProjectLock: guarded(forceUnlockSharedProjectLock),
    saveSharedProjectFile: guarded(saveSharedProjectFile),
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
  };
}

module.exports = {
  LOCK_FORMAT,
  LOCK_VERSION,
  HEARTBEAT_INTERVAL_MS,
  createSharedProjectLockPolicy,
};
