import { askEditor } from './useDecision';
import { chapterTasks } from '../domain/remainingTasks';
import { projectOverview } from '../domain/projectOverview';
import { publisherAcceptanceLabel } from '../domain/publisherAcceptance';
import { publisherReviewState, publisherSignOffCurrent } from '../domain/publisherWorkflow';
import { ProjectOverview } from './ProjectOverview';
import React, { useEffect, useRef, useState } from "react";
import { Chapter, type PublisherEvent } from "../types";
import {
  Edit,
  ExternalLink,
  CheckSquare,
  History,
  Trash2,
  AlertTriangle,
  BookOpen,
  ChevronDown,
  Columns3,
} from "lucide-react";
import { ChapterIntake } from "./ChapterIntake";
import type { ChapterDetailSection } from "./ChapterDetail";
import { deriveChapterProgress } from "../domain/chapterProgress";
import StageSourceActions, { hasStageSourceReference } from "./StageSourceActions";
import CompileManuscriptModal from "./CompileManuscriptModal";
import { ProductionHandoff, type ProductionHandoffAccess } from './ProductionHandoff';

const secondaryColumns = [
  ["bio", "Bio"],
  ["contact", "Lead editor"],
  ["words", "Word count"],
  ["submission", "Submission location"],
  ["feedback", "Feedback link"],
] as const;
type SecondaryColumn = (typeof secondaryColumns)[number][0];
const chapterColumnPreference = "book-editorial-tracker.hidden-chapter-columns";

function readHiddenColumns(): Set<SecondaryColumn> {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(chapterColumnPreference) ?? "[]");
    return new Set(secondaryColumns.flatMap(([key]) => Array.isArray(stored) && stored.includes(key) ? [key] : []));
  } catch {
    return new Set();
  }
}

interface ChapterListProps {
  chapters: Chapter[];
  publisherEvents?: readonly PublisherEvent[];
  productionHandoff?: ProductionHandoffAccess;
  onEdit: (chapter: Chapter, trigger?: HTMLElement | null, section?: ChapterDetailSection) => void;
  onBatchUpdate: (
    ids: string[],
    field: keyof Chapter,
    value: string,
  ) => Promise<void>;
  onCreate: (
    chapters: Chapter[],
    source: "manual-entry" | "csv-import" | "backup-import",
  ) => Promise<{ created: string[]; skipped: string[] }>;
  onDelete: (chapters: Chapter[]) => Promise<void>;
  onImportChapters: () => void;
  onIncoming?: () => void;
  onOpenMaterials?: () => void;
  onOpenCompiler?: (trigger?: HTMLElement | null) => void;
  projectName: string;
  projectContext?: CompileManuscriptProjectContext;
  canEdit: boolean;
  canDelete: boolean;
}

