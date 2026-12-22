import { TemplateLibrary } from './TemplateLibrary';
import { projectOverview } from '../domain/projectOverview';
import { ProjectOverview } from './ProjectOverview';
import { ProductionHandoff, type ProductionHandoffAccess } from './ProductionHandoff';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FolderSearch, X } from 'lucide-react';
import type { Chapter } from '../types';
import { stageLabel } from '../domain/chapterStageHistory';
import { publisherAcceptanceLabel } from '../domain/publisherAcceptance';
import {
  buildCompileManuscriptRequest,
  buildPublisherSourceCheckRequest,
  compilerStageOptions,
  compareChaptersBySequence,
  compilerSources,
  publisherDocument,
  workingDraftSource,
  type CompilerMode,
  type WorkingDraftChoice,
} from '../domain/manuscriptCompiler';

const allCompilerStages = new Set(compilerStageOptions.map(option => option.value));
const formatNames: Record<CompileManuscriptFormat, string> = { docx: 'Word', md: 'Markdown', zip: 'ZIP' };
const formatHelp: Record<CompileManuscriptFormat, string> = {
  docx: 'Combines the selected chapters into one editable Word document.',
  md: 'Combines the selected chapters into one plain-text Markdown file.',
  zip: 'Packages a copy of each selected source document in a ZIP archive.',
};

import { confirmedSubmissionChapterIds } from '../../electron/publisher-review-history.mjs';
import { assertPublisherSignoffs } from '../../electron/publisher-review-export.mjs';
import type { PublisherEvent } from '../types';
import type { ChapterDetailSection } from './ChapterDetail';

interface CompileManuscriptModalProps {
  libraryBook?: string;
  chapters: Chapter[];
  publisherEvents?: PublisherEvent[];
  productionHandoff?: ProductionHandoffAccess;
  projectName: string;
  projectContext?: CompileManuscriptProjectContext;
  onClose: () => void;
  onOpenChapter?: (chapter: Chapter, section?: ChapterDetailSection) => void;
  paused?: boolean;
}

