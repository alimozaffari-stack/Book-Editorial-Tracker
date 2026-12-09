const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { hashProjectFileContents, readValidatedProjectFile } = require('./project-file-policy.cjs');
const { isSha256 } = require('./stage-source-policy.cjs');

const chapterCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function compareChaptersBySequence(left, right) {
  return chapterCollator.compare(String(left?.id ?? ''), String(right?.id ?? ''))
    || chapterCollator.compare(String(left?.title ?? ''), String(right?.title ?? ''));
}

function canAcceptPublisherManuscript(chapter) {
  if (!chapter || typeof chapter !== 'object') return false;
  if (chapter.editorialWorkStatus === 'open' || chapter.editorialWorkStatus === 'not-started') return false;
  return chapter.editorialWorkScope !== 'introduction' || chapter.editorialWorkStatus === 'settled';
}

function isPublisherEligible(chapter) {
  return chapter?.publisherManuscriptAcceptance === 'accepted' && canAcceptPublisherManuscript(chapter);
}

function publisherRoster(chapters) {
  return (Array.isArray(chapters) ? chapters : []).filter(isPublisherEligible).sort(compareChaptersBySequence);
}

const { assertPublisherSignoffs } = require('./publisher-review-export.mjs');
const { confirmedSubmissionChapterIds } = require('./publisher-review-history.mjs');

function publisherEligibilityConflicts(chapters) {
  return (Array.isArray(chapters) ? chapters : [])
    .filter(chapter =>
      (chapter?.manuscriptReadiness === 'ready' && !canAcceptPublisherManuscript(chapter))
      || (chapter?.manuscriptReadiness === 'not-ready' && chapter?.editorialWorkStatus === 'settled'))
    .sort(compareChaptersBySequence);
}

function publisherDocument(chapter) {
  const file = typeof chapter?.manuscriptReadyFile === 'string' ? chapter.manuscriptReadyFile.trim() : '';
  const sha256 = typeof chapter?.manuscriptReadyFileSha256 === 'string' ? chapter.manuscriptReadyFileSha256.trim() : '';
  if (!file || !sha256 || !isSha256(sha256)) return undefined;
  return {
    stage: 'publisher-ready-file',
    sourceFileName: file.split('/').pop(),
    sourceRelativePath: /^https:\/\//i.test(file) ? undefined : file,
    sourceSha256: sha256.toLowerCase(),
  };
}

function normalizeChapterId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function findDuplicateIds(chapters) {
  const seen = new Map();
  const duplicates = new Set();
  for (const chapter of chapters) {
    const id = normalizeChapterId(chapter?.id);
    if (!id) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) {
      duplicates.add(seen.get(key));
    } else {
      seen.set(key, id);
    }
  }
  return [...duplicates];
}

function resolveSavedProjectContext({ projectContext, projectFilePolicy, activeProject }) {
  if (!projectContext || typeof projectContext !== 'object' || Array.isArray(projectContext)) {
    throw new Error('Publisher compilation requires an open saved project file context.');
  }
  const { fileToken, storageMode, expectedProjectRevision, expectedProjectHash } = projectContext;
  if (storageMode !== 'local' && storageMode !== 'shared') {
    throw new Error('Publisher compilation requires a local or shared saved project.');
  }
  if (!Number.isInteger(expectedProjectRevision) || expectedProjectRevision < 0) {
    throw new Error('Publisher compilation requires a valid saved project revision.');
  }
  if (!isSha256(expectedProjectHash)) {
    throw new Error('Publisher compilation requires a valid saved project hash.');
  }
  if (!activeProject || activeProject.fileToken !== fileToken || activeProject.storageMode !== storageMode) {
    throw new Error('Publisher compilation must match the currently opened saved project file. Reopen the project and try again.');
  }
  const projectFilePath = storageMode === 'shared'
    ? projectFilePolicy.resolveSharedTokenPath(fileToken)
    : projectFilePolicy.resolveTokenPath(fileToken);
  if (!fs.existsSync(projectFilePath)) {
    throw new Error('The saved project file could not be found on disk.');
  }
  const { contents, parsed } = readValidatedProjectFile(projectFilePath);
  const diskHash = hashProjectFileContents(contents);
  if (parsed.projectRevision !== expectedProjectRevision || diskHash !== expectedProjectHash.toLowerCase()) {
    throw new Error(
      `Stale project revision: expected revision ${expectedProjectRevision} (${expectedProjectHash.slice(0, 12)}), `
      + `but disk has revision ${parsed.projectRevision} (${diskHash.slice(0, 12)}). Reopen the latest saved project before exporting.`,
    );
  }
  return { projectFilePath, projectDir: path.dirname(projectFilePath), savedProject: parsed };
}

