import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Dashboard } from '../src/components/Dashboard';
import { createChapter } from '../src/utils/chapterImport';

test('dashboard charts and text summary share derived stages for empty and mixed books', () => {
  const empty = renderToStaticMarkup(<Dashboard chapters={[]} onOpenChapter={() => {}} onViewChapters={() => {}} />);
  assert.match(empty, /No chapters to chart yet/);
  const chapters = [
    createChapter({ id: 'CH01', title: 'One', contributorName: 'A' }),
    createChapter({ id: 'CH02', title: 'Two', contributorName: 'B', initialChapterSubmission: 'Yes' }),
    createChapter({ id: 'CH03', title: 'Three', contributorName: 'C', feedbackSent: 'Yes' }),
    createChapter({ id: 'CH04', title: 'Four', contributorName: 'D', initialChapterSubmission: 'Yes' }),
  ];
  const html = renderToStaticMarkup(<Dashboard chapters={chapters} onOpenChapter={() => {}} onViewChapters={() => {}} />);
  const legend = html.split('aria-label="Stage chart legend"')[1].split('</section>')[0];
  const summary = html.split('Chapters by current stage')[1];
  for (const label of ['No confirmed history', 'Initial manuscript', 'Feedback sent']) {
    assert.ok(legend.includes(label));
    assert.ok(summary.includes(label));
  }
  assert.match(legend, /Initial manuscript<\/span><\/div><div[^>]*><span[^>]*>2<\/span>/);
  assert.match(summary, /Initial manuscript<\/dt><dd[^>]*>2<\/dd>/);
  assert.doesNotMatch(html, /Final manuscript/);
  assert.match(html, /Stage chart legend/);
});

test('stage charts immediately follow the project heading ahead of editorial and readiness details', () => {
  const html = renderToStaticMarkup(<Dashboard chapters={[]} onOpenChapter={() => {}} onViewChapters={() => {}} />);
  assert.match(html, /<\/header><section aria-label="Recorded milestones"/);
  const headings = ['Progress Breakdown', 'Current Production Stages', 'Current work and readiness', 'Editorial worklist'];
  let previous = -1;
  for (const heading of headings) {
    const index = html.indexOf(heading);
    assert.ok(index > previous, heading);
    previous = index;
  }
});
