import React, { useRef, useState, FormEvent, type ReactNode } from 'react';
import { ProjectRecordLink, ProjectState, TeamRole } from '../types';
import { ProjectRequirements } from './ProjectRequirements';
import { ProjectRecordLinks } from './ProjectRecordLinks';

type ProjectChoice = 'import-csv-json' | 'restore-json-backup' | 'scan-existing-folder';

function topicText(content: ReactNode): string {
  return React.Children.toArray(content).map((part:ReactNode) => React.isValidElement(part)
    ? topicText(part.props.children) : String(part)).join(' ').toLowerCase();
}

export function QuickHelp({topic = ''}: {topic?:string}) {
  const [open,setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  function closeHelp() {
    setOpen(false);
    dialog.current?.close();
  }
  return <>
    <button type="button" className="shrink-0 px-2 py-1 text-sm font-semibold text-accent underline"
      onClick={()=>{ setOpen(true); dialog.current?.showModal(); }}>Quick help</button>
    <dialog ref={dialog} aria-label="Quick help" onClose={event=>{ if (!event.currentTarget.open) setOpen(false); }}
      onKeyDown={event=>{
        event.stopPropagation();
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          closeHelp();
        }
      }} onCancel={event=>event.stopPropagation()}
      className="m-auto max-h-[82vh] w-[min(92vw,48rem)] rounded-xl bg-white p-5 text-left text-sm text-gray-800 shadow-xl backdrop:bg-black/40">
      <div className="sticky top-0 flex items-center justify-between border-b bg-white pb-2">
        <h2 className="text-lg font-semibold">Quick help</h2>
        <button type="button" className="rounded-md border px-3 py-2 text-accent" onClick={closeHelp}>Close help</button>
      </div>
      <p className="text-sm">Ctrl+S saves chapter changes. Escape closes help. Alt+Shift+0–9 opens sidebar sections outside dialogs.</p>
      {open && <TopicList key={topic} topic={topic} />}
    </dialog>
  </>;
}

