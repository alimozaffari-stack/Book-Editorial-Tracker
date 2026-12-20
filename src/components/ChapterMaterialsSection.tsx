import { askEditor } from './useDecision';
import React, { useState } from 'react';
import type { ChapterMaterial, ContributorDeclaration } from '../types';
import { chapterMaterialUrl, materialKinds, MAX_CHAPTER_MATERIALS, MAX_CONTRIBUTOR_DECLARATIONS, permissionStatuses } from '../domain/chapterMaterials';

type Props = {
  materials: ChapterMaterial[];
  declarations: ContributorDeclaration[];
  editable: boolean;
  disabled: boolean;
  onUpload?: () => Promise<string | undefined>;
  onReveal?: (reference: string) => Promise<void>;
  onFileBusy: (busy: boolean) => void;
  onMaterials: (rows: ChapterMaterial[]) => void;
  onDeclarations: (rows: ContributorDeclaration[]) => void;
};

const fieldClass = 'mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm';
const buttonClass = 'rounded-md border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-50';

function ReferenceField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const url = chapterMaterialUrl(value);
  return <div className="min-w-0">
    <label className="block text-sm font-medium">{label}
      <input className={fieldClass} value={value} maxLength={2048} onChange={e => onChange(e.target.value)}
        placeholder="https://… or folder/file.pdf" />
    </label>
    {url && <a className="pointer-events-auto mt-1 inline-block text-sm text-indigo-700 underline" href={url}
      target="_blank" rel="noopener noreferrer">Open {label.toLowerCase()}</a>}
  </div>;
}

