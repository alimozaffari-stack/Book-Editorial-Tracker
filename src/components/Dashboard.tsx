import { projectOverview } from '../domain/projectOverview';
import { ProjectOverview } from './ProjectOverview';
import type { TaskReportCategory } from '../domain/remainingTasks';
import { ArrowRight, CheckCircle2, TriangleAlert } from 'lucide-react';
import type { Chapter, ProjectState } from '../types';
import { deriveChapterProgress } from '../domain/chapterProgress';
import { ProgressCharts } from './ProgressCharts';

interface DashboardProps {
  chapters: Chapter[];
  project?: ProjectState | null;
  onOpenChapter: (chapter: Chapter) => void;
  onViewChapters: () => void;
  onReport?: (category: TaskReportCategory) => void;
}

export function Dashboard({ chapters, project, onOpenChapter, onViewChapters, onReport }: DashboardProps) {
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
  const stages = new Map<string, number>();
  for (const { currentStage } of progress) {
    stages.set(currentStage.label, (stages.get(currentStage.label) ?? 0) + 1);
  }

  const attentionRows = flagged.map(({ chapter, discrepancies, blocking }) => (
    <li key={chapter.id} className="py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <button type="button" onClick={() => onOpenChapter(chapter)} className="rounded text-left text-sm font-semibold text-indigo-700 hover:underline">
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

      <ProjectOverview overview={overview} onReport={onReport} />

      <section aria-labelledby="editorial-worklist" className="rounded-xl border border-gray-200 bg-white px-5 py-4">
        <h2 id="editorial-worklist" className="text-base font-semibold text-gray-900">Editorial worklist</h2>
        <p className="mt-1 text-sm text-gray-600">Editorial decisions for contributor chapters are shown here; the introduction is listed separately. Worklist and readiness decisions are recorded independently and may differ.</p>
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3 text-sm">
          <div><dt className="text-gray-600">Contributor chapters settled</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => c.editorialWorkScope === 'contributor' && c.editorialWorkStatus === 'settled').length}</dd></div>
          <div><dt className="text-gray-600">Contributor chapters open</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => c.editorialWorkScope === 'contributor' && (c.editorialWorkStatus === 'open' || c.editorialWorkStatus === 'not-started')).length}</dd></div>
          <div><dt className="text-gray-600">Contributor chapters unclassified</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => c.editorialWorkScope === 'contributor' && !c.editorialWorkStatus).length}</dd></div>
          <div><dt className="text-gray-600">Scope not classified</dt><dd className="text-xl font-semibold tabular-nums">{chapters.filter(c => !c.editorialWorkScope).length}</dd></div>
        </dl>
        {chapters.some(c => c.editorialWorkScope === 'contributor' && (c.editorialWorkStatus === 'open' || c.editorialWorkStatus === 'not-started')) && <div className="mt-4"><h3 className="text-sm font-semibold text-gray-900">Open editorial actions</h3><ul className="mt-1 space-y-1">{chapters.filter(c => c.editorialWorkScope === 'contributor' && (c.editorialWorkStatus === 'open' || c.editorialWorkStatus === 'not-started')).map(c => <li key={c.id}><button type="button" onClick={() => onOpenChapter(c)} className="rounded text-left text-sm text-indigo-700 hover:underline">{c.id}: {c.title}</button></li>)}</ul></div>}
        {chapters.filter(c => c.editorialWorkScope === 'introduction').map(c => <p key={c.id} className="mt-3 text-sm text-gray-700">Introduction {c.id}: {c.editorialWorkStatus === 'settled' ? 'Settled' : c.editorialWorkStatus === 'open' ? 'Open' : c.editorialWorkStatus === 'not-started' ? 'Not started' : 'Unclassified'}</p>)}
      </section>

      <section aria-labelledby="manuscript-ready" className="rounded-xl border border-gray-200 bg-white px-5 py-4">
        <h2 id="manuscript-ready" className="text-base font-semibold text-gray-900">Ready for publisher submission</h2>
        <p className="mt-2 font-semibold">{eligible.length} eligible for publisher compilation</p>
        <p className="mt-1 text-sm text-gray-600">Editor-confirmed readiness; this does not record delivery to the publisher. A linked file is a reference, not proof that it was copied or sent.</p>
        <dl className="mt-3 flex flex-wrap gap-8 text-sm"><div><dt>Ready, file reference recorded</dt><dd className="text-xl font-semibold">{overview.references.length}</dd></div><div><dt>Ready, file pending identification</dt><dd className="text-xl font-semibold">{overview.missingReferences.length}</dd></div><div><dt>Not ready</dt><dd className="text-xl font-semibold">{chapters.filter(c => c.manuscriptReadiness === 'not-ready').length}</dd></div><div><dt>Unknown</dt><dd className="text-xl font-semibold">{chapters.filter(c => !c.manuscriptReadiness).length}</dd></div></dl>
        {settledWithoutReadiness > 0 && <p className="mt-3 text-sm text-gray-600">{settledWithoutReadiness} settled contributor {settledWithoutReadiness === 1 ? 'chapter has' : 'chapters have'} no recorded readiness decision. Review {settledWithoutReadiness === 1 ? 'it' : 'them'} individually.</p>}
        {chapters.some(c => c.editorialWorkScope === 'contributor' && c.editorialWorkStatus === 'settled' && c.manuscriptReadiness === 'not-ready') && <p className="mt-3 text-sm text-amber-800">Some settled editorial decisions have a separate not-ready status. Review both records.</p>}
        {chapters.some(c => c.editorialWorkScope === 'contributor' && (c.editorialWorkStatus === 'open' || c.editorialWorkStatus === 'not-started') && c.manuscriptReadiness === 'ready') && <p className="mt-3 text-sm text-amber-800">Some chapters marked ready still have open editorial work. Review both records.</p>}
        <ul className="mt-3 space-y-1 text-sm">{eligible.map(c => <li key={c.id}><button type="button" onClick={() => onOpenChapter(c)} className="text-left text-indigo-700 hover:underline">{c.id}: {c.title}</button> — {overview.references.includes(c) ? 'File reference recorded' : 'File reference missing'}</li>)}</ul>
      </section>

      <section aria-label="Recorded milestones">
        <h2 className="mb-2 font-semibold text-gray-900">Recorded milestones</h2>
        <p className="mb-3 text-sm text-gray-600">Stages across all chapters, including the introduction. See current editorial work and compilation readiness above.</p>
        <ProgressCharts stages={stages} total={chapters.length} />
      </section>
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
            <>
              <h3 className="mt-4 border-t border-gray-200 pt-4 text-sm font-semibold text-gray-900">Chapters by current stage</h3>
              <dl className="mt-2 space-y-2 text-sm">
                {[...stages].map(([label, count]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <dt className="text-gray-700">{label}</dt>
                    <dd className="font-semibold tabular-nums">{count}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