export default function CompileManuscriptModal({ libraryBook, chapters, publisherEvents, productionHandoff, projectName, projectContext, onClose, onOpenChapter, paused = false }: CompileManuscriptModalProps) {
  const overview = useMemo(() => projectOverview(chapters), [chapters]);
  const confirmedIds = useMemo(() => confirmedSubmissionChapterIds(publisherEvents), [publisherEvents]);
  const roster = useMemo(() => confirmedIds ? overview.eligible.filter(chapter => confirmedIds.includes(chapter.id)) : overview.eligible, [overview, confirmedIds]);
  const [mode, setMode] = useState<CompilerMode>(() => roster.length > 0 || chapters.some(c => c.manuscriptReadiness) ? 'publisher' : 'stages');
  const publisher = mode === 'publisher';
  const [format, setFormat] = useState<CompileManuscriptFormat>('docx');
  const [template, setTemplate] = useState<{ name: string; bytes?: Uint8Array; preview?: WordTemplatePreview; error?: string } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [mapped,setMapped]=useState(false);
  const [report,setReport]=useState<CompileManuscriptResult['report']>(undefined);
  const [loadingLibrary,setLoadingLibrary]=useState(Boolean(libraryBook));
  const profile=format==='docx' && mapped ? template?.preview?.profile : undefined;
  const [draftChoices, setDraftChoices] = useState(() => new Map<string, WorkingDraftChoice>());
  const [includeAbstracts, setIncludeAbstracts] = useState(true);
  const [draftMetadata, setDraftMetadata] = useState(true);
  const [publisherMetadata, setPublisherMetadata] = useState(false);
  const includeMetadata = profile ? false : publisher ? publisherMetadata : draftMetadata;
  const setIncludeMetadata = publisher ? setPublisherMetadata : setDraftMetadata;
  const [includeBios, setIncludeBios] = useState(false);
  const [omittedBios, setOmittedBios] = useState<Set<string>>(new Set());
  const [orders, setOrders] = useState<Partial<Record<CompilerMode,string[]>>>({});
  const [wordLayout, setWordLayout] = useState<'standard' | 'grouped' | 'chapter'>('standard');
  const [biographyHeading, setBiographyHeading] = useState('Contributor biographies');
  const [includeContents, setIncludeContents] = useState(true);
  const [legacyFolderToken, setLegacyFolderToken] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [choosingDraftFile, setChoosingDraftFile] = useState(false);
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
  const working = busy || locating || choosingDraftFile || previewing || loadingLibrary;

  const draftRows = useMemo(() => [...chapters].sort(compareChaptersBySequence).map(chapter => {
    const choice = draftChoices.get(chapter.id);
    const automatic = workingDraftSource(chapter);
    return {
      chapter,
      options: compilerSources(chapter),
      approvedFile: publisherDocument(chapter),
      automatic,
      source: choice === undefined ? automatic : workingDraftSource(chapter, choice),
      choice,
    };
  }), [chapters, draftChoices]);
  const included = (publisher ? [...roster] : draftRows.filter(row => row.source).map(row => row.chapter)).sort(compareChaptersBySequence);
  const orderRanks = new Map((orders[mode] ?? []).map((id,index) => [id,index]));
  const ordered = included.slice().sort((a,b) => (orderRanks.get(a.id) ?? Infinity) - (orderRanks.get(b.id) ?? Infinity));
  const moveChapter = (index: number, direction: -1 | 1) => {
    const ids = ordered.map(c => c.id);
    const target = index + direction;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setOrders(previous => ({ ...previous, [mode]: ids }));
    clearResult();
  };
  const availableBios = (publisher ? roster : draftRows.filter(row => row.source).map(row => row.chapter)).filter(c => c.bioText?.trim());
  const omittedCount = draftRows.filter(row => !row.source).length;
  const staleDraftChoice = draftRows.some(row => !row.source && row.choice !== undefined && row.choice !== null);
  const sourceCount = publisher ? roster.filter(chapter => publisherDocument(chapter)).length : chapters.length - omittedCount;
  const invalidCount=profile==='chapter' && (publisher || sourceCount!==1);
  const pending = publisher ? roster.length - sourceCount : 0;
  let reviewBlock = '';
  if (publisher && publisherEvents?.length) {
    try { assertPublisherSignoffs(roster, publisherEvents); }
    catch (error) { reviewBlock = error instanceof Error ? error.message : 'Check the publisher review record.'; }
  }
  const blockedReason = publisher ? reviewBlock || (sourceCount ? '' : roster.length === 0
    ? 'No chapters are accepted for the publisher manuscript.'
    : 'Link an approved Word document for each accepted chapter.')
    : staleDraftChoice
    ? 'A selected source is no longer recorded. Choose a source or exclude that chapter.'
    : sourceCount === 0
      ? 'Select at least one linked source for the working draft.'
      : '';
  const hasRecordedHash = /^[a-f0-9]{64}$/i.test(unavailableSource?.source.sourceSha256 ?? '');
  const locateLabel = hasRecordedHash ? 'Locate source file' : 'Choose source folder';
  const saveLabel = publisher ? `Save publisher manuscript as ${formatNames[format]}` : sourceCount
    ? `Save working draft (${sourceCount} chapter${sourceCount === 1 ? '' : 's'}) as ${formatNames[format]}`
    : 'Save working draft';
  const [checkVersion, setCheckVersion] = useState(0);
  const checkRequest = useMemo(() => ({ chapters: mode === 'publisher' ? roster : chapters, projectName, projectContext, draftChoices, legacyFolderToken, checkVersion, mode }),
    [chapters, roster, projectName, projectContext, draftChoices, legacyFolderToken, checkVersion, mode]);
  const [checked, setChecked] = useState<typeof checkRequest | undefined>(undefined);
  const [approvedCheck, setApprovedCheck] = useState<typeof checkRequest | undefined>(undefined);
  const [checkError, setCheckError] = useState('');
  const checking = !blockedReason && checked !== checkRequest;
  const verifiedFiles = publisher && !checking && !checkError
    ? sourceCount - new Set([...missingFiles.map(item => item.chapterId), ...(unavailableSource ? [unavailableSource.chapterId] : [])]).size
    : undefined;
  useEffect(() => {
    let active = true;
    setReport(undefined);
    setCheckError('');
    setMissingFiles([]);
    setUnavailableSource(undefined);
    if (!blockedReason) {
      const verify = async () => {
        try {
          if (!window.editorialTracker?.checkCompilerSources) throw new Error('Open the desktop app to check source files.');
          const request = checkRequest.mode === 'publisher'
            ? buildPublisherSourceCheckRequest(checkRequest.chapters, checkRequest.projectName, checkRequest.projectContext)
            : buildCompileManuscriptRequest(checkRequest.chapters, checkRequest.projectName, 'docx', allCompilerStages, false, false, checkRequest.mode, checkRequest.projectContext, checkRequest.draftChoices);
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
  const compilationBlocked = Boolean(checkError || unavailableSource || blockedReason || pending);
  const handoffConfirmed = publisher && approvedCheck === checkRequest;
  const reviewDisabled = working || checking || compilationBlocked || invalidCount
    || (format === 'docx' && template !== null && !template.preview);
  const saveDisabled = reviewDisabled || (publisher && !handoffConfirmed);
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
    setReport(undefined);
    setMessage('');
    setSavedPath('');
  };

  const setDraftSource = (chapterId: string, choice: WorkingDraftChoice | undefined) => {
    setDraftChoices(current => {
      const next = new Map(current);
      if (choice === undefined) next.delete(chapterId);
      else next.set(chapterId, choice);
      return next;
    });
    clearResult();
    setUnavailableSource(undefined);
  };

  const chooseDraftFile = async (chapterId: string) => {
    if (!window.editorialTracker?.selectDocx) {
      setMessage('Open the desktop app to choose a Word file.');
      return;
    }
    setChoosingDraftFile(true);
    try {
      const file = await window.editorialTracker.selectDocx();
      if (file) setDraftSource(chapterId, { kind: 'file', fileName: file.fileName, sha256: file.sha256 });
    } catch {
      setMessage(`Could not open the Word file for ${chapterId}. Choose a readable .docx file.`);
    } finally {
      setChoosingDraftFile(false);
    }
  };

  const compile = async (reviewOnly=false) => {
    if (reviewOnly ? reviewDisabled : saveDisabled) return;
    if (!window.editorialTracker?.compileManuscript) {
      setMessage('Manuscript compilation is available in the desktop application only.');
      return;
    }
    setBusy(true);
    if(!reviewOnly)setApprovedCheck(undefined);
    clearResult();
    setUnavailableSource(undefined);
    try {
      const request = buildCompileManuscriptRequest(
        publisher ? roster : chapters, projectName, format, allCompilerStages, includeAbstracts, includeMetadata, mode, projectContext, draftChoices,
      );
      if (includeBios) {
        const selected = new Map(availableBios.filter(c => !omittedBios.has(c.id)).map(c => [c.id, c]));
        for (const row of request.chapters) {
          const c = selected.get(row.id);
          if (c) {
            row.includeBio = true;
            if (!publisher) row.bioText = c.bioText;
          }
        }
      }
      if (format === 'docx') {
        request.wordLayout = profile ? 'chapter' : wordLayout;
        if(profile){request.profile=profile;request.reviewOnly=reviewOnly;}
        request.biographyHeading = biographyHeading.trim() || 'Contributor biographies';
        request.includeContents = includeContents;
        const byId = new Map(chapters.map(c => [c.id, c]));
        for (const row of request.chapters) {
          const c = byId.get(row.id);
          row.contributorName = c?.contributorName;
          if (profile || wordLayout !== 'standard') row.institutionalAffiliation = c?.institutionalAffiliation;
        }
      }
      request.chapterOrder = ordered.map(c => c.id);
      request.legacyFolderToken = legacyFolderToken;
      if (publisher) {
        request.publisherHandoffConfirmed = handoffConfirmed;
        request.includeContents = includeContents;
      }
      if (format === 'docx' && template) {
        if (!template.bytes || !template.preview) throw new Error('Check or remove the Word template first.');
        request.template = { fileName: template.name, bytes: template.bytes };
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
      setReport(result.report);
      if(reviewOnly){setMessage('Layout checked. No file saved. Review the chapter findings below.');return;}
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
    ) : <span>{chapter.id}: {chapter.title}</span>} · {publisherAcceptanceLabel(chapter)}</li>
  ));
  const recoveryMessage = unavailableSource
    ? `Source unavailable for ${unavailableSource.chapterId}${unavailableSource.source.sourceFileName ? ` · ${unavailableSource.source.sourceFileName}` : ''}.`
    : '';
  const blockerInBody = missingList.length > 0 || (publisher && (roster.length === 0 || pending > 0));
  const footerMessage = busy ? 'Preparing the export…'
    : locating ? 'Checking the selected source…'
      : checking ? 'Checking source files…'
        : checkError || (blockerInBody ? (!unavailableSource ? message : '') : recoveryMessage || blockedReason || message || 'All selected source files are available. This check covers availability only. Publisher export checks comments and tracked revisions before saving.');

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
              <option value="stages">Working draft</option>
            </select>
          </label>
          {publisher && productionHandoff?.handoff && <ProductionHandoff {...productionHandoff} disabled={working} />}
          {reviewBlock && <p role="status" className="rounded border p-3 text-sm">{reviewBlock}</p>}
          {publisher && roster.length === 0 && (
            <section aria-labelledby="review-readiness-title" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              <h3 id="review-readiness-title" className="font-semibold">No chapters are accepted for the publisher manuscript</h3>
              {chapters.length > 0 && <ul className="space-y-1">{readinessRows(chapters.slice(0, 3))}</ul>}
              {chapters.length > 3 && (
                <details>
                  <summary className="cursor-pointer font-medium">Show {chapters.length - 3} more chapters to review</summary>
                  <ul className="mt-2 space-y-1">{readinessRows(chapters.slice(3))}</ul>
                </details>
              )}
              <p>{chapters.length
                ? 'Accept a chapter in Publisher readiness and link its approved Word document.'
                : 'Add chapters to the project before reviewing publisher readiness.'}</p>
              {chapters.length > 0 && (
                <button type="button" onClick={() => { setMode('stages'); clearResult(); }}
                  className="rounded font-medium text-indigo-700 underline underline-offset-4">
                  Switch to working draft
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
                  Switch to working draft
                </button>
              </div>
            </section>
          )}
          <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
            {publisher ? <>
              <p className="font-medium text-gray-900">{confirmedIds ? `${roster.length} accepted chapter${roster.length === 1 ? '' : 's'} in the recorded submission` : `${roster.length} accepted for publisher manuscript`} · {sourceCount} file reference{sourceCount === 1 ? '' : 's'} recorded</p>
              {roster.length > 0 && (overview.needsAcceptance.length > 0 || overview.underRevision.length > 0) && (
                <details className="mt-2">
                  <summary className="cursor-pointer font-medium text-accent">Under revision · {overview.underRevision.length} · Acceptance needed · {overview.needsAcceptance.length}</summary>
                  <ul className="mt-2 space-y-1">{readinessRows([...overview.underRevision, ...overview.needsAcceptance])}</ul>
                </details>
              )}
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
            </> : <>
              <p className="font-medium text-gray-900">{sourceCount} included · {omittedCount} omitted from the working draft</p>
              <fieldset disabled={working} className="mt-3">
                <legend className="font-medium text-gray-900">Source for each chapter</legend>
                <ul className="mt-1 divide-y divide-gray-200">
                  {draftRows.map(({ chapter, options, approvedFile, automatic, source, choice }) => (
                    <li key={chapter.id} className="py-2">
                      <label className="block">
                        <span className="block font-medium">{chapter.id} · {chapter.title}</span>
                        <select className="mt-1 w-full rounded border border-gray-300 bg-white p-1.5"
                          value={choice === null ? 'omit' : choice === undefined ? 'automatic' : typeof choice === 'string' ? `source:${choice}` : choice.kind}
                          onChange={event => {
                            const value = event.target.value;
                            if (value === 'file') return;
                            setDraftSource(chapter.id, value === 'automatic' ? undefined : value === 'omit' ? null
                              : value === 'approved' ? { kind: 'approved' } : value.slice('source:'.length));
                          }}>
                          <option value="automatic">{automatic ? `Automatic · ${automatic.stage === 'working-draft-file'
                            ? 'Approved Word file' : stageLabel({ stage: automatic.stage, roundNumber: automatic.roundNumber })}` : 'Omitted · No Word source linked'}</option>
                          {typeof choice === 'string' && !source && <option value={`source:${choice}`} disabled>Selected source is no longer recorded</option>}
                          {options.map(record => <option key={record.id} value={`source:${record.id}`}>{stageLabel(record)} · {record.effectiveOn}{record.sourceFileName ? ` · ${record.sourceFileName}` : ''}</option>)}
                          {approvedFile && <option value="approved">Approved Word file · {approvedFile.sourceFileName}</option>}
                          {!approvedFile && choice && typeof choice === 'object' && choice.kind === 'approved' && (
                            <option value="approved" disabled>Approved Word file is no longer linked</option>
                          )}
                          {choice && typeof choice === 'object' && choice.kind === 'file' && <option value="file">Chosen for this draft · {choice.fileName}</option>}
                          <option value="omit">Exclude chapter</option>
                        </select>
                      </label>
                      <button type="button" onClick={() => void chooseDraftFile(chapter.id)}
                        aria-label={`Choose Word file for this draft for ${chapter.id}`}
                        className="mt-1 text-sm font-medium text-accent underline underline-offset-4">Choose Word file for this draft</button>
                    </li>
                  ))}
                </ul>
              </fieldset>
            </>}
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

            <details hidden={format!=='docx'} open={!compilationBlocked} className="rounded-lg border border-gray-200 px-4 py-3">
              <summary className="cursor-pointer rounded text-sm font-semibold text-gray-900">
                Word template (optional){template && <span className="ml-2 break-all font-normal">{template.name}</span>}
              </summary>
              <fieldset disabled={working} aria-label="Word template controls" className="mt-2">
              <p className="text-sm text-gray-700">
                Choose a .docx or .dotx up to 25 MiB. Tracker replaces the template body with its own headings and your chapters.
                Standard layout keeps chapter formatting. Recognised Berghahn templates offer a separate style and placement check.
              </p>
              <input ref={templateInput} type="file" accept=".docx,.dotx" className="hidden" onChange={async event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                setMapped(false);
                clearResult();
                if (!/^[^\\/]{1,255}\.(docx|dotx)$/i.test(file.name) || file.size < 100 || file.size > 25 * 1024 * 1024) {
                  setTemplate({ name: file.name, error: 'Choose a .docx or .dotx template up to 25 MiB.' });
                  return;
                }
                setPreviewing(true);
                setTemplate({ name: file.name });
                try {
                  if (!window.editorialTracker?.previewWordTemplate) throw new Error('Open the desktop app to check this template.');
                  const bytes = new Uint8Array(await file.arrayBuffer());
                  const preview = await window.editorialTracker.previewWordTemplate(bytes);
                  setTemplate({ name: file.name, bytes, preview });
                } catch (error) {
                  setTemplate({ name: file.name, error: error instanceof Error ? error.message.replace(/^Error invoking remote method 'preview-word-template': (?:Error: )?/, '') : 'Cannot read this template.' });
                } finally { setPreviewing(false); }
              }} />
              {previewing && <p role="status">Checking template…</p>}
              {template?.error && <p role="alert">{template.error} Choose another file or remove this template.</p>}
              {template?.preview && <div role="status" className="mt-2 space-y-1 text-sm">
                <p>Template styles available · {template.preview.styles}. Sections · {template.preview.sections}.
                  {' '}Body paragraphs replaced · {template.preview.paragraphs}. Content controls skipped · {template.preview.controls}.</p>
                <p>{profile ? 'Section layouts are used for chapter text, references and biographies when present.' : template.preview.finalSection
                  ? 'Standard layout uses only the final section. Check headers and footers in Word.'
                  : 'No final section layout found. Check page settings in Word.'}</p>
                <p>Check running text and repeated chapter titles in Word. This selection lasts until you close Compile Manuscript.</p>
              </div>}
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => templateInput.current?.click()} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">Choose Word template</button>
                {template && <>
                  <button type="button" onClick={() => { setTemplate(null); setMapped(false); clearResult(); }} className="text-sm text-indigo-700 underline">Remove template</button>
                </>}
              </div>
              {template?.preview?.profile && <div className="mt-3 space-y-2 text-sm">
                <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={mapped} onChange={e=>{setMapped(e.target.checked);clearResult();}}/>
                  {template.preview.profile==='chapter'?'Prepare one chapter':'Compile volume'} with Berghahn styles</label>
                {profile && <p>Use original chapter files. Tracker infers titles, authors and headings, places selected biographies after references and excludes internal metadata. Check the report before sharing.</p>}
                {invalidCount && <p role="alert">Switch to Working draft and include exactly one chapter. Use the manuscript template for a volume.</p>}
              </div>}
            </fieldset>
            {libraryBook && <TemplateLibrary book={libraryBook} mapped={mapped} selected={template} choose={(t,m)=>{setTemplate(t);setMapped(Boolean(m));clearResult();}} working={working} setLoading={setLoadingLibrary}/>}
            </details>

          {ordered.length > 1 && <details className="rounded-lg border border-gray-200 px-4 py-3">
            <summary className="cursor-pointer rounded text-sm font-semibold text-gray-900">Chapter order</summary>
            <p className="my-2 text-sm text-gray-600">Applies to this compile, including its table of contents.</p>
            <ol className="space-y-2">{ordered.map((c,i) => <li key={c.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">{i+1}. {c.id} · {c.title}</span>
              {([-1,1] as const).map(d => <button key={d} type="button" className="rounded border px-2 py-1 disabled:opacity-40"
                disabled={working || i+d<0 || i+d>=ordered.length} aria-label={`Move ${c.id} ${d<0?'up':'down'}`} onClick={()=>moveChapter(i,d)}>{d<0?'Up':'Down'}</button>)}
            </li>)}</ol>
            <button type="button" disabled={working || !orders[mode]} onClick={()=>{setOrders(previous=>({...previous,[mode]:undefined}));clearResult();}} className="mt-2 text-sm underline disabled:opacity-40">Restore chapter ID order</button>
          </details>}
          <details className="rounded-lg border border-gray-200 px-4 py-3">
            <summary className="cursor-pointer rounded text-sm font-semibold text-gray-900">Content options</summary>

            <fieldset disabled={working} className="mt-4">
              <legend className="mb-2 text-sm font-medium text-gray-900">Extra content</legend>
              <div className="space-y-2">
                {(publisher || format === 'docx') && <>
                  <p className="text-sm text-gray-600">Each chapter includes its recorded author name. A source ZIP lists authors separately and preserves the original files.</p>
                  <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={includeContents} onChange={event => { setIncludeContents(event.target.checked); clearResult(); }} /> Table of contents with chapter titles and authors</label>
                </>}
                {format === 'docx' && !profile && <label className="block text-sm">Word layout
                  <select className="ml-2 rounded border p-1" value={wordLayout} onChange={e=>{setWordLayout(e.target.value as typeof wordLayout); clearResult();}}>
                    <option value="standard">Abstracts with chapters, biographies at the end</option>
                    <option value="grouped">Biographies together, then abstracts, then chapters</option>
                    <option value="chapter">Each chapter with biography, affiliation and abstract</option>
                  </select></label>}
                {format === 'docx' && !profile && includeBios && wordLayout !== 'chapter' && <label className="block text-sm">Biographies heading
                  <input className="ml-2 rounded border p-1" value={biographyHeading} maxLength={100} onChange={e=>{setBiographyHeading(e.target.value);clearResult();}} /></label>}
                <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={includeAbstracts} onChange={event => { setIncludeAbstracts(event.target.checked); clearResult(); }} /> Chapter abstracts</label>
                <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={includeBios} onChange={e => { setIncludeBios(e.target.checked); clearResult(); }} /> Contributor biographies</label>
                {includeBios && <fieldset className="ml-6 space-y-1"><legend className="text-sm text-gray-600">{availableBios.length ? 'Include these recorded biographies' : 'No biographies recorded for the included chapters.'}</legend>
                  {availableBios.map(c => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!omittedBios.has(c.id)} onChange={e => {
                    const next = new Set(omittedBios); if (e.target.checked) next.delete(c.id); else next.add(c.id); setOmittedBios(next); clearResult();
                  }} />{c.id} · {c.contributorName || c.title}</label>)}</fieldset>}
                {!profile && <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={includeMetadata} onChange={event => { setIncludeMetadata(event.target.checked); clearResult(); }} /> {publisher ? 'Additional metadata (email, affiliation and source details)' : 'Chapter and source metadata'}</label>}
              </div>
            </fieldset>
          </details>

          <details className="rounded-lg border border-gray-200 px-4 py-3">
            <summary className="cursor-pointer rounded text-sm font-semibold text-gray-900">View work and readiness summary</summary>
            <div className="mt-2"><ProjectOverview overview={overview} verifiedFiles={verifiedFiles} compact={true} /></div>
          </details>
        </div>
        <div className="shrink-0 border-t border-gray-200 px-4 py-2.5 sm:px-6 sm:py-3">
          {publisher && !checking && !compilationBlocked && (
            <label className="mb-2 flex items-start gap-2 text-sm text-gray-800">
              <input type="checkbox" className="mt-0.5" checked={handoffConfirmed} disabled={working}
                onChange={event => setApprovedCheck(event.target.checked ? checkRequest : undefined)} />
              Revisions are complete and I approve these chapters for publisher handoff.
            </label>
          )}
          {profile && report && <details open className="max-h-[25vh] overflow-auto text-sm">
            <summary className="font-semibold">Layout report · {report.length} chapters · editorial review required</summary>
            {report.map(r=><section key={r.chapter} className="my-2 border-t py-2">
              <h3>{r.chapter} · {r.notes} endnotes · {r.foot} footnotes</h3>
              <p>{Object.entries(r.counts).map(([k,v])=>k+' '+v).join(' · ')}</p>
              <ul className="list-disc pl-5">{r.issues.map(i=><li key={i}>{i}</li>)}</ul>
            </section>)}
          </details>}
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
            {profile && <button type="button" disabled={reviewDisabled} onClick={()=>void compile(true)} className="rounded border px-3 py-2 text-sm">Check layout</button>}
            <button ref={saveButton} type="button" onClick={()=>void compile()} disabled={saveDisabled} aria-describedby={footerMessage ? 'compile-status' : undefined} className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${saveAppearance}`}>
              <Download aria-hidden="true" className="h-4 w-4" /> {busy ? 'Preparing export…' : saveLabel}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
