import type { Chapter } from '../types';

type EditorialState = Pick<Chapter, 'editorialWorkScope' | 'editorialWorkStatus'>;

export function canAcceptPublisherManuscript(chapter: EditorialState): boolean {
  return chapter.editorialWorkStatus !== 'open'
    && chapter.editorialWorkStatus !== 'not-started'
    && (chapter.editorialWorkScope !== 'introduction' || chapter.editorialWorkStatus === 'settled');
}

export function isPublisherEligible(chapter: EditorialState & Pick<Chapter, 'publisherManuscriptAcceptance'>): boolean {
  return chapter.publisherManuscriptAcceptance === 'accepted' && canAcceptPublisherManuscript(chapter);
}

export const publisherAcceptanceLabels = ['Accepted for publisher manuscript', 'Under revision', 'Acceptance needed'] as const;

export function publisherAcceptanceLabel(chapter: Chapter): (typeof publisherAcceptanceLabels)[number] {
  if (isPublisherEligible(chapter)) return 'Accepted for publisher manuscript';
  if (chapter.editorialWorkStatus === 'open' && chapter.editorialNextAction === 'revision') return 'Under revision';
  return 'Acceptance needed';
}

// An initial link can be added after acceptance. A change to a previously linked
// manuscript requires a new decision, even if the editor saves through an import.
export function applyPublisherAcceptanceChanges(chapter: Chapter, previous?: Chapter): Chapter {
  if (!chapter.publisherManuscriptAcceptance) return chapter;
  const replacedFile = previous?.publisherManuscriptAcceptance === 'accepted' && previous.manuscriptReadyFile
    && ((chapter.manuscriptReadyFile?.trim() ?? '') !== previous.manuscriptReadyFile.trim()
      || chapter.manuscriptReadyFileSha256?.trim().toLowerCase() !== previous.manuscriptReadyFileSha256?.trim().toLowerCase());
  const changedLegacyRevision = previous?.publisherManuscriptAcceptance === 'accepted'
    && (chapter.revision01Submitted !== previous.revision01Submitted
      || chapter.dateRevision01Submitted !== previous.dateRevision01Submitted
      || chapter.chapterRevision !== previous.chapterRevision);
  if (canAcceptPublisherManuscript(chapter) && !replacedFile && !changedLegacyRevision) return chapter;
  return { ...chapter, publisherManuscriptAcceptance: undefined };
}