export function ChapterList({
  chapters,
  publisherEvents = [],
  productionHandoff,
  onEdit,
  onBatchUpdate,
  onCreate,
  onDelete,
  onImportChapters,
  onIncoming,
  onOpenMaterials,
  onOpenCompiler,
  projectName,
  projectContext,
  canEdit,
  canDelete,
}: ChapterListProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchField, setBatchField] = useState<keyof Chapter | "">("");
  const [batchValue, setBatchValue] = useState<string>("");
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchMessage, setBatchMessage] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState("");
  const [showCompiler, setShowCompiler] = useState(false);
  const compileButton = useRef<HTMLButtonElement>(null);
  const chapterPage = useRef<HTMLDivElement>(null);
  const selectAllBox = useRef<HTMLInputElement>(null);
  const tableViewport = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [tableOverflows, setTableOverflows] = useState(false);
  const [search, setSearch] = useState("");
  const [hiddenColumns, setHiddenColumns] = useState(readHiddenColumns);

  useEffect(() => {
    try {
      const serialized = JSON.stringify([...hiddenColumns]);
      if (window.sessionStorage.getItem(chapterColumnPreference) !== serialized) {
        window.sessionStorage.setItem(chapterColumnPreference, serialized);
      }
    } catch {
      // Column controls remain usable when local preferences are unavailable.
    }
  }, [hiddenColumns]);

  useEffect(() => {
    const page = chapterPage.current;
    if (!page) return;
    // Leave room for the chapter title, five secondary fields and row actions.
    const measure = () => setCompact(page.clientWidth < 920);
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    measure();
    return () => observer.disconnect();
  }, []);

  const query = search.trim().toLowerCase();
  const visibleChapters = query
    ? chapters.filter(chapter =>
        [chapter.id, chapter.title, chapter.contributorName].some(
          value => value?.toLowerCase().includes(query),
        ),
      )
    : chapters;
  const hasVisibleChapters = visibleChapters.length > 0;
  const selectedVisible = visibleChapters.filter(chapter => selectedIds.has(chapter.id)).length;
  useEffect(() => {
    if (selectAllBox.current) selectAllBox.current.indeterminate = selectedVisible > 0 && selectedVisible < visibleChapters.length;
  }, [selectedVisible, visibleChapters.length]);
  const visibleColumns = secondaryColumns.filter(([key]) => !hiddenColumns.has(key));

  useEffect(() => {
    const viewport = tableViewport.current;
    const table = viewport?.firstElementChild;
    if (!viewport || !table) return;
    const measure = () => setTableOverflows(viewport.scrollWidth > viewport.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(table);
    measure();
    return () => observer.disconnect();
  }, [hasVisibleChapters, compact]);

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedIds(new Set(visibleChapters.map((chapter) => chapter.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleSelect = (id: string, checked: boolean) => {
    const newSelected = new Set(selectedIds);
    if (checked) newSelected.add(id);
    else newSelected.delete(id);
    setSelectedIds(newSelected);
  };

  const existingLeadEditors = Array.from(
    new Set(
      chapters
        .map(chapter => chapter.leadEditor?.trim() ?? "")
        .filter(Boolean),
    ),
  ).sort((left, right) => left.localeCompare(right));

  const handleApplyBatch = async () => {
    const nextValue = batchField === "leadEditor" ? batchValue.trim() : batchValue;
    if (batchField && nextValue && selectedIds.size > 0) {
      setBatchBusy(true);
      setBatchMessage("");
      try {
        await onBatchUpdate(Array.from(selectedIds), batchField, nextValue);
        setSelectedIds(new Set());
        setBatchField("");
        setBatchValue("");
        setBatchMessage("Selected chapters updated.");
      } catch (error) {
        const detail = error instanceof Error ? error.message.trim() : "";
        setBatchMessage(
          detail || "Nothing was changed. Check that the project file is editable and try again.",
        );
      } finally {
        setBatchBusy(false);
      }
    }
  };

  const handleDeleteSelected = async () => {
    const selectedChapters = chapters.filter((chapter) =>
      selectedIds.has(chapter.id),
    );
    if (!selectedChapters.length) return;
    const message =
      selectedChapters.length === 1
        ? `Delete ${selectedChapters[0].id}: ${selectedChapters[0].title}? This removes its tracker record.`
        : `Delete ${selectedChapters.length} selected chapters? This removes their tracker records.`;
    if (!await askEditor(message + " You can undo this while the project is open.", "Delete selection")) return;
    await deleteChapters(selectedChapters);
  };

  const deleteChapters = async (selectedChapters: Chapter[]) => {
    setDeleteBusy(true);
    setDeleteMessage("");
    try {
      await onDelete(selectedChapters);
      setSelectedIds((current) => {
        const next = new Set(current);
        selectedChapters.forEach((chapter) => next.delete(chapter.id));
        return next;
      });
      setDeleteMessage("");
    } catch {
      setDeleteMessage(
        "Nothing was deleted. Reload the latest chapters and try again.",
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const overview = projectOverview(chapters);
  const publisherReview = publisherReviewState(publisherEvents);
  const signOffs = new Map(publisherEvents.flatMap(event => event.kind === 'sign-off' && event.round === publisherReview.round
    ? [[event.chapterId, event.snapshot?.[0]] as const] : []));

  const openCompiler = (trigger?: HTMLElement | null) => {
    if (onOpenCompiler) onOpenCompiler(trigger ?? compileButton.current);
    else setShowCompiler(true);
  };

  const chapterRows = visibleChapters.map(chapter => {
    const publisherCorrectionStatus = publisherReview.reopened.includes(chapter.id)
      && !(publisherReview.signed.includes(chapter.id) && publisherSignOffCurrent(chapter, signOffs.get(chapter.id)))
      ? publisherReview.corrected.includes(chapter.id) ? 'Publisher correction sign-off needed' : 'Publisher correction needed'
      : undefined;
    const progress = deriveChapterProgress(chapter);
    const issueCount = progress.discrepancies.length;
    const hasStageMismatch = progress.discrepancies.some(issue => issue.code === "legacy-stage-ahead");
    const selected = selectedIds.has(chapter.id);
    const selectedSurface = selected ? "bg-indigo-50" : "bg-white group-hover:bg-gray-50";
    const identity = (
      <div className="flex min-w-0 items-start gap-3">
        {canEdit && (
          <input type="checkbox" aria-label={`Select ${chapter.id}`} checked={selected}
            onChange={event => handleSelect(chapter.id, event.target.checked)}
            className="mt-1 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500" />
        )}
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <button type="button" onClick={event => onEdit(chapter, event.currentTarget)}
            className="flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            aria-label={`Open chapter ${chapter.id}: ${chapter.title}`}>
            <span className="block text-xs font-semibold tabular-nums text-gray-600">{chapter.id}</span>
            <span className="line-clamp-2 text-sm font-semibold text-accent underline decoration-accent-border underline-offset-4 hover:text-accent-hover">{chapter.title}</span>
            <span className="w-full truncate text-xs text-gray-600">{chapter.contributorName}</span>
          </button>
          <span className="mt-1 inline-block rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-medium text-indigo-800">{progress.currentStage.label}</span>
          {progress.currentStage.key !== "no-confirmed-history" && <span className="ml-1 text-xs text-gray-600">{progress.currentStage.record ? "Stage record" : "Imported milestone"}</span>}
          <p className="mt-1 text-xs font-medium text-indigo-800">
            {publisherCorrectionStatus
              ? <button type="button" onClick={event => onEdit(chapter, event.currentTarget, 'publisher-review')}
                  className="rounded text-left underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-focus">{publisherCorrectionStatus}</button>
              : publisherAcceptanceLabel(chapter)}
            {overview.eligible.includes(chapter) && <> · <span className="inline-block">{overview.references.includes(chapter) ? "Approved file reference recorded" : "Approved Word file needed"}</span></>}
          </p>
          {overview.open.includes(chapter) && <p className="mt-1 text-xs text-gray-700">
            {chapterTasks(chapter)[0]?.action ?? "Review editorial work"}
          </p>}
          {overview.introductions.includes(chapter) && <p className="mt-1 text-xs text-gray-700">Introduction work</p>}
          {issueCount > 0 && <details className="mt-2 text-xs">
            <summary className="cursor-pointer rounded bg-amber-50 px-2 py-1 font-medium text-amber-900">
              <AlertTriangle aria-hidden="true" className="mr-1 inline h-3 w-3 align-text-top" />
              {hasStageMismatch
                ? `Stage history mismatch${issueCount > 1 ? ` · ${issueCount - 1} more to review` : ""}`
                : `${issueCount} ${issueCount === 1 ? "item" : "items"} to review`}
            </summary>
            <ul className="mt-1.5 space-y-1 text-gray-700">
              {progress.discrepancies.map(issue => <li key={issue.code + (issue.recordIds ?? []).join(",")}>{issue.message}</li>)}
            </ul>
            {hasStageMismatch && <div className="mt-1.5 space-y-1">
              <p className="text-gray-700">This warning is separate from publisher acceptance.</p>
              <button type="button" onClick={event => onEdit(chapter, event.currentTarget, "history")}
                aria-label={`Open Stage history for ${chapter.id}`}
                className="rounded text-left font-medium text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-focus">
                Open Stage history
              </button>
            </div>}
          </details>}
        </div>
      </div>
    );
    const fields: Record<SecondaryColumn, React.ReactNode> = {
      bio: <StatusBadge status={chapter.biographicalStatement || "No"} />,
      contact: chapter.leadEditor || "—",
      words: progress.currentWordCount?.toLocaleString() ?? "—",
      submission: progress.currentStage.record && hasStageSourceReference(progress.currentStage.record) ? (
        <StageSourceActions record={progress.currentStage.record} compact />
      ) : isExternalUrl(chapter.folderUrl) ? (
        <a href={chapter.folderUrl} target="_blank" rel="noreferrer" title={chapter.folderUrl}
          className="inline-flex max-w-full min-w-0 items-center gap-1 text-sm text-accent underline">
          <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
          <span className="max-w-40 truncate">{chapter.folderUrl}</span>
        </a>
      ) : (
        <span className="text-xs text-gray-600" title={chapter.folderUrl || "No URL provided"}>{chapter.folderUrl ? "Folder reference only" : <><span aria-hidden="true">—</span><span className="sr-only">No submission location</span></>}</span>
      ),
      feedback: isExternalUrl(chapter.feedbackLink) ? (
        <a href={chapter.feedbackLink} target="_blank" rel="noreferrer" title={chapter.feedbackLink}
          className="inline-flex max-w-40 min-w-0 items-center gap-1 text-sm text-accent underline">
          <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
          <span className="truncate">{chapter.feedbackLink}</span>
        </a>
      ) : <span title="No feedback link recorded"><span aria-hidden="true">—</span><span className="sr-only">No feedback link recorded</span></span>,
    };
    const actions = (
      <div className="flex shrink-0 items-center justify-end gap-1">
        <button type="button" onClick={event => onEdit(chapter, event.currentTarget)}
          className="inline-flex items-center justify-center rounded-lg p-2 text-gray-600 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          title={canEdit ? "Edit chapter" : "Open chapter"} aria-label={canEdit ? `Edit ${chapter.id}` : `Open ${chapter.id}`}>
          {canEdit ? <Edit className="h-4 w-4" /> : <History className="h-4 w-4" />}<span className="ml-1 text-sm">{canEdit ? "Edit" : "Open"}</span>
        </button>
        {canDelete && (
          <button type="button" onClick={async () => {
            if (await askEditor(`Delete ${chapter.id}: ${chapter.title}? This removes its tracker record.`, "Delete chapter")) {
              await deleteChapters([chapter]);
            }
          }} disabled={deleteBusy}
            className="inline-flex items-center justify-center rounded-lg p-2 text-gray-600 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
            title="Delete chapter" aria-label={`Delete ${chapter.id}`}>
            <Trash2 className="h-4 w-4" /><span className="ml-1 text-sm">Delete</span>
          </button>
        )}
      </div>
    );
    if (compact) {
      return (
        <li key={chapter.id} className={`min-w-0 px-3 py-2.5 ${selected ? "bg-indigo-50" : ""}`}>
          <div className="flex min-w-0 items-start justify-between gap-2">{identity}{actions}</div>
          {visibleColumns.length > 0 && (
            <details className="mt-2">
              <summary className="w-fit cursor-pointer rounded text-sm font-medium text-accent">Chapter fields</summary>
              <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 border-t border-gray-200 pt-3 sm:grid-cols-2">
                {visibleColumns.map(([key, label]) => (
                  <div key={key} className="min-w-0 [overflow-wrap:anywhere]">
                    <dt className="text-xs font-semibold text-gray-700">{label}</dt>
                    <dd className="mt-1 min-w-0 text-sm text-gray-900">{fields[key]}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
        </li>
      );
    }
    return (
      <tr key={chapter.id} className={`group ${selected ? "bg-indigo-50" : "hover:bg-gray-50"}`}>
        <th scope="row" className={`sticky left-0 z-10 border-r border-gray-200 px-3 py-2 align-top font-normal ${selectedSurface}`}>{identity}</th>
        {visibleColumns.map(([key]) => <td key={key} className="px-3 py-2 text-sm text-gray-700">{fields[key]}</td>)}
        <td className={`sticky right-0 z-10 whitespace-nowrap border-l border-gray-200 px-3 py-2 text-right ${selectedSurface}`}>{actions}</td>
      </tr>
    );
  });

  return (
    <div ref={chapterPage} data-tools-open={toolsOpen} className="chapter-page mx-auto max-w-7xl p-4 lg:p-6">
      {!onOpenCompiler && showCompiler && <CompileManuscriptModal chapters={chapters} projectName={projectName} projectContext={projectContext}
        productionHandoff={productionHandoff} onClose={() => {
        setShowCompiler(false);
        compileButton.current?.focus();
      }} />}
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2 lg:mb-4 lg:gap-3 lg:pb-4">
        <h1 className="text-2xl font-semibold text-gray-900">Chapters</h1>
        <button type="button" className="chapter-tools-toggle rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium" aria-expanded={toolsOpen} aria-controls="chapter-actions chapter-search-tools" onClick={() => setToolsOpen(value => !value)}>{toolsOpen ? 'Hide chapter tools' : 'Search & tools'}</button>
        <div id="chapter-actions" className="flex flex-wrap items-center gap-2 lg:justify-end">
          {canEdit && onIncoming && chapters.length > 0 && <button type="button" onClick={onIncoming}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-accent">
            Assisted chapter intake
          </button>}
          <button ref={compileButton} type="button" onClick={event => openCompiler(event.currentTarget)} disabled={chapters.length === 0} aria-describedby={chapters.length === 0 ? "chapter-list-empty-help" : undefined} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50">
            <BookOpen className="h-4 w-4" /> Compile Manuscript
          </button>
          {onOpenMaterials && chapters.length > 0 && <button type="button" onClick={onOpenMaterials} className="rounded px-2 py-2 text-sm font-medium text-accent underline decoration-accent-border underline-offset-4 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">Figures &amp; Tables</button>}
          {canEdit && <ChapterIntake existingChapters={chapters} onCreate={onCreate} />}
        </div>
      </header>

      {productionHandoff?.handoff && <div className="mb-3"><ProductionHandoff {...productionHandoff} /></div>}

      {chapters.length > 0 && (
        <div id="chapter-search-tools" className="mb-2 flex flex-wrap items-end gap-x-3 gap-y-2 lg:mb-3">
          <label className="block min-w-0 basis-full text-sm font-medium text-gray-700 sm:min-w-56 sm:max-w-md sm:flex-[1_1_14rem]">
            Find chapters
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setSelectedIds(new Set());
              }}
              placeholder="Chapter ID, title or contributor"
              className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-600 focus-visible:outline-2 focus-visible:outline-focus"
            />
          </label>
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                document.querySelector<HTMLInputElement>('#chapter-search-tools input[type=search]')?.focus();
                setSelectedIds(new Set());
              }}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Clear search
            </button>
          )}
          <p role="status" className={query ? "py-2 text-sm text-gray-600 tabular-nums" : "sr-only"}>
            {query && `${visibleChapters.length} of ${chapters.length} chapters`}
          </p>
          <div className="ml-auto flex flex-wrap gap-2">
          {visibleChapters.length > 0 && (
            <details className="relative" name="chapter-table-options">
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 [&::-webkit-details-marker]:hidden">
                <Columns3 aria-hidden="true" className="h-4 w-4" /> {compact ? "Fields" : "Columns"}
              </summary>
              <fieldset aria-label={compact ? "Visible chapter fields" : "Visible chapter columns"} className="absolute right-0 z-20 mt-2 grid w-52 gap-1 rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
                {secondaryColumns.map(([key, label]) => (
                  <label key={key} className="flex min-h-8 cursor-pointer items-center gap-2 rounded px-2 text-sm text-gray-800 hover:bg-gray-50">
                    <input type="checkbox" checked={!hiddenColumns.has(key)} onChange={event => {
                      const checked = event.target.checked;
                      setHiddenColumns(current => {
                        const next = new Set(current);
                        if (checked) next.delete(key);
                        else next.add(key);
                        return next;
                      });
                    }} />
                    {label}
                  </label>
                ))}
              </fieldset>
            </details>
          )}
          </div>
          <details className="group basis-full" name="chapter-table-options">
            <summary className="flex min-h-10 w-fit cursor-pointer list-none items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 [&::-webkit-details-marker]:hidden">
              Work and file preparation
              <ChevronDown aria-hidden="true" className="h-4 w-4 text-gray-600 group-open:rotate-180" />
            </summary>
            <div className="mt-2">
              <ProjectOverview compact overview={overview} onOpenCompiler={openCompiler} />
            </div>
          </details>
        </div>
      )}

      {canEdit && selectedIds.size > 0 && (
        <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center text-indigo-800 font-medium">
            <CheckSquare className="w-5 h-5 mr-2" />
            {selectedIds.size} chapter{selectedIds.size > 1 ? "s" : ""} selected
            <button type="button" disabled={batchBusy || deleteBusy} className="ml-3 rounded text-sm text-accent underline underline-offset-4" onClick={() => {
              setSelectedIds(new Set());
              setBatchField("");
              setBatchValue("");
              setBatchMessage("");
              selectAllBox.current?.focus({ preventScroll: true });
            }}>Clear selection</button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Field to update"
              value={batchField}
              disabled={batchBusy || deleteBusy}
              onChange={event => {
                setBatchField(event.target.value as keyof Chapter);
                setBatchValue("");
              }}
              className="px-3 py-2 border border-indigo-200 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus-visible:outline-2 focus-visible:outline-focus bg-white"
            >
              <option value="">Select field to update...</option>
              <option value="initialAbstractSubmitted">
                Abstract Submitted
              </option>
              <option value="initialChapterSubmission">
                Chapter Submitted
              </option>
              <option value="feedbackSent">Feedback Sent</option>
              <option value="revision01Submitted">Revision Submitted</option>
              <option value="imageListSubmitted">Images Submitted</option>
              <option value="indexingTermsSubmitted">Indexing Terms</option>
              <option value="biographicalStatement">
                Biographical Statement
              </option>
              <option value="leadEditor">Lead editor</option>
            </select>
            {batchField === "leadEditor" ? (
              <>
                <input
                  type="text"
                  list="batch-lead-editor-options"
                  aria-label="New lead editor"
                  placeholder="Enter lead editor name"
                  value={batchValue}
                  disabled={batchBusy || deleteBusy}
                  onChange={(e) => setBatchValue(e.target.value)}
                  className="px-3 py-2 border border-indigo-200 rounded-lg text-sm bg-white placeholder:text-slate-600 focus-visible:outline-2 focus-visible:outline-focus"
                />
                <datalist id="batch-lead-editor-options">
                  {existingLeadEditors.map(editor => (
                    <option key={editor} value={editor} />
                  ))}
                </datalist>
              </>
            ) : (
              <select
                aria-label="New field value"
                value={batchValue}
                disabled={!batchField || batchBusy || deleteBusy}
                onChange={(e) => setBatchValue(e.target.value)}
                className="px-3 py-2 border border-indigo-200 rounded-lg text-sm bg-white focus-visible:outline-2 focus-visible:outline-focus"
              >
                <option value="">Select value...</option>
                <option value="Yes">Yes</option>
                <option value="No">No</option>
                <option value="N/A">N/A</option>
              </select>
            )}
            <button
              onClick={handleApplyBatch}
              disabled={batchBusy || deleteBusy || !batchField || !(batchField === "leadEditor" ? batchValue.trim() : batchValue)}
              className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {batchBusy ? "Updating…" : "Apply to Selected"}
            </button>
            {canDelete && (
              <button
                onClick={handleDeleteSelected}
                disabled={batchBusy || deleteBusy}
                className="inline-flex items-center gap-2 px-4 py-2 bg-rose-600 text-white text-sm font-medium rounded-lg hover:bg-rose-700 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Delete Selected
              </button>
            )}
          </div>
        </div>
      )}
      {batchMessage && (
        <p className="mb-4 text-sm text-gray-700" role="status">
          {batchMessage}
        </p>
      )}
      {deleteMessage && (
        <p className="mb-4 text-sm text-gray-700" role="status">
          {deleteMessage}
        </p>
      )}

      {visibleChapters.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-6">
          <h2 className="font-semibold text-gray-900">{chapters.length === 0 ? "No chapters yet" : "No matching chapters"}</h2>
          {chapters.length === 0 ? (
            <>
              <p id="chapter-list-empty-help" className="mt-1 text-sm text-gray-600">
                {canEdit ? "Add a chapter by hand or import a chapter list. To compile, attach a Word document to a chapter." : "Compilation requires at least one chapter with a source document."}
              </p>
              {canEdit && (
                <button type="button" onClick={onImportChapters} className="mt-4 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                  Import chapter list
                </button>
              )}
            </>
          ) : (
            <p className="mt-1 text-sm text-gray-600">Clear or change your search.</p>
          )}
        </div>
      ) : (
      <>
      {(canEdit || (!compact && tableOverflows)) && (
        <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {canEdit && (
            <label className="flex min-h-6 items-center gap-2 text-sm text-gray-800">
              <input type="checkbox" ref={selectAllBox} checked={visibleChapters.every(chapter => selectedIds.has(chapter.id))}
                onChange={handleSelectAll}
                className="rounded border-gray-300 text-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" />
              Select all visible chapters
            </label>
          )}
          {!compact && tableOverflows && <p id="chapter-table-scroll" className="ml-auto text-xs text-gray-600">Scroll sideways for more columns<span className="sr-only">. With the table focused, use the left and right arrow keys.</span></p>}
        </div>
      )}
      {compact ? (
        <ul aria-label="Chapter records" className="min-w-0 divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
          {chapterRows}
        </ul>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div ref={tableViewport} role="region" aria-label="Chapter table" aria-describedby={tableOverflows ? "chapter-table-scroll" : undefined} tabIndex={0} className="overflow-x-auto scroll-pl-56 scroll-pr-28 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
            <table className="w-full border-separate border-spacing-0 text-left">
              <thead>
                <tr className="bg-gray-50 text-xs font-semibold uppercase tracking-wider text-gray-500">
                  <th scope="col" className="sticky left-0 z-10 w-80 min-w-60 border-r border-gray-200 bg-gray-50 px-3 py-2">Chapter and recorded milestone</th>
                  {visibleColumns.map(([key, label]) => <th key={key} scope="col" className="px-3 py-2">{label}</th>)}
                  <th scope="col" className="sticky right-0 z-10 whitespace-nowrap border-l border-gray-200 bg-gray-50 px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="[&_tr>*]:border-t [&_tr>*]:border-t-gray-200">{chapterRows}</tbody>
            </table>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}

function isExternalUrl(value: string | undefined): value is string {
  return Boolean(value && /^https?:\/\/[^\s]+$/i.test(value));
}

function StatusBadge({ status }: { status: string }) {
  const normalized = typeof status === "string" ? status : "";
  const isYes = normalized.toLowerCase() === "yes";
  const isNo = normalized.toLowerCase() === "no";
  let colorClass = "bg-gray-100 text-gray-600";
  if (isYes) colorClass = "bg-emerald-100 text-emerald-700";
  if (isNo) colorClass = "bg-rose-100 text-rose-700";

  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colorClass}`}>
      {normalized || "N/A"}
    </span>
  );
}
