import { leaveReview, reviewPending } from './useDecision';
import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { Chapter, ChapterStageRecord } from "../types";
import { ChapterDate } from './EditorialDate';
import { QuickHelp } from './ProjectHelpView';
import { X, Save } from "lucide-react";
import { canDefaultTerms, canExcludeImages, editDecision, linkedRules, materialsStatus, nextActionOwner, restoreImageDecisions, type DecisionLinks, type DecisionTarget } from '../domain/publisherRequirements';
import type { PublisherRequirement, RequirementStatus } from '../types';
import { pickStageDocument, StageIntakeDialog, type StageDocument } from "./StageIntakeDialog";
import { StageHistory } from "./StageHistory";
import { isSafeProjectReference } from "../domain/projectReference";
import { isSafeFeedbackEmailLink, isSafePublisherFile } from "../domain/chapterValidation";
import { createFeedbackRecord, currentFeedbackRecord, feedbackDateForHistory } from "../utils/submissionUtils";
import { applyPublisherAcceptanceChanges, canAcceptPublisherManuscript, isPublisherEligible, publisherAcceptanceLabel } from "../domain/publisherAcceptance";
import { deriveChapterProgress } from "../domain/chapterProgress";
import { formatStageEffectiveDate, stageLabel } from "../domain/chapterStageHistory";
import { publisherReviewState } from "../domain/publisherWorkflow";
import { ChapterPublisherReview, type PublisherReviewAccess } from "./PublisherReview";
import { ChapterProofReview, type ProofReviewAccess } from './ProofReview';

import { ChapterMaterialsSection } from './ChapterMaterialsSection';
import { chapterMaterialsError, sameEditableChapterField } from '../domain/chapterMaterials';

export type ChapterDetailSection = 'editorial-work' | 'readiness' | 'feedback' | 'history' | 'abstract' | 'production' | 'publisher-review' | 'proofs' | 'materials';

type ChapterPanel = ChapterDetailSection | 'details';

function draftSummary(value:unknown):string {
  if (Array.isArray(value)) return value.map(draftSummary).join('\n') || 'All entries removed';
  if (!value || typeof value !== 'object') return String(value ?? '');
  return Object.entries(value).filter(([key,v])=>!/(^id|Id|Sha256)$/.test(key) && v != null && v !== '')
    .map(([key,v])=>key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase())+' · '+draftSummary(v))
    .join(' · ') || 'See recovery details';
}

// Keep imported text verbatim. A calendar choice is an explicit edit, never a migration.

const panelFields: Partial<Record<ChapterPanel, string[]>> = {
  details: ['title','contributorName','contributorEmail','institutionalAffiliation','folderUrl','leadEditor','contactPerson'],
  materials: ['materials','contributorDeclarations'],
  abstract: ['abstractText','bioText'],
  'editorial-work': ['editorialWorkScope','editorialWorkStatus','editorialNextAction','editorialActionNote'],
  readiness: ['requirementChecks','publisherManuscriptAcceptance','manuscriptReadyFile','manuscriptReadyFileSha256'],
  history: ['initialAbstractSubmitted','abstractRevision','updatedAbstractSubmitted','updatedAbstractDate','initialChapterSubmission','chapterRevision','initialChapterDate','submittedWordCount','biographicalStatement'],
  feedback: ['feedbackSent','dateFeedbackSent','feedbackRevision','feedbackLink','feedbackReceived','dateFeedbackReceived','revision01Submitted','dateRevision01Submitted','followUpForInitialSubmission','followUpDate','followUpContacted','dateFollowUpContacted'],
  production: ['manuscriptSubmission','manuscriptSubmissionDate','publisherSubmission','publisherSubmissionDate','typesetSubmission','typesetSubmissionDate','decisionToProceed','reasonIfNo','imageListSubmitted','imagesMeetQc','indexingTermsSubmitted','imageListRequirement','indexingTermsRequirement'],
};

const SECTION_HEADING_IDS: Record<ChapterPanel, string> = {
  details: 'basic-information-heading',
  materials: 'chapter-materials-title',
  history: 'stage-history-heading',
  'editorial-work': 'editorial-work-heading',
  readiness: 'manuscript-ready-heading',
  feedback: 'feedback-revisions-heading',
  abstract: 'abstract-heading',
  production: 'production-heading',
  'publisher-review': 'publisher-review-heading',
  proofs: 'chapter-proofs-heading',
};

const panelGroups: { label: string; panels: [ChapterPanel, string][] }[] = [
  { label: 'Chapter record', panels: [['details', 'Chapter details'], ['abstract', 'Abstract & bio'], ['materials', 'Figures & permissions']] },
  { label: 'Editorial process', panels: [['editorial-work', 'Editorial work'], ['feedback', 'Feedback & revisions'], ['history', 'Stage history']] },
  { label: 'Publisher handoff', panels: [['production', 'Finalisation'], ['readiness', 'Publisher readiness'], ['publisher-review', 'Publisher review'], ['proofs', 'Proofs']] },
];

/** Props for the ChapterDetail component. */
interface ChapterDetailProps {
  onUpload?: () => Promise<string | undefined>;
  onReveal?: (reference: string) => Promise<void>;
  requirements?: PublisherRequirement[];
  publisherReview?: PublisherReviewAccess;
  proofReview?: ProofReviewAccess;
  onOpenFirstSubmission?: () => void;
  onOpenPublisherFeedback?: () => void;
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
  onRecoverDraft?: () => void;
  recoveryBusy?: boolean;
  recoveryStatus?: string | null;
}

/**
 * ChapterDetail renders a form for editing a chapter and provides a button to
 * open the manual submission intake dialog.
 */
