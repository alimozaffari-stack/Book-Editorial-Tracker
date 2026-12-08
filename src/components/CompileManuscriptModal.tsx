import { projectOverview } from '../domain/projectOverview';
import { ProjectOverview } from './ProjectOverview';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FolderSearch, X } from 'lucide-react';
import type { Chapter, ChapterStage } from '../types';
import {
  buildCompileManuscriptRequest,
  buildPublisherSourceCheckRequest,
  compilerStageOptions,
  defaultCompilerStages,
  latestCompilerSource,
  publisherDocument,
  type CompilerMode,
} from '../domain/manuscriptCompiler';

const allCompilerStages = new Set(compilerStageOptions.map(option => option.value));
const formatNames: Record<CompileManuscriptFormat, string> = { docx: 'Word', md: 'Markdown', zip: 'ZIP' };
const formatHelp: Record<CompileManuscriptFormat, string> = {
  docx: 'Combines the selected chapters into one editable Word document.',
  md: 'Combines the selected chapters into one plain-text Markdown file.',
  zip: 'Packages a copy of each selected source document in a ZIP archive.',
};

import type { ChapterDetailSection } from './ChapterDetail';

interface CompileManuscriptModalProps {
  chapters: Chapter[];
  projectName: string;
  projectContext?: CompileManuscriptProjectContext;
  onClose: () => void;
  onOpenChapter?: (chapter: Chapter, section?: ChapterDetailSection) => void;
  paused?: boolean;
}

