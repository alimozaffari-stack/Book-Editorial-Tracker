import { ChapterStage } from '../types';

export type ProjectStageProposal = { stage: ChapterStage; roundNumber?: number };

export function chapterIdFromFolder(name: string): string | undefined {
  if (/^CH00_C\d+(?:-\d+)?$/i.test(name)) return undefined;
  const match = /(?:^|[_ -])C(?:H)?(\d{1,2})(?:$|[_ -])/i.exec(` ${name} `);
  return match ? `CH${match[1].padStart(2, '0')}` : undefined;
}

export function proposalFromStageFolder(name: string): ProjectStageProposal | undefined {
  const label = name.toUpperCase();
  // A folder name is not evidence that feedback or a publisher package was sent.
  if (label.includes('FEEDBACK') || label.includes('PUBLISHER')) return undefined;
  if (label.includes('ABSTRACT')) return { stage: 'abstract' };
  if (label.includes('1ST MANUSCRIPT') || label.includes('INITIAL MANUSCRIPT')) return { stage: 'initial-manuscript' };
  if (label.includes('REVISION')) { const round = /\bREVISION[ _-]?(\d+)\b/i.exec(name.replaceAll('_', ' '))?.[1]; return { stage: 'revision', roundNumber: round ? Number(round) : undefined }; }
  if (label.includes('FINAL MANUSCR')) return { stage: 'final-manuscript' };
  if (label.includes('TYPESET')) return { stage: 'typeset-submission' };
  return undefined;
}