export function ChapterMaterialsSection({ materials, declarations, editable, disabled, onMaterials, onDeclarations, onUpload, onReveal, onFileBusy }: Props) {
  const [fileError, setFileError] = useState('');
  const fileAction = async (action: () => Promise<unknown>) => {
    onFileBusy(true);
    setFileError('');
    try { await action(); } catch (error) {
      setFileError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'Could not access the file.');
    } finally { onFileBusy(false); }
  };
  const updateMaterial = (id: string, patch: Partial<ChapterMaterial>) =>
    onMaterials(materials.map(row => row.id === id ? { ...row, ...patch } : row));
  return <section className="mt-3" aria-labelledby="chapter-materials-title">
    <h2 id="chapter-materials-title" tabIndex={-1} className="mb-3 border-b pb-2 text-base font-semibold">Chapter materials</h2>
    <p className="mb-3 text-sm text-gray-600">Uploading makes a copy in the “Tracker chapter materials” folder beside the project file. The original and its sharing settings are unchanged. Removing a record does not delete the file. You can also link to existing files.</p>
    {fileError && <p role="alert" className="mb-3 text-sm text-red-800">{fileError}</p>}
    <fieldset disabled={!editable || disabled} className="space-y-3">
      <legend className="mb-2 text-sm font-semibold">Photos, figures and tables</legend>
      {materials.length === 0 && <p className="text-sm text-gray-600">No items recorded.</p>}
      {materials.map((row, index) => <fieldset key={row.id} className="rounded-lg border border-gray-200 p-3">
        <legend className="px-1 text-sm font-semibold">{row.label.trim() || `Item ${index + 1}`}</legend>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm font-medium">Item type
            <select className={fieldClass} value={row.kind} onChange={e => updateMaterial(row.id, { kind: e.target.value as ChapterMaterial['kind'] })}>
              {Object.entries(materialKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">Number or label
            <input className={fieldClass} value={row.label} maxLength={100} placeholder="e.g. Figure 3.1"
              onChange={e => updateMaterial(row.id, { label: e.target.value })} />
          </label>
          <div>
            <ReferenceField label="Item file link / reference" value={row.reference} onChange={reference => updateMaterial(row.id, { reference })} />
            <div className="mt-2 flex flex-wrap gap-2">
              {editable && onUpload && <button type="button" className={buttonClass} onClick={() => void fileAction(async () => {
                const reference = await onUpload();
                if (reference) updateMaterial(row.id, { reference });
              })}>Upload file for this item</button>}
              {editable && onReveal && row.reference.startsWith('Tracker chapter materials/') &&
                <button type="button" className={buttonClass} onClick={() => void fileAction(() => onReveal(row.reference))}>Show uploaded file in folder</button>}
            </div>
          </div>
          <label className="text-sm font-medium">Credit line
            <input className={fieldClass} value={row.credit} maxLength={1000} onChange={e => updateMaterial(row.id, { credit: e.target.value })} />
          </label>
          <label className="text-sm font-medium md:col-span-2">Caption
            <textarea className={fieldClass} rows={2} value={row.caption} maxLength={4000} onChange={e => updateMaterial(row.id, { caption: e.target.value })} />
          </label>
          <label className="text-sm font-medium">Rights-holder permission status
            <select className={fieldClass} value={row.permissionStatus} onChange={e => updateMaterial(row.id, { permissionStatus: e.target.value as ChapterMaterial['permissionStatus'] })}>
              {Object.entries(permissionStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <div>
            <ReferenceField label="Rights-holder permission letter / evidence" value={row.permissionReference} onChange={permissionReference => updateMaterial(row.id, { permissionReference })} />
            {editable && row.permissionStatus === 'granted' && !row.permissionReference.trim() &&
              <p role="status" className="mt-1 text-sm text-red-800">Add the permission reference before saving a granted permission.</p>}
            <div className="mt-2 flex flex-wrap gap-2">
            {editable && onUpload && <button type="button" className={buttonClass} onClick={() => void fileAction(async () => {
              const permissionReference = await onUpload();
              if (permissionReference) updateMaterial(row.id, { permissionReference });
            })}>{row.permissionReference.trim() ? 'Replace permission letter…' : 'Upload permission letter'}</button>}
            {editable && onReveal && row.permissionReference.startsWith('Tracker chapter materials/') &&
              <button type="button" className={buttonClass} onClick={() => void fileAction(() => onReveal(row.permissionReference))}>Show permission letter in folder</button>}
            </div>
          </div>
          <label className="text-sm font-medium md:col-span-2">Permission scope, conditions or notes
            <textarea className={fieldClass} rows={2} value={row.permissionNotes} maxLength={2000} onChange={e => updateMaterial(row.id, { permissionNotes: e.target.value })} />
          </label>
        </div>
        {editable && <button type="button" className={`${buttonClass} remove-record`} onClick={async () => await askEditor("Remove this item from the chapter draft? Files on disk will stay in place.", "Remove item") && onMaterials(materials.filter(item => item.id !== row.id))}>Remove item from tracker</button>}
      </fieldset>)}
      {editable && <button type="button" className={buttonClass} disabled={materials.length >= MAX_CHAPTER_MATERIALS}
        onClick={() => onMaterials([...materials, { id: globalThis.crypto.randomUUID(), kind: 'figure', label: '', reference: '', caption: '', credit: '', permissionStatus: 'not-reviewed', permissionReference: '', permissionNotes: '' }])}>Add photo, figure or table</button>}
    </fieldset>
    <fieldset disabled={!editable || disabled} className="mt-5 space-y-3">
      <legend className="mb-2 text-sm font-semibold">Contributor copyright declarations</legend>
      <p className="text-sm text-gray-600">A contributor declaration doesn’t clear third-party rights.</p>
      {declarations.length === 0 && <p className="text-sm text-gray-600">No declarations recorded.</p>}
      {declarations.map((row, index) => <fieldset key={row.id} className="rounded-lg border border-gray-200 p-3">
        <legend className="px-1 text-sm font-semibold">{row.contributor.trim() || `Declaration ${index + 1}`}</legend>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm font-medium">Contributor name
            <input className={fieldClass} value={row.contributor} maxLength={250}
              onChange={e => onDeclarations(declarations.map(item => item.id === row.id ? { ...item, contributor: e.target.value } : item))} />
          </label>
          <div>
            <ReferenceField label="Contributor declaration letter" value={row.reference}
              onChange={reference => onDeclarations(declarations.map(item => item.id === row.id ? { ...item, reference } : item))} />
            <div className="mt-2 flex flex-wrap gap-2">
            {editable && onUpload && <button type="button" className={buttonClass} onClick={() => void fileAction(async () => {
              const reference = await onUpload();
              if (reference) onDeclarations(declarations.map(item => item.id === row.id ? { ...item, reference } : item));
            })}>{row.reference.trim() ? 'Replace declaration letter…' : 'Upload declaration letter'}</button>}
            {editable && onReveal && row.reference.startsWith('Tracker chapter materials/') &&
              <button type="button" className={buttonClass} onClick={() => void fileAction(() => onReveal(row.reference))}>Show declaration letter in folder</button>}
            </div>
          </div>
        </div>
        {editable && <button type="button" className={`${buttonClass} remove-record`} onClick={async () => await askEditor("Remove this declaration from the chapter draft? Files on disk will stay in place.", "Remove declaration") && onDeclarations(declarations.filter(item => item.id !== row.id))}>Remove declaration from tracker</button>}
      </fieldset>)}
      {editable && <button type="button" className={buttonClass} disabled={declarations.length >= MAX_CONTRIBUTOR_DECLARATIONS}
        onClick={() => onDeclarations([...declarations, { id: globalThis.crypto.randomUUID(), contributor: '', reference: '' }])}>Add contributor declaration</button>}
    </fieldset>
  </section>;
}
