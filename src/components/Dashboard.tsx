import { projectOverview } from '../domain/projectOverview';
import { ProjectOverview } from './ProjectOverview';
import { allTasks, type TaskReportCategory } from '../domain/remainingTasks';
import { ArrowRight, BookOpen, CheckCircle2, TriangleAlert } from 'lucide-react';
import type { Chapter, ProjectState } from '../types';
import { deriveChapterProgress, orderedStageCounts } from '../domain/chapterProgress';
import { ProgressCharts } from './ProgressCharts';

interface DashboardProps {
  chapters: Chapter[];
  project?: ProjectState | null;
  onOpenChapter: (chapter: Chapter, trigger?: HTMLElement | null) => void;
  onViewChapters: () => void;
  onReport?: (category: TaskReportCategory) => void;
  onOpenCompiler?: (trigger?: HTMLElement | null) => void;
}

export function Dashboard({ chapters, project, onOpenChapter, onViewChapters, onReport, onOpenCompiler }: DashboardProps) {
  const progress = chapters.map(chapter => ({ chapter, ...deriveChapterProgress(chapter) }));
  const overview = projectOverview(chapters);
  const { eligible } = overview;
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
  const settledWithoutReadiness = chapters.filter(c => c.editorialWorkScope === 'contributor' && c.editorialWorkStatus === 'settled' && !c.manuscriptReadiness).length;
  const stages = orderedStageCounts(progress.map(item => item.currentStage));

  const attentionRows = flagged.map(({ chapter, discrepancies, blocking }) => (
    <li key={chapter.id} className="py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <button type="button" onClick={event => onOpenChapter(chapter, event.currentTarget)} className="rounded text-left text-sm font-semibold text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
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

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-gray-200 pb-5">
        <h1 className="text-2xl font-semibold text-gray-900">{project?.name ?? 'Dashboard'}</h1>
        <button type="button" onClick={onViewChapters} className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800">
          {chapters.length ? 'View chapters' : 'Go to chapters'}
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>

      <section aria-label="Recorded milestones" className="@container">
        <ProgressCharts stages={stages} total={chapters.length} />
      </section>

      <ProjectOverview overview={overview} onReport={onReport} onOpenCompiler={chapters.length > 0 ? onOpenCompiler : undefined} />

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section aria-labelledby="editorial-worklist" className="rounded-xl border border-gray-200 bg-white px-5 py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="editorial-worklist" className="text-base font-semibold text-gray-900">Editorial worklist</h2>
            {onReport && (
              <button type="button" onClick={() => onReport(allTasks)} className="rounded text-xs font-medium text-accent underline decoration-indigo-300 underline-offset-4 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                Open Tasks
              </button>
            )}
          </div>
          <p className="mt-1 max-w-[65ch] text-sm text-gray-600">Editorial decisions for contributor chapters (tracked independently from readiness). Introduction is listed separately.</p>
          <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3 text-sm">
            <div><dt className="text-gray-600">Contributor chapters settled</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => c.editorialWorkScope === 'contributor' && c.editorialWorkStatus === 'settled').length}</dd></div>
            <div><dt className="text-gray-600">Contributor chapters open</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => c.editorialWorkScope === 'contributor' && (c.editorialWorkStatus === 'open' || c.editorialWorkStatus === 'not-started')).length}</dd></div>
            <div><dt className="text-gray-600">Contributor chapters unclassified</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => c.editorialWorkScope === 'contributor' && !c.editorialWorkStatus).length}</dd></div>
            <div><dt className="text-gray-600">Scope not classified</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => !c.editorialWorkScope).length}</dd></div>
          </dl>
          {chapters.some(c => c.editorialWorkScope === 'contributor' && (c.editorialWorkStatus === 'open' || c.editorialWorkStatus === 'not-started')) && <div className="mt-4"><h3 className="text-sm font-semibold text-gray-900">Open editorial actions</h3><ul className="mt-1 space-y-1">{chapters.filter(c => c.editorialWorkScope === 'contributor' && (c.editorialWorkStatus === 'open' || c.editorialWorkStatus === 'not-started')).map(c => <li key={c.id}><button type="button" onClick={event => onOpenChapter(c, event.currentTarget)} className="rounded text-left text-sm text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">{c.id}: {c.title}</button></li>)}</ul></div>}
          {chapters.filter(c => c.editorialWorkScope === 'introduction').map(c => <p key={c.id} className="mt-3 text-sm text-gray-700">Introduction {c.id}: {c.editorialWorkStatus === 'settled' ? 'Settled' : c.editorialWorkStatus === 'open' ? 'Open' : c.editorialWorkStatus === 'not-started' ? 'Not started' : 'Unclassified'}</p>)}
        </section>

        <section aria-labelledby="manuscript-ready" className="rounded-xl border border-gray-200 bg-white px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="manuscript-ready" className="text-base font-semibold text-gray-900">Ready for publisher submission</h2>
            {onOpenCompiler && (
              <button
                type="button"
                disabled={chapters.length === 0}
                onClick={event => onOpenCompiler(event.currentTarget)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50"
              >
                <BookOpen aria-hidden="true" className="h-3.5 w-3.5" />
                Compile Manuscript
              </button>
            )}
          </div>
          <p className="mt-2 font-semibold">{eligible.length} eligible for publisher compilation</p>
          <p className="mt-1 max-w-[65ch] text-sm text-gray-600">Editor-confirmed readiness (does not record publisher delivery; linked files are references, not proof of sending).</p>
          <dl className="mt-3 flex flex-wrap gap-8 text-sm"><div><dt className="text-gray-600">Not ready</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => c.manuscriptReadiness === 'not-ready').length}</dd></div><div><dt className="text-gray-600">Unknown</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => !c.manuscriptReadiness).length}</dd></div></dl>
          {settledWithoutReadiness > 0 && <p className="mt-3 text-sm text-gray-600">{settledWithoutReadiness} settled contributor {settledWithoutReadiness === 1 ? 'chapter has' : 'chapters have'} no recorded readiness decision (counted as eligible for compilation because editorial work is settled; review individually to confirm readiness).</p>}
          {chapters.some(c => c.editorialWorkScope === 'contributor' && c.editorialWorkStatus === 'settled' && c.manuscriptReadiness === 'not-ready') && <p className="mt-3 text-sm text-amber-800">Some settled editorial decisions have a separate not-ready status. Review both records.</p>}
          {chapters.some(c => (c.editorialWorkStatus === 'open' || c.editorialWorkStatus === 'not-started' || (c.editorialWorkScope === 'introduction' && c.editorialWorkStatus !== 'settled')) && c.manuscriptReadiness === 'ready') && <p className="mt-3 text-sm text-amber-800">Some chapters marked ready still have open editorial work. Review both records.</p>}
          {overview.conflicts.length > 0 && <p className="mt-3 text-sm text-amber-800">Review conflicting editorial and readiness decisions: {overview.conflicts.map(c => c.id).join(', ')}.</p>}
          <ul className="mt-3 space-y-1 text-sm">{eligible.map(c => <li key={c.id}><button type="button" onClick={event => onOpenChapter(c, event.currentTarget)} className="rounded text-left text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">{c.id}: {c.title}</button> <span className="text-gray-600">· {overview.references.includes(c) ? 'File reference recorded' : 'File reference missing'}</span></li>)}</ul>
        </section>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(18rem,1fr)]">
        <section aria-labelledby="dashboard-attention" className="rounded-xl border border-gray-200 bg-white px-5 py-4">
          <h2 id="dashboard-attention" className="flex items-center gap-2 text-base font-semibold text-gray-900">
            {flagged.length > 0
              ? <TriangleAlert aria-hidden="true" className="h-5 w-5 text-amber-700" />
              : chapters.length > 0 && <CheckCircle2 aria-hidden="true" className="h-5 w-5 text-emerald-700" />}
            Recorded milestone checks
          </h2>
          {!chapters.length && <p className="mt-2 text-sm text-gray-600">Add or import chapters to begin tracking editorial progress.</p>}
          {chapters.length > 0 && flagged.length === 0 && <p className="mt-2 text-sm text-gray-600">No conflicts found in the recorded milestones. See Current work and readiness for outstanding actions and files.</p>}
          {flagged.length > 0 && (
            <>
              <p className="mt-2 text-sm text-gray-600">{flagged.length} {flagged.length === 1 ? 'chapter needs' : 'chapters need'} review. Select a chapter to open its record.</p>
              <ul className="mt-2 divide-y divide-gray-200">{attentionRows.slice(0, 3)}</ul>
              {flagged.length > 3 && (
                <details className="border-t border-gray-200 py-3">
                  <summary className="cursor-pointer rounded text-sm font-medium text-indigo-700">Show {flagged.length - 3} more</summary>
                  <ul className="divide-y divide-gray-200">{attentionRows.slice(3)}</ul>
                </details>
              )}
            </>
          )}
        </section>

        <section aria-labelledby="dashboard-progress" className="rounded-xl border border-gray-200 bg-white px-5 py-4">
          <h2 id="dashboard-progress" className="text-base font-semibold text-gray-900">Editorial progress</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-gray-700">Chapters</dt><dd className="font-semibold tabular-nums">{chapters.length.toLocaleString()}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-gray-700">Recorded words</dt><dd className="font-semibold tabular-nums">{wordCounts.length ? totalWords.toLocaleString() : 'Unavailable'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-gray-700">Average words per counted chapter</dt><dd className="font-semibold tabular-nums">{averageWords?.toLocaleString() ?? 'Unavailable'}</dd></div>
          </dl>
          {wordCounts.length < chapters.length && (
            <p className="mt-3 text-sm text-gray-600">Word counts recorded for {wordCounts.length.toLocaleString()} of {chapters.length.toLocaleString()} chapters.</p>
          )}
          {stages.size > 0 && (
            <details className="mt-4 border-t border-gray-200 pt-4">
              <summary className="cursor-pointer rounded text-sm font-semibold text-gray-900">Chapters by current stage</summary>
              <dl className="mt-2 space-y-2 text-sm">
                {[...stages].map(([label, count]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <dt className="text-gray-700">{label}</dt>
                    <dd className="font-semibold tabular-nums">{count}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
        </section>
      </div>
    </div>
  );
}
