import type { Chapter, ProductionDecisionDetails, ProductionDecisionKind, ProjectState } from '../src/types';

type ProductionProject = Pick<ProjectState, 'publisherEvents' | 'production'>;
type Production = NonNullable<ProjectState['production']>;

export interface ProductionStatus {
  action: 'submission' | 'publisher-review' | 'clear' | 'reconcile' | 'proofs';
  message: string;
  eligibleChapterIds: string[];
  current: boolean;
  approved: boolean;
}

export function validateProduction(value: unknown): Production;
export function productionStatus(project: ProductionProject, chapters: readonly Chapter[]): ProductionStatus;
export function productionDecision(project: ProductionProject, chapters: readonly Chapter[], kind: ProductionDecisionKind,
  ids: string[], actor: string, now: string, details?: ProductionDecisionDetails): Production;
export function preserveProductionConflict(project: ProductionProject, chapters: readonly Chapter[],
  previousChapters?: readonly Chapter[]): Production | undefined;
export function assertChapterProofAvailable(project: ProductionProject, chapters: readonly Chapter[], chapterId: string, action: string): boolean;
