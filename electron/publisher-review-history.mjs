import { projectRecordReferenceKind } from './project-record-links.mjs';

/** Allows an empty value, an HTTPS URL, or a project-relative path without traversal. */
function isSafeProjectReference(value) {
  const reference = value.trim();
  if (!reference) return true;
  if (/^https:/i.test(reference)) return projectRecordReferenceKind(reference) === 'https';
  if (reference.includes('\\') || /^[a-z]:[\\/]/i.test(reference) || /^file:/i.test(reference) || /^\//.test(reference)) return false;
  const segments = reference.split('/');
  return !reference.includes(':') && segments.every(segment => segment.length > 0 && segment !== '.' && segment !== '..');
}

function empty() {
  return { round: 0, sent: [], feedback: false, reopened: [], corrected: [], signed: [] };
}
function check(ok, message) { if (!ok) throw new Error(message); }
const nonempty = (s, n) => typeof s === 'string' && !!s.trim() && s.length <= n;
const unique = (ids) => new Set(ids).size === ids.length;
const sameRow = (a, b) =>
  a.chapterId === b.chapterId && a.title === b.title && a.file === b.file && a.sha256 === b.sha256;

function validateRow(s) {
  check(s && nonempty(s.chapterId, 500) && typeof s.title === 'string' && s.title.length <= 10000
    && typeof s.file === 'string' && s.file.length <= 10000 && isSafeProjectReference(s.file) && typeof s.sha256 === 'string'
    && (s.sha256 === '' || /^[0-9a-f]{64}$/.test(s.sha256)), 'Invalid publisher chapter snapshot.');
}
export function stepPublisherEvent(state, event, signatures) {
  check(event && nonempty(event.recordedBy, 120) && typeof event.recordedAt === 'string'
    && /^\d{4}-\d\d-\d\dT.*Z$/.test(event.recordedAt) && Number.isFinite(Date.parse(event.recordedAt)), 'Invalid publisher event attribution.');
  check(event.effectiveOn === '' || (typeof event.effectiveOn === 'string' && /^\d{4}-\d\d-\d\d$/.test(event.effectiveOn)
    && Number.isFinite(Date.parse(event.effectiveOn)) && new Date(event.effectiveOn).toISOString().slice(0,10) === event.effectiveOn),
    'Enter a valid event date.');
  check(typeof event.note === 'string' && event.note.length <= 4000, 'Publisher notes must be 4000 characters or fewer.');
  const send = event.kind === 'first-submission' || event.kind === 'resubmission';
  check(event.historical === undefined || (event.kind === 'first-submission' && event.historical === true
    && Array.isArray(event.chapterIds)), 'A historical first submission needs a confirmed chapter roster.');
  check(event.round === state.round + (send ? 1 : 0), 'Invalid publisher review round.');
  if (send || event.kind === 'sign-off') {
    check(Array.isArray(event.snapshot) && event.snapshot.length > 0, 'A submission or sign-off needs an accepted chapter.');
    event.snapshot.forEach(validateRow);
    check(unique(event.snapshot.map(s => s.chapterId)), 'Duplicate chapter in publisher snapshot.');
    if (event.kind === 'first-submission' && event.chapterIds !== undefined) {
      check(Array.isArray(event.chapterIds) && event.chapterIds.length === event.snapshot.length
        && unique(event.chapterIds) && event.snapshot.every(row => event.chapterIds.includes(row.chapterId)),
        'The confirmed chapter roster must match the first publisher submission.');
    }
  } else check(event.snapshot === undefined, 'Unexpected publisher snapshot.');
  if (send) {
    check(event.kind === 'first-submission' ? !state.round : state.feedback, 'A submission is out of sequence.');
    if (event.kind === 'resubmission') {
      check(state.reopened.every(id => state.signed.includes(id)), 'Every reopened chapter needs a correction and fresh sign-off.');
      check(event.snapshot.length === state.sent.length && state.sent.every((prior,i) =>
        sameRow(event.snapshot[i], signatures.get(prior.chapterId) ?? prior)), 'The resubmission must retain the reviewed chapter versions.');
    }
    Object.assign(state, empty(), { round: event.round, sent: event.snapshot });
    signatures.clear();
  } else if (event.kind === 'feedback') {
    check(state.round > 0, 'Record a publisher submission before feedback.');
    check(nonempty(event.note,4000), 'Describe the publisher feedback.');
    check(Array.isArray(event.chapterIds) && unique(event.chapterIds) && event.chapterIds.every(id => state.sent.some(s => s.chapterId === id)), 'Select chapters from this submission.');
    state.feedback = true;
    for (const id of event.chapterIds) {
      if (!state.reopened.includes(id)) state.reopened.push(id);
      signatures.delete(id);
    }
    state.corrected = state.corrected.filter(id => !event.chapterIds.includes(id));
    state.signed = state.signed.filter(id => !event.chapterIds.includes(id));
  } else if (event.kind === 'correction' || event.kind === 'sign-off') {
    check(state.reopened.includes(event.chapterId), 'This chapter was not reopened in the current round.');
    if (event.kind === 'correction') {
      check(nonempty(event.note,4000), 'Describe the chapter correction.');
      if (!state.corrected.includes(event.chapterId)) state.corrected.push(event.chapterId);
      state.signed = state.signed.filter(id => id !== event.chapterId);
      signatures.delete(event.chapterId);
    } else {
      check(state.corrected.includes(event.chapterId), 'Record the chapter correction before sign-off.');
      check(event.snapshot.length === 1 && event.snapshot[0].chapterId === event.chapterId, 'Sign-off must identify the corrected chapter.');
      if (!state.signed.includes(event.chapterId)) state.signed.push(event.chapterId);
      signatures.set(event.chapterId, event.snapshot[0]);
    }
  } else throw new Error('Unknown publisher event.');
}
export function replayPublisherEvents(events) {
  const state = empty(), signatures = new Map();
  let sentDate = '', latestDate = '';
  const chapterDates = new Map();
  const minimum = (command) => command.kind === 'resubmission' ? latestDate
    : command.kind === 'feedback' ? command.chapterIds.reduce((minimum,id) => {
      const date = chapterDates.get(id) || sentDate;
      return date > minimum ? date : minimum;
    },sentDate)
    : 'chapterId' in command ? chapterDates.get(command.chapterId) ?? sentDate : sentDate;
  for (const event of events) {
    stepPublisherEvent(state, event, signatures);
    const earliest = minimum(event);
    check(!event.effectiveOn || event.effectiveOn >= earliest, 'A publisher event predates an earlier required step.');
    const date = event.effectiveOn || earliest;
    if (date > latestDate) latestDate = date;
    if (event.kind === 'first-submission' || event.kind === 'resubmission') {
      sentDate = date;
      chapterDates.clear();
    } else if (event.kind === 'feedback') {
      event.chapterIds.forEach(id => chapterDates.set(id,date));
    } else if ('chapterId' in event) {
      chapterDates.set(event.chapterId,date);
    }
  }
  return { state, signatures, minimum };
}

export function confirmedSubmissionChapterIds(events = []) {
  return events.find(event => event.kind === 'first-submission')?.chapterIds;
}

export function validatePublisherEvents(value) {
  check(Array.isArray(value) && value.length <= 5000, 'Invalid publisher history.');
  replayPublisherEvents(value);
  return structuredClone(value);
}
