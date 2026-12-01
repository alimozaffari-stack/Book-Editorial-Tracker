import { Chapter } from '../types';
import { createChapter } from '../utils/chapterImport';

/** Optional fictional examples; never loaded into a new project automatically. */
export const initialData: Chapter[] = [
  createChapter({ id: 'CH01', title: 'A fictional introduction', contributorName: 'Alex Example', contributorEmail: 'alex@example.com', initialChapterSubmission: 'Yes', initialChapterDate: '2026-01-15' }),
  createChapter({ id: 'CH02', title: 'Imaginary places and stories', contributorName: 'Morgan Example', contributorEmail: 'morgan@example.com', feedbackSent: 'Yes', dateFeedbackSent: '2026-02-10' }),
  createChapter({ id: 'CH03', title: 'A hypothetical conclusion', contributorName: 'Taylor Example', contributorEmail: 'taylor@example.com', revision01Submitted: 'Yes', dateRevision01Submitted: '2026-03-05' }),
];