export default function CompileManuscriptModal({ chapters, projectName, projectContext, onClose, onOpenChapter, paused = false }: CompileManuscriptModalProps) {
  const overview = useMemo(() => projectOverview(chapters), [chapters]);
  const roster = overview.eligible;
  const [mode, setMode] = useState<CompilerMode>(() => roster.length > 0 || chapters.some(c => c.manuscriptReadiness) ? 'publisher' : 'stages');
  const publisher = mode === 'publisher';
  const conflicts = overview.conflicts;
  const [format, setFormat] = useState<CompileManuscriptFormat>('docx');
  const [template, setTemplate] = useState<File | null>(null);
  const [selectedStages, setSelectedStages] = useState<Set<ChapterStage>>(() => new Set(defaultCompilerStages));
  const [includeAbstracts, setIncludeAbstracts] = useState(true);
  const [includeMetadata, setIncludeMetadata] = useState(true);
  const [legacyFolderToken, setLegacyFolderToken] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState('');
  const [unavailableSource, setUnavailableSource] = useState<CompileManuscriptResult['unavailableSource']>(undefined);
  const [missingFiles, setMissingFiles] = useState<NonNullable<CompileManuscriptResult['unavailableSources']>>([]);
  const [savedPath, setSavedPath] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const modeSelect = useRef<HTMLSelectElement>(null);
  const templateInput = useRef<HTMLInputElement>(null);
  const locateButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const focusAfterRecovery = useRef(false);
  const working = busy || locating;

  const omittedChapters = useMemo(
    () => chapters.filter(chapter => !latestCompilerSource(chapter, selectedStages)),
    [chapters, selectedStages],
  );
  const sourceCount = publisher ? overview.references.length : chapters.length - omittedChapters.length;
  const pending = publisher ? roster.length - sourceCount : 0;
  const blockedReason = publisher ? (sourceCount ? '' : roster.length === 0
    ? 'No eligible chapters. Review readiness to proceed.'
    : 'Link the approved Word documents for the eligible chapters.')
    : selectedStages.size === 0
    ? 'Select at least one stage under Change selected stages and content.'
    : sourceCount === 0
      ? 'No sources match these stages. Change the stages or attach a Word document to a chapter.'
      : '';
  const hasRecordedHash = /^[a-f0-9]{64}$/i.test(unavailableSource?.source.sourceSha256 ?? '');
  const locateLabel = hasRecordedHash ? 'Locate source file' : 'Choose source folder';
  const saveLabel = publisher ? `Save publisher manuscript as ${formatNames[format]}` : sourceCount
    ? `Save partial export (${sourceCount} chapter${sourceCount === 1 ? '' : 's'}) as ${formatNames[format]}`
    : 'Save partial export';
  const [checkVersion, setCheckVersion] = useState(0);
  const checkRequest = useMemo(() => ({ chapters, projectName, projectContext, selectedStages, legacyFolderToken, checkVersion, mode }),
    [chapters, projectName, projectContext, selectedStages, legacyFolderToken, checkVersion, mode]);
  const [checked, setChecked] = useState<typeof checkRequest | undefined>(undefined);
  const [checkError, setCheckError] = useState('');
  const checking = !blockedReason && checked !== checkRequest;
  const verifiedFiles = publisher && !checking && !checkError
    ? sourceCount - new Set([...missingFiles.map(item => item.chapterId), ...(unavailableSource ? [unavailableSource.chapterId] : [])]).size
    : undefined;
  useEffect(() => {
    let active = true;
    setCheckError('');
    setMissingFiles([]);
    setUnavailableSource(undefined);
    if (!blockedReason) {
      const verify = async () => {
        try {
          if (!window.editorialTracker?.checkCompilerSources) throw new Error('Open the desktop app to check source files.');
          const request = checkRequest.mode === 'publisher'
            ? buildPublisherSourceCheckRequest(checkRequest.chapters, checkRequest.projectName, checkRequest.projectContext)
            : buildCompileManuscriptRequest(checkRequest.chapters, checkRequest.projectName, 'docx', checkRequest.selectedStages, false, false, checkRequest.mode);
          const result = await window.editorialTracker.checkCompilerSources({ ...request, legacyFolderToken: checkRequest.legacyFolderToken });
          if (active) {
            setUnavailableSource(result.unavailableSource);
            setMissingFiles(result.unavailableSources ?? []);
          }
        } catch (error) {
          if (active) setCheckError(error instanceof Error ? error.message : 'Source availability could not be checked.');

        } finally {
          if (active) setChecked(checkRequest);
        }
      };
      void verify();
    }
    return () => { active = false; };
  }, [checkRequest, blockedReason]);
  const saveDisabled = working || checking || Boolean(checkError || unavailableSource || blockedReason || pending);
  const compilationBlocked = Boolean(checkError || unavailableSource || blockedReason || pending);
  const saveAppearance = saveDisabled
    ? 'cursor-not-allowed bg-gray-100 text-gray-600'
    : unavailableSource
      ? 'border border-gray-300 text-gray-700 hover:bg-gray-50'
      : 'bg-indigo-700 text-white hover:bg-indigo-800';

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    if (paused) {
      if (modal.open) modal.close();
      return;
    }
    if (!modal.open) {
      modal.showModal();
      modeSelect.current?.focus();
    }
    return () => {
      if (modal.open) modal.close();
    };
  }, [paused]);

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab') return;
    const modal = dialog.current;
    if (!modal) return;
    const focusables = Array.from(
      modal.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(el => el.getClientRects().length > 0 && el.getAttribute('aria-hidden') !== 'true');
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !modal.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !modal.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  useEffect(() => {
    if (!focusAfterRecovery.current || checking || locating) return;
    focusAfterRecovery.current = false;
    if (unavailableSource) locateButton.current?.focus();
    else if (!saveDisabled) saveButton.current?.focus();
  }, [unavailableSource, checking, locating, saveDisabled]);

  const close = () => {
    if (working) return;
    dialog.current?.close();
    onClose();
  };

  const clearResult = () => {
    setMessage('');
    setSavedPath('');
  };

  const toggleStage = (stage: ChapterStage) => {
    setSelectedStages(current => {
      const next = new Set(current);
      if (next.has(stage)) next.delete(stage);
      else next.add(stage);
      return next;
    });
    clearResult();
    setUnavailableSource(undefined);
  };

  const compile = async () => {
    if (saveDisabled) return;
    if (!window.editorialTracker?.compileManuscript) {
      setMessage('Manuscript compilation is available in the desktop application only.');
      return;
    }
    setBusy(true);
    clearResult();
    setUnavailableSource(undefined);
    try {
      const request = buildCompileManuscriptRequest(
        chapters, projectName, format, selectedStages, includeAbstracts, includeMetadata, mode, projectContext,
      );
      request.legacyFolderToken = legacyFolderToken;
      if (format === 'docx' && template) {
        request.template = { fileName: template.name, bytes: new Uint8Array(await template.arrayBuffer()) };
      }
      const result = await window.editorialTracker.compileManuscript(request);
      if (result.unavailableSource) {
        setUnavailableSource(result.unavailableSource);
        return;
      }
      if (result.cancelled) {
        setMessage('Save cancelled.');
        return;
      }
      setSavedPath(result.filePath ?? '');
      const omitted = (publisher ? roster.length : chapters.length) - result.includedChapters;
      setMessage(`Saved ${result.includedChapters} chapter${result.includedChapters === 1 ? '' : 's'}. ${omitted ? `${omitted} omitted.` : ''}`.trim());
    } catch (error) {
      const detail = error instanceof Error
        ? error.message.replace(/^Error invoking remote method 'compile-manuscript': (?:Error: )?/, '')
        : '';
      setMessage(detail || 'The manuscript could not be compiled.');
      setCheckVersion(value => value + 1);
    } finally {
      setBusy(false);
    }
  };

  const locateSource = async () => {
    if (working || !unavailableSource || !window.editorialTracker?.locateCompilerSource) return;
    setLocating(true);
    setMessage('');
    try {
      const { sourceRelativePath, sourceSha256 } = unavailableSource.source;
      const result = await window.editorialTracker.locateCompilerSource({ sourceRelativePath, sourceSha256 });
      if (result.status === 'located') {
        if (result.legacyFolderToken) setLegacyFolderToken(result.legacyFolderToken);
        setMessage('');
        setCheckVersion(value => value + 1);
        setUnavailableSource(undefined);
        focusAfterRecovery.current = true;
      } else if (result.status === 'error') {
        setMessage(result.message);
      }
    } catch {
      setMessage('The source location could not be saved. Try choosing the source again.');
    } finally {
      setLocating(false);
    }
  };

  const pendingChapters = useMemo(() => (publisher ? roster.filter(chapter => !publisherDocument(chapter)) : []), [publisher, roster]);
  const missingList = useMemo(() => {
    if (missingFiles.length > 0) return missingFiles;
    return unavailableSource ? [unavailableSource] : [];
  }, [missingFiles, unavailableSource]);
  const chapterById = useMemo(() => new Map(chapters.map(chapter => [chapter.id, chapter])), [chapters]);
  const readinessRows = (items: Chapter[]) => items.map(chapter => (
    <li key={chapter.id}>{onOpenChapter ? (
      <button type="button" className="rounded text-left font-medium text-indigo-700 underline underline-offset-4"
        onClick={() => onOpenChapter(chapter, 'readiness')}>
        Review readiness for {chapter.id}: {chapter.title}
      </button>
    ) : <span>{chapter.id}: {chapter.title}</span>}</li>
  ));
  const recoveryMessage = unavailableSource
    ? `Source unavailable for ${unavailableSource.chapterId}${unavailableSource.source.sourceFileName ? ` · ${unavailableSource.source.sourceFileName}` : ''}.`
    : '';
  const blockerInBody = missingList.length > 0 || (publisher && (roster.length === 0 || pending > 0));
  const footerMessage = busy ? 'Preparing the export…'
    : locating ? 'Checking the selected source…'
      : checking ? 'Checking source files…'
        : checkError || (blockerInBody ? (!unavailableSource ? message : '') : recoveryMessage || blockedReason || message || 'All selected source files are available.');

  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-modal="true"
      onCancel={event => { event.preventDefault(); close(); }}
      onKeyDown={handleDialogKeyDown}
      className="fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] max-w-2xl overflow-hidden rounded-2xl bg-white p-0 text-gray-900 shadow-xl backdrop:bg-gray-950/50"
      aria-labelledby="compile-manuscript-title"
    >
      <div className="flex max-h-[calc(100dvh_-_3rem)] flex-col">
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-gray-200 px-4 py-2.5 sm:px-6 sm:py-3">
          <div className="min-w-0">
            <h2 id="compile-manuscript-title" className="text-lg font-semibold text-gray-900 sm:text-xl">Compile Manuscript</h2>
          </div>
          <button type="button" onClick={close} disabled={working} aria-label="Close compiler" className="shrink-0 rounded-lg p-2 text-gray-600 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"><X aria-hidden="true" className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 sm:px-6">
          <label className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-gray-800">
            <span>Chapter selection</span>
            <select ref={modeSelect} disabled={working} value={mode}
              onChange={event => { setMode(event.target.value as CompilerMode); clearResult(); }}
              className="max-w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-gray-900">
              <option value="publisher">Publisher manuscript</option>
              <option value="stages">Partial stage export</option>
            </select>
          </label>
          {publisher && roster.length === 0 && (
            <section aria-labelledby="review-readiness-title" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              <h3 id="review-readiness-title" className="font-semibold">No chapters are eligible for publisher compilation</h3>
              {chapters.length > 0 && <ul className="space-y-1">{readinessRows(chapters.slice(0, 3))}</ul>}
              {chapters.length > 3 && (
                <details>
                  <summary className="cursor-pointer font-medium">Show {chapters.length - 3} more chapters to review</summary>
                  <ul className="mt-2 space-y-1">{readinessRows(chapters.slice(3))}</ul>
                </details>
              )}
              <p>{chapters.length
                ? 'Mark a chapter ready and link its approved Word document.'
                : 'Add chapters to the project before reviewing publisher readiness.'}</p>
              {chapters.length > 0 && (
                <button type="button" onClick={() => { setMode('stages'); clearResult(); }}
                  className="rounded font-medium text-indigo-700 underline underline-offset-4">
                  Switch to partial stage export instead
                </button>
              )}
            </section>
          )}
          {missingList.length > 0 && (
            <section aria-labelledby="missing-sources-title" className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
              <h3 id="missing-sources-title" className="font-semibold text-amber-900">
                {missingList.length === 1 ? '1 chapter source could not be found on disk' : `${missingList.length} chapter sources could not be found on disk`}
              </h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-gray-800">
                {missingList.map(file => {
                  const chapter = chapterById.get(file.chapterId);
                  return (
                    <li key={file.chapterId} className="break-words [overflow-wrap:anywhere]">
                      <span className="font-semibold tabular-nums">{file.chapterId}</span>
                      {chapter ? ` (${chapter.title})` : ''}:{' '}
                      <span className="font-medium">{file.source.sourceFileName || file.source.sourceRelativePath || 'Word document'}</span>
                      {file.source.sourceRelativePath && file.source.sourceRelativePath !== file.source.sourceFileName && (
                        <span className="block font-mono text-xs text-gray-600">{file.source.sourceRelativePath}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1.5 max-w-[68ch] text-xs text-gray-800">
                Next step: select <strong className="font-semibold">{locateLabel}</strong> below to point Tracker to the original Word file{hasRecordedHash ? ' (verified by its fingerprint)' : ' folder'}. Your export format, Word template, and content options stay selected.
              </p>
            </section>
          )}
          {publisher && pendingChapters.length > 0 && (
            <section aria-labelledby="pending-sources-title" className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
              <h3 id="pending-sources-title" className="font-semibold text-amber-900">
                Next step to unlock full publisher compilation ({pendingChapters.length} {pendingChapters.length === 1 ? 'chapter' : 'chapters'} pending)
              </h3>
              <p className="mt-1 max-w-[68ch] text-xs text-gray-800">
                Link the approved Word {pendingChapters.length === 1 ? 'file' : 'files'} for {pendingChapters.map(c => c.id).join(', ')}. We’ll keep your export format and template.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {onOpenChapter ? (
                  <button
                    type="button"
                    onClick={() => onOpenChapter(pendingChapters[0], 'readiness')}
                    className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    Open {pendingChapters[0].id} to link approved file
                  </button>
                ) : (
                  <span className="text-xs text-gray-700">Open each pending chapter → Publisher readiness → Choose approved Word file.</span>
                )}
                <button
                  type="button"
                  onClick={() => { setMode('stages'); clearResult(); }}
                  className="rounded text-xs font-medium text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  Switch to partial stage export instead
                </button>
              </div>
            </section>
          )}
          <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
            {publisher ? <>
              <p className="font-medium text-gray-900">{roster.length} editorially eligible · {sourceCount} file reference{sourceCount === 1 ? '' : 's'} recorded</p>
              {roster.length > 0 && <details className="mt-2">
                <summary className="cursor-pointer font-medium text-accent">View chapter file status</summary>
              <ul className="mt-2 divide-y divide-gray-200/80">{roster.map(chapter => {
                const hasDoc = Boolean(publisherDocument(chapter));
                const isMissing = missingList.some(item => item.chapterId === chapter.id);
                const statusText = !hasDoc
                  ? 'File pending'
                  : isMissing
                    ? 'Locate matching file'
                    : checking || checkError
                      ? 'File reference recorded'
                      : 'File verified';
                const statusTone = !hasDoc || isMissing
                  ? 'text-amber-900 font-medium'
                  : checking || checkError
                    ? 'text-gray-700'
                    : 'text-emerald-800 font-medium';
                return (
                  <li key={chapter.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5 first:pt-0 last:pb-0">
                    <span className={`min-w-0 flex-1 tabular-nums ${statusTone}`}>
                      {`${chapter.id} · ${chapter.title} — ${statusText}`}
                    </span>
                    {!hasDoc && onOpenChapter && (
                      <button
                        type="button"
                        onClick={() => onOpenChapter(chapter, 'readiness')}
                        className="shrink-0 rounded text-xs font-medium text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                      >
                        Link approved file
                      </button>
                    )}
                  </li>
                );
              })}</ul>
              </details>}
              {conflicts.length > 0 && <p className="mt-2 font-medium text-amber-900">Review conflicting editorial and readiness decisions: {conflicts.map(c => c.id).join(', ')}.</p>}
            </> : <>
              <p className="font-medium text-amber-900">Partial / internal production-stage export — not a complete publisher handoff.</p>
              <p className="mt-1">{sourceCount} of {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'} linked to a source in the selected stages.</p>
              <p className="mt-1 text-sm">Selected stages: {compilerStageOptions.filter(option => selectedStages.has(option.value)).map(option => option.label).join(', ') || 'None'}.</p>
            </>}
            {!publisher && selectedStages.size > 0 && omittedChapters.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer font-medium">{omittedChapters.length} chapter{omittedChapters.length === 1 ? '' : 's'} will be omitted</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {omittedChapters.map(chapter => (
                    <li key={chapter.id}>
                      <span className="font-medium">{chapter.id} · {chapter.title}</span>
                      <span className="block text-gray-600">
                        {latestCompilerSource(chapter, allCompilerStages) ? 'Source is in an unselected stage.' : 'No active manuscript source is linked.'}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <fieldset disabled={working} aria-describedby="export-format-help">
            <legend className="mb-2 text-sm font-semibold text-gray-900">Export format</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {([
                ['docx', 'Word document', '.docx'],
                ['md', 'Markdown', '.md'],
                ['zip', 'Source files', '.zip'],
              ] as const).map(([value, label, extension]) => (
                <label key={value} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${format === value ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200'}`}>
                  <input type="radio" name="compile-format" value={value} checked={format === value} onChange={() => { setFormat(value); clearResult(); }} />
                  <span className="text-sm font-medium text-gray-900">{label} <span className="text-xs font-normal text-gray-600">{extension}</span></span>
                </label>
              ))}
            </div>
            <p id="export-format-help" role="status" className="mt-2 text-sm text-gray-600">{formatHelp[format]}</p>
          </fieldset>

          {format === 'docx' && (
            <details key={compilationBlocked ? 'blocked-template' : 'available-template'} open={!compilationBlocked} className="rounded-lg border border-gray-200 px-4 py-3">
              <summary className="cursor-pointer rounded text-sm font-semibold text-gray-900">
                Word template (optional){template && <span className="ml-2 break-all font-normal">{template.name}</span>}
              </summary>
              <fieldset disabled={working} aria-label="Word template controls" className="mt-2">
              <p className="text-sm text-gray-700">
                Use a .docx or .dotx for page layout and matching Word styles. Chapter-specific styles and direct formatting can carry through.
              </p>
              <input ref={templateInput} type="file" accept=".docx,.dotx" className="hidden" onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                clearResult();
                if (!/^[^\\/]{1,255}\.(docx|dotx)$/i.test(file.name) || file.size < 100 || file.size > 25 * 1024 * 1024) {
                  setMessage('Choose a .docx or .dotx template up to 25 MiB.');
                  return;
                }
                setTemplate(file);
              }} />
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => templateInput.current?.click()} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">Choose Word template</button>
                {template && <>
                  <button type="button" onClick={() => { setTemplate(null); clearResult(); }} className="text-sm text-indigo-700 underline">Remove template</button>
                </>}
              </div>
            </fieldset>
            </details>
          )}

          <details className="rounded-lg border border-gray-200 px-4 py-3">
            <summary className="cursor-pointer rounded text-sm font-semibold text-gray-900">{publisher ? 'Content options' : 'Change selected stages and content'}</summary>
            {!publisher && <fieldset disabled={working} className="mt-4">
              <legend className="mb-2 text-sm font-medium text-gray-900">Which stages can supply a document?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {compilerStageOptions.map(option => (
                  <label key={option.value} className="flex min-h-7 items-center gap-2 text-sm text-gray-700">
                    <input type="checkbox" checked={selectedStages.has(option.value)} onChange={() => toggleStage(option.value)} className="rounded border-gray-300 text-indigo-600" />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>}

            <fieldset disabled={working} className="mt-4">
              <legend className="mb-2 text-sm font-medium text-gray-900">Extra content</legend>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={includeAbstracts} onChange={event => { setIncludeAbstracts(event.target.checked); clearResult(); }} /> Chapter abstracts</label>
                <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={includeMetadata} onChange={event => { setIncludeMetadata(event.target.checked); clearResult(); }} /> Chapter and source metadata</label>
              </div>
            </fieldset>
          </details>

          <details className="rounded-lg border border-gray-200 px-4 py-3">
            <summary className="cursor-pointer rounded text-sm font-semibold text-gray-900">View work and readiness summary</summary>
            <div className="mt-2"><ProjectOverview overview={overview} verifiedFiles={verifiedFiles} compact={true} /></div>
          </details>
        </div>
        <div className="shrink-0 border-t border-gray-200 px-4 py-2.5 sm:px-6 sm:py-3">
          <div id="compile-status" role="status" className={footerMessage || (unavailableSource && message) ? 'mb-2 max-h-[14dvh] overflow-y-auto break-words text-xs sm:text-sm text-gray-700' : 'sr-only'}>
            {footerMessage && <p className="text-pretty">{footerMessage}</p>}
            {unavailableSource && !locating && message && (
              <p className="mt-0.5">{message}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
            {checkError && <button type="button" onClick={() => setCheckVersion(value => value + 1)} className="rounded px-3 py-2 text-sm font-medium text-indigo-700">Check again</button>}
            {savedPath && window.editorialTracker?.openFolderForFile && (
              <button type="button" onClick={() => void window.editorialTracker?.openFolderForFile(savedPath)} className="mr-auto text-sm font-medium text-indigo-700 hover:text-indigo-900">Show saved file</button>
            )}
            <button type="button" onClick={close} disabled={working} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">Close</button>
            {unavailableSource && window.editorialTracker?.locateCompilerSource && (
              <button ref={locateButton} type="button" onClick={locateSource} aria-disabled={working} aria-describedby="compile-status" className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 aria-disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                <FolderSearch aria-hidden="true" className="h-4 w-4" /> {locating ? 'Checking source…' : locateLabel}
              </button>
            )}
            <button ref={saveButton} type="button" onClick={compile} disabled={saveDisabled} aria-describedby={footerMessage ? 'compile-status' : undefined} className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${saveAppearance}`}>
              <Download aria-hidden="true" className="h-4 w-4" /> {busy ? 'Preparing export…' : saveLabel}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
