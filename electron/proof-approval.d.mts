import type { Chapter, ChapterProofApproval, ChapterProofCycle } from '../src/types';

export function validProofDate(value: unknown): boolean;
export function validProofText(value: unknown, max?: number): boolean;
export function validProofReference(value: unknown): boolean;
export function validProofHash(value: unknown): boolean;
export function validateProofCycles(value: unknown): value is ChapterProofCycle[] | undefined;
export function proofCycleOrderIsValid(cycles: readonly ChapterProofCycle[]): boolean;
export function proofApprovalBlocker(cycle: ChapterProofCycle): string | undefined;
export function currentProofApproval(chapter?: Pick<Chapter, 'proofCycles'>): ChapterProofApproval | undefined;
