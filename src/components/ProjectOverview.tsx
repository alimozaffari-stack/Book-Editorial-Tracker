import type { ProjectOverview as Overview } from '../domain/projectOverview';
import type { TaskReportCategory } from '../domain/remainingTasks';

export function ProjectOverview({ overview, onReport, onOpenCompiler, verifiedFiles, compact = false }: {
  overview: Overview;
  onReport?: (category: TaskReportCategory) => void;
  onOpenCompiler?: (trigger?: HTMLElement | null) => void;
  verifiedFiles?: number;
  compact?: boolean;
}) {
  const items = [
    { label: 'Accepted for publisher manuscript', chapters: overview.eligible, category: 'Accepted for publisher manuscript' },
    { label: 'Under revision', chapters: overview.underRevision, category: 'Under revision' },
    { label: 'Acceptance needed', chapters: overview.needsAcceptance, category: 'Acceptance needed' },
    { label: 'Open contributor chapters', chapters: overview.open, category: 'Open contributor chapters' },
    { label: 'Next action unclassified', chapters: overview.unclassified, category: 'Open contributors without a classified action' },
    { label: 'Introduction work', chapters: overview.introductions, category: 'Introduction' },
    { label: 'Approved file references recorded', chapters: overview.references },
    { label: 'Approved file references missing', chapters: overview.missingReferences },
    { label: 'Production requirements to check', chapters: overview.productionChecks, category: 'Production Requirements to Check' },
  ] satisfies { label: string; chapters: { id: string }[]; category?: TaskReportCategory }[];
  return (
    <section aria-label="Current project overview" className={compact ? 'rounded-xl border border-gray-200 bg-white px-3.5 py-2.5' : 'mb-4 rounded-xl border border-gray-200 bg-white p-4'}>
      <h2 className={compact ? 'text-sm font-semibold text-gray-900' : 'font-semibold text-gray-900'}>Editorial work and file preparation</h2>
      <dl className={compact ? 'mt-2 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4' : 'mt-3 grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4'}>
        {items.map(({label, chapters, category}) => (
          <div key={label}>
            <dt className={compact ? 'text-xs text-gray-700 leading-snug' : 'text-sm text-gray-700'}>
              {onReport && category
                ? <button type="button" className="rounded text-left text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={() => onReport(category)}>{label}</button>
                : label}
            </dt>
            <dd className={compact ? 'text-base font-semibold tabular-nums text-gray-900' : 'text-lg font-semibold tabular-nums text-gray-900'}>{chapters.length}</dd>
            {chapters.length > 0 && chapters.length <= 8 && category &&
              <dd className="text-xs text-gray-600 tabular-nums">{chapters.map(chapter => chapter.id).join(', ')}</dd>}
          </div>
        ))}
        <div>
          <dt className={compact ? 'text-xs text-gray-700 leading-snug' : 'text-sm text-gray-700'}>Files verified in compiler</dt>
          <dd className={compact ? 'mt-0.5 text-sm font-semibold text-gray-900 tabular-nums' : 'mt-0.5 text-sm font-semibold text-gray-900 tabular-nums'}>
            {verifiedFiles !== undefined ? verifiedFiles : onOpenCompiler ? (
              <button
                type="button"
                onClick={event => onOpenCompiler(event.currentTarget)}
                className="rounded text-left font-semibold text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                Check in Compile Manuscript
              </button>
            ) : 'Check in Compile Manuscript'}
          </dd>
        </div>
      </dl>
    </section>
  );
}
