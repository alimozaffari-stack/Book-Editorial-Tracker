import type { Chapter, ChapterProofApproval, ChapterProofCorrection, ChapterProofReview, ProofReviewStatus, ProofReviewerRole, ChapterProofCycle, ProductionRecord } from '../types';
import {
  currentProofApproval,
  proofApprovalBlocker,
  proofCycleOrderIsValid,
  validProofDate as iso,
  validProofHash as hash,
  validProofReference as reference,
  validProofText as text,
  validateProofCycles,
} from '../../electron/proof-approval.mjs';

export function latestReview(cycle: ChapterProofCycle, role: ProofReviewerRole) {
  return [...cycle.reviews].reverse().find(review => review.role === role);
}

export function currentProductionProof(chapter: Chapter, production: ProductionRecord | undefined) {
  const latest = chapter.proofCycles?.at(-1);
  return production?.supersededProofs?.some(proof => proof.chapterId === chapter.id && proof.cycleId === latest?.id) ? undefined : latest;
}

export function proofStatus(cycle: ChapterProofCycle | undefined, approved: boolean, hasHistory: boolean) {
  if (!cycle) return hasHistory ? 'Awaiting revised proof · Publisher' : 'Awaiting typeset proof · Publisher';
  if (approved) return 'Final proof approved';
  if (cycle.finalApproval) return 'Recorded proof approval requires review';
  if (cycle.corrections.length) return 'Awaiting revised proof · Publisher';
  const editor = latestReview(cycle, 'editor');
  const author = latestReview(cycle, 'author');
  if (!editor || !author) return `Review due · ${!editor && !author ? 'Editor and contributor' : !editor ? 'Editor' : 'Contributor'}`;
  if (cycle.reviews.some(review => review.status === 'corrections-requested')) return 'Return corrections · Editor';
  return 'Final approval due · Editor';
}

export { currentProofApproval, proofApprovalBlocker, validateProofCycles };

function records(chapter: Chapter) {
  if (!validateProofCycles(chapter.proofCycles)) throw new Error('Proof production records are invalid.');
  const cycles = chapter.proofCycles ?? [];
  if (!proofCycleOrderIsValid(cycles)) throw new Error('Proof rounds must be in order and have distinct IDs.');
  return cycles;
}
function newid(p:string){return `${p}-${globalThis.crypto?.randomUUID?.()??`${Date.now()}-${Math.random().toString(36).slice(2)}`}`;}
function target(c:Chapter,id:string){const x=records(c).find(r=>r.id===id);if(!x)throw new Error('The proof cycle no longer exists.');return x;}
export interface TypesetProofInput{proofReceivedOn?:string;proofReference?:string;proofSha256?:string}
export interface ProofReviewInput{role:ProofReviewerRole;reviewer:string;status:ProofReviewStatus;reviewedOn?:string;note?:string;reference?:string}
export interface ProofCorrectionInput{returnedOn?:string;note?:string;reference?:string}
export function addTypesetProof(chapter: Chapter, input: TypesetProofInput, superseded = false): Chapter {
  if (!iso(input.proofReceivedOn) || !reference(input.proofReference) || !hash(input.proofSha256)) {
    throw new Error('Proof receipt details are invalid.');
  }
  const cycles = records(chapter);
  const latest = cycles.at(-1);
  if (!superseded && latest?.reviews.some(review => review.status === 'corrections-requested') && !latest.corrections.length) {
    throw new Error('Return proof corrections before recording a revised proof cycle.');
  }
  return {
    ...chapter,
    proofCycles: [...cycles, { id: newid('proof'), round: (latest?.round ?? 0) + 1, proofReference: input.proofReference, proofReceivedOn: input.proofReceivedOn, proofSha256: input.proofSha256, reviews: [], corrections: [] }],
  };
}
export function addProofReview(c:Chapter,id:string,i:ProofReviewInput):Chapter{const rs=records(c),last=rs.at(-1);const t=target(c,id);if(!last||last.id!==id)throw new Error('Only the latest proof cycle can be reviewed.');if(t.finalApproval)throw new Error('A completed proof cycle is immutable.');if(t.corrections.length||t.reviews.some(r=>r.role===i.role))throw new Error('This proof review has already been recorded.');if(!i.reviewer||!text(i.reviewer,120)||!iso(i.reviewedOn)||!text(i.note)||!reference(i.reference))throw new Error('Proof review details are invalid.');const r:ChapterProofReview={id:newid('proof-review'),...i,reviewer:i.reviewer.trim()};return {...c,proofCycles:rs.map(x=>x.id===id?{...x,reviews:[...x.reviews,r]}:x)};}
export function addProofCorrection(chapter: Chapter, id: string, input: ProofCorrectionInput): Chapter {
  const cycles = records(chapter);
  const current = target(chapter, id);
  if (cycles.at(-1)?.id !== id) throw new Error('Only the latest proof cycle can receive corrections.');
  if (currentProofApproval(chapter)) throw new Error('A completed proof cycle is immutable.');
  if (current.corrections.length || !current.reviews.some(review => review.status === 'corrections-requested')) {
    throw new Error('No outstanding proof corrections to return.');
  }
  if (!iso(input.returnedOn) || !text(input.note) || !reference(input.reference)) {
    throw new Error('Proof correction details are invalid.');
  }
  const correction: ChapterProofCorrection = { id: newid('proof-correction'), ...input };
  return { ...chapter, proofCycles: [...cycles.slice(0, -1), { ...current, corrections: [correction] }] };
}
export function approveFinalProof(chapter: Chapter, id: string, approval: ChapterProofApproval): Chapter {
  const cycles = records(chapter);
  const current = cycles.at(-1);
  if (current?.id !== id || current.finalApproval) throw new Error('Only the latest unapproved proof cycle can be approved.');
  if (!approval.approvedBy || !text(approval.approvedBy, 120) || !iso(approval.approvedOn) || !reference(approval.reference)) {
    throw new Error('Final proof approval details are invalid.');
  }
  const blocker = proofApprovalBlocker(current);
  if (blocker) throw new Error(blocker);
  return {
    ...chapter,
    proofCycles: [...cycles.slice(0, -1), { ...current, finalApproval: { ...approval, approvedBy: approval.approvedBy.trim() } }],
  };
}
