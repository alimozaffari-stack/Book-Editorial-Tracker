export type TeamRole = 'admin' | 'editor' | 'viewer';

export interface AppUser {
  id: string;
  email: string;
  role: TeamRole;
}

export interface Chapter {
  id: string;
  contributorId: string;
  contributorName: string;
  contributorEmail: string;
  title: string;
  folderUrl: string;
  leadEditor: string;
  initialAbstractSubmitted: string;
  updatedAbstractSubmitted: string;
  updatedAbstractDate?: string;
  abstractRevision?: string;
  initialChapterSubmission: string;
  initialChapterDate: string;
  chapterRevision?: string;
  submittedWordCount: string;
  followUpForInitialSubmission: string;
  followUpDate: string;
  feedbackSent: string;
  dateFeedbackSent: string;
  feedbackReceived?: string;
  dateFeedbackReceived?: string;
  feedbackLink: string;
  feedbackRevision?: string;
  revision01Submitted: string;
  dateRevision01Submitted: string;
  manuscriptSubmission?: string;
  manuscriptSubmissionDate?: string;
  publisherSubmission?: string;
  publisherSubmissionDate?: string;
  typesetSubmission?: string;
  typesetSubmissionDate?: string;
  biographicalStatement?: string;
  bioText?: string;
  abstractText?: string;
  institutionalAffiliation?: string;
  contactPerson?: string;
  followUpContacted: string;
  dateFollowUpContacted: string;
  decisionToProceed: string;
  reasonIfNo: string;
  imageListSubmitted: string;
  imagesMeetQc: string;
  indexingTermsSubmitted: string;
  editorialWorkStatus?: 'settled' | 'open' | 'not-started';
  editorialWorkScope?: 'contributor' | 'introduction';
  editorialActionNote?: string;
  requirementChecks?: Record<string, RequirementStatus>;
  editorialNextAction?: 'abstract' | 'initial-manuscript' | 'send-feedback' | 'revision' | 'editor-update' | 'content-review';
  imageListRequirement?: 'required' | 'not-applicable';
  indexingTermsRequirement?: 'required' | 'not-applicable';
  manuscriptReadiness?: 'ready' | 'not-ready';
  publisherManuscriptAcceptance?: 'accepted';
  manuscriptReadyFile?: string;
  manuscriptReadyFileSha256?: string;
  dataRevision?: number;
  updatedAt?: string;
  updatedBy?: string;
  submissions?: ChapterStageRecord[];
  historyResolutions?: HistoryResolution[];
  materials?: ChapterMaterial[];
  contributorDeclarations?: ContributorDeclaration[];
  proofCycles?: ChapterProofCycle[];
}

export type ProofReviewerRole = 'editor' | 'author';
export type ProofReviewStatus = 'approved' | 'corrections-requested' | 'not-applicable';
export interface ChapterProofReview { id: string; role: ProofReviewerRole; reviewer: string; status: ProofReviewStatus; reviewedOn?: string; note?: string; reference?: string; }
export interface ChapterProofCorrection { id: string; returnedOn?: string; note?: string; reference?: string; }
export interface ChapterProofApproval { approvedBy: string; approvedOn?: string; reference?: string; }
export interface ChapterProofCycle { id: string; round: number; proofReceivedOn?: string; proofReference?: string; proofSha256?: string; reviews: ChapterProofReview[]; corrections: ChapterProofCorrection[]; finalApproval?: ChapterProofApproval; }

export interface HistoryResolution {
  field: 'initialChapterSubmission' | 'feedbackSent' | 'revision01Submitted' | 'manuscriptSubmission' | 'publisherSubmission' | 'typesetSubmission';
  previous: 'No';
  value: 'Yes';
  source: string;
  confirmedBy: string;
  confirmedAt: string;
}

export interface ChapterMaterial {
  id: string;
  kind: 'photo' | 'figure' | 'table';
  label: string;
  reference: string;
  caption: string;
  credit: string;
  permissionStatus: 'not-reviewed' | 'not-required' | 'pending' | 'granted' | 'refused';
  permissionReference: string;
  permissionNotes: string;
}

export interface ContributorDeclaration {
  id: string;
  contributor: string;
  reference: string;
}

export type WordCountSource = 'docx-properties' | 'calculated' | 'manual';

export type ChapterStage =
  | 'abstract'
  | 'initial-manuscript'
  | 'feedback-sent'
  | 'revision'
  | 'final-manuscript'
  | 'publisher-submission'
  | 'typeset-submission';

