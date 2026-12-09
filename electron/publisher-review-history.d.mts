import type { PublisherEvent, PublisherCommand, PublisherChapterSnapshot } from '../src/types';
export interface ReviewState {
  round: number; sent: PublisherChapterSnapshot[]; feedback: boolean;
  reopened: string[]; corrected: string[]; signed: string[];
}
export function validatePublisherEvents(value: unknown): PublisherEvent[];
export function stepPublisherEvent(state: ReviewState, event: PublisherEvent, signatures: Map<string,PublisherChapterSnapshot>): void;
export function replayPublisherEvents(events: readonly PublisherEvent[]): {
  state: ReviewState; signatures: Map<string,PublisherChapterSnapshot>; minimum(command: PublisherCommand): string;
};
export function confirmedSubmissionChapterIds(events?: readonly PublisherEvent[]): string[] | undefined;
