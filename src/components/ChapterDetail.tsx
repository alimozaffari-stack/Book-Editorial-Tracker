import React, { useState, useEffect, useRef } from "react";
import { Chapter, ChapterStageRecord } from "../types";
import { X, Save, ArrowLeft } from "lucide-react";
import { StageIntakeDialog } from "./StageIntakeDialog";
import { StageHistory } from "./StageHistory";
import { isSafeProjectReference } from "../domain/projectReference";
import { isSafeHistorySource } from "../domain/chapterValidation";
import { isPublisherEligible } from "../domain/manuscriptCompiler";
import { deriveChapterProgress } from "../domain/chapterProgress";
import { formatStageEffectiveDate, stageLabel } from "../domain/chapterStageHistory";

export type ChapterDetailSection = 'editorial-work' | 'readiness' | 'feedback' | 'abstract' | 'production';

const SECTION_HEADING_IDS: Record<ChapterDetailSection, string> = {
  'editorial-work': 'editorial-work-heading',
  readiness: 'manuscript-ready-heading',
  feedback: 'feedback-revisions-heading',
  abstract: 'abstract-heading',
  production: 'production-heading',
};

/** Props for the ChapterDetail component. */
interface ChapterDetailProps {
  /** The chapter to edit, or null to create a new one. */
  chapter: Chapter | null;
  /** Optional section to scroll into view and focus when opened. */
  initialSection?: ChapterDetailSection;
  /** Optional label for returning to the originating view (e.g. "Back to Tasks"). */
  closeLabel?: string;
  /** Callback to close the detail view. */
  onClose: () => void;
  /** Callback to persist the chapter (should handle Firestore transaction). */
  onSave: (chapter: Chapter) => Promise<{ chapter: Chapter; unchanged: boolean }>;
  onAppendStageRecord: (
    chapterId: string,
    record: ChapterStageRecord,
    expectedRevision: number,
  ) => Promise<Chapter>;
  onVoidStageRecord: (
    chapterId: string,
    recordId: string,
    reason: string,
    expectedRevision: number,
  ) => Promise<Chapter>;
  /** Email of the current user, used for recording submission metadata. */
  userEmail?: string;
  canEdit?: boolean;
}

/**
 * ChapterDetail renders a form for editing a chapter and provides a button to
 * open the manual submission intake dialog.
 */