export interface ChapterStageRecord {
  id: string;
  stage: ChapterStage;
  roundNumber?: number;
  feedbackEmailLink?: string;
  sourceFileName?: string;
  sourceRelativePath?: string;
  sourceSizeBytes?: number;
  sourceSha256?: string;
  filesystemCreatedAt?: string;
  filesystemModifiedAt?: string;
  documentCreatedAt?: string;
  documentModifiedAt?: string;
  calculatedWordCount?: number;
  wordCount?: number;
  wordCountSource?: WordCountSource;
  effectiveOn: string;
  recordedAt: string;
  recordedBy: string;
  state: 'active' | 'voided';
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
}

export type DiscrepancySeverity = 'blocking' | 'cleanup';
export type DiscrepancyCode = 'duplicate-active-rank' | 'legacy-abstract-status' | 'missing-abstract-evidence' | 'legacy-stage-ahead';

export interface ChapterDiscrepancy {
  code: DiscrepancyCode;
  severity: DiscrepancySeverity;
  message: string;
  field: string;
  recordIds?: string[];
}

export interface ProjectRecordLink {
  readonly id: string;
  readonly kind: 'proposal' | 'contract' | 'amendment' | 'correspondence' | 'sent';
  readonly dispatch?: {readonly chapterId: string; readonly sentOn: string; readonly confirmed: true; readonly archived: boolean};
  readonly label: string;
  readonly reference: string;
}

export type RequirementStatus = 'required' | 'complete' | 'not-applicable';
export interface PublisherRequirement { id: string; label: string }

export type PublisherCommand = { effectiveOn: string; note: string } & (
  | { kind: 'first-submission'; chapterIds?: string[]; historical?: true }
  | { kind: 'resubmission' }
  | { kind: 'feedback'; chapterIds: string[] }
  | { kind: 'correction' | 'sign-off'; chapterId: string }
);
export interface PublisherChapterSnapshot { chapterId: string; title: string; file: string; sha256: string }
export type PublisherEvent = PublisherCommand & {
  round: number; recordedAt: string; recordedBy: string; snapshot?: PublisherChapterSnapshot[];
};

export type ProductionDecisionKind = 'clear' | 'reconcile' | 'approve';
export interface ProductionDecisionDetails { effectiveOn?: string; note?: string }
export interface ProductionRecord extends ProductionDecisionDetails {
  clearedAt: string;
  clearedBy: string;
  chapterIds: string[];
  submissionRound?: number;
  submissionRecordedAt?: string;
  publisherEventCount?: number;
  changedChapterIds?: string[];
  supersededProofs?: {chapterId: string; cycleId: string}[];
  approvedAt?: string;
  approvedBy?: string;
}

export interface ChapterEmailDraft {
  id: string;
  chapterId: string;
  templateLabel: string;
  subject: string;
  body: string;
  updatedAt: string;
  updatedBy: string;
}

export type EmailDraftInput = Pick<ChapterEmailDraft, 'templateLabel' | 'subject' | 'body'>;

export interface ProjectState {
  correspondenceDrafts?: ChapterEmailDraft[];
  production?: ProductionRecord & {history?: ProductionRecord[]};
  publisherEvents?: PublisherEvent[];
  publisherRequirements?: PublisherRequirement[];
  name: string;
  generationId: string;
  startedAt: string;
  startedBy: string;
  updatedAt: string;
  recordLinks?: readonly ProjectRecordLink[];
}

export type WriteResult =
  | { kind: 'ok'; new: Chapter }
  | { kind: 'duplicate'; current: Chapter }
  | { kind: 'stage-conflict'; current: Chapter; conflictingRecords: ChapterStageRecord[] }
  | { kind: 'unchanged'; current: Chapter }
  | { kind: 'conflict'; current: Chapter };

export interface ReviewedResetInput {
  name: string;
  expectedRevision: number;
}


export interface ActiveStageConflict {
  rank: number;
  stageLabel: string;
  records: ChapterStageRecord[];
}

export interface StageConflict {
  recordId: string;
  chapterId: string;
  stage: ChapterStage;
  rank: number;
  details: string;
}

export type ImportDisposition = 'new' | 'already-present' | 'invalid' | 'ambiguous';

export interface ChapterImportPlanEntry {
  rowNumber: number;
  normalizedId: string;
  disposition: ImportDisposition;
  incoming?: Chapter;
  existing?: Chapter;
  baselineRevision?: number;
  messages: string[];
}

export interface ChapterImportPlan {
  entries: ChapterImportPlanEntry[];
}
