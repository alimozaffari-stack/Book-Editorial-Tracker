import { useState } from 'react';
import type { Chapter } from '../types';

export type CollectionActions = {
  chapters: Chapter[];
  editable?: boolean;
  onEditEntry?: (chapter: Chapter, trigger: HTMLElement, list?: Chapter[]) => void;
  onViewChapters?: () => void;
};

export function EmptyCollection({ chapters, onEditEntry, onViewChapters, kind }: CollectionActions & { kind: 'bio' | 'abstract' }) {
  const [id, setId] = useState('');
  const selected = chapters.find(chapter => chapter.id === id);
  return <div className="space-y-3">
    <p className="text-sm text-gray-700">{kind === 'bio' ? 'No biographical statements' : 'No abstracts'} have been added yet.</p>
    {chapters.length && onEditEntry ? <div className="flex flex-wrap items-end gap-3">
      <label className="grid min-w-0 gap-1 text-sm font-medium">Chapter
        <select value={id} onChange={e => setId(e.target.value)} className="max-w-full rounded border border-gray-300 bg-white px-3 py-2">
          <option value="">Choose a chapter</option>
          {chapters.map(c => <option key={c.id} value={c.id}>{c.id} · {c.title}</option>)}
        </select>
      </label>
      <button disabled={!selected} className="rounded bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        onClick={e => selected && onEditEntry(selected, e.currentTarget, chapters)}>Add {kind === 'bio' ? 'a bio' : 'an abstract'}</button>
    </div> : !chapters.length && onViewChapters ? <button className="text-accent underline" onClick={onViewChapters}>Go to Chapters</button>
      : <p className="text-sm text-gray-600">Open the project for editing to add {kind === 'bio' ? 'a bio' : 'an abstract'}.</p>}
  </div>;
}
