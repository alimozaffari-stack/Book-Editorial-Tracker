import type { Chapter } from '../types';

export function EditorialWorkReview({ chapters, onReview }: {
  chapters: Chapter[];
  onReview?: (chapter: Chapter, trigger: HTMLElement, list: Chapter[]) => void;
}) {
  const unclassified = chapters.filter(chapter => !chapter.editorialWorkScope || !chapter.editorialWorkStatus);
  if (unclassified.length === 0) return null;

  const rows = (items: Chapter[]) => items.map(chapter => (
    <li key={chapter.id} className="break-words">
      {onReview ? (
        <button type="button" onClick={event => onReview(chapter, event.currentTarget, unclassified)}
          className="rounded text-left font-medium text-indigo-700 underline underline-offset-4">
          Review {chapter.id}: {chapter.title}
        </button>
      ) : <span>{chapter.id}: {chapter.title}</span>}
    </li>
  ));

  return (
    <div className="space-y-2 border-t border-slate-200 pt-3 text-sm">
      <p className="font-semibold text-gray-900">
        {unclassified.length} {unclassified.length === 1 ? 'chapter needs' : 'chapters need'} editorial classification
      </p>
      <p className="text-gray-600">Review the chapter group and work status before treating the worklist as complete.</p>
      <ul className="space-y-1">{rows(unclassified.slice(0, 3))}</ul>
      {unclassified.length > 3 && (
        <details>
          <summary className="cursor-pointer text-indigo-700">Show {unclassified.length - 3} more chapters</summary>
          <ul className="mt-2 space-y-1">{rows(unclassified.slice(3))}</ul>
        </details>
      )}
    </div>
  );
}
