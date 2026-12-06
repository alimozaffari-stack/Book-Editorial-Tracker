import type { ProjectOverview as Overview } from '../domain/projectOverview';
import type { TaskReportCategory } from '../domain/remainingTasks';

export function ProjectOverview({ overview, onReport, verifiedFiles }: {
  overview: Overview;
  onReport?: (category: TaskReportCategory) => void;
  verifiedFiles?: number;
}) {
  const items = [
    { label: 'Eligible for publisher compilation', chapters: overview.eligible },
    { label: 'Open contributor chapters', chapters: overview.open, category: 'Open contributor chapters' },
    { label: 'Next action unclassified', chapters: overview.unclassified, category: 'Open contributors without a classified action' },
    { label: 'Introduction work', chapters: overview.introductions, category: 'Introduction' },
    { label: 'File references recorded', chapters: overview.references },
    { label: 'File references missing', chapters: overview.missingReferences },
    { label: 'Production requirements to check', chapters: overview.productionChecks, category: 'Production Requirements to Check' },
  ] satisfies { label: string; chapters: { id: string }[]; category?: TaskReportCategory }[];
  return (
    <section aria-label="Current project overview" className="mb-4 rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="font-semibold text-gray-900">Current work and readiness</h2>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
        {items.map(({label, chapters, category}) => (
          <div key={label}>
            <dt className="text-sm text-gray-700">
              {onReport && category
                ? <button type="button" className="text-left text-indigo-700 underline" onClick={() => onReport(category)}>{label}</button>
                : label}
            </dt>
            <dd className="text-lg font-semibold tabular-nums">{chapters.length}</dd>
            {chapters.length > 0 && chapters.length <= 8 && category &&
              <dd className="text-xs text-gray-600">{chapters.map(chapter => chapter.id).join(', ')}</dd>}
          </div>
        ))}
        <div>
          <dt className="text-sm text-gray-700">Files verified in compiler</dt>
          <dd className="text-sm font-semibold">{verifiedFiles ?? 'Check in Compile Manuscript'}</dd>
        </div>
      </dl>
    </section>
  );
}