function TopicList({topic}: {topic?:string}) {
  return <HelpTopics topic={topic}>
    <div><h3 className="font-semibold">Editing stopped</h3><p>Copy unsaved choices or draft text before leaving. If a recovery copy is offered, save it locally under another name. Wait for the current editor to finish, then reopen the shared file and compare both versions.</p></div>
    <div><h3 className="font-semibold">Compare project copies</h3><p>Choose the original and a separate saved copy of the same book. Expand each changed field. Show exact values reveals identifiers and whitespace. Compare linked documents separately. Neither copy is edited.</p></div>
    <div><h3 className="font-semibold">Feedback and follow-ups</h3><p>Enter when feedback went out and when the revision arrived. Use Stage history to attach the revised Word document. Record follow-up dates separately.</p></div>
    <div><h3 className="font-semibold">Publisher readiness and sign-off</h3><p>Settle editorial work and link the final Word file. Check the version before accepting. Reopening for revision removes acceptance when saved.</p></div>
    <div><h3 className="font-semibold">Finalisation checklist</h3><p>Record submission dates, the decision to proceed and whether image lists and indexing terms apply. Use Not applicable only after checking the chapter.</p></div>
        <div>
          <h3 className="font-semibold text-gray-900">Chapter details and contributors</h3>
          <p className="mt-1 leading-relaxed">Check the chapter title, contributor and lead editor before saving. Underlined sections contain unsaved changes. Save Changes covers all edited sections in this chapter.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Abstract and bio</h3>
          <p className="mt-1 leading-relaxed">Enter the chapter abstract and contributor biography separately. Save Changes before leaving the chapter.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Editorial work status</h3>
          <p className="mt-1 leading-relaxed">Choose the chapter group and current work status. For open work, record the next action. Review publisher readiness separately once the work is settled.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Undo a chapter save</h3>
          <p className="mt-1 leading-relaxed">While the chapter stays open, choose Undo last save to review earlier field values. Save Changes records a new revision. File links can change. Actual files, stage records and publisher sign-off need separate review. Closing the chapter ends undo availability.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Correspondence</h3>
          <p className="mt-1 leading-relaxed">Check the recipient and dates. Copy the draft into your mail app and send it there. Record the sent message only after checking its reference.</p>
          <p className="mt-1">The published version 0.6.2 cannot open a book with confirmed correspondence. Keep the separate recovery copy when prompted.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Keyboard shortcuts and spacing</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li><kbd>Alt+Shift+0</kbd> through <kbd>Alt+Shift+9</kbd> open sidebar destinations outside fields and dialogs. Dashboard is 1, Chapters is 2, Figures &amp; Tables is 4 and Correspondence is 0.</li>
            <li><kbd>Ctrl+S</kbd> saves chapter changes. In Side Peek, Ctrl+S or Cmd+S saves the editorial note.</li>
            <li><kbd>Alt+←</kbd> / <kbd>Alt+→</kbd> move to the previous or next chapter in Side Peek.</li>
            <li><kbd>Escape</kbd> closes Side Peek after any unsaved changes prompt.</li>
          </ul>
          <p className="mt-2">Open Theme and use Spacing to switch between Relaxed and Compact on this device.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Publisher requirements and rights</h3>
          <p className="mt-1 leading-relaxed">Open Project status brief under the book title. Choose No images under Image list to exclude both the list and linked permissions. Choose Not applicable to waive only the list. Check individual rights in Figures &amp; Tables. Marking Index as Not applicable also excludes indexing terms unless you set them manually. Reversing a choice before saving restores automatic changes. After saving, review both rows separately. Undo and redo affect pending changes for one chapter. Save before switching chapters. Next open requirement moves between outstanding and undecided items.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Opening or creating a project</h3>
          <p className="mt-1 leading-relaxed text-pretty">
            To create a new project and its folders, select <strong>Close project</strong> at the bottom of the sidebar to return to the opening screen.
          </p>
          <p className="mt-1 leading-relaxed text-pretty">
            Enter your name, then choose <strong>Open local project</strong> or <strong>Open shared project file</strong>. To set up a volume, choose <strong>Start a new book</strong> or <strong>Import an existing book</strong> before selecting the destination folder.
          </p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Publisher review and proofs</h3>
          <p className="mt-1 leading-relaxed">On the Dashboard, use Publisher review to record a submission or feedback. Open the affected chapter to review its manuscript and record a fresh sign-off after corrections.</p>
          <p className="mt-2 leading-relaxed">Use Volume production to check which chapters are cleared. Open Proofs in a chapter to record each round, review and final approval separately.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Attaching a Word document for revisions</h3>
          <p className="mt-1 leading-relaxed text-pretty">
            Open a chapter from <strong>Tasks &amp; reports</strong>, <strong>Chapters</strong>, or <strong>Dashboard</strong>. Under <strong>Stage history</strong>, select <strong>Attach Word document</strong> and review the details before adding. Use <strong>Mark as entered by mistake</strong> to correct an entry while preserving the audit trail.
          </p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Compiling a full or partial manuscript</h3>
          <p className="mt-1 leading-relaxed text-pretty">
            Open <strong>Compile Manuscript</strong> from the sidebar. Choose <strong>Working draft</strong> to select chapters at any stage. For <strong>Publisher manuscript</strong>, first open each chapter you want to hand off, choose <strong>Accept for publisher manuscript</strong> and save. You can choose an optional Word template for either export.
          </p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Follow a report finding</h3>
          <p className="mt-1 leading-relaxed">In <strong>Tasks &amp; reports</strong>, select <strong>Find a report</strong>. Choose a report group and report. A finding above the table applies to every listed chapter. Select a chapter title to review it. <strong>Back to Tasks &amp; reports</strong> returns to the same row.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Record figure or table permissions</h3>
          <p className="mt-1 leading-relaxed">In <strong>Figures &amp; Tables</strong>, choose a chapter and select <strong>Add photo, figure or table</strong>. Enter a <strong>Number or label</strong> and set the <strong>Rights-holder permission status</strong>. For <strong>Granted</strong>, enter a link or project-relative path under <strong>Rights-holder permission letter / evidence</strong>. Select <strong>Save materials</strong>.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Files, backups &amp; safety</h3>
          <p className="mt-1 leading-relaxed text-pretty">
            Tracker never edits, moves, or deletes your source Word documents or folders. Linked files use project-relative paths so they remain portable. Keep a separate copy of your project file and linked documents for full recovery. Use <strong className="font-medium text-gray-900">Save JSON backup</strong> from <strong className="font-medium text-gray-900">Backups &amp; intake</strong> before resetting. Importing that JSON brings back chapters only.
          </p>
        </div>
      </HelpTopics>;
}

function HelpTopics({children,topic}: {children: ReactNode; topic?:string}) {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(topic ?? '');
  React.useLayoutEffect(() => {
    if (topic !== undefined) {
      search.current?.focus();
      search.current?.select();
    }
  }, [topic]);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const matches = React.Children.toArray(children).filter((topic:ReactNode) => {
    const text = topicText(topic);
    return terms.every(term => text.includes(term));
  });
  return <>
    <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
      <label className="font-medium">Search help <input ref={search} id={topic === undefined ? 'help-search' : 'quick-help-search'} type="search" className="ml-2 rounded-md border bg-white p-2" value={query}
        placeholder="Try rights or revisions" onChange={event => setQuery(event.target.value)} /></label>
      <span role="status">{matches.length === 0 ? 'No matching topics. Try fewer words.' : matches.length+(query.trim() ? ' matching' : '')+(matches.length === 1 ? ' topic' : ' topics')}</span>
      {query && <button type="button" className="text-accent underline" onClick={() => { setQuery(''); search.current?.focus(); }}>Clear search</button>}
    </div>
    <div className={'mt-4 grid gap-5 text-sm text-gray-700 '+(matches.length > 1 ? 'sm:grid-cols-2' : '')}>{matches}</div>
  </>;
}

