import { useEffect, useLayoutEffect, useRef } from 'react';
import { projectOverview } from '../domain/projectOverview';
import { ProjectOverview } from './ProjectOverview';
import { chapterTasks, type TaskReportCategory } from '../domain/remainingTasks';
import { TriangleAlert } from 'lucide-react';
import type { Chapter, ProjectState } from '../types';
import { deriveChapterProgress, orderedStageCounts } from '../domain/chapterProgress';
import { ProgressCharts } from './ProgressCharts';
import { EditorialWorkReview } from './EditorialWorkReview';
import { publisherAcceptanceLabel } from '../domain/publisherAcceptance';
import type { ChapterDetailSection } from './ChapterDetail';
import { PublisherReview, type PublisherReviewAccess } from './PublisherReview';
import { VolumeProduction, type ProofReviewAccess } from './ProofReview';
import type { ProductionHandoffRequest, ReturnToChapterProofs } from './ProductionHandoff';

const editorialStatusLabels = { open: 'Open', settled: 'Settled', 'not-started': 'Not started' };

interface DashboardProps {
  bookTools?: React.ReactNode;
  chapters: Chapter[];
  project?: ProjectState | null;
  publisherReview?: PublisherReviewAccess;
  proofReview?: ProofReviewAccess;
  handoffRequest?: ProductionHandoffRequest;
  returnToProofs?: ReturnToChapterProofs;
  onOpenChapter: (chapter: Chapter, trigger?: HTMLElement | null, section?: ChapterDetailSection, list?: Chapter[]) => void;
  onIncoming?: () => void;
  onReport?: (category: TaskReportCategory) => void;
}

