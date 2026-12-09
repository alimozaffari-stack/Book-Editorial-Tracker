import type { Chapter } from '../types';
import { publisherDocument, publisherEligibilityConflicts, publisherRoster } from './manuscriptCompiler';
import { chapterTasks } from './remainingTasks';
import { publisherAcceptanceLabel } from './publisherAcceptance';

export function projectOverview(chapters: Chapter[]) {
  const contributors = chapters.filter(chapter => chapter.editorialWorkScope === 'contributor');
  const open = contributors.filter(chapter =>
    chapter.editorialWorkStatus === 'open' || chapter.editorialWorkStatus === 'not-started');
  const eligible = publisherRoster(chapters);
  const conflicts = publisherEligibilityConflicts(chapters);
  const introductions = chapters.filter(chapter =>
    chapter.editorialWorkScope === 'introduction' && chapter.editorialWorkStatus !== 'settled');
  return {
    eligible,
    underRevision: chapters.filter(chapter => publisherAcceptanceLabel(chapter) === 'Under revision'),
    needsAcceptance: chapters.filter(chapter => publisherAcceptanceLabel(chapter) === 'Acceptance needed'),
    conflicts,
    settled: contributors.filter(chapter => chapter.editorialWorkStatus === 'settled'),
    open,
    introductions,
    unclassified: open.filter(chapter => !chapter.editorialNextAction),
    references: eligible.filter(chapter => !!publisherDocument(chapter)),
    missingReferences: eligible.filter(chapter => !publisherDocument(chapter)),
    productionChecks: chapters.filter(chapter =>
      chapterTasks(chapter).some(task => task.category === 'Production Requirements to Check')),
  };
}

export type ProjectOverview = ReturnType<typeof projectOverview>;
