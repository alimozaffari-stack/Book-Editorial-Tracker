import React, { useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';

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
  busy: boolean;
  message: string;
  error: string | null;
  onChooseLocalProjectFolder: () => Promise<LocalProjectSetupPlan>;
  onCreateLocalProject: (editorLabel: string, projectName: string, planToken: string, forImport: boolean) => Promise<void>;
  onCreateProjectTemplates: (token: string) => Promise<void>;
  onOpenLocalProject: (editorLabel: string, recentToken?: string, forImport?: boolean) => Promise<void>;
  onOpenSharedProject: (editorLabel: string, recentToken?: string, forImport?: boolean) => Promise<void>;
}

export function StorageModeChooser({
  busy,
  message,
  error,
  onChooseLocalProjectFolder,
  onCreateLocalProject,
  onCreateProjectTemplates,
  onOpenLocalProject,
  onOpenSharedProject,
}: StorageModeChooserProps) {
  const [editorLabel, setEditorLabel] = useState('');
  const [projectName, setProjectName] = useState('');
  const [nameError, setNameError] = useState(false);
  const [plan, setPlan] = useState<Extract<LocalProjectSetupPlan, { cancelled: false }> | null>(null);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [forImport, setForImport] = useState(false);
  const busyWithSetup = busy || setupBusy;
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

  return (
    <main className="min-h-full bg-slate-50 px-5 pb-12 pt-10 sm:pt-16">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center gap-2.5 text-sm font-normal text-gray-600">
          <BookOpen className="h-5 w-5 shrink-0 text-indigo-700" aria-hidden="true" />
          Book Editorial Tracker
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-3xl font-medium tracking-tight text-gray-900">Book projects</h1>

        <div className="mt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label htmlFor="project-editor-name" className="block text-sm font-medium text-gray-900">Your name for the edit history</label>
            <span className="text-xs font-normal text-gray-600">Step 1 · Required first</span>
          </div>
          <input ref={nameInput} id="project-editor-name" value={editorLabel} onChange={event => { setEditorLabel(event.target.value); setNameError(false); }} placeholder="Enter your name (e.g. Ali)" aria-describedby="project-editor-help" aria-invalid={nameError} disabled={busyWithSetup} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" />
          <p id="project-editor-help" className="mt-2 text-sm text-gray-600">Enter your name before opening or creating a project. Tracker records it alongside your edits.</p>
          {nameError && <p role="alert" className="mt-2 text-sm font-medium text-red-700">Enter your name above before opening a project.</p>}
        </div>

        <div className="mt-6 border-t border-gray-200 pt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-medium text-gray-900">Open a Tracker project</h2>
            {!label && <span className="text-xs text-gray-600">Enter your name above first</span>}
          </div>
        {recent.length > 0 && <section aria-labelledby="recent-heading" className="mt-3">
          <h3 id="recent-heading" className="text-sm font-normal text-gray-600">Recent projects</h3>
          <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
            {recent.map(item => <li key={item.token}>
              <button type="button" disabled={busyWithSetup}
                onClick={() => openProject(item.mode === 'shared' ? onOpenSharedProject : onOpenLocalProject, item.token)}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-indigo-700 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:text-gray-600">
                <span className="min-w-0 break-all">{item.name}{item.folder && <span className="block text-xs text-gray-600">{item.folder}</span>}</span>
                <span className="shrink-0 text-xs text-gray-600">{item.mode === 'shared' ? 'Shared' : 'Local'}</span>
              </button>
            </li>)}
          </ul>
        </section>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={busyWithSetup} onClick={() => openProject(onOpenLocalProject)} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:bg-indigo-50 disabled:text-indigo-800">Open local project</button>
          <button type="button" disabled={busyWithSetup} onClick={() => openProject(onOpenSharedProject)} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:text-gray-500" aria-describedby="shared-project-help">Open shared project file</button>
        </div>
        <p id="shared-project-help" className="mt-2 text-sm text-gray-600">Use shared mode for a project in a shared or synced folder. One editor can save changes at a time.</p>
        </div>

        <form className="mt-6 border-t border-gray-200 pt-5" onSubmit={event => event.preventDefault()}>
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
            <p>Choose a destination for the import. Then choose a source folder in Backups &amp; intake and review the proposed import.</p>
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
        <p role="status" className={busyWithSetup || message ? 'mt-4 text-sm text-gray-700' : 'sr-only'}>{busy ? 'Working on your project…' : message}</p>
        {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
        </div>
      </div>
    </main>
  );
}
