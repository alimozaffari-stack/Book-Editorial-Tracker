import { useState, FormEvent } from 'react';
import { ProjectState, TeamRole } from '../types';

type ProjectChoice = 'import-csv-json' | 'restore-json-backup' | 'scan-existing-folder';

interface Props {
  project: ProjectState | null;
  chapterCount: number;
  stageRecordCount: number;
  jsonBackupExportedAt: string;
  storageMode: 'local-file' | 'shared-folder';
  sharedFolderMessage: string;
  onCreateProject: (name: string) => Promise<ProjectState>;
  onStartNewProject: (name: string) => Promise<ProjectState>;
  onChoose: (choice: ProjectChoice) => void;
}

export function ProjectHelpView({
  project,
  chapterCount,
  stageRecordCount,
  jsonBackupExportedAt,
  storageMode,
  sharedFolderMessage,
  onCreateProject,
  onStartNewProject,
  onChoose,
}: Props) {
  const [name, setName] = useState('');
  const [resetConfirmation, setResetConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const canStartBlank = chapterCount === 0;
  const canStartNewProject = Boolean(jsonBackupExportedAt && resetConfirmation === 'RESET' && name.trim());

  const submitProject = async (event: FormEvent) => {
    event.preventDefault();
    if (!canStartBlank) return;
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const nextProject = await onCreateProject(name);
      setStatus(`Tracker setup for "${nextProject.name}".`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Nothing was changed. Try a different project name.');
    } finally {
      setSaving(false);
    }
  };

  const submitReset = async (event: FormEvent) => {
    event.preventDefault();
    if (!project || !canStartNewProject) return;
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const nextProject = await onStartNewProject(name);
      setStatus(`Tracker reset to "${nextProject.name}".`);
      setName('');
      setResetConfirmation('');
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : 'Nothing was deleted. A chapter changed after review; reload and start again.');
    } finally {
      setSaving(false);
    }
  };

  return <div className="mx-auto max-w-5xl p-6">
    <h1 className="text-2xl font-semibold text-gray-900">Project &amp; Help</h1>
    {storageMode === 'shared-folder' && (
      <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Shared-folder mode is for one editor at a time. Folder synchronization is not a live database. If two people edit independently, the later save is blocked rather than merged.
        {sharedFolderMessage && <p className="mt-1 text-xs">{sharedFolderMessage}</p>}
      </section>
    )}
    <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-200 pb-3">
        <h2 className="text-lg font-semibold text-gray-900">Help</h2>
        <span className="text-xs font-medium text-gray-600">
          Current mode: {storageMode === 'shared-folder' ? 'Shared-folder mode (one editor at a time)' : 'Local file mode'}
        </span>
      </div>
      <div className="mt-4 grid gap-5 text-sm text-gray-700 sm:grid-cols-2">
        <div>
          <h3 className="font-semibold text-gray-900">Opening or creating a project</h3>
          <p className="mt-1 leading-relaxed text-pretty">
            On the opening screen, enter <strong className="font-medium text-gray-900">Your name for the edit history</strong> first, then choose <strong className="font-medium text-gray-900">Open local project</strong>, <strong className="font-medium text-gray-900">Open shared project file</strong>, or <strong className="font-medium text-gray-900">Choose project folder…</strong> to start a new book.
          </p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Attaching a Word document</h3>
          <p className="mt-1 leading-relaxed text-pretty">
            Open any chapter from <strong className="font-medium text-gray-900">Tasks</strong>, <strong className="font-medium text-gray-900">Chapters</strong>, or <strong className="font-medium text-gray-900">Dashboard</strong>, select <strong className="font-medium text-gray-900">Attach Word document</strong> under Stage history, and review the file details before adding. Use <strong className="font-medium text-gray-900">Mark as entered by mistake</strong> to correct an entry while preserving the audit trail.
          </p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Compiling a full or partial manuscript</h3>
          <p className="mt-1 leading-relaxed text-pretty">
            Select <strong className="font-medium text-gray-900">Compile Manuscript</strong> from <strong className="font-medium text-gray-900">Chapters</strong>, <strong className="font-medium text-gray-900">Dashboard</strong>, or <strong className="font-medium text-gray-900">Tasks</strong>. Choose <strong className="font-medium text-gray-900">Ready for publisher submission (complete roster)</strong> for a verified handoff, or <strong className="font-medium text-gray-900">Selected production stages (partial / internal export)</strong> for a draft. For Word (<code>.docx</code>), optionally use <strong className="font-medium text-gray-900">Choose Word template</strong> with a <code>.docx</code> or <code>.dotx</code> file for page layout and matching styles.
          </p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Files, backups &amp; safety</h3>
          <p className="mt-1 leading-relaxed text-pretty">
            Tracker never edits, moves, or deletes your source Word documents or folders. Linked files use project-relative paths so they remain portable. Export a <strong className="font-medium text-gray-900">Save JSON backup</strong> from <strong className="font-medium text-gray-900">Backups &amp; intake</strong> regularly and before resetting a project below.
          </p>
        </div>
      </div>
    </section>
    {project ? (
      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-gray-900">Project identity</h2>
        <p className="mt-1 text-sm font-medium text-gray-900">{project.name}</p>
        <p className="mt-1 text-xs text-gray-600">Started {new Date(project.startedAt).toLocaleString()}</p>
        <p className="mt-1 text-xs text-gray-600">Project ID (for readiness CSVs &amp; diagnostics): <code className="font-mono text-gray-800 break-all">{project.generationId}</code></p>
        <section className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <h2 className="text-base font-semibold">Danger Zone: start new project</h2>
          <p className="mt-1">Current project: <span className="font-semibold">{project.name}</span></p>
          <p className="mt-1">Current chapter count: {chapterCount}</p>
          <p className="mt-1">Current stage-record count: {stageRecordCount}</p>
          <form className="mt-3 space-y-2" onSubmit={submitReset}>
            <p className="text-sm">Type <span className="font-semibold">RESET</span> after confirming counts to create a fresh project.</p>
            <p className="text-sm">JSON backup saved this session: <span className="font-semibold">{jsonBackupExportedAt ? new Date(jsonBackupExportedAt).toLocaleString() : 'Not yet'}</span></p>
            <label className="block text-sm text-gray-700">
              New project name
              <input value={name} onChange={event => setName(event.target.value)} className="mt-1 block w-full rounded border border-red-300 bg-white p-2 text-gray-900" maxLength={120} required />
            </label>
            <label className="block text-sm text-gray-700">
              Confirmation
              <input value={resetConfirmation} onChange={event => setResetConfirmation(event.target.value)} className="mt-1 block w-full rounded border border-red-300 bg-white p-2 text-gray-900 placeholder:text-slate-600" placeholder="Type RESET to continue" required />
            </label>
            <button
              disabled={saving || !canStartNewProject}
              className="rounded-lg bg-red-700 px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              Start new project
            </button>
            {!jsonBackupExportedAt && <p className="mt-2 text-sm text-red-700">A successful JSON backup is required before starting a new project.</p>}
            {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
            {status && <p className="mt-2 text-sm text-emerald-700">{status}</p>}
          </form>
        </section>
      </section>
    ) : (
      <section className="mt-6 rounded-xl border bg-white p-5">
        <h2 className="text-lg font-medium text-gray-900">Set up this tracker</h2>
        <p className="mt-1 text-sm text-gray-600">Give this tracker a short project name, then choose one setup path.</p>
        <form className="mt-3 space-y-2" onSubmit={submitProject}>
          <label className="block text-sm text-gray-700">
            Project name
            <input value={name} onChange={event => setName(event.target.value)} className="mt-1 block w-full rounded border p-2" maxLength={120} required />
          </label>
          <button disabled={saving || !canStartBlank} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50">Start blank</button>
          {!canStartBlank && <p className="mt-2 text-sm text-amber-700">This tracker already contains chapters. Export a JSON backup and use Danger Zone to start a fresh project.</p>}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={() => onChoose('import-csv-json')} disabled={saving} className="rounded-lg border px-4 py-2 text-sm">Import CSV/JSON</button>
            <button type="button" onClick={() => onChoose('restore-json-backup')} disabled={saving} className="rounded-lg border px-4 py-2 text-sm">Import chapters from backup</button>
            <button type="button" onClick={() => onChoose('scan-existing-folder')} disabled={saving} className="rounded-lg border px-4 py-2 text-sm">Scan an existing folder</button>
          </div>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
          {status && <p className="mt-2 text-sm text-emerald-700">{status}</p>}
        </form>
      </section>
    )}
  </div>;
}
