import { askEditor } from './useDecision';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Chapter } from '../types';
import { chapterMaterialsError, permissionStatuses, sameEditableChapterField } from '../domain/chapterMaterials';
import { MaterialsExportPanel } from './MaterialsExportPanel';
import { ChapterMaterialsSection } from './ChapterMaterialsSection';

export function ChapterMaterialsView({ chapters, editable, onPeek, beforeManage, onSave, onDirtyChange, onUpload, onReveal, onExport }: {
  chapters: Chapter[];
  editable: boolean;
  beforeManage?: () => Promise<boolean>;
  onPeek?: (chapter: Chapter, trigger: HTMLElement, list: Chapter[]) => void;
  onSave: (chapter: Chapter) => Promise<{ chapter: Chapter; unchanged: boolean }>;
  onDirtyChange: (dirty: boolean) => void;
  onUpload?: () => Promise<string | undefined>;
  onReveal?: (reference: string) => Promise<void>;
  onExport: React.ComponentProps<typeof MaterialsExportPanel>["onExport"];
}) {
  const [draft, setDraft] = useState<Chapter | null>(null);
  const [base, setBase] = useState<Chapter | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const returnTo = useRef('');
  const moveFocus = useRef(false);
  const back = useRef<HTMLButtonElement>(null);
  const index = useRef<HTMLTableElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ error: boolean; text: string } | undefined>(undefined);
  const changed = Boolean(draft && (!sameEditableChapterField('materials', draft, base) || !sameEditableChapterField('contributorDeclarations', draft, base)));
  useEffect(() => { onDirtyChange(changed || busy); }, [changed, busy, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (draft) back.current?.focus();
    else {
      const trigger = Array.from(index.current?.querySelectorAll('button') ?? []).find(el => el.dataset.chapter === returnTo.current);
      (trigger ?? search.current)?.focus();
    }
  }, [draft]);

  const select = async (id: string, fromLink = false) => {
    if (id && !draft && beforeManage && !await beforeManage()) return;
    if (changed && !await askEditor('Discard unsaved tracker changes? Any files already uploaded stay in the materials folder.')) return;
    const chapter = chapters.find(row => row.id === id) ?? null;
    setDraft(chapter);
    setBase(chapter);
    setMessage(undefined);
    moveFocus.current = fromLink;
    if (id) returnTo.current = id;
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || !changed || !editable || busy) return;
    const error = chapterMaterialsError(draft);
    if (error) { setMessage({ error: true, text: error }); return; }
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await onSave(draft);
      setDraft(result.chapter);
      setBase(result.chapter);
      setMessage({ error: false, text: 'Materials and permissions saved.' });
    } catch (error) {
      const conflict = error && typeof error === 'object' && 'kind' in error && error.kind === 'conflict';
      setMessage({ error: true, text: conflict
        ? 'This chapter changed elsewhere. Your draft is still visible; select the chapter again to load the latest saved record.'
        : error instanceof Error ? error.message : 'Could not save. Your draft is still visible.' });
    } finally { setBusy(false); }
  };

  const chaptersWithMaterials = chapters.filter(chapter => (chapter.materials?.length ?? 0) > 0).length;
  const visible = chapters.filter(chapter => {
    const items = chapter.materials ?? [];
    const open = items.some(item => !['granted','not-required'].includes(item.permissionStatus));
    const search = [chapter.id, chapter.title, ...items.map(item => item.label)].join(' ').toLowerCase();
    return (!onlyOpen || open) && search.includes(query.trim().toLowerCase());
  });

  return <section className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6" aria-labelledby="materials-view-title">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h1 id="materials-view-title" className="text-2xl font-semibold text-gray-900">Figures, Tables &amp; Permissions</h1>
      {chapters.length > 0 && (
        <p className="text-sm text-gray-600 tabular-nums">
          Material records in {chaptersWithMaterials} of {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'}
        </p>
      )}
    </div>
    {!draft && chapters.length > 0 && <p className="max-w-[65ch] text-sm text-gray-700">{editable
      ? 'Choose a chapter to add figures or tables and record their permissions.'
      : 'Choose a chapter to view its figures, tables and permission records.'}</p>}
    {chapters.length === 0 ? <p>Add a chapter before uploading materials.</p> : draft &&
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-0 max-w-md flex-[1_1_16rem] text-sm font-semibold">Chapter
          <select className="mt-1 block w-full min-w-0 truncate rounded-md border border-gray-300 p-2" value={draft?.id ?? ''} disabled={busy} onChange={e => select(e.target.value)}>
            <option value="">Choose a chapter</option>
            {chapters.map(chapter => <option key={chapter.id} value={chapter.id}>{chapter.id}: {chapter.title}</option>)}
          </select>
        </label>
        <button type="button" className="px-1 py-2 text-sm font-medium text-accent underline underline-offset-2" disabled={busy} onClick={() => select(draft.id)}>Reload chapter records</button>
      </div>}
    {!draft && chapters.length > 0 && <section className="space-y-3" aria-labelledby="rights-index">
      <h2 id="rights-index" className="text-lg font-semibold">Permissions by chapter</h2>
      <p className="text-sm">Saved items only. A contributor declaration does not clear third-party rights. Check publisher requirements in the project status brief.</p>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex flex-wrap items-center gap-2">Find a chapter or item <input ref={search} type="search" className="rounded-md border bg-white p-2" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} />Not reviewed, pending or refused</label>
        <span role="status">{visible.length} of {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'}</span>
        {(query || onlyOpen) && <button type="button" className="text-accent underline" onClick={() => {setQuery('');setOnlyOpen(false);search.current?.focus();}}>Clear filters</button>}
      </div>
      {visible.length === 0 ? <p>No chapters match. Clear the search or filter.</p> :
        <div className="overflow-x-auto rounded-lg border bg-white"><table ref={index} className="rights-index w-full text-left text-sm">
          <thead><tr><th>Chapter</th><th>Item permissions</th><th>Declarations</th></tr></thead>
          <tbody>{visible.map(chapter => <tr key={chapter.id} className="cursor-pointer hover:bg-gray-50" onClick={event => {
            if (!(event.target as Element).closest('button')) event.currentTarget.querySelector('button')?.click();
          }}>
            <th scope="row"><button data-chapter={chapter.id} className="text-left text-accent underline" type="button" onClick={e => onPeek ? onPeek(chapter, e.currentTarget, visible) : select(chapter.id,true)}>{chapter.id} · {chapter.title}</button>
              {onPeek && <button type="button" className="block text-accent underline" onClick={() => select(chapter.id,true)}>Manage materials</button>}
            </th>
            <td>{chapter.materials?.length ? chapter.materials.map(item => <div key={item.id}>
              {item.label} · <span className={['granted','not-required'].includes(item.permissionStatus) ? '' : 'font-semibold'}>{permissionStatuses[item.permissionStatus]}</span>
            </div>) : 'No items recorded'}</td>
            <td>{chapter.contributorDeclarations?.length ?? 0}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>}
    {draft && <button ref={back} type="button" disabled={busy} className="text-sm text-accent underline" onClick={() => select('',true)}>Back to permissions by chapter</button>}
    {draft && <form onSubmit={save}>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-slate-200 bg-slate-50 px-3 py-2">
        {editable && <button type="submit" disabled={!changed || busy} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:bg-slate-200 disabled:text-slate-600">Save materials</button>}
        {message ? <p role={message.error ? 'alert' : 'status'} className={message.error ? 'text-sm text-red-800' : 'text-sm text-green-800'}>{message.text}</p>
          : editable && <p role="status" className="text-sm text-slate-600">{busy ? 'Working…' : changed ? 'Unsaved changes' : 'No unsaved changes'}</p>}
      </div>
      <ChapterMaterialsSection
        materials={draft.materials ?? []} declarations={draft.contributorDeclarations ?? []}
        editable={editable} disabled={busy} onUpload={onUpload} onReveal={onReveal} onFileBusy={setBusy}
        onMaterials={materials => setDraft(current => current && { ...current, materials })}
        onDeclarations={contributorDeclarations => setDraft(current => current && { ...current, contributorDeclarations })}
      />
    </form>}
    <MaterialsExportPanel chapters={chapters} onExport={onExport} disabled={changed || busy} />
  </section>;
}
