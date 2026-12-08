import { projectOverview } from '../domain/projectOverview';
import { ProjectOverview } from './ProjectOverview';
import { allTasks, chapterTasks, type TaskReportCategory } from '../domain/remainingTasks';
import { TriangleAlert } from 'lucide-react';
import type { Chapter, ProjectState } from '../types';
import { deriveChapterProgress, orderedStageCounts } from '../domain/chapterProgress';
import { ProgressCharts } from './ProgressCharts';
import { EditorialWorkReview } from './EditorialWorkReview';
import type { ChapterDetailSection } from './ChapterDetail';

interface DashboardProps {
  chapters: Chapter[];
  project?: ProjectState | null;
  onOpenChapter: (chapter: Chapter, trigger?: HTMLElement | null, section?: ChapterDetailSection) => void;
  onViewChapters: () => void;
  onReport?: (category: TaskReportCategory) => void;
  onOpenCompiler?: (trigger?: HTMLElement | null) => void;
}

export function Dashboard({ chapters, project, onOpenChapter, onViewChapters, onReport, onOpenCompiler }: DashboardProps) {
  const progress = chapters.map(chapter => ({ chapter, ...deriveChapterProgress(chapter) }));
  const overview = projectOverview(chapters);
  const { eligible, conflicts } = overview;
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

  const readinessRows = (items: Chapter[], conflict = false) => items.map(chapter => (
    <li key={chapter.id} className="min-w-0 text-sm [overflow-wrap:anywhere]">
      <button type="button" onClick={event => onOpenChapter(chapter, event.currentTarget, 'readiness')}
        aria-label={`Review publisher readiness for ${chapter.id}: ${chapter.title}`}
        className="rounded text-left font-medium text-accent underline decoration-accent-border underline-offset-4 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
        {chapter.id}: {chapter.title}
      </button>
      <p className="mt-0.5 text-gray-600">
        {conflict
          ? chapter.manuscriptReadiness === 'not-ready' ? 'Editorial work settled · Marked not ready' : 'Marked ready · Editorial work unfinished'
          : <>{chapter.manuscriptReadiness === 'ready' ? 'Editorially ready' : 'Eligible from settled editorial work'} · {overview.references.includes(chapter) ? 'File reference recorded' : 'Approved Word file still needed'} · <button className={link} aria-label={`${overview.references.includes(chapter) ? 'Review file' : 'Link approved Word file'} for ${chapter.id}`} onClick={e=>onOpenChapter(chapter,e.currentTarget,'readiness')}>{overview.references.includes(chapter) ? 'Review file' : 'Link approved Word file'}</button></>}
      </p>
    </li>
  ));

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

  const link = 'text-left font-medium text-accent underline underline-offset-4 hover:text-accent-hover';
    const workRows = (rows: Chapter[]) => rows.map(c => <li key={c.id} className="grid gap-1 border-b border-gray-200 py-2 lg:py-4 sm:grid-cols-[5rem_1fr]">
      <span className="text-sm font-semibold text-gray-600">{c.id}</span><div>
      <button className={link} onClick={e => onOpenChapter(c,e.currentTarget,'editorial-work')}>{c.title}</button>
      <p className="mt-1 font-semibold">{chapterTasks(c)[0]?.action}{c.editorialNextAction==='send-feedback' && <> · <button className={link} onClick={e=>onOpenChapter(c,e.currentTarget,'feedback')}>Record sent feedback</button></>}</p></div></li>);
    return <div className="max-w-[122rem] space-y-3 p-3 sm:p-4 lg:space-y-8 lg:p-8 xl:px-14 xl:py-10">
      <header className="border-b border-gray-200 pb-2 lg:pb-6"><p className="hidden lg:block mb-2 text-sm text-gray-600">Dashboard</p>
        <div className="flex flex-wrap items-center justify-between gap-4"><h1 className="text-2xl lg:text-3xl font-semibold">{project?.name || 'Dashboard'}</h1><button className={link} onClick={onViewChapters}>{chapters.length ? 'View chapters' : 'Go to chapters'}</button></div></header>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.8fr)_minmax(18rem,1fr)]">
        <section><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-2xl font-semibold">Editorial work</h2>{onReport && <button className={link} onClick={()=>onReport(allTasks)}>Open Tasks &amp; reports</button>}</div>
          <p className="mt-2 text-gray-600">{overview.open.length} open contributor {overview.open.length === 1 ? 'chapter' : 'chapters'}</p>
          <EditorialWorkReview chapters={chapters} onReview={(c,t)=>onOpenChapter(c,t,'editorial-work')} />
          <ul className="mt-2 lg:mt-4 border-t border-gray-200">{workRows(overview.open.slice(0,5))}</ul>
          {overview.open.length > 5 && <details><summary>Show {overview.open.length-5} more chapters</summary><ul>{workRows(overview.open.slice(5))}</ul></details>}
          {chapters.filter(c=>c.editorialWorkScope==='introduction').map(c=><p className="border-b border-gray-200 py-4" key={c.id}>Introduction · <button className={link} onClick={e=>onOpenChapter(c,e.currentTarget,'editorial-work')}>{c.id} · {c.title}</button> · {c.editorialWorkStatus || 'Unclassified'}</p>)}
          <p className="mt-4 text-sm text-gray-600">{overview.settled.length} contributor {overview.settled.length===1?'chapter':'chapters'} settled</p>
        </section>
        <section aria-label="Publisher readiness" className="space-y-4 rounded-lg border-t-4 border-accent bg-white p-6"><h2 className="text-xl font-semibold">Publisher readiness</h2>
          <p className="text-2xl font-semibold text-accent">{eligible.length} {eligible.length===1?'chapter':'chapters'} eligible</p>
          {eligible.length===1 && <ul>{readinessRows(eligible)}</ul>}
          <p className="text-sm">Compile Manuscript checks the linked Word files.</p>
          <p className="border-t border-gray-200 pt-3 text-sm">{chapters.filter(c=>!c.manuscriptReadiness).length} without a readiness decision · {chapters.filter(c=>c.manuscriptReadiness==='not-ready').length} marked not ready</p>
          {conflicts.length>0 && <div><h3 className="font-medium text-amber-900">Conflicting readiness decisions</h3><ul>{readinessRows(conflicts,true)}</ul></div>}
          {onOpenCompiler && <button className="rounded bg-accent px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={!chapters.length} onClick={e=>onOpenCompiler(e.currentTarget)}>Compile Manuscript</button>}
          {eligible.length>1 && overview.missingReferences.length>0 && <ul className="space-y-3">{readinessRows(overview.missingReferences)}</ul>}
          {eligible.length>1 && overview.references.length>0 && <details><summary className="cursor-pointer text-accent">View eligible chapters and file links</summary><ul>{readinessRows(overview.references)}</ul></details>}
        </section>
      </div>
      <div className="grid gap-8 border-t border-gray-200 pt-6 lg:grid-cols-[minmax(0,1.8fr)_minmax(18rem,1fr)]"><section><h2 className="text-xl font-semibold">Production stages</h2><p className="mt-1 text-sm text-gray-600">{chapters.length} chapters in total</p>
        <dl className="mt-4 max-w-3xl space-y-3">{[...stages].map(([label,n])=><div className="grid grid-cols-[minmax(7rem,1fr)_minmax(3rem,2fr)_4rem] items-center gap-3 text-sm" key={label}><dt>{label}</dt><dd aria-hidden="true" className="h-2 rounded bg-accent-soft"><div className="h-full rounded bg-accent" style={{width:(100*n/chapters.length)+'%'}} /></dd><dd>{n} · {Math.round(100*n/chapters.length)}%</dd></div>)}</dl></section>
        <section><h2 className="text-lg font-semibold">Recorded milestones</h2>{flagged.length?<ul>{attentionRows}</ul>:<p className="mt-2 text-sm">{chapters.length?'No conflicts found.':'Add or import chapters to begin.'}</p>}</section></div>
      <details className="border-t border-gray-200 pt-3"><summary className="cursor-pointer text-accent">View project statistics</summary><ProjectOverview compact overview={overview} onReport={onReport} onOpenCompiler={chapters.length?onOpenCompiler:undefined}/><p className="my-3 text-sm">Recorded words · {wordCounts.length?totalWords.toLocaleString():'Unavailable'}　 Average per counted chapter · {averageWords?.toLocaleString() ?? 'Unavailable'}</p><ProgressCharts stages={stages} total={chapters.length}/></details>
    </div>;

}