async function validatePublisherCompileRequest({
  request,
  projectFilePolicy,
  activeProject,
  resolveSourceFile,
  selectedProjectRoot,
  indexPath,
}) {
  const { projectFilePath, projectDir, savedProject } = resolveSavedProjectContext({
    projectContext: request?.projectContext,
    projectFilePolicy,
    activeProject,
  });

  const savedDuplicateIds = findDuplicateIds(savedProject.chapters);
  if (savedDuplicateIds.length > 0) {
    throw new Error(`Publisher export blocked: saved project contains duplicate chapter IDs (${savedDuplicateIds.join(', ')}).`);
  }

  const confirmedRoster = confirmedSubmissionChapterIds(savedProject.project?.publisherEvents);
  const authorisedRoster = publisherRoster(savedProject.chapters).filter(chapter => !confirmedRoster || confirmedRoster.includes(chapter.id));
  assertPublisherSignoffs(authorisedRoster, savedProject.project?.publisherEvents);
  if (authorisedRoster.length === 0) {
    throw new Error('Publisher export blocked: the saved project has no chapters explicitly accepted for the publisher manuscript.');
  }

  const requestChapters = Array.isArray(request?.chapters) ? request.chapters : [];
  const issues = [];
  const addIssue = (chapterId, reason) => issues.push({ chapterId, reason });

  const requestByKey = new Map();
  const duplicateRequestKeys = new Set();
  for (const chapter of requestChapters) {
    const id = normalizeChapterId(chapter?.id);
    if (!id) {
      addIssue('(missing-id)', 'chapter ID is missing in request');
      continue;
    }
    const key = id.toLowerCase();
    if (requestByKey.has(key)) {
      if (!duplicateRequestKeys.has(key)) {
        duplicateRequestKeys.add(key);
        addIssue(requestByKey.get(key).id, 'duplicate chapter ID in request');
      }
      continue;
    }
    requestByKey.set(key, { id, chapter });
  }

  const rosterByKey = new Map();
  for (const chapter of authorisedRoster) {
    rosterByKey.set(normalizeChapterId(chapter.id).toLowerCase(), chapter);
  }

  for (const [key, entry] of requestByKey.entries()) {
    if (!rosterByKey.has(key)) {
      addIssue(entry.id, 'extra chapter not in authorised publisher roster');
    } else if (entry.chapter?.source?.stage !== 'publisher-ready-file') {
      addIssue(entry.id, `invalid source stage "${entry.chapter?.source?.stage ?? ''}" for publisher export`);
    }
  }

  const verifiedFilesById = new Map();
  const rootCandidates = [selectedProjectRoot, projectDir].filter(Boolean);

  for (const savedChapter of authorisedRoster) {
    const id = normalizeChapterId(savedChapter.id);
    const key = id.toLowerCase();
    const reqEntry = requestByKey.get(key);
    const savedDoc = publisherDocument(savedChapter);

    if (!reqEntry) {
      addIssue(id, savedDoc ? 'omitted from publisher export request' : 'omitted from publisher export request and missing approved file reference in saved project');
      continue;
    }
    if (!savedDoc) {
      addIssue(id, 'missing approved file reference or valid SHA-256 in saved project');
      continue;
    }

    const reqSource = reqEntry.chapter?.source ?? {};
    const reqSha = typeof reqSource.sourceSha256 === 'string' ? reqSource.sourceSha256.trim().toLowerCase() : '';
    const reqRel = typeof reqSource.sourceRelativePath === 'string' ? reqSource.sourceRelativePath.trim() : undefined;
    if (reqSha !== savedDoc.sourceSha256 || (reqRel || undefined) !== (savedDoc.sourceRelativePath || undefined)) {
      addIssue(id, 'requested source file or SHA-256 does not match saved project');
      continue;
    }

    let resolved = null;
    for (const candidateRoot of rootCandidates) {
      const attempt = await resolveSourceFile({
        sourceRelativePath: savedDoc.sourceRelativePath,
        sourceSha256: savedDoc.sourceSha256,
        selectedProjectRoot: candidateRoot,
        indexPath,
        failOnRelativeHashMismatch: true,
      });
      if (attempt.ok) {
        resolved = attempt;
        break;
      }
      if (attempt.changedOnDisk) {
        resolved = attempt;
        break;
      }
      resolved = attempt;
    }
    if (!resolved) {
      resolved = await resolveSourceFile({
        sourceRelativePath: savedDoc.sourceRelativePath,
        sourceSha256: savedDoc.sourceSha256,
        selectedProjectRoot: undefined,
        indexPath,
        failOnRelativeHashMismatch: true,
      });
    }

    if (!resolved.ok) {
      addIssue(id, resolved.changedOnDisk ? `changed file on disk (${resolved.message})` : `missing or unreadable approved file (${resolved.message})`);
      continue;
    }

    let bytes;
    try {
      bytes = fs.readFileSync(resolved.filePath);
    } catch {
      addIssue(id, 'approved file could not be read from disk');
      continue;
    }
    const actualSha = crypto.createHash('sha256').update(bytes).digest('hex');
    if (actualSha !== savedDoc.sourceSha256) {
      addIssue(id, `changed file bytes on disk (expected ${savedDoc.sourceSha256.slice(0, 12)}, got ${actualSha.slice(0, 12)})`);
      continue;
    }
    verifiedFilesById.set(id, {
      filePath: resolved.filePath,
      bytes,
      sha256: actualSha,
      sourceFileName: savedDoc.sourceFileName || path.basename(resolved.filePath),
    });
  }

  if (issues.length === 0) {
    const requestedOrder = requestChapters.map(ch => normalizeChapterId(ch?.id));
    const expectedOrder = authorisedRoster.map(ch => normalizeChapterId(ch.id));
    const outOfOrder = requestedOrder.length !== expectedOrder.length
      || requestedOrder.some((id, idx) => id !== expectedOrder[idx]);
    if (outOfOrder) {
      addIssue(
        expectedOrder.join(', '),
        `chapter order mismatch (expected [${expectedOrder.join(', ')}], got [${requestedOrder.join(', ')}])`,
      );
    }
  }

  if (issues.length > 0) {
    const summary = issues.map(issue => `${issue.chapterId}: ${issue.reason}`).join('; ');
    throw new Error(`Publisher export blocked before writing (${issues.length} issue${issues.length === 1 ? '' : 's'}): ${summary}`);
  }

  return {
    projectFilePath,
    projectDir,
    savedProject,
    authorisedRoster,
    verifiedFilesById,
  };
}

// Apply presentation order only to chapters already selected or independently authorised.
function inCompileOrder(chapters, order) {
  if (order === undefined) return chapters;
  const byId = new Map(chapters.map(c => [c.id, c]));
  if (!Array.isArray(order) || byId.size !== chapters.length || order.length !== chapters.length ||
      new Set(order).size !== chapters.length || order.some(id => !byId.has(id))) {
    throw new Error('Chapter order must contain each included chapter exactly once.');
  }
  return order.map(id => byId.get(id));
}

module.exports = {
  inCompileOrder,
  assertPublisherSignoffs,
  compareChaptersBySequence,
  findDuplicateIds,
  isPublisherEligible,
  publisherDocument,
  publisherEligibilityConflicts,
  publisherRoster,
  resolveSavedProjectContext,
  validatePublisherCompileRequest,
};
