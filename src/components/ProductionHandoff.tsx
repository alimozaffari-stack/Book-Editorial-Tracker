import type { ProjectState } from '../types';
import type { ProductionStatus } from '../../electron/volume-production.mjs';

export type ProductionHandoffAction = ProductionStatus['action'];

export interface ProductionHandoffRequest { action: ProductionHandoffAction }

export interface ReturnToChapterProofs { section?: 'proofs' | 'publisher-review' | 'readiness'; chapterId: string; navigate: () => void }

export const handoffActionLabel: Record<ProductionHandoffAction, string> = {
  submission: 'Record first submission',
  'publisher-review': 'Open publisher review',
  clear: 'Record production clearance',
  reconcile: 'Reconcile production clearance',
  proofs: 'Open volume production',
};

export interface ProductionHandoffAccess {
  handoff?: ProductionStatus;
  production?: ProjectState['production'];
  onOpenHandoff?: (action: ProductionHandoffAction) => void;
}

export function ProductionHandoff({ handoff, production, onOpenHandoff, disabled, showStatus = true, showRoster = true }: ProductionHandoffAccess & {
  disabled?: boolean;
  showStatus?: boolean;
  showRoster?: boolean;
}) {
  if (!handoff) return null;
  return <div className="space-y-1 text-sm [overflow-wrap:anywhere]">
    {showStatus && <p className="font-medium">{handoff.message}</p>}
    {showRoster && production && <p>Saved production roster ({production.chapterIds.length}) · {production.chapterIds.join(', ') || 'No chapters recorded'}</p>}
    {onOpenHandoff && <button type="button" disabled={disabled} onClick={() => onOpenHandoff(handoff.action)}
      className="rounded text-left font-medium text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50">
      {handoffActionLabel[handoff.action]}
    </button>}
  </div>;
}
