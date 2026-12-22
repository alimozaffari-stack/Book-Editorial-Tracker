import { useState } from 'react';
import type { Chapter } from '../types';
import { buildMaterialsExport, materialsExportChoices, type MaterialsExportKind } from '../domain/materialsExport';

export function MaterialsExportPanel({ chapters, onExport, disabled }: {
  chapters: Chapter[];
  onExport: (filename: string, contents: string, mimeType: string) => Promise<{ cancelled: boolean; filePath?: string }>;
  disabled?: boolean;
}) {
  const [kind, setKind] = useState<MaterialsExportKind>('figures');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | undefined>(undefined);
  const save = async () => {
    if (saving || disabled || chapters.length === 0) return;
    setSaving(true);
    setStatus(undefined);
    try {
      const output = buildMaterialsExport(chapters, kind);
      const result = await onExport(output.filename, output.contents, output.mimeType);
      setStatus({ error: false, text: result.cancelled ? 'Export cancelled.' : 'Saved ' + materialsExportChoices[kind] + '.' });
    } catch (err) {
      setStatus({ error: true, text: err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'Could not save the materials export.' });
    } finally { setSaving(false); }
  };
  return <details className="rounded-lg border border-slate-200 bg-white px-4 py-3">
    <summary className="cursor-pointer text-sm font-semibold text-gray-900">Export materials</summary>
    <p className="mt-2 text-sm text-gray-600">Export saved records for all chapters, separately from the manuscript. The registers show recorded file references, not copies or verification of the underlying files.</p>
    {disabled && <p className="mt-2 text-sm text-gray-700">Save or discard your changes before exporting.</p>}
    {chapters.length === 0 && <p className="mt-2 text-sm text-gray-700">Add a chapter to enable exports.</p>}
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <label className="block text-sm font-medium">Export type
        <select value={kind} disabled={saving} onChange={event => { setKind(event.target.value as MaterialsExportKind); setStatus(undefined); }}
          className="mt-1 block max-w-full rounded-md border border-gray-300 p-2">
          <option value="figures">List of Figures (Word)</option>
          <option value="tables">List of Tables (Word)</option>
          <option value="permissions">Permissions register (CSV)</option>
          <option value="permissionsMarkdown">{materialsExportChoices.permissionsMarkdown}</option>
          <option value="permissionsWord">{materialsExportChoices.permissionsWord}</option>
          <option value="checklist">Materials checklist (CSV)</option>
        </select>
      </label>
      <button type="button" disabled={saving || disabled || chapters.length === 0} onClick={() => void save()}
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:bg-slate-200 disabled:text-slate-600">
        {saving ? 'Saving…' : 'Save export'}
      </button>
    </div>
    {status && <p className={'mt-2 text-sm ' + (status.error ? 'text-red-800' : 'text-slate-700')} role={status.error ? 'alert' : 'status'}>{status.text}</p>}
  </details>;
}