export function Dashboard({ chapters, project, bookTools, publisherReview, proofReview, handoffRequest, returnToProofs,
  onOpenChapter, onIncoming, onReport }: DashboardProps) {
  const progress = chapters.map(chapter => ({ chapter, ...deriveChapterProgress(chapter) }));
  const overview = projectOverview(chapters);
  const { eligible, underRevision, needsAcceptance } = overview;
  const flagged = progress
    .filter(item => item.discrepancies.length > 0)
    .map(item => ({
      ...item,
      blocking: item.discrepancies.some(issue => issue.severity === 'blocking'),
    }))
    .sort((left, right) => Number(right.blocking) - Number(left.blocking));
  const wordCounts = progress.flatMap(item => item.currentWordCount === undefined ? [] : [item.currentWordCount]);
  const totalWords = wordCounts.reduce((total, count) => total + count, 0);
  const averageWords = wordCounts.length ? Math.round(totalWords / wordCounts.length) : undefined;
  const stages = orderedStageCounts(progress.map(item => item.currentStage));
  const showPublisherAction = handoffRequest?.action === 'submission' || handoffRequest?.action === 'publisher-review';
  const canRecord = Boolean(publisherReview?.onRecord);

  const production = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (handoffRequest && production.current) production.current.open = true;
  }, [handoffRequest]);

  useEffect(() => {
    if (handoffRequest?.action === 'publisher-review' || (handoffRequest?.action === 'submission' && !canRecord)) {
      // Let the tab's scroll reset finish, even when the window is minimised.
      const timer = window.setTimeout(() => {
        const heading = document.getElementById('publisher-review');
        const section = heading?.closest('section');
        const target = returnToProofs?.section === 'readiness'
          ? section?.querySelector<HTMLElement>('fieldset[data-review-dirty] input:not(:disabled), button[data-publisher-feedback]:not(:disabled)')
          : undefined;
        (target ?? heading)?.focus();
      });
      return () => window.clearTimeout(timer);
    }
  }, [handoffRequest, canRecord, returnToProofs?.section]);

  const readinessRows = (items: Chapter[], showFileStatus = false) => items.map(chapter => (
    <li key={chapter.id} className="min-w-0 text-sm [overflow-wrap:anywhere]">
      <button type="button" onClick={event => onOpenChapter(chapter, event.currentTarget, 'readiness', items)}
        aria-label={`Review publisher readiness for ${chapter.id}: ${chapter.title}`}
        className="rounded text-left font-medium text-accent underline decoration-accent-border underline-offset-4 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
        {chapter.id}: {chapter.title}
      </button>
      <p className="mt-0.5 text-gray-600">
        {publisherAcceptanceLabel(chapter)}
        {showFileStatus && <> · {overview.references.includes(chapter) ? 'File reference recorded' : 'Approved Word file still needed'}</>}
      </p>
    </li>
  ));

  const attentionRows = flagged.map(({ chapter, discrepancies, blocking }) => (
    <li key={chapter.id} className="py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <button type="button" onClick={event => onOpenChapter(chapter, event.currentTarget, undefined, flagged.map(item => item.chapter))} className="rounded text-left text-sm font-semibold text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
          {chapter.id} · {chapter.title}
        </button>
        <span className={blocking ? 'text-xs font-semibold text-amber-900' : 'text-xs font-medium text-gray-600'}>
          {blocking ? 'Workflow conflict' : 'Metadata review'}
        </span>
      </div>
      <ul className="mt-1 space-y-1 text-sm text-gray-700">
        {discrepancies.map(issue => <li key={issue.code + (issue.recordIds ?? []).join(',')}>{issue.message}</li>)}
      </ul>
    </li>
  ));

  const jumpToReview = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const heading = document.getElementById(event.currentTarget.hash.slice(1));
    if (!heading || !production.current) return;
    event.preventDefault();
    production.current.open = true;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  };
  const link = 'text-left font-medium text-accent underline underline-offset-4 hover:text-accent-hover';
    const workRows = (rows: Chapter[]) => rows.map(c => <li key={c.id} className="grid gap-1 border-b border-gray-200 py-2 lg:py-4 sm:grid-cols-[5rem_1fr]">
      <span className="text-sm font-semibold text-gray-600">{c.id}</span><div>
      <button className={link} onClick={e => onOpenChapter(c,e.currentTarget,'editorial-work',overview.open)}>{c.title}</button>
      <p className="mt-1 font-semibold">{chapterTasks(c)[0]?.action}{c.editorialNextAction==='send-feedback' && <> · <button className={link} onClick={e=>onOpenChapter(c,e.currentTarget,'feedback',overview.open)}>Record sent feedback</button></>}</p></div></li>);
    return <div className="book-dashboard mx-auto max-w-[92rem] space-y-6 p-4 sm:p-6 xl:p-8">
      <header className="space-y-4 border-b border-gray-200 pb-5">
        <h1 className="text-2xl lg:text-3xl font-semibold">{project?.name || 'Dashboard'}</h1>
        <div role="group" aria-label="Book actions" className="book-actions">
          {onIncoming && <button type="button" disabled={!chapters.length} onClick={onIncoming}>Assisted chapter intake</button>}
          {bookTools}
        </div>
      </header>
      <div className="dashboard-columns">
        <section className="worklist"><h2>Editorial work</h2>
          <p className="mt-2 text-gray-600">{overview.open.length} open contributor {overview.open.length === 1 ? 'chapter' : 'chapters'}</p>
          <ul className="mt-2 lg:mt-4 border-t border-gray-200">{workRows(overview.open.slice(0,5))}</ul>
          {overview.open.length > 5 && <details><summary>Show {overview.open.length-5} more chapters</summary><ul>{workRows(overview.open.slice(5))}</ul></details>}
          {chapters.filter(c=>c.editorialWorkScope==='introduction').map(c=><p className="border-b border-gray-200 py-4" key={c.id}>Introduction · <button className={link} onClick={e=>onOpenChapter(c,e.currentTarget,'editorial-work',chapters.filter(row=>row.editorialWorkScope==='introduction'))}>{c.id} · {c.title}</button> · {c.editorialWorkStatus ? editorialStatusLabels[c.editorialWorkStatus] : 'Unclassified'}</p>)}
          <p className="mt-4 text-sm text-gray-600">{overview.settled.length} contributor {overview.settled.length===1?'chapter':'chapters'} marked settled</p>
          <EditorialWorkReview chapters={chapters} onReview={(c,t,list)=>onOpenChapter(c,t,'editorial-work',list)} />
        </section>
        <section aria-label="Publisher readiness" className="readiness"><div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="text-xl font-semibold">Publisher readiness</h2>
            {project && publisherReview && <a href="#publisher-review" className={link} onClick={jumpToReview}>Publisher review</a>}
            {project && proofReview && <a href="#volume-production" className={link} onClick={jumpToReview}>Volume production</a>}
          </div>
          <p className="text-lg font-semibold">{eligible.length} accepted for publisher manuscript</p>
          {eligible.length===1 && <ul>{readinessRows(eligible, true)}</ul>}
          <p className="text-pretty text-sm">{overview.eligible.length === 0
            ? 'File checks begin once at least one chapter is accepted.'
            : <>{overview.references.length} approved file {overview.references.length === 1 ? 'reference' : 'references'} recorded · {overview.missingReferences.length} still needed. Compile Manuscript verifies files on disk.</>}</p>
          <details className="border-t border-gray-200 pt-3 text-sm" open={underRevision.length > 0}>
            <summary className="cursor-pointer text-accent">Under revision · {underRevision.length}</summary>
            <ul>{readinessRows(underRevision)}</ul>
          </details>
          <details className="text-sm">
            <summary className="cursor-pointer text-accent">Acceptance needed · {needsAcceptance.length}</summary>
            <ul>{readinessRows(needsAcceptance)}</ul>
          </details>
          {eligible.length>1 && overview.missingReferences.length>0 && <div>
            <h3 className="mb-2 text-sm font-semibold">{overview.missingReferences.length} approved Word {overview.missingReferences.length === 1 ? 'file' : 'files'} to link</h3>
            <ul className="space-y-3">{readinessRows(overview.missingReferences)}</ul>
          </div>}
          {eligible.length>1 && overview.references.length>0 && <details><summary className="cursor-pointer text-accent">View chapters with file references</summary><ul>{readinessRows(overview.references, true)}</ul></details>}
        </section>
      </div>
      {project && (publisherReview || proofReview) && <details ref={production} open={Boolean(handoffRequest)} className="border-t border-gray-200 pt-3">
        <summary className="font-semibold text-accent">Publisher review &amp; Volume production</summary>
        <div className="dashboard-columns production-pair mt-4">
      {project && publisherReview && <PublisherReview key={`publisher-${project.generationId}`} {...publisherReview} chapters={chapters}
        openEntry={handoffRequest?.action === 'submission' ? handoffRequest : undefined} returnToProofs={showPublisherAction ? returnToProofs : undefined}
        onOpenChapter={onOpenChapter} />}
      {project && proofReview && <VolumeProduction key={`production-${project.generationId}`} {...proofReview} chapters={chapters} onOpenChapter={onOpenChapter}
        openEntry={!showPublisherAction ? handoffRequest : undefined} returnToProofs={!showPublisherAction ? returnToProofs : undefined} />}
        </div>
      </details>}
      <details className="border-t border-gray-200 pt-3">
        <summary className="font-semibold text-accent">Chapter stages &amp; Recorded milestones</summary>
      <div className="dashboard-columns pt-4"><section><h2 className="text-xl font-semibold">Chapter stages</h2><p className="mt-1 text-sm text-gray-600">{chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'} in total</p>
        <dl className="mt-4 max-w-3xl space-y-3">{[...stages].map(([label,n])=><div className="grid grid-cols-[minmax(7rem,1fr)_minmax(3rem,2fr)_4rem] items-center gap-3 text-sm" key={label}><dt>{label}</dt><dd aria-hidden="true" className="h-2 rounded bg-accent-soft"><div className="h-full rounded bg-accent" style={{width:(100*n/chapters.length)+'%'}} /></dd><dd>{n} · {Math.round(100*n/chapters.length)}%</dd></div>)}</dl></section>
        <section><h2 className="text-lg font-semibold">Recorded milestones</h2>{flagged.length?<ul>{attentionRows}</ul>:<p className="mt-2 text-sm">{chapters.length?'No conflicts found.':'Add or import chapters to begin.'}</p>}</section></div>
      <details className="border-t border-gray-200 pt-3"><summary className="cursor-pointer text-accent">View project statistics</summary><ProjectOverview compact overview={overview} onReport={onReport}/><p className="my-3 text-sm">Recorded words · {wordCounts.length?totalWords.toLocaleString():'Unavailable'}　 Average per counted chapter · {averageWords?.toLocaleString() ?? 'Unavailable'}</p><ProgressCharts stages={stages} total={chapters.length}/></details>
      </details>
    </div>;

}