export function ChapterDetail({
  chapter,
  initialSection,
  closeLabel,
  onClose,
  onSave,
  onAppendStageRecord,
  onVoidStageRecord,
  userEmail,
  canEdit = true,
}: ChapterDetailProps) {
  const [formData, setFormData] = useState<Chapter | null>(null);
  const [lastSavedChapter, setLastSavedChapter] = useState<Chapter | null>(null);
  const [conflict, setConflict] = useState<{ current: Chapter } | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [showSubmissionDialog, setShowSubmissionDialog] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const discardTriggerRef = useRef<HTMLElement | null>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const feedbackRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  // Initialise form data from the supplied chapter.
  useEffect(() => {
    setConfirmingDiscard(false);
    if (chapter) {
      setFormData({ ...chapter });
      setLastSavedChapter({ ...chapter });
    } else {
      setFormData(null);
      setLastSavedChapter(null);
    }
  }, [chapter]);

  const editableKeys = formData ? Array.from(new Set([
    ...Object.keys(formData),
    ...Object.keys(lastSavedChapter ?? {}),
  ])).filter(key => !['id', 'dataRevision', 'updatedAt', 'updatedBy', 'submissions', 'materials', 'contributorDeclarations'].includes(key)) : [];
  const hasEditableChanges = Boolean(formData && editableKeys.some(key => {
    const current = (formData as unknown as Record<string, unknown>)[key] ?? '';
    const saved = (lastSavedChapter as unknown as Record<string, unknown> | null)?.[key] ?? '';
    return current !== saved;
  }));

  const requestClose = () => {
    if (busy) return;
    if (canEdit && hasEditableChanges) {
      discardTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setConfirmingDiscard(true);
      return;
    }
    onClose();
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (confirmingDiscard) return;
      if (event.key === "Escape" && !busy && !showSubmissionDialog && !conflict) {
        requestClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && !busy && !showSubmissionDialog && !conflict) {
        event.preventDefault();
        const form = document.getElementById("chapter-form") as HTMLFormElement | null;
        form?.requestSubmit();
        return;
      }
      if (event.key === "Tab" && !showSubmissionDialog && !conflict) {
        const container = dialogRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
          ),
        ).filter(el => el.getClientRects().length > 0 && el.getAttribute("aria-hidden") !== "true");
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !container.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, showSubmissionDialog, conflict, confirmingDiscard, canEdit, hasEditableChanges, onClose]);

  const hasFormData = Boolean(formData);
  useEffect(() => {
    if (!chapter || !hasFormData) return;
    let innerFrame = 0;
    const outerFrame = requestAnimationFrame(() => {
      innerFrame = requestAnimationFrame(() => {
        if (initialSection) {
          const targetId = SECTION_HEADING_IDS[initialSection];
          const heading = document.getElementById(targetId);
          if (heading) {
            heading.scrollIntoView({ block: 'start' });
            heading.focus({ preventScroll: true });
            return;
          }
        }
        titleRef.current?.focus();
      });
    });
    return () => {
      cancelAnimationFrame(outerFrame);
      if (innerFrame) cancelAnimationFrame(innerFrame);
    };
  }, [chapter?.id, initialSection, hasFormData]);

  if (!formData) return null;

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => {
    if (!canEdit) return;
    const { name, value } = e.target;
    setFormData((prev) => {
      if (!prev) return null;
      const optional = ['editorialWorkStatus', 'editorialWorkScope', 'editorialNextAction', 'editorialActionNote', 'imageListRequirement', 'indexingTermsRequirement', 'manuscriptReadiness', 'manuscriptReadyFile', 'manuscriptReadyFileSha256'];
      const next = { ...prev, [name]: optional.includes(name) && !value ? undefined : value };
      if (name === 'editorialWorkStatus' && value !== 'open' && value !== 'not-started') delete next.editorialNextAction;
      const introductionWork = next.editorialWorkScope === 'introduction' && next.editorialWorkStatus !== 'settled';
      if (next.editorialNextAction !== prev.editorialNextAction || (!next.editorialNextAction && !introductionWork)) delete next.editorialActionNote;
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData || !hasEditableChanges) return;
    if (!formData.title.trim()) {
      setMessageIsError(true);
      setMessage("Nothing was changed. Enter a chapter title and try again.");
      titleRef.current?.focus();
      return;
    }
    if ((formData.manuscriptReadyFile && (!(formData.manuscriptReadiness === 'ready' || isPublisherEligible(formData)) || !isSafeHistorySource(formData.manuscriptReadyFile) || !/\.docx$/i.test(formData.manuscriptReadyFile.trim()) || !/^[a-f0-9]{64}$/i.test(formData.manuscriptReadyFileSha256 ?? ''))) || (!formData.manuscriptReadyFile && formData.manuscriptReadyFileSha256)) {
      setMessageIsError(true); setMessage('To link an approved Word file, mark the chapter Ready (or settled), choose a .docx file inside the project folder, and keep its 64-character verification fingerprint. Clear both file fields if not ready.'); return;
    }
    if (
      !isSafeProjectReference(formData.folderUrl || "") ||
      !isSafeProjectReference(formData.feedbackLink || "")
    ) {
      setMessageIsError(true);
      setMessage(
        "Nothing was changed. Folder and feedback references must be HTTPS or project-relative.",
      );
      (!isSafeProjectReference(formData.folderUrl || "")
        ? folderRef
        : feedbackRef
      ).current?.focus();
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await onSave(formData);
      setFormData(result.chapter);
      setLastSavedChapter(result.chapter);
      setMessageIsError(false);
      setMessage(result.unchanged ? "No chapter fields changed." : "Changes saved.");
    } catch (error) {
      if ((error as any)?.kind === "conflict") {
        setConflict({ current: (error as any).current });
      } else {
        setMessageIsError(true);
        setMessage(
          "Nothing was changed. Check the chapter details and try again.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubmission = async (
    submission: ChapterStageRecord,
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!formData)
      return {
        ok: false,
        message: "Nothing was saved — reload the latest chapter and try again.",
      };
    setBusy(true);
    setMessage(null);
    try {
      const saved = await onAppendStageRecord(
        formData.id,
        submission,
        formData.dataRevision ?? 0,
      );
      setFormData(saved);
      setLastSavedChapter(saved);
      setMessageIsError(false);
      setMessage("Stage record added — no further save is needed.");
      return { ok: true };
    } catch (error) {
      if ((error as any)?.kind === "duplicate")
        return {
          ok: false,
          message: "This file is already attached to this chapter. Choose a different Word document.",
        };
      if ((error as any)?.kind === "stage-conflict") {
        const existing = (error as any).conflictingRecords?.[0] as ChapterStageRecord | undefined;
        return {
          ok: false,
          message: existing
            ? `Nothing was saved. This chapter already has an active ${stageLabel(existing)} record dated ${formatStageEffectiveDate(existing.effectiveOn)}. Resolve that record or choose another stage.`
            : "Nothing was saved. Resolve the active stage conflict or choose another stage.",
        };
      }
      if ((error as any)?.kind === "conflict") {
        setConflict({ current: (error as any).current });
        return {
          ok: false,
          message:
            "Nothing was saved — reload the latest chapter and try again",
        };
      } else {
        return {
          ok: false,
          message:
            "Nothing was saved — reload the latest chapter and try again",
        };
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVoidStage = async (
    recordId: string,
    reason: string,
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!formData)
      return {
        ok: false,
        message:
          "Nothing was changed. Reload the latest chapter and try again.",
      };
    try {
      const saved = await onVoidStageRecord(
        formData.id,
        recordId,
        reason,
        formData.dataRevision ?? 0,
      );
      setFormData(saved);
      setLastSavedChapter(saved);
      setMessageIsError(false);
      setMessage("Stage record marked as entered by mistake.");
      return { ok: true };
    } catch (error) {
      if ((error as any)?.kind === "conflict")
        setConflict({ current: (error as any).current });
      return {
        ok: false,
        message:
          "Nothing was changed. Reload the latest chapter and try again.",
      };
    }
  };

  const jumpToSection = (elementId: string) => {
    const target = document.getElementById(elementId);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    target.focus({ preventScroll: true });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="chapter-detail-title">
      <div ref={dialogRef} className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-200">
          <div className="flex items-center gap-3 min-w-0">
            {closeLabel && (
              <button
                type="button"
                onClick={requestClose}
                disabled={busy}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
              >
                <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                {closeLabel}
              </button>
            )}
            <h2 id="chapter-detail-title" className="text-xl font-semibold text-gray-900 truncate">
              {formData.id ? `${formData.id} · ${formData.title}` : "Chapter Detail"}
            </h2>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            aria-label={closeLabel || "Close chapter"}
            className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-full focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <nav aria-label="Chapter sections" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-gray-200 bg-gray-50 px-6 py-2 text-xs">
          {[
            ['stage-history-section', 'Stage history'],
            ['editorial-work-heading', 'Editorial worklist'],
            ['manuscript-ready-heading', 'Publisher readiness'],
            ['feedback-revisions-heading', 'Feedback & revisions'],
            ['production-heading', 'Finalization'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => jumpToSection(id)}
              className="rounded px-1 py-0.5 font-medium text-indigo-700 hover:text-indigo-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="flex-1 overflow-y-auto p-6">
          <div id="stage-history-section" tabIndex={-1} className="scroll-mt-4 focus-visible:outline-2 focus-visible:outline-focus">
            <StageHistory
              records={formData.submissions}
              conflictRecordIds={deriveChapterProgress(formData).discrepancies.flatMap(discrepancy => discrepancy.code === 'duplicate-active-rank' ? discrepancy.recordIds ?? [] : [])}
              canEdit={canEdit}
              onVoid={handleVoidStage}
            />
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowSubmissionDialog(true)}
              className="mb-4 px-4 py-2 bg-indigo-700 text-sm font-medium text-white rounded-lg hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Attach Word document
            </button>
          )}
          <form
            id="chapter-form"
            onSubmit={handleSubmit}
            className={!canEdit ? "pointer-events-none opacity-80" : ""}
          >
            {message && (
              <p
                role={messageIsError ? "alert" : "status"}
                className={`mb-4 text-sm ${messageIsError ? "text-red-700" : "text-green-700"}`}
              >
                {message}
              </p>
            )}
            <section className="mb-8" aria-labelledby="editorial-work-heading">
              <h3 id="editorial-work-heading" tabIndex={-1} className="scroll-mt-4 text-sm font-bold text-gray-900 uppercase tracking-wider mb-2 border-b pb-2 focus-visible:outline-2 focus-visible:outline-focus">Editorial worklist</h3>
              <p className="mb-3 text-sm text-gray-600">Record the current editorial action separately from formal production stages.</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block text-sm font-medium text-gray-700">Chapter group<select name="editorialWorkScope" value={formData.editorialWorkScope ?? ''} onChange={handleChange} className="mt-1 w-full px-3 py-2 border border-gray-300 bg-white rounded-lg"><option value="">Unclassified</option><option value="contributor">Contributor chapter</option><option value="introduction">Introduction</option></select></label>
                <label className="block text-sm font-medium text-gray-700">Editorial work status<select name="editorialWorkStatus" value={formData.editorialWorkStatus ?? ''} onChange={handleChange} className="mt-1 w-full px-3 py-2 border border-gray-300 bg-white rounded-lg"><option value="">Unclassified</option><option value="open">Open editorial action</option><option value="settled">Settled — no open editorial action</option><option value="not-started">Not started</option></select></label>
                {(formData.editorialWorkStatus === 'open' || formData.editorialWorkStatus === 'not-started') && (
                  <label className="block text-sm font-medium text-gray-700">Next editorial action
                    <select name="editorialNextAction" value={formData.editorialNextAction ?? ''} onChange={handleChange} className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2">
                      <option value="">Unclassified</option>
                      <option value="abstract">Request abstract</option>
                      <option value="initial-manuscript">Request initial manuscript</option>
                      <option value="send-feedback">Send feedback</option>
                      <option value="revision">Revision / editorial work</option>
                      <option value="editor-update">Editor update</option>
                      <option value="content-review">Review chapter content</option>
                    </select>
                  </label>
                )}
                {((formData.editorialWorkScope === 'introduction' && formData.editorialWorkStatus !== 'settled') ||
                  (formData.editorialNextAction && (formData.editorialWorkStatus === 'open' || formData.editorialWorkStatus === 'not-started'))) && (
                  <label className="block text-sm font-medium text-gray-700">Editorial action note
                    <textarea name="editorialActionNote" maxLength={2000} value={formData.editorialActionNote ?? ''} onChange={handleChange} className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2" />
                  </label>
                )}
              </div>
            </section>
            <section className="mb-8" aria-labelledby="manuscript-ready-heading">
              <h3 id="manuscript-ready-heading" tabIndex={-1} className="scroll-mt-4 text-sm font-bold text-gray-900 uppercase tracking-wider mb-2 border-b pb-2 focus-visible:outline-2 focus-visible:outline-focus">Ready for publisher submission</h3>
              <p className="mb-3 text-sm text-gray-600">This readiness decision is recorded separately from the editorial worklist and does not record submission to the publisher. Leave the file blank while its final version is pending.</p>
              {isPublisherEligible(formData) && <p className="mb-3 text-sm font-medium text-gray-800">{formData.manuscriptReadiness === 'ready' ? 'Ready for publisher submission' : 'Eligible via settled editorial status (readiness blank)'} · {formData.manuscriptReadyFile ? 'file reference recorded' : 'file pending'}</p>}
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <button type="button" className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={async()=>{if(!window.editorialTracker)return;try{const selected=await window.editorialTracker.selectDocx();if(selected)setFormData(current=>current?{...current,manuscriptReadyFile:selected.fileName,manuscriptReadyFileSha256:selected.sha256}:current);}catch{setMessageIsError(true);setMessage('Could not inspect the selected Word file.');}}}>Choose approved Word file and record fingerprint</button>
                <span className="text-xs text-gray-600">Inspects the file locally without copying, editing, or sending it.</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block text-sm font-medium text-gray-700">Readiness<select name="manuscriptReadiness" value={formData.manuscriptReadiness ?? ''} onChange={handleChange} className="mt-1 w-full px-3 py-2 border border-gray-300 bg-white rounded-lg"><option value="">Unknown</option><option value="ready">Ready</option><option value="not-ready">Not ready</option></select></label>
                <label className="block text-sm font-medium text-gray-700">Approved Word document (.docx)<input name="manuscriptReadyFile" value={formData.manuscriptReadyFile ?? ''} onChange={handleChange} placeholder="Project-relative path or filename" className="mt-1 w-full px-3 py-2 border border-gray-300 bg-white rounded-lg placeholder:text-slate-600" /></label>
                <label className="md:col-span-2 block text-sm font-medium text-gray-700">Verification fingerprint (SHA-256 — exact file check)<input name="manuscriptReadyFileSha256" value={formData.manuscriptReadyFileSha256 ?? ''} onChange={handleChange} className="mt-1 w-full px-3 py-2 border border-gray-300 bg-white rounded-lg font-mono text-xs" /></label>
              </div>
            </section>
            <section className="mb-8">
              <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-4 border-b pb-2">
                Basic Information
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="md:col-span-2 block text-sm font-medium text-gray-700">
                  Chapter title
                  <input
                    ref={titleRef}
                    type="text"
                    name="title"
                    value={formData.title}
                    onChange={handleChange}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  Contributors
                  <input
                    type="text"
                    name="contributorName"
                    value={formData.contributorName}
                    onChange={handleChange}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  Email
                  <input
                    type="email"
                    name="contributorEmail"
                    value={formData.contributorEmail}
                    onChange={handleChange}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="md:col-span-2 block text-sm font-medium text-gray-700">
                  Affiliation
                  <input
                    type="text"
                    name="institutionalAffiliation"
                    value={formData.institutionalAffiliation || ""}
                    onChange={handleChange}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="md:col-span-2 block text-sm font-medium text-gray-700">
                  Submission folder / reference
                  <input
                    ref={folderRef}
                    type="text"
                    name="folderUrl"
                    value={formData.folderUrl || ""}
                    onChange={handleChange}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  Lead editor
                  <input
                    type="text"
                    name="leadEditor"
                    value={formData.leadEditor || ""}
                    onChange={handleChange}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  Contact person
                  <input
                    type="text"
                    name="contactPerson"
                    value={formData.contactPerson || ""}
                    onChange={handleChange}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
              </div>
            </section>
            {/* Begin chapter fields */}
            <SelectField
              label="Initial Abstract"
              name="initialAbstractSubmitted"
              value={formData.initialAbstractSubmitted || ""}
              onChange={handleChange}
            />
            <label className="block text-sm font-medium text-gray-700">
              <span className="block mb-1">Abstract Revision</span>
              <input
                type="text"
                placeholder="e.g. Rev00"
                name="abstractRevision"
                value={formData.abstractRevision || ""}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </label>
            <div className="hidden md:block"></div>
            <SelectField
              label="Updated Abstract"
              name="updatedAbstractSubmitted"
              value={formData.updatedAbstractSubmitted || ""}
              onChange={handleChange}
            />
            <label className="block text-sm font-medium text-gray-700">
              <span className="block mb-1">Updated Abstract Date</span>
              <input
                type="text"
                placeholder="DD/MM/YYYY"
                name="updatedAbstractDate"
                value={formData.updatedAbstractDate || ""}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </label>
            <div className="hidden md:block"></div>
            <SelectField
              label="Initial Chapter"
              name="initialChapterSubmission"
              value={formData.initialChapterSubmission || ""}
              onChange={handleChange}
            />
            <label className="block text-sm font-medium text-gray-700">
              <span className="block mb-1">Chapter Revision</span>
              <input
                type="text"
                placeholder="e.g. Rev00"
                name="chapterRevision"
                value={formData.chapterRevision || ""}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              <span className="block mb-1">Initial Chapter Date</span>
              <input
                type="text"
                placeholder="DD/MM/YYYY"
                name="initialChapterDate"
                value={formData.initialChapterDate || ""}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              <span className="block mb-1">Word Count</span>
              <input
                type="text"
                name="submittedWordCount"
                value={formData.submittedWordCount || ""}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </label>
            <SelectField
              label="Biographical Statement"
              name="biographicalStatement"
              value={formData.biographicalStatement || ""}
              onChange={handleChange}
            />
            {/* Content Texts */}
            <section className="mt-8" aria-labelledby="abstract-heading">
              <h3 id="abstract-heading" tabIndex={-1} className="scroll-mt-4 text-sm font-bold text-gray-900 uppercase tracking-wider mb-4 border-b pb-2 focus-visible:outline-2 focus-visible:outline-focus">
                Content Texts
              </h3>
              <div className="grid grid-cols-1 gap-4">
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Abstract Text</span>
                  <textarea
                    name="abstractText"
                    rows={4}
                    value={formData.abstractText || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  ></textarea>
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Biographical Statement Text</span>
                  <textarea
                    name="bioText"
                    rows={4}
                    value={formData.bioText || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  ></textarea>
                </label>
              </div>
            </section>
            {/* Feedback & Revisions */}
            <section className="mt-8" aria-labelledby="feedback-revisions-heading">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b pb-2">
                <h3 id="feedback-revisions-heading" tabIndex={-1} className="scroll-mt-4 text-sm font-bold text-gray-900 uppercase tracking-wider focus-visible:outline-2 focus-visible:outline-focus">
                  Feedback & Revisions
                </h3>
                <button
                  type="button"
                  onClick={() => jumpToSection('stage-history-section')}
                  className="text-xs font-medium text-indigo-700 underline underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-focus"
                >
                  Jump to Stage History
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <SelectField
                  label="Feedback Received"
                  name="feedbackReceived"
                  value={formData.feedbackReceived || ""}
                  onChange={handleChange}
                />
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Date Feedback Received</span>
                  <input
                    type="text"
                    placeholder="DD/MM/YYYY"
                    name="dateFeedbackReceived"
                    value={formData.dateFeedbackReceived || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
                <div className="hidden md:block"></div>
                <SelectField
                  label="Feedback Sent"
                  name="feedbackSent"
                  value={formData.feedbackSent || ""}
                  onChange={handleChange}
                />
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Feedback Revision</span>
                  <input
                    type="text"
                    placeholder="e.g. Rev00"
                    name="feedbackRevision"
                    value={formData.feedbackRevision || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Date Feedback Sent</span>
                  <input
                    type="text"
                    placeholder="DD/MM/YYYY"
                    name="dateFeedbackSent"
                    value={formData.dateFeedbackSent || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
                <label className="md:col-span-3 block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Feedback Link</span>
                  <input
                    ref={feedbackRef}
                    type="text"
                    name="feedbackLink"
                    value={formData.feedbackLink || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
                <SelectField
                  label="Revision 01 Submitted"
                  name="revision01Submitted"
                  value={formData.revision01Submitted || ""}
                  onChange={handleChange}
                />
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Date Revision 01</span>
                  <input
                    type="text"
                    placeholder="DD/MM/YYYY"
                    name="dateRevision01Submitted"
                    value={formData.dateRevision01Submitted || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
              </div>
            </section>
            {/* Submission Versions */}
            <section className="mt-8">
              <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-4 border-b pb-2">
                Submission Versions
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <SelectField
                  label="Manuscript Submission"
                  name="manuscriptSubmission"
                  value={formData.manuscriptSubmission || ""}
                  onChange={handleChange}
                />
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Manuscript Submission Date</span>
                  <input
                    type="text"
                    placeholder="DD/MM/YYYY"
                    name="manuscriptSubmissionDate"
                    value={formData.manuscriptSubmissionDate || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
                <SelectField
                  label="Publisher Submission"
                  name="publisherSubmission"
                  value={formData.publisherSubmission || ""}
                  onChange={handleChange}
                />
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Publisher Submission Date</span>
                  <input
                    type="text"
                    placeholder="DD/MM/YYYY"
                    name="publisherSubmissionDate"
                    value={formData.publisherSubmissionDate || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
                <SelectField
                  label="Typeset Submission"
                  name="typesetSubmission"
                  value={formData.typesetSubmission || ""}
                  onChange={handleChange}
                />
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Typeset Submission Date</span>
                  <input
                    type="text"
                    placeholder="DD/MM/YYYY"
                    name="typesetSubmissionDate"
                    value={formData.typesetSubmissionDate || ""}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
              </div>
            </section>
            {/* Follow-ups */}
            <section className="mt-8">
              <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-4 border-b pb-2">
                Follow-ups
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <SelectField
                  label="Follow-up Initial Sub"
                  name="followUpForInitialSubmission"
                  value={formData.followUpForInitialSubmission}
                  onChange={handleChange}
                />
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Follow-up Date</span>
                  <input
                    type="text"
                    placeholder="DD/MM/YYYY"
                    name="followUpDate"
                    value={formData.followUpDate}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  />
                </label>
                <SelectField
                  label="Follow-up Contacted"
                  name="followUpContacted"
                  value={formData.followUpContacted}
                  onChange={handleChange}
                />
                <label className="block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Date Contacted</span>
                  <input
                    type="text"
                    placeholder="DD/MM/YYYY"
                    name="dateFollowUpContacted"
                    value={formData.dateFollowUpContacted}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg placeholder:text-slate-600 focus:ring-2 focus:ring-focus focus:border-focus"
                  />
                </label>
              </div>
            </section>
            {/* Finalization */}
            <section className="mt-8" aria-labelledby="production-heading">
              <h3 id="production-heading" tabIndex={-1} className="scroll-mt-4 text-sm font-bold text-gray-900 uppercase tracking-wider mb-4 border-b pb-2 focus-visible:outline-2 focus-visible:outline-focus">
                Finalization
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <SelectField
                  label="Decision To Proceed"
                  name="decisionToProceed"
                  value={formData.decisionToProceed}
                  onChange={handleChange}
                />
                <label className="md:col-span-2 block text-sm font-medium text-gray-700">
                  <span className="block mb-1">Reason If No</span>
                  <input
                    type="text"
                    name="reasonIfNo"
                    value={formData.reasonIfNo}
                    onChange={handleChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-focus focus:border-focus"
                  />
                </label>
                {(['imageListRequirement', 'indexingTermsRequirement'] as const).map(key => (
                  <label key={key} className="block text-sm font-medium text-gray-700">
                    {key === 'imageListRequirement' ? 'Image list requirement' : 'Indexing terms requirement'}
                    <select name={key} value={formData[key] ?? ''} onChange={handleChange} className="mt-1 w-full rounded-lg border p-2">
                      <option value="">Unreviewed</option>
                      <option value="required">Required</option>
                      <option value="not-applicable">Not applicable</option>
                    </select>
                  </label>
                ))}
                <SelectField
                  label="Image List Submitted"
                  name="imageListSubmitted"
                  value={formData.imageListSubmitted}
                  onChange={handleChange}
                />
                <SelectField
                  label="Images Meet QC"
                  name="imagesMeetQc"
                  value={formData.imagesMeetQc}
                  onChange={handleChange}
                />
                <SelectField
                  label="Indexing Terms"
                  name="indexingTermsSubmitted"
                  value={formData.indexingTermsSubmitted}
                  onChange={handleChange}
                />
              </div>
            </section>
          </form>
        </div>
        <div className="p-6 border-t border-gray-100 bg-gray-50 flex justify-end space-x-3">
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
          >
            {closeLabel || "Cancel"}
          </button>
          {canEdit && (
            <button
              type="submit"
              form="chapter-form"
              disabled={busy || !hasEditableChanges}
              className="inline-flex items-center px-4 py-2 text-sm font-medium text-white bg-indigo-600 border border-transparent rounded-lg hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
            >
              <Save className="w-4 h-4 mr-2" />
              {busy ? "Saving…" : "Save Changes"}
            </button>
          )}
        </div>
      </div>
      {/* Unsaved changes confirmation */}
      {confirmingDiscard && (
        <UnsavedChangesOverlay
          onKeepEditing={() => {
            setConfirmingDiscard(false);
            const trigger = discardTriggerRef.current;
            discardTriggerRef.current = null;
            requestAnimationFrame(() => {
              if (trigger && trigger.isConnected) trigger.focus();
            });
          }}
          onDiscard={() => {
            setConfirmingDiscard(false);
            discardTriggerRef.current = null;
            onClose();
          }}
        />
      )}
      {/* Submission intake dialog */}
      {showSubmissionDialog && (
        <StageIntakeDialog
          chapterId={chapter.id}
          onAdd={handleAddSubmission}
          onClose={() => setShowSubmissionDialog(false)}
          recordedBy={userEmail ?? ""}
        />
      )}
      {/* Conflict overlay */}
      {conflict && (
        <ConflictOverlay
          current={conflict.current}
          onReload={() => {
            setFormData(conflict.current);
            setConflict(null);
            setShowSubmissionDialog(false);
            setMessageIsError(false);
            setMessage(
              "Latest chapter loaded. Your unsaved changes were not saved.",
            );
          }}
          onCancel={onClose}
        />
      )}
    </div>
  );
}

/** Conflict overlay component (shown when a concurrent edit is detected) */
function ConflictOverlay({
  current,
  onReload,
  onCancel,
}: {
  current: Chapter;
  onReload: () => void;
  onCancel: () => void;
}) {
  const reloadRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    reloadRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-title"
        className="bg-white rounded-2xl shadow-xl p-6 max-w-md"
      >
        <h2
          id="conflict-title"
          className="text-lg font-semibold text-gray-900 mb-4"
        >
          Conflict Detected
        </h2>
        <p className="text-sm text-gray-600 mb-4">
          This chapter changed after you opened it. Review the latest version
          before saving again.
        </p>
        <div className="flex justify-end space-x-3">
          <button
            ref={reloadRef}
            onClick={onReload}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Reload latest
          </button>
          <button
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/** Confirmation dialog shown when closing ChapterDetail with unsaved field edits. */
function UnsavedChangesOverlay({
  onKeepEditing,
  onDiscard,
}: {
  onKeepEditing: () => void;
  onDiscard: () => void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    keepRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onKeepEditing();
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        if (document.activeElement === keepRef.current) discardRef.current?.focus();
        else keepRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [onKeepEditing]);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-changes-title"
        aria-describedby="unsaved-changes-desc"
        className="mx-4 w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-xl"
      >
        <h2 id="unsaved-changes-title" className="text-lg font-semibold text-gray-900">
          Discard unsaved changes?
        </h2>
        <p id="unsaved-changes-desc" className="mt-2 text-sm text-gray-600">
          You have unsaved edits in this chapter. Keep editing to save them, or discard your edits to return.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            ref={keepRef}
            type="button"
            onClick={onKeepEditing}
            className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Keep editing
          </button>
          <button
            ref={discardRef}
            type="button"
            onClick={onDiscard}
            className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Discard changes
          </button>
        </div>
      </div>
    </div>
  );
}

/** Simple select field component used throughout the form. */
function SelectField({
  label,
  name,
  value,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
}) {
  return (
    <label className="block text-sm font-medium text-gray-700">
      <span className="block mb-1">{label}</span>
      <select
        name={name}
        value={value}
        onChange={onChange}
        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-white"
      >
        <option value="">Select...</option>
        <option value="Yes">Yes</option>
        <option value="No">No</option>
        <option value="N/A">N/A</option>
      </select>
    </label>
  );
}