export function ChapterDetail({
  onUpload,
  onReveal,
  chapter,
  requirements = [],
  publisherReview,
  onOpenFirstSubmission,
  onOpenPublisherFeedback,
  proofReview,
  initialSection,
  closeLabel,
  onClose,
  onSave,
  onAppendStageRecord,
  onVoidStageRecord,
  userEmail,
  canEdit = true,
  onRecoverDraft,
  recoveryBusy,
  recoveryStatus,
}: ChapterDetailProps) {
  const [formData, setFormData] = useState<Chapter | null>(null);
  const linked = linkedRules(requirements);
  const [undo,setUndo] = useState<{before:Chapter; after:Chapter; fields:string[]} | null>(null);
  const [lastSavedChapter, setBaseline] = useState<Chapter | null>(null);
  const [decisionLinks,setDecisionLinks] = useState<DecisionLinks>({});
  // Replace the draft and its defaults together, before evidence checks run.
  function replaceDraft(saved:Chapter | null) {
    setDecisionLinks({});
    setFormData(saved);
    setBaseline(saved);
  }
  function selectDecision(target:DecisionTarget, choice:string) {
    if (!canEdit || busy || !formData) return;
    const edit = editDecision(formData,linked,decisionLinks,target,choice as RequirementStatus | '' | 'no-images');
    setDecisionLinks(edit.links);
    setFormData(edit.chapter);
  }
  const [conflict, setConflict] = useState<{ current: Chapter } | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [showSubmissionDialog, setShowSubmissionDialog] = useState<false | 'document' | 'feedback'>(false);
  const [stageDocument, setStageDocument] = useState<StageDocument | undefined>(undefined);
  const stagePickScope = useRef(0);
  useLayoutEffect(() => () => { stagePickScope.current += 1; }, [chapter?.id, canEdit]);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);
  useLayoutEffect(()=>{
    if (!formData) return;
    const restored = restoreImageDecisions(formData,linked,decisionLinks);
    if (!restored) return;
    setDecisionLinks(restored.links);
    setFormData(restored.chapter);
    setMessageIsError(false);
    setMessage('Image records changed. Review the restored image list and permissions choices before saving.');
  },[formData,decisionLinks,linked]);
  const [busy, setBusy] = useState(false);
  const editableFields = useRef<HTMLFieldSetElement>(null);
  const [activePanel, setActivePanel] = useState<ChapterPanel>(initialSection ?? 'details');
  const modalRef = useRef<HTMLDialogElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  function restoreConflictFocus() {
    const trigger = conflictTriggerRef.current;
    requestAnimationFrame(() => {
      const target = trigger?.isConnected && !trigger.matches(':disabled') && trigger.getClientRects().length
        ? trigger : headingRef.current;
      target?.focus({preventScroll:true});
    });
  }
  const discardTriggerRef = useRef<HTMLElement | null>(null);
  const conflictTriggerRef = useRef<HTMLElement | null>(null);
  function beginChapterWrite() {
    conflictTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setBusy(true);
  }
  const folderRef = useRef<HTMLInputElement>(null);
  const feedbackRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const intakeTriggerRef = useRef<HTMLButtonElement>(null);
  const feedbackIntakeTriggerRef = useRef<HTMLButtonElement>(null);
  const returnIntakeFocus = useRef<HTMLButtonElement | null>(null);

  // Initialise form data from the supplied chapter.
  useEffect(() => {
    setConfirmingDiscard(false);
    replaceDraft(chapter ? {...chapter} : null);
  }, [chapter]);

  const editableKeys = formData ? Array.from(new Set([
    ...Object.keys(formData),
    ...Object.keys(lastSavedChapter ?? {}),
  ])).filter(key => !['id', 'dataRevision', 'updatedAt', 'updatedBy', 'submissions'].includes(key)) : [];
  const changedKeys = editableKeys.filter(key => {
    if (key === 'materials' || key === 'contributorDeclarations') return !sameEditableChapterField(key, formData!, lastSavedChapter);
    const current = (formData as unknown as Record<string, unknown>)[key] ?? '';
    const saved = (lastSavedChapter as unknown as Record<string, unknown> | null)?.[key] ?? '';
    if (key === 'requirementChecks') return JSON.stringify(current || {}) !== JSON.stringify(saved || {});
    return current !== saved;
  });
  const hasEditableChanges = changedKeys.length > 0;
  const dirtyPanel = (panel:ChapterPanel) => panelFields[panel]?.some(field=>changedKeys.includes(field));

  useEffect(() => {
    if (!hasEditableChanges && !showSubmissionDialog) return;
    const protectDraft = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', protectDraft);
    return () => window.removeEventListener('beforeunload', protectDraft);
  }, [hasEditableChanges, showSubmissionDialog]);

  const closeDialog = () => {
    modalRef.current?.close();
    onClose();
  };

  const requestClose = async () => {
    if (busy || recoveryBusy) return;
    if (modalRef.current && reviewPending(modalRef.current) && !await leaveReview(modalRef.current)) return;
    if (hasEditableChanges) {
      discardTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setConfirmingDiscard(true);
      return;
    }
    closeDialog();
  };

  const closeStageIntake = () => {
    returnIntakeFocus.current = (showSubmissionDialog === 'feedback' ? feedbackIntakeTriggerRef : intakeTriggerRef).current;
    setShowSubmissionDialog(false);
    setStageDocument(undefined);
  };

  async function openWordAttachment() {
    if (!canEdit || busy || hasEditableChanges) return;
    const scope = ++stagePickScope.current;
    setBusy(true);
    setMessage(null);
    try {
      const document = await pickStageDocument();
      if (!document || scope !== stagePickScope.current) return;
      setStageDocument(document);
      setShowSubmissionDialog('document');
    } catch (error) {
      if (scope !== stagePickScope.current) return;
      setMessageIsError(true);
      setMessage('Nothing was saved. ' + (error instanceof Error ? error.message : 'Choose another Word document.'));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (confirmingDiscard || document.querySelector('dialog[data-decision]')) return;
      if (event.key === "Escape" && !busy && !showSubmissionDialog && !conflict) {
        event.preventDefault();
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
            'a[href], button:enabled, input:enabled:not([type="hidden"]):not([tabindex="-1"]), select:enabled, textarea:enabled, summary, [tabindex]:not([tabindex="-1"])',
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
  }, [busy, recoveryBusy, showSubmissionDialog, conflict, confirmingDiscard, canEdit, hasEditableChanges, onClose]);

  const hasFormData = Boolean(formData);
  useEffect(() => {
    const modal = modalRef.current;
    if (hasFormData && modal && !modal.open) {
      modal.showModal();
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [hasFormData]);

  useLayoutEffect(() => {
    const container = dialogRef.current;
    if (!container) return;
    container.inert = confirmingDiscard || Boolean(showSubmissionDialog) || Boolean(conflict);
    if (!container.inert && returnIntakeFocus.current) {
      const trigger = returnIntakeFocus.current;
      returnIntakeFocus.current = null;
      if (container.contains(trigger) && !trigger.disabled) trigger.focus();
    }
  }, [confirmingDiscard, showSubmissionDialog, conflict]);

  useEffect(() => {
    if (!chapter || !hasFormData) return;
    setActivePanel(initialSection ?? 'details');
    let innerFrame = 0;
    const outerFrame = requestAnimationFrame(() => {
      innerFrame = requestAnimationFrame(() => {
        // A fast editor may already have entered a field or opened Help.
        if (document.activeElement !== headingRef.current && document.activeElement !== modalRef.current) return;
        if (initialSection) {
          const targetId = SECTION_HEADING_IDS[initialSection];
          const heading = document.getElementById(targetId);
          if (heading) {
            heading.scrollIntoView({ block: 'start' });
            heading.focus({ preventScroll: true });
            return;
          }
        }
        headingRef.current?.focus({ preventScroll: true });
      });
    });
    return () => {
      cancelAnimationFrame(outerFrame);
      if (innerFrame) cancelAnimationFrame(innerFrame);
    };
  }, [chapter?.id, initialSection, hasFormData]);

  if (!formData) return null;
  const latestFeedback = currentFeedbackRecord(lastSavedChapter?.submissions);
  const savedFeedbackDate = lastSavedChapter?.feedbackSent?.trim().toLowerCase() === 'yes'
    ? feedbackDateForHistory(lastSavedChapter.dateFeedbackSent) : '';
  const fileChanged = (formData.manuscriptReadyFile ?? '') !== (lastSavedChapter?.manuscriptReadyFile ?? '') ||
    (formData.manuscriptReadyFileSha256 ?? '') !== (lastSavedChapter?.manuscriptReadyFileSha256 ?? '');
  const fileStatus = formData.manuscriptReadyFile
    ? fileChanged ? 'File selected. Save changes to record it.' : 'File reference recorded'
    : fileChanged ? 'File removed. Save changes to update the record.' : 'Approved Word file still needed';
  const manuscriptAccepted = isPublisherEligible(formData);
  const acceptanceChanged = formData.publisherManuscriptAcceptance !== lastSavedChapter?.publisherManuscriptAcceptance;
  const replacingAcceptedFile = fileChanged && !!lastSavedChapter && isPublisherEligible(lastSavedChapter) && !!lastSavedChapter.manuscriptReadyFile;

  const reopenForRevision = () => {
    setFormData(current => current && ({
      ...current,
      publisherManuscriptAcceptance: undefined,
      editorialWorkStatus: 'open',
      editorialNextAction: 'revision',
      editorialActionNote: undefined,
    }));
  };

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => {
    if (!canEdit || busy) return;
    updateField(e.target.name, e.target.value);
  };
  const updateField = (name:string,value:string) => {
    if (!canEdit || busy) return;
    setFormData((prev) => {
      if (!prev) return null;
      const optional = ['editorialWorkStatus', 'editorialWorkScope', 'editorialNextAction', 'editorialActionNote', 'imageListRequirement', 'indexingTermsRequirement', 'manuscriptReadiness', 'manuscriptReadyFile', 'manuscriptReadyFileSha256'];
      const next = { ...prev, [name]: optional.includes(name) && !value ? undefined : value };
      if (name === 'editorialWorkStatus' && value !== 'open' && value !== 'not-started') delete next.editorialNextAction;
      const introductionWork = next.editorialWorkScope === 'introduction' && next.editorialWorkStatus !== 'settled';
      if (next.editorialNextAction !== prev.editorialNextAction || (!next.editorialNextAction && !introductionWork)) delete next.editorialActionNote;
      return applyPublisherAcceptanceChanges(next, prev);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || busy || !formData || !hasEditableChanges) return;
    const dates = modalRef.current?.querySelectorAll<HTMLInputElement>('input[name][placeholder="DD/MM/YYYY"]');
    for (const input of Array.from(dates ?? [])) {
      if (!changedKeys.includes(input.name) || !input.value || feedbackDateForHistory(input.value)) continue;
      const panel = panelGroups.flatMap(group=>group.panels).find(([id])=>panelFields[id]?.includes(input.name))?.[0];
      if (!panel) continue;
      const details = input.closest('details');
      if (details) details.open = true;
      setMessageIsError(true);
      setMessage('Check '+input.getAttribute('aria-label')+'. Enter a valid date or clear the field.');
      openPanel(panel,input);
      return;
    }
    if (!formData.title.trim()) {
      setMessageIsError(true);
      setMessage("Nothing was changed. Enter a chapter title and try again.");
      openPanel('details', titleRef.current);
      return;
    }
    const materialError = chapterMaterialsError(formData);
    if (materialError) {
      setMessageIsError(true);
      setMessage(materialError);
      openPanel('materials');
      return;
    }
    if (!isSafePublisherFile(formData)) {
      setMessageIsError(true);
      setMessage('Choose the approved .docx from the project folder or enter its path and SHA-256 together.');
      openPanel('readiness');
      return;
    }
    const feedbackChanged = formData.feedbackSent !== lastSavedChapter?.feedbackSent
      || formData.dateFeedbackSent !== lastSavedChapter?.dateFeedbackSent
      || formData.feedbackLink !== lastSavedChapter?.feedbackLink;
    if (feedbackChanged && latestFeedback && (formData.feedbackSent?.trim().toLowerCase() !== 'yes' || !feedbackDateForHistory(formData.dateFeedbackSent))) {
      setMessageIsError(true);
      setMessage('Enter a valid sent date. To remove a recorded feedback event, use Stage history.');
      openPanel('feedback');
      return;
    }
    if (
      !isSafeProjectReference(formData.folderUrl || "") ||
      !isSafeProjectReference(formData.feedbackLink || "")
    ) {
      setMessageIsError(true);
      setMessage(
        "Nothing was changed. Folder and feedback references must be HTTPS or project-relative.",
      );
      if (!isSafeProjectReference(formData.folderUrl || "")) openPanel('details', folderRef.current);
      else openPanel('feedback', feedbackRef.current);
      return;
    }
    beginChapterWrite();
    setMessage(null);
    try {
      const result = await onSave(formData);
      replaceDraft(result.chapter);
      if (!result.unchanged) {
        // Never replay identity, stage events or a previous publisher sign-off.
        const fields = changedKeys.filter(key => Object.values(panelFields).some(group=>group?.includes(key))
          && key !== 'publisherManuscriptAcceptance'
          && !(['feedbackSent','dateFeedbackSent','feedbackLink'].includes(key) && currentFeedbackRecord(result.chapter.submissions)));
        setUndo(lastSavedChapter && fields.length ? {before:lastSavedChapter, after:result.chapter, fields} : null);
      }
      setMessageIsError(false);
      if (result.unchanged) {
        setMessage('No chapter fields changed.');
      } else if (lastSavedChapter && isPublisherEligible(lastSavedChapter) && !isPublisherEligible(result.chapter)) {
        setMessage(replacingAcceptedFile
          ? 'Changes saved. The approved Word file changed. Review the file and accept the chapter again.'
          : 'Changes saved. Settle the editorial work and accept the chapter again when it is ready.');
      } else {
        setMessage('Changes saved.');
      }
    } catch (error) {
      if ((error as any)?.kind === "conflict") {
        setConflict({ current: (error as any).current });
      } else {
        setMessageIsError(true);
        setMessage(error instanceof Error && error.message
          ? error.message : 'Save outcome unconfirmed. Check the original before retrying.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubmission = async (
    submission: ChapterStageRecord,
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!formData || !canEdit || busy || recoveryBusy || hasEditableChanges)
      return {
        ok: false,
        message: "Nothing was saved — reload the latest chapter and try again.",
      };
    beginChapterWrite();
    setMessage(null);
    try {
      const saved = await onAppendStageRecord(
        formData.id,
        submission,
        formData.dataRevision ?? 0,
      );
      replaceDraft(saved);
      setMessageIsError(false);
      setMessage(manuscriptAccepted && !isPublisherEligible(saved)
        ? 'Revision recorded. Accept the chapter again after review.'
        : 'Stage record added.');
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

  const canCorrectHistory = canEdit && !busy && !recoveryBusy && !hasEditableChanges;
  const handleVoidStage = async (
    recordId: string,
    reason: string,
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!formData || !canCorrectHistory)
      return {
        ok: false,
        message:
          "Nothing was changed. Reload the latest chapter and try again.",
      };
    beginChapterWrite();
    try {
      const saved = await onVoidStageRecord(
        formData.id,
        recordId,
        reason,
        formData.dataRevision ?? 0,
      );
      replaceDraft(saved);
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
    } finally {
      setBusy(false);
    }
  };

  const openPanel = (panel: ChapterPanel, field?: HTMLElement | null) => {
    const previousFocus = document.activeElement;
    setActivePanel(panel);
    requestAnimationFrame(() => {
      if (!field && document.activeElement !== previousFocus && document.activeElement !== document.body) return;
      const target = field ?? document.getElementById(SECTION_HEADING_IDS[panel]);
      if (!target) return;
      target.scrollIntoView({ block: 'nearest' });
      target.focus({ preventScroll: true });
    });
  };

  const review = publisherReview && publisherReviewState(publisherReview.events);
  const reopenedForPublisher = review?.reopened.includes(formData.id);
  const inSubmission = review?.sent.some(row => row.chapterId === formData.id);

  return (
    <dialog ref={modalRef} aria-labelledby="chapter-detail-title" onCancel={event => event.preventDefault()}
      className="m-auto w-[calc(100%-1rem)] max-w-4xl max-h-[calc(100dvh-1rem)] overflow-visible border-0 bg-transparent p-0 backdrop:bg-black/50">
      <div ref={dialogRef}
        className="flex max-h-[calc(100dvh-1rem)] min-h-0 w-full flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-gray-200 px-4 py-2 sm:px-6 sm:py-4">
            <h2 id="chapter-detail-title" ref={headingRef} tabIndex={-1} className="min-w-0 flex-1 break-words text-balance text-base font-semibold text-gray-900 sm:text-xl">
              {formData.id ? `${formData.id} · ${formData.title}` : "Chapter Detail"}
            </h2>
          <QuickHelp topic={!canEdit && hasEditableChanges ? 'editing stopped' : ({materials:'permissions',history:'revisions',feedback:'feedback and follow-ups',proofs:'proofs',readiness:'publisher readiness and sign-off',production:'finalisation checklist','publisher-review':'publisher review',details:'chapter details',abstract:'abstract bio','editorial-work':'editorial work status'})[activePanel]} />
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            aria-label="Close chapter"
            className="shrink-0 rounded-full p-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <label className="flex items-center gap-2 border-b border-gray-200 bg-gray-50 px-4 py-2 text-sm font-medium text-gray-800 xl:[@media(min-height:650px)]:hidden">
          Section
          <select value={activePanel} disabled={busy} onChange={event => openPanel(event.target.value as ChapterPanel)}
            className="min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1.5">
            {panelGroups.map(group => <optgroup key={group.label} label={group.label}>{group.panels.map(([panel, label]) => <option key={panel} value={panel}>{label}{dirtyPanel(panel) ? ' · Unsaved' : ''}</option>)}</optgroup>)}
          </select>
        </label>
        <nav aria-label="Chapter sections" className="hidden flex-wrap gap-x-3 gap-y-1 border-b border-gray-200 bg-gray-50 px-6 py-2 xl:[@media(min-height:650px)]:flex">
          {panelGroups.map(group => <div role="group" aria-label={group.label} key={group.label}><p className="sr-only">{group.label}</p><div className="flex flex-wrap gap-1">{group.panels.map(([panel, label]) => (
            <button
              key={panel}
              type="button"
              disabled={busy}
              onClick={() => openPanel(panel)}
              aria-current={activePanel === panel ? 'true' : undefined}
              data-dirty={dirtyPanel(panel) || undefined}
              title={dirtyPanel(panel) ? label+' · Unsaved changes' : undefined}
              aria-label={dirtyPanel(panel) ? label+' · Unsaved' : undefined}
              className={'rounded-md border px-2 py-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-focus ' + (activePanel === panel ? 'border-indigo-300 bg-accent-soft text-accent' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 hover:text-accent')}
            >
              {label}
            </button>
          ))}</div></div>)}
        </nav>
          {canEdit && (activePanel === 'history' || activePanel === 'feedback') && (
            <div className="mx-4 mt-2 flex shrink-0 flex-wrap items-center gap-3 rounded-lg bg-surface-subtle p-3 sm:mx-6">
              <button ref={intakeTriggerRef} type="button" disabled={busy || hasEditableChanges}
                onClick={() => void openWordAttachment()}
                className="rounded-lg bg-accent px-4 py-2 font-semibold text-white disabled:opacity-50">
                Attach Word document
              </button>
              <span className="text-sm">{hasEditableChanges ? 'Save chapter changes first.' : 'Record a manuscript stage for this chapter.'}</span>
            </div>
          )}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:p-6">
          <div hidden={activePanel !== 'history'}>
          <div id="stage-history-section">
            <StageHistory
              records={formData.submissions}
              conflictRecordIds={deriveChapterProgress(formData).discrepancies.flatMap(discrepancy => discrepancy.code === 'duplicate-active-rank' ? discrepancy.recordIds ?? [] : [])}
              canEdit={canCorrectHistory}
              onVoid={handleVoidStage}
            />
          </div>
          {canEdit && savedFeedbackDate && !latestFeedback && <div className="mb-4 flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || hasEditableChanges}
              onClick={async () => {
                const link = lastSavedChapter?.feedbackLink?.trim() ?? '';
                const result = await handleAddSubmission(createFeedbackRecord(savedFeedbackDate, 0, userEmail ?? '',
                  isSafeFeedbackEmailLink(link) ? link : ''));
                if (!result.ok) {
                  setMessageIsError(true);
                  setMessage(result.message ?? 'Feedback was not saved. Review Stage history and try again.');
                }
              }}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-accent disabled:opacity-50">
              Add saved feedback to Stage history
            </button>
            <span className="text-sm text-gray-600">Uses the saved date and email link.</span>
          </div>}
          {canEdit && <div className="mb-4 flex flex-wrap gap-2">
            <button ref={feedbackIntakeTriggerRef} type="button" disabled={busy || hasEditableChanges} onClick={() => setShowSubmissionDialog('feedback')}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
              Record feedback sent
            </button>
            {hasEditableChanges && <p className="basis-full text-sm text-gray-600">Save your chapter changes before adding or correcting a stage record.</p>}
          </div>}
          </div>
          {!canEdit && hasEditableChanges && (
            <div role="alert" className="recovery-notice mb-4 rounded-lg border p-3 text-[var(--bet-ink)]">
              <p>Editing stopped. Your unsaved draft is still here. {onRecoverDraft
                ? 'Save As conflict copy opens the pending edit in a separate local project. Cancelling keeps the draft and the pending copy here.'
                : 'No recovery copy is pending. Copy the text before discarding it.'}</p>
              <dl className="my-3 max-h-40 space-y-2 overflow-y-auto rounded-lg border bg-white p-3 text-sm">
                {changedKeys.map(key=>{
                  const value = formData[key as keyof Chapter];
                  const label = key === 'title' ? 'Chapter title' : key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());
                  return <div key={key}><dt className="font-semibold">{label}</dt>
                    <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{value == null || value === '' ? 'Cleared'
                      : typeof value === 'object' ? draftSummary(value) : String(value)}</dd>
                  </div>;
                })}
              </dl>
              <details className="mb-3 text-sm">
                <summary className="cursor-pointer text-accent underline">Full recovery data for copying</summary>
                <textarea readOnly aria-label="Unsaved chapter changes" className="my-2 w-full rounded-lg border border-[var(--bet-field-border)] bg-[var(--bet-surface)] p-2"
                  value={JSON.stringify(Object.fromEntries(changedKeys.map(key => [key, formData[key as keyof Chapter] ?? ''])), null, 2)} />
              </details>
              {onRecoverDraft && <button type="button" disabled={recoveryBusy} onClick={onRecoverDraft}
                className="rounded-lg bg-accent text-white font-semibold px-3 py-2">Save As conflict copy</button>}
              {onRecoverDraft && recoveryStatus && <p role="status">{recoveryStatus}</p>}
            </div>
          )}
          <form
            id="chapter-form"
            onSubmit={handleSubmit}
            onInvalidCapture={event => {
              if (event.target instanceof HTMLInputElement && event.target.type === 'email') {
                event.preventDefault();
                setMessageIsError(true);
                setMessage('Enter a valid contributor email or leave the field blank.');
                openPanel('details', event.target);
              }
            }}
            className={!canEdit ? "opacity-80" : ""}
          >
            {message && !(!canEdit && hasEditableChanges && onRecoverDraft && message === recoveryStatus) && (
              <p
                role={messageIsError ? "alert" : "status"}
                className={`mb-4 text-sm ${messageIsError ? "text-red-700" : "text-green-700"}`}
              >
                {message}
              </p>
            )}
            <fieldset ref={editableFields} className="min-w-0" disabled={!canEdit || busy}>
            <div hidden={activePanel !== 'materials'}>
              <ChapterMaterialsSection
                materials={formData.materials ?? []} declarations={formData.contributorDeclarations ?? []}
                editable={canEdit} disabled={busy} onUpload={onUpload} onReveal={onReveal} onFileBusy={setBusy}
                onMaterials={materials => setFormData(current => current && { ...current, materials })}
                onDeclarations={contributorDeclarations => setFormData(current => current && { ...current, contributorDeclarations })}
              />
            </div>
            <section hidden={activePanel !== 'editorial-work'} aria-labelledby="editorial-work-heading">
              <h3 id="editorial-work-heading" tabIndex={-1} className="scroll-mt-4 text-base font-semibold text-gray-900 mb-2 border-b border-gray-200 pb-2 focus-visible:outline-2 focus-visible:outline-focus">Editorial worklist</h3>
              <p className="mb-3 text-sm">Next action · {nextActionOwner(formData)}</p>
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
            <section hidden={activePanel !== 'readiness'} aria-labelledby="manuscript-ready-heading">
              <h3 id="manuscript-ready-heading" tabIndex={-1} className="scroll-mt-4 text-base font-semibold text-gray-900 mb-2 border-b border-gray-200 pb-2 focus-visible:outline-2 focus-visible:outline-focus">Publisher readiness</h3>
              <fieldset className="mb-4 space-y-2" disabled={!canEdit || busy}>
                <legend className="font-medium">Publisher requirements</legend>
                {linked.index && canDefaultTerms(formData) && <p className="text-sm">Choosing Not applicable for Index also excludes indexing terms. You can change this in Finalisation.</p>}
                <p className="text-sm text-gray-600">{materialsStatus(formData, requirements)}</p>
                {requirements.map(rule => <label key={rule.id} className="flex items-center justify-between gap-3 text-sm">{linked.label(rule)}
                  <select aria-label={linked.label(rule)} className="rounded border p-2" value={formData.requirementChecks?.[rule.id] ?? ''} onChange={event => selectDecision({rule:rule.id},event.target.value)}>
                    <option value="">To decide</option><option value="required">Outstanding</option>
                    <option value="complete">Complete</option><option value="not-applicable">Not applicable</option>
                  </select></label>)}
              </fieldset>
              <p className="mb-2 text-sm font-semibold text-gray-800">{publisherAcceptanceLabel(formData)}{acceptanceChanged ? ' · Save changes to record this decision' : ''}</p>
              {inSubmission && canEdit && onOpenPublisherFeedback && (manuscriptAccepted || !reopenedForPublisher) && (
                <div className="mb-3 space-y-1 rounded-lg bg-surface-subtle p-3 text-sm">
                  <p><strong>Did the publisher request a correction?</strong> Record {review?.feedback ? 'additional ' : ''}publisher feedback and select {formData.id} to track the correction and fresh sign-off.</p>
                  <button type="button" disabled={busy || hasEditableChanges} className="font-medium text-accent underline underline-offset-4 disabled:opacity-50"
                    onClick={async () => {
                      if (busy || hasEditableChanges || (modalRef.current && !await leaveReview(modalRef.current))) return;
                      modalRef.current?.close();
                      onOpenPublisherFeedback();
                    }}>Go to publisher feedback</button>
                  {hasEditableChanges && <p>Save or discard chapter changes before switching to the Dashboard.</p>}
                </div>
              )}
              {manuscriptAccepted ? (
                <div className="mb-3 space-y-2">
                  {inSubmission && <p className="text-sm font-medium">For an internal revision, reopen the chapter. This records no publisher feedback.</p>}
                  <p className="text-sm">If you reopen this chapter and save, Tracker removes manuscript acceptance, opens editorial work for revision and clears the current action note.</p>
                  <button type="button" onClick={reopenForRevision} className="mb-3 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800">Reopen for revision</button>
                </div>
              ) : reopenedForPublisher ? (
                <p className="mb-3 text-sm">Record the correction and sign-off in <button type="button" onClick={() => openPanel('publisher-review')} className="font-medium text-accent underline underline-offset-4">Publisher review</button>.</p>
              ) : (
                <div className="mb-3 space-y-1">
                  <button type="button" disabled={!canAcceptPublisherManuscript(formData) || replacingAcceptedFile} onClick={() => setFormData(current => current && ({ ...current, publisherManuscriptAcceptance: 'accepted' }))} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 disabled:opacity-60">Accept for publisher manuscript</button>
                  <p className="text-sm text-gray-600">{!canAcceptPublisherManuscript(formData)
                    ? 'Settle the editorial work before accepting this chapter.'
                    : replacingAcceptedFile ? 'Save the file change before accepting this chapter again.' : 'Accept when revisions are complete.'}</p>
                  {!canAcceptPublisherManuscript(formData) && <button type="button" className="text-accent underline" onClick={() => openPanel('editorial-work')}>Open Editorial work</button>}
                </div>
              )}
              <p className="mb-3 text-sm font-medium text-gray-800">{fileStatus}</p>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <button type="button" className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={async () => {
                  if (!window.editorialTracker) return;
                  try {
                    const selected = await window.editorialTracker.selectDocx();
                    if (selected && editableFields.current?.disabled === false) {
                      setFormData(current => current ? applyPublisherAcceptanceChanges({
                        ...current, manuscriptReadyFile:selected.fileName, manuscriptReadyFileSha256:selected.sha256,
                      }, current) : current);
                    }
                  } catch {
                    setMessageIsError(true);
                    setMessage('Could not inspect this file. Choose a readable .docx file and try again.');
                  }
                }}>Choose approved Word file</button>
                <span className="max-w-[55ch] text-xs text-gray-600">Choose a .docx file, then save your changes. Compile Manuscript verifies it before export.</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block text-sm font-medium text-gray-700">Approved Word document (.docx)<input name="manuscriptReadyFile" value={formData.manuscriptReadyFile ?? ''} onChange={handleChange} placeholder="Project-relative path or filename" className="mt-1 w-full px-3 py-2 border border-gray-300 bg-white rounded-lg placeholder:text-slate-600" /></label>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer rounded text-sm font-medium text-indigo-700">Advanced file details</summary>
                <label className="mt-2 block text-sm font-medium text-gray-700">Verification fingerprint (SHA-256 — exact file check)<input name="manuscriptReadyFileSha256" value={formData.manuscriptReadyFileSha256 ?? ''} onChange={handleChange} className="mt-1 w-full px-3 py-2 border border-gray-300 bg-white rounded-lg font-mono text-xs" /></label>
              </details>
            </section>
            <section hidden={activePanel !== 'details'} aria-labelledby="basic-information-heading">
              <h3 id="basic-information-heading" tabIndex={-1} className="scroll-mt-4 text-base font-semibold text-gray-900 mb-4 border-b border-gray-200 pb-2">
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
            <details hidden={activePanel !== 'history'} className="rounded-lg border border-gray-200 p-4">
              <summary className="cursor-pointer text-sm font-semibold text-gray-900">Imported milestones</summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
            <SelectField
              label="Updated Abstract"
              name="updatedAbstractSubmitted"
              value={formData.updatedAbstractSubmitted || ""}
              onChange={handleChange}
            />
            <ChapterDate label="Updated Abstract Date" name="updatedAbstractDate" value={formData.updatedAbstractDate || ''} onChange={updateField} />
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
            <ChapterDate label="Initial Chapter Date" name="initialChapterDate" value={formData.initialChapterDate || ''} onChange={updateField} />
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
              </div>
            </details>
            <section hidden={activePanel !== 'abstract'} aria-labelledby="abstract-heading">
              <h3 id="abstract-heading" tabIndex={-1} className="scroll-mt-4 text-base font-semibold text-gray-900 mb-4 border-b border-gray-200 pb-2 focus-visible:outline-2 focus-visible:outline-focus">
                Abstract &amp; bio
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
            <section hidden={activePanel !== 'feedback'} aria-labelledby="feedback-revisions-heading">
              <p className="mb-3 text-sm"><strong>Next action</strong> · {nextActionOwner(formData)}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b pb-2">
                <h3 id="feedback-revisions-heading" tabIndex={-1} className="scroll-mt-4 text-base font-semibold text-gray-900 focus-visible:outline-2 focus-visible:outline-focus">
                  Feedback & Revisions
                </h3>
                <button
                  type="button"
                  onClick={() => openPanel('history')}
                  className="text-xs font-medium text-indigo-700 underline underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {canEdit ? 'Attach a Word revision in Stage history' : 'View Stage history'}
                </button>
              </div>
              <p className="mb-4 text-sm">For corrections requested after the volume was sent, open <button type="button" onClick={() => openPanel('publisher-review')} className="font-medium text-accent underline underline-offset-4">Publisher review</button>.</p>
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-semibold text-gray-900">Outgoing feedback</legend>
                  <p className="mb-2 text-sm text-gray-600">Saving a sent date updates Stage history. To record another round, use Record feedback sent in Stage history.</p>
                <div className="grid grid-cols-2 items-start gap-x-3 gap-y-3 sm:gap-x-4">
                  <SelectField
                    label="Feedback Sent"
                    name="feedbackSent"
                    value={formData.feedbackSent || ""}
                    onChange={handleChange}
                  />
                  <ChapterDate label="Date Feedback Sent" name="dateFeedbackSent" value={formData.dateFeedbackSent || ''} onChange={updateField} />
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
                </div>
              </fieldset>
              <div className="mt-5 border-t border-gray-200 pt-4">
                <fieldset className="min-w-0">
                  <legend className="mb-2 text-sm font-semibold text-gray-900">Incoming feedback</legend>
                  <div className="grid grid-cols-2 items-start gap-x-3 sm:gap-x-4">
                    <SelectField
                      label="Feedback Received"
                      name="feedbackReceived"
                      value={formData.feedbackReceived || ""}
                      onChange={handleChange}
                    />
                    <ChapterDate label="Date Feedback Received" name="dateFeedbackReceived" value={formData.dateFeedbackReceived || ''} onChange={updateField} />
                  </div>
                </fieldset>
              </div>
              <div className="mt-5 border-t border-gray-200 pt-4">
                <fieldset className="min-w-0">
                  <legend className="mb-2 text-sm font-semibold text-gray-900">Revisions</legend>
                  <div className="grid grid-cols-2 items-start gap-x-3 sm:gap-x-4">
                    <SelectField
                      label="Revision 01 Submitted"
                      name="revision01Submitted"
                      value={formData.revision01Submitted || ""}
                      onChange={handleChange}
                    />
                    <ChapterDate label="Date Revision 01" name="dateRevision01Submitted" value={formData.dateRevision01Submitted || ''} onChange={updateField} />
                  </div>
                </fieldset>
              </div>
            </section>
            {/* Submission Versions */}
            <section hidden={activePanel !== 'production'} className="mb-6">
              <h3 className="text-base font-semibold text-gray-900 mb-4 border-b border-gray-200 pb-2">
                Submission Versions
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <SelectField
                  label="Manuscript Submission"
                  name="manuscriptSubmission"
                  value={formData.manuscriptSubmission || ""}
                  onChange={handleChange}
                />
                <ChapterDate label="Manuscript Submission Date" name="manuscriptSubmissionDate" value={formData.manuscriptSubmissionDate || ''} onChange={updateField} />
                <SelectField
                  label="Publisher Submission"
                  name="publisherSubmission"
                  value={formData.publisherSubmission || ""}
                  onChange={handleChange}
                />
                <ChapterDate label="Publisher Submission Date" name="publisherSubmissionDate" value={formData.publisherSubmissionDate || ''} onChange={updateField} />
                <SelectField
                  label="Typeset Submission"
                  name="typesetSubmission"
                  value={formData.typesetSubmission || ""}
                  onChange={handleChange}
                />
                <ChapterDate label="Typeset Submission Date" name="typesetSubmissionDate" value={formData.typesetSubmissionDate || ''} onChange={updateField} />
              </div>
            </section>
            {/* Follow-ups */}
            <section hidden={activePanel !== 'feedback'} className="mt-6">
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
                <ChapterDate label="Follow-up Date" name="followUpDate" value={formData.followUpDate || ''} onChange={updateField} />
                <SelectField
                  label="Follow-up Contacted"
                  name="followUpContacted"
                  value={formData.followUpContacted}
                  onChange={handleChange}
                />
                <ChapterDate label="Date Contacted" name="dateFollowUpContacted" value={formData.dateFollowUpContacted || ''} onChange={updateField} />
              </div>
            </section>
            {/* Finalisation */}
            <section hidden={activePanel !== 'production'} aria-labelledby="production-heading">
              <h3 id="production-heading" tabIndex={-1} className="scroll-mt-4 text-base font-semibold text-gray-900 mb-4 border-b border-gray-200 pb-2 focus-visible:outline-2 focus-visible:outline-focus">
                Finalisation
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
                    <select name={key} value={key==='imageListRequirement' && typeof decisionLinks.permissions==='object' && linked.image && canExcludeImages(formData,linked.image,decisionLinks) ? 'no-images' : formData[key] ?? ''} onChange={event=>selectDecision({field:key},event.target.value)} className="mt-1 w-full rounded-lg border p-2">
                      <option value="">To decide</option>
                      <option value="required">Required</option>
                      {key==='imageListRequirement' && linked.image && canExcludeImages(formData,linked.image,decisionLinks) &&
                        <option value="no-images">No images (also excludes permissions)</option>}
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
            </fieldset>
          </form>
          <section hidden={activePanel !== 'publisher-review'} aria-labelledby="publisher-review-heading">
            <h3 id="publisher-review-heading" tabIndex={-1} className="mb-3 scroll-mt-4 border-b border-gray-200 pb-2 text-base font-semibold text-gray-900 focus-visible:outline-2 focus-visible:outline-focus">Publisher review</h3>
            {canEdit && !publisherReview?.events.length && proofReview?.handoff?.action === 'submission' && onOpenFirstSubmission && (
              <div className="mb-3 text-sm">
                <button type="button" className="text-accent underline disabled:opacity-50" disabled={busy || hasEditableChanges}
                  onClick={async () => {
                    if (busy || hasEditableChanges || (modalRef.current && !await leaveReview(modalRef.current))) return;
                    modalRef.current?.close();
                    onOpenFirstSubmission();
                  }}>Record first submission…</button>
                <p>{hasEditableChanges ? 'Save chapter changes before opening the form.' : 'Review the volume roster on the Dashboard before recording submission.'}</p>
              </div>
            )}
            {canEdit && <p className="mb-4 rounded-lg bg-surface-subtle px-4 py-3 text-sm">Record publisher decisions here. Use Publisher readiness to check the Word file linked to this chapter.</p>}
            <ChapterPublisherReview events={publisherReview?.events ?? []} revision={publisherReview?.revision ?? 0}
              onRecord={canEdit && publisherReview?.onRecord ? async (command, revision) => {
                setBusy(true);
                try { await publisherReview.onRecord?.(command, revision); }
                finally { setBusy(false); }
              } : undefined} chapter={lastSavedChapter ?? formData} hasEditableChanges={hasEditableChanges || busy}
              onOpenReadiness={() => { if (!busy) openPanel('readiness'); }}
              onOpenEditorialWork={() => { if (!busy) openPanel('editorial-work'); }} />
          </section>
          <section hidden={activePanel !== 'proofs'} aria-labelledby="chapter-proofs-heading">
            <h3 id="chapter-proofs-heading" tabIndex={-1} className="mb-3 scroll-mt-4 border-b border-gray-200 pb-2 text-base font-semibold focus-visible:outline-2 focus-visible:outline-focus">Chapter proofs</h3>
            {proofReview && <ChapterProofReview {...proofReview} chapter={lastSavedChapter ?? formData} actorLabel={userEmail ?? ''}
              onOpenHandoff={proofReview.onOpenHandoff ? async action => {
                if (hasEditableChanges || busy || (modalRef.current && !await leaveReview(modalRef.current))) return;
                modalRef.current?.close();
                proofReview.onOpenHandoff?.(action);
              } : undefined}
              onRecordChapterProof={canEdit && proofReview.onRecordChapterProof ? async (chapterId, command, revision) => {
                setBusy(true);
                try { await proofReview.onRecordChapterProof?.(chapterId, command, revision); }
                finally { setBusy(false); }
              } : undefined} blocked={hasEditableChanges || busy} />}
          </section>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-100 bg-gray-50 px-4 py-2 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
          >
            {closeLabel || "Cancel"}
          </button>
          {undo && canEdit && !hasEditableChanges && !conflict && undo.after.id === formData.id &&
            undo.after.dataRevision === formData.dataRevision && <button type="button" disabled={busy}
              className="rounded-lg border px-3 py-2 text-sm font-semibold text-accent"
              onClick={()=>{
                const restored = {...formData};
                for (const key of undo.fields) {
                  if (Object.hasOwn(undo.before,key)) Object.assign(restored,{[key]:undo.before[key as keyof Chapter]});
                  else Reflect.deleteProperty(restored,key);
                }
                setDecisionLinks({});
                setFormData(applyPublisherAcceptanceChanges(restored,formData));
                setMessageIsError(false);
                setMessage('Review the previous values. Save Changes records a new revision. File links may change. Files on disk, stage records and earlier sign-offs are not restored.');
                setUndo(null);
                openPanel(panelGroups.flatMap(group=>group.panels).find(([id])=>panelFields[id]?.some(k=>undo.fields.includes(k)))?.[0] ?? 'details');
              }}>Undo last save</button>}
          {canEdit && hasEditableChanges && <span role="status" className="mr-auto self-center text-sm font-medium text-accent">Unsaved chapter changes · underlined sections</span>}
          {canEdit && (hasEditableChanges || busy || !['history', 'publisher-review', 'proofs'].includes(activePanel)) && (
            <button
              type="submit"
              form="chapter-form"
              title="Save chapter changes (Ctrl+S)"
              aria-keyshortcuts="Control+s"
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
          canEdit={canEdit}
          pending={Boolean(onRecoverDraft)}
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
            closeDialog();
          }}
        />
      )}
      {/* Submission intake dialog */}
      {showSubmissionDialog && (
        <StageIntakeDialog
          suspended={Boolean(conflict)}
          canEdit={canEdit}
          chapterId={chapter.id}
          chapterTitle={chapter.title}
          initialDocument={stageDocument}
          onAdd={handleAddSubmission}
          onClose={closeStageIntake}
          recordedBy={userEmail ?? ""}
          feedbackOnly={showSubmissionDialog === 'feedback'}
          initialFeedbackLink={latestFeedback?.feedbackEmailLink ?? lastSavedChapter?.feedbackLink}
          initialFeedbackDate={latestFeedback?.effectiveOn ?? feedbackDateForHistory(lastSavedChapter?.dateFeedbackSent ?? '')}
          initialFeedbackRound={latestFeedback?.roundNumber ?? 0}
        />
      )}
      {/* Conflict overlay */}
      {conflict && (
        <ConflictOverlay
          current={conflict.current}
          onReload={() => {
            replaceDraft(conflict.current);
            setConflict(null);
            setShowSubmissionDialog(false);
            setMessageIsError(false);
            setMessage(
              "Latest chapter loaded. Your unsaved changes were not saved.",
            );
            restoreConflictFocus();
          }}
          onCancel={() => {
            setConflict(null);
            restoreConflictFocus();
          }}
        />
      )}
    </dialog>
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
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
      if (event.key === "Tab") {
        event.preventDefault();
        if (document.activeElement === reloadRef.current) cancelRef.current?.focus();
        else reloadRef.current?.focus();
      }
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
          This chapter changed after you opened it. Return to review your draft or reload the saved chapter and discard your unsaved changes.
        </p>
        <div className="flex justify-end space-x-3">
          <button
            ref={reloadRef}
            onClick={onReload}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Discard draft and reload
          </button>
          <button
            ref={cancelRef}
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700"
          >
            Return to draft
          </button>
        </div>
      </div>
    </div>
  );
}

/** Confirmation dialog shown when closing ChapterDetail with unsaved field edits. */
function UnsavedChangesOverlay({
  canEdit,
  pending,
  onKeepEditing,
  onDiscard,
}: {
  canEdit: boolean;
  pending: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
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
          {pending ? 'Close the visible draft?' : 'Discard unsaved changes?'}
        </h2>
        <p id="unsaved-changes-desc" className="mt-2 text-sm text-gray-600">
          Escape returns to the draft and keeps your edits. {pending
            ? 'Closing the draft hides it but keeps the pending edit in memory. Save a conflict copy before closing the project.'
            : 'Discard changes removes the draft. No recovery copy will remain.'}
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            ref={keepRef}
            type="button"
            onClick={onKeepEditing}
            className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {canEdit ? 'Keep editing' : 'Return to draft'}
          </button>
          <button
            ref={discardRef}
            type="button"
            onClick={onDiscard}
            className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {pending ? 'Close draft and keep pending edit' : 'Discard changes'}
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