interface Props {
  project: ProjectState | null;
  chapterCount: number;
  stageRecordCount: number;
  jsonBackupExportedAt: string;
  storageMode: 'local-file' | 'shared-folder';
  sharedFolderMessage: string;
  projectRevision: number;
  canEditRecords: boolean;
  onSaveRequirements?: (requirements: NonNullable<ProjectState['publisherRequirements']>, revision:number) => Promise<void>;
  onSaveRecordLinks: (links: readonly ProjectRecordLink[], expectedRevision: number) => Promise<void>;
  onPickRecordFile?: () => Promise<string | undefined>;
  onOpenRecord?: (link: ProjectRecordLink) => Promise<void>;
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
  projectRevision,
  canEditRecords,
  onSaveRequirements,
  onSaveRecordLinks,
  onPickRecordFile,
  onOpenRecord,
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

  return <div className="mx-auto max-w-5xl p-4 sm:p-6">
    <h1 className="text-2xl font-semibold text-gray-900">Project &amp; Help</h1>
    <button type="button" className="text-sm text-accent underline" onClick={() => {
      const field = document.getElementById('help-search');
      field?.focus({preventScroll:true});
      field?.scrollIntoView({block:'start'});
    }}>Search help topics</button>
    {storageMode === 'shared-folder' && (
      <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Agree who edits next. Synced folders can let two computers edit at once. Wait for sync, then save a separate local working copy. Detected Google Drive books open read-only.
        {sharedFolderMessage && <p className="mt-1 text-xs">{sharedFolderMessage}</p>}
      </section>
    )}
    <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-200 pb-3">
        <h2 id="help-topics" tabIndex={-1} className="scroll-mt-12 text-lg font-semibold text-gray-900">Help</h2>
        <span className="text-xs font-medium text-gray-600">
          Current mode: {storageMode === 'shared-folder' ? (canEditRecords ? 'Shared-folder mode' : 'Shared folder (read-only)') : 'Local file mode'}
        </span>
      </div>
      <TopicList />
    </section>
    {project && onSaveRequirements && <ProjectRequirements key={`requirements-${project.generationId}`} requirements={project.publisherRequirements ?? []} revision={projectRevision} editable={canEditRecords} save={onSaveRequirements} />}
    {project && <ProjectRecordLinks key={project.generationId} links={project.recordLinks ?? []} revision={projectRevision}
      editable={canEditRecords} onSave={onSaveRecordLinks} onPick={onPickRecordFile} onOpen={onOpenRecord} />}
    {project ? (
      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-gray-900">Project identity</h2>
        <p className="mt-1 text-sm font-medium text-gray-900">{project.name}</p>
        <p className="mt-1 text-xs text-gray-600">Started {new Date(project.startedAt).toLocaleString()}</p>
        <p className="mt-1 text-xs text-gray-600">Project ID (for readiness CSVs &amp; diagnostics): <code className="font-mono text-gray-800 break-all">{project.generationId}</code></p>
        <details className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <summary className="cursor-pointer text-base font-semibold">Danger Zone: start new project</summary>
          {Boolean(project?.publisherEvents?.length || project?.production) && <p className="my-2 text-sm text-amber-800">Before resetting, keep a separate copy of the project file and its linked documents. Importing a chapter JSON backup will not restore the full publisher review and production records.</p>}
          <p className="mt-1">Current project: <span className="font-semibold">{project.name}</span></p>
          <p className="mt-1">Current chapter count: {chapterCount}</p>
          <p className="mt-1">Current stage-record count: {stageRecordCount}</p>
          <form className="mt-3 space-y-2" onSubmit={submitReset}>
            <p className="text-sm">Keep a separate copy of the current project file first. Importing chapters from JSON does not restore the project identity, team or activity. Type <span className="font-semibold">RESET</span> after confirming counts to create a fresh project.</p>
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
        </details>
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
          {canStartBlank && <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={() => onChoose('import-csv-json')} disabled={saving} className="rounded-lg border px-4 py-2 text-sm">Import CSV/JSON</button>
            <button type="button" onClick={() => onChoose('restore-json-backup')} disabled={saving} className="rounded-lg border px-4 py-2 text-sm">Import chapters from backup</button>
            <button type="button" onClick={() => onChoose('scan-existing-folder')} disabled={saving} className="rounded-lg border px-4 py-2 text-sm">Scan an existing folder</button>
          </div>}
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
          {status && <p className="mt-2 text-sm text-emerald-700">{status}</p>}
        </form>
      </section>
    )}
  </div>;
}
