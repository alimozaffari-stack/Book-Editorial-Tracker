import { CompareCopies } from './CompareCopies';
import React, { useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { restoreBackup } from '../storage/restoreBackup';
import { MAX_PORTABLE_PROJECT_BYTES, PortableProjectFile } from '../storage/projectFileFormat';

export type LocalProjectSetupPlan =
  | { cancelled: true }
  | {
    cancelled: false;
    planToken?: string;
    rootPath: string;
    folders: string[];
    moves: { from: string; to: string }[];
    existingProject?: string;
    existingProjectToken?: string;
    templatesPreview?: { token: string; path: string };
    templatesMessage?: string;
  };

interface StorageModeChooserProps {
  previousEditor?: string;
  themeControl?: React.ReactNode;
  busy: boolean;
  message: string;
  error: string | null;
  onChooseLocalProjectFolder: () => Promise<LocalProjectSetupPlan>;
  onCreateLocalProject: (editorLabel: string, projectName: string, planToken: string, forImport: boolean) => Promise<void>;
  onCreateProjectTemplates: (token: string) => Promise<void>;
  onOpenLocalProject: (editorLabel: string, recentToken?: string, forImport?: boolean) => Promise<void>;
  onOpenSharedProject: (editorLabel: string, recentToken?: string, forImport?: boolean) => Promise<void>;
  onRestoreBackup: (editorLabel: string, file: PortableProjectFile) => Promise<void>;
}

export function StorageModeChooser({
  previousEditor,
  themeControl,
  busy,
  message,
  error,
  onChooseLocalProjectFolder,
  onCreateLocalProject,
  onCreateProjectTemplates,
  onOpenLocalProject,
  onOpenSharedProject,
  onRestoreBackup,
}: StorageModeChooserProps) {
  const [editorLabel, setEditorLabel] = useState('');
  const [projectName, setProjectName] = useState('');
  const [nameError, setNameError] = useState(false);
  const [plan, setPlan] = useState<Extract<LocalProjectSetupPlan, { cancelled: false }> | null>(null);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [forImport, setForImport] = useState(false);
  const backupButton = useRef<HTMLButtonElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const [backupPreview, setBackupPreview] = useState<{ file: PortableProjectFile; filename: string } | null>(null);
  const [backupError, setBackupError] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const busyWithSetup = busy || setupBusy || backupBusy;
  const nameInput = useRef<HTMLInputElement>(null);
  const folderButton = useRef<HTMLButtonElement>(null);
  const setupPreview = useRef<HTMLElement>(null);

  const [recent, setRecent] = useState<RecentProject[]>([]);
  useEffect(() => {
    nameInput.current?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    window.editorialTracker?.listRecentProjects?.().then(items => { if (active) setRecent(items); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const label = editorLabel.trim();
  const name = projectName.trim();
  const openProject = (open: StorageModeChooserProps['onOpenLocalProject'], token?: string, importToProject = false) => {
    if (busyWithSetup) return;
    if (!label) {
      setNameError(true);
      nameInput.current?.focus();
      return;
    }
    setNameError(false);
    setPlan(null);
    setSetupError('');
    void open(label, token, importToProject);
  };

  useEffect(() => {
    if (plan) setupPreview.current?.focus();
  }, [plan]);

  const chooseNewProjectFolder = async () => {
    setPlan(null);
    setSetupError('');
    setSetupBusy(true);
    try {
      const selected = await onChooseLocalProjectFolder();
      if (selected.cancelled === false) setPlan(selected);
    } catch (cause) {
      setSetupError(cause instanceof Error ? cause.message : 'The project folder could not be reviewed.');
    } finally {
      setSetupBusy(false);
    }
  };

  const createProject = async () => {
    if (busyWithSetup || !label || !name || !plan?.planToken || plan.existingProject || (forImport && plan.moves.length > 0)) return;
    const { planToken } = plan;
    setPlan(null);
    setSetupError('');
    setSetupBusy(true);
    try {
      await onCreateLocalProject(label, name, planToken, forImport);
    } catch (cause) {
      setSetupError(cause instanceof Error ? cause.message : 'Project setup failed. Choose the folder again to review it.');
    } finally {
      setSetupBusy(false);
    }
  };

  const createTemplates = async () => {
    if (busyWithSetup || !plan?.templatesPreview) return;
    setSetupError('');
    setSetupBusy(true);
    try {
      await onCreateProjectTemplates(plan.templatesPreview.token);
      setPlan({ ...plan, templatesPreview: undefined, templatesMessage: '01 Editorial/Templates already exists.' });
    } catch (cause) {
      setPlan({ ...plan, templatesPreview: undefined });
      setSetupError(cause instanceof Error ? cause.message : 'Choose the project folder again to review Templates.');
    } finally {
      setSetupBusy(false);
    }
  };

  const previewBackup = async (file?: File) => {
    if (!file) return;
    setBackupError('');
    setBackupPreview(null);
    if (file.size > MAX_PORTABLE_PROJECT_BYTES) {
      setBackupError('This backup is larger than 25 MiB and cannot be restored.');
      return;
    }
    setBackupBusy(true);
    try {
      const restored = restoreBackup(await file.text());
      setBackupPreview({ file: restored, filename: file.name });
    } catch (cause) {
      setBackupError(cause instanceof Error ? cause.message : 'The backup could not be reviewed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const saveBackupCopy = async () => {
    if (!backupPreview || busyWithSetup) return;
    if (!label) {
      setNameError(true);
      nameInput.current?.focus();
      return;
    }
    setNameError(false);
    setBackupError('');
    setBackupBusy(true);
    try {
      await onRestoreBackup(label, backupPreview.file);
    } catch (cause) {
      setBackupError(cause instanceof Error ? cause.message : 'The backup copy could not be saved.');
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <main className="min-h-full bg-slate-50 px-5 pb-12 pt-12">
      <div className="mx-auto max-w-3xl">
        <div className="mb-2 flex items-center gap-2.5 text-sm font-normal text-gray-600">
          <BookOpen className="h-5 w-5 shrink-0 text-indigo-700" aria-hidden="true" />
          Book Editorial Tracker
          {themeControl && <div className="landing-utilities ml-auto flex items-center gap-4">{themeControl}</div>}
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-5 sm:px-7">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Book projects</h1>

        <div className="mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label htmlFor="project-editor-name" className="block text-sm font-medium text-gray-900">Editor's name <span className="text-xs font-normal text-gray-600">(for the edit history)</span></label>
            <span className={label ? "text-xs text-gray-600" : "rounded-md bg-accent-soft px-2 py-1 text-xs font-semibold text-accent"}>Step 1 · Required first</span>
          </div>
          <input ref={nameInput} id="project-editor-name" autoComplete="off" maxLength={80} value={editorLabel} onChange={event => { setEditorLabel(event.target.value); setNameError(false); }} placeholder="Enter your name (e.g. Ali)" aria-describedby="project-editor-help" aria-invalid={nameError} disabled={busyWithSetup} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" />
          {previousEditor && !editorLabel && (
            <button type="button" disabled={busyWithSetup} className="mt-2 max-w-full break-words text-left text-sm font-medium text-accent underline underline-offset-4"
              onClick={() => {
                setEditorLabel(previousEditor);
                setNameError(false);
                nameInput.current?.focus();
              }}>Use my previous name · <bdi>{previousEditor}</bdi></button>
          )}
          <p id="project-editor-help" className="mt-2 text-sm text-gray-600">Tracker records this name with your edits. Use up to 80 characters.</p>
          {nameError && <p role="alert" className="mt-2 text-sm font-medium text-red-700">Enter your name above before opening a project.</p>}
        </div>

        </div>
        <div className="project-actions mt-4 divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white px-5 sm:px-7">
        <details name="book-projects" open>
          <summary>Open project</summary>
          {!label && <span className="text-xs text-gray-600">Enter your name above first</span>}
        {recent.length > 0 && <section aria-labelledby="recent-heading" className="mt-3">
          <h3 id="recent-heading" className="text-sm font-normal text-gray-600">Recent projects</h3>
          <ul className="mt-2 divide-y divide-gray-200">
            {recent.map(item => <li key={item.token}>
              <button type="button" disabled={busyWithSetup}
                onClick={() => openProject(item.mode === 'shared' ? onOpenSharedProject : onOpenLocalProject, item.token)}
                className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm text-indigo-700 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:text-gray-600">
                <span className="min-w-0 truncate" title={[item.name, item.folder].filter(Boolean).join(' · ')}>{item.name}{item.folder && <span className="text-gray-600"> · {item.folder}</span>}</span>
                <span className="shrink-0 text-xs text-gray-600">{item.mode === 'shared' ? 'Shared' : 'Local'}</span>
              </button>
            </li>)}
          </ul>
        </section>}
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" disabled={busyWithSetup} onClick={() => openProject(onOpenLocalProject)} className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-60">Open local project</button>
          <button type="button" disabled={busyWithSetup} onClick={() => openProject(onOpenSharedProject)} className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-accent hover:bg-accent-soft disabled:opacity-60" aria-describedby="shared-project-help">Open shared project file</button>
        </div>
        <p id="shared-project-help" className="mt-2 text-sm text-gray-600">Detected Google Drive projects open read-only. For any synced folder, wait for sync and edit a separate local copy. Agree with your co-editors who will edit next.</p>
        </details>

        <details name="book-projects">
          <summary>Start a new book / Import an existing book</summary>
          <form className="mt-3" onSubmit={event => event.preventDefault()}>
          <div className="mb-3 flex flex-wrap gap-2">
            {([{ label: 'Start a new book', importMode: false }, { label: 'Import an existing book', importMode: true }]).map(({ label, importMode }) => (
              <button key={label} type="button" aria-pressed={forImport === importMode} disabled={busyWithSetup} onClick={() => {
                if (forImport === importMode) return;
                setForImport(importMode);
                setPlan(null);
                setSetupError('');
              }} className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal text-gray-800 hover:bg-gray-50 aria-pressed:border-indigo-700 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-900 disabled:text-gray-500">{label}</button>
            ))}
          </div>
          {!forImport && <p className="mb-3 text-sm text-gray-700">Choose a folder to preview a new book layout or check whether an existing Tracker project can add its Templates folder.</p>}
          {forImport && <div className="mb-4 text-sm text-gray-700">
            <p>Open the Tracker project that will receive the import. Then choose a source folder in Backups &amp; intake and review the proposed import. For a backup, use Restore from JSON backup below.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={busyWithSetup} onClick={() => openProject(onOpenLocalProject, undefined, true)} className="rounded-lg border border-gray-300 px-3 py-2 font-medium hover:bg-gray-50 disabled:text-gray-500">Import into a local Tracker project</button>
              <button type="button" disabled={busyWithSetup} onClick={() => openProject(onOpenSharedProject, undefined, true)} className="rounded-lg border border-gray-300 px-3 py-2 font-medium hover:bg-gray-50 disabled:text-gray-500">Import into a shared Tracker project</button>
            </div>
            <p className="mt-3">To import into a new Tracker project, choose a separate empty destination folder.</p>
          </div>}
          <label htmlFor="new-book-project" className="block text-sm font-medium text-gray-900">{forImport ? 'New destination project name' : 'New project name'}</label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input id="new-book-project" value={projectName} onChange={event => setProjectName(event.target.value)} disabled={busyWithSetup} className="min-w-40 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            <button ref={folderButton} type="button" disabled={busyWithSetup} onClick={() => void chooseNewProjectFolder()} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:text-gray-500">{forImport ? 'Choose empty destination folder…' : 'Choose project folder…'}</button>
          </div>
          {plan && <section ref={setupPreview} tabIndex={-1} aria-labelledby="setup-preview-heading" className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-800">
            <h2 id="setup-preview-heading" className="font-semibold text-gray-900">Review project folder</h2>
            <p className="mt-1 break-all">{plan.rootPath}</p>
            {plan.existingProject ? <>
              <p className="mt-3">This folder already contains a Tracker project.</p>
              <p className="break-all">{plan.existingProject}</p>
              <button type="button" disabled={busyWithSetup} onClick={() => openProject(onOpenLocalProject, plan.existingProjectToken, forImport)} className="mt-3 rounded-lg border border-gray-300 bg-white px-4 py-2 font-medium hover:bg-gray-100 disabled:text-gray-500">{forImport ? 'Open as import destination' : 'Open existing project'}</button>
              {!forImport && plan.templatesPreview && <div className="mt-3 border-t border-gray-200 pt-3">
                <p className="font-medium">Optional Templates folder</p>
                <p className="break-all">{plan.templatesPreview.path}</p>
                <button type="button" disabled={busyWithSetup} onClick={() => void createTemplates()} className="mt-2 rounded-lg border border-gray-300 bg-white px-3 py-2 font-medium hover:bg-gray-100 disabled:text-gray-500">Create Templates folder</button>
              </div>}
              {!forImport && plan.templatesMessage && <p className="mt-2">{plan.templatesMessage}</p>}
            </> : forImport && plan.moves.length > 0 ? <p className="mt-3">This destination contains files or folders. Choose a separate empty folder to create a new import destination.</p> : <>
              <p className="mt-3 break-all">Project file to create: <strong>book-editorial-tracker-project.betp.json</strong></p>
              <h3 className="mt-3 font-medium">Folders to create</h3>
              <ul className="mt-1 space-y-1 break-all">
                {plan.folders.map(folder => <li key={folder}>{folder}</li>)}
              </ul>
              {plan.moves.length > 0 && <>
                <h3 className="mt-3 font-medium">Existing items to move</h3>
                <p>These items will have new paths inside <strong>00 Existing files</strong>.</p>
                <ul className="mt-1 list-disc space-y-1 break-all pl-5">
                  {plan.moves.map(move => <li key={move.from}>{move.from} → {move.to}</li>)}
                </ul>
              </>}
              {(!label || !name) && (
                <p className="mt-3 text-xs font-medium text-amber-800">
                  {!label && !name
                    ? 'Enter your name at the top and a new project name to enable Create project.'
                    : !label
                      ? 'Enter your name at the top to enable Create project.'
                      : 'Enter a new project name above to enable Create project.'}
                </p>
              )}
              <button type="button" disabled={busyWithSetup || !label || !name || !plan.planToken} onClick={() => void createProject()} className="mt-3 rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:bg-indigo-50 disabled:text-indigo-800">{forImport ? 'Create destination and open import' : 'Create project'}</button>
            </>}
            <button type="button" disabled={busyWithSetup} onClick={() => { setPlan(null); folderButton.current?.focus(); }} className="ml-2 rounded-lg px-3 py-2 font-medium hover:bg-gray-200 disabled:text-gray-500">Cancel</button>
          </section>}
          {setupError && !error && <p role="alert" className="mt-3 text-sm text-red-700">{setupError}</p>}
        </form>
        </details>
        <details name="book-projects" aria-labelledby="restore-backup-heading">
          <summary id="restore-backup-heading">Restore from JSON backup</summary>
          <p className="mt-1 text-sm text-gray-600">Review a Tracker JSON backup, then save it as a new project copy. Choose a new local filename ending in .betp.json. Existing projects stay unchanged.</p>
          <input ref={backupInput} type="file" accept=".json,application/json" hidden aria-label="Choose Tracker JSON backup" disabled={busyWithSetup} onChange={event => { void previewBackup(event.target.files?.[0]); event.currentTarget.value = ''; }} />
          <button type="button" disabled={busyWithSetup} ref={backupButton} onClick={() => backupInput.current?.click()} className="mt-3 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:text-gray-500">{backupBusy && !backupPreview ? 'Reviewing backup…' : 'Choose JSON backup…'}</button>
          {backupPreview && <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-800">
            <h3 className="font-semibold text-gray-900">Review backup</h3>
            <p className="mt-2 break-all">File: {backupPreview.filename}</p>
            <p>Project: <strong>{backupPreview.file.project.name}</strong></p>
            <p>Export date: {new Date(backupPreview.file.savedAt).toLocaleString()}</p>
            <p>Contents: {backupPreview.file.chapters.length} chapters, {backupPreview.file.activity.length} activity records, {backupPreview.file.chapters.reduce((count, chapter) => count + (chapter.submissions?.length ?? 0), 0)} stage records</p>
            <p className="mt-3 rounded-md bg-amber-50 p-3 text-amber-900">Linked files are not included in a JSON backup. Review and reconnect any files after restoring.</p>
            {!label && <p className="mt-3 text-amber-800">Enter your name above before saving the restored copy.</p>}
            <button type="button" disabled={busyWithSetup} onClick={() => void saveBackupCopy()} className="mt-3 rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white hover:bg-indigo-800 disabled:bg-indigo-50 disabled:text-indigo-800">Save as new copy…</button>
            <button type="button" disabled={busyWithSetup} onClick={() => { setBackupPreview(null); setBackupError(''); backupButton.current?.focus(); }} className="ml-2 rounded-lg px-3 py-2 font-medium hover:bg-gray-200 disabled:text-gray-500">Cancel</button>
          </div>}
          {backupError && <p role="alert" className="mt-3 text-sm text-red-700">{backupError}</p>}
        </details>
        <CompareCopies landing />
        </div>
        <div>
        <p role="status" className={busyWithSetup || message ? 'mt-4 text-sm text-gray-700' : 'sr-only'}>{busy ? 'Working on your project…' : message}</p>
        {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
        </div>
      </div>
    </main>
  );
}
