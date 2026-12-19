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

export function managedFolderReview(name: string): string | undefined {
  switch (name.toLowerCase()) {
    case '01 submissions': return 'Confirm the submission stage and any revision round before inspection.';
    case '02 working drafts': return 'Working file only. Choose it in the working draft compiler.';
    case '03 feedback sent': return 'The folder does not establish dispatch. Check correspondence before classifying.';
    case '04 figures and rights': return 'Materials only. Check the files and rights separately in Chapter materials.';
    case '05 approved': return 'The folder does not establish acceptance or publisher sign-off. Review the file first.';
  }
}
