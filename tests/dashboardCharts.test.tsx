import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SidebarToggle, ThemeMenu } from '../src/components/SidebarControls';
import { Dashboard } from '../src/components/Dashboard';
import { createChapter } from '../src/utils/chapterImport';
import { BiosView } from '../src/components/BiosView';
import { AbstractsView } from '../src/components/AbstractsView';

for (const [view, field, addLabel] of [[BiosView, 'bioText', 'Add a bio'], [AbstractsView, 'abstractText', 'Add an abstract']] as const) {
  test(`${addLabel} guides editors through empty, read-only and populated collections`, () => {
    const chapter = createChapter({ id: 'CH03', title: 'Harbours', contributorName: 'Lee' });
    const render = (chapters: typeof chapter[], editable: boolean) => renderToStaticMarkup(React.createElement(view, {
      chapters, onEditEntry: editable ? () => {} : undefined, onViewChapters: () => {},
    }));
    const empty = render([chapter], true);
    assert.ok(empty.includes(addLabel) && empty.includes('Choose a chapter'));
    assert.ok(!empty.includes('Save Word document'));
    assert.doesNotMatch(empty, /Go to Chapters|View chapters/);
    assert.ok(!render([chapter], false).includes(addLabel));
    assert.ok(render([], true).includes('Go to Chapters'));
    const populated = render([{ ...chapter, [field]: 'Text from this chapter.' }], true);
    assert.doesNotMatch(populated, /Go to Chapters|View chapters/);
    assert.ok(populated.includes('Text from this chapter.') && populated.includes('Save Word document'));
  });
}

test('dashboard charts and text summary share derived stages for empty and mixed books', () => {
  const empty = renderToStaticMarkup(<Dashboard chapters={[]} onOpenChapter={() => {}} />);
  assert.match(empty, /No chapters to chart yet/);
  const chapters = [
    createChapter({ id: 'CH01', title: 'One', contributorName: 'A' }),
    createChapter({ id: 'CH02', title: 'Two', contributorName: 'B', initialChapterSubmission: 'Yes' }),
    createChapter({ id: 'CH03', title: 'Three', contributorName: 'C', feedbackSent: 'Yes' }),
    createChapter({ id: 'CH04', title: 'Four', contributorName: 'D', initialChapterSubmission: 'Yes' }),
  ];
  const html = renderToStaticMarkup(<Dashboard chapters={chapters} onOpenChapter={() => {}} />);
  const legend = html.split('aria-label="Stage chart legend"')[1].split('</section>')[0];
  const summary = html.split('Chapter stages</h2>')[1].split('</section>')[0];
  for (const label of ['No confirmed history', 'Initial manuscript', 'Feedback sent']) {
    assert.ok(legend.includes(label));
    assert.ok(summary.includes(label));
  }
  assert.match(legend, /Initial manuscript<\/span><\/div><div[^>]*><span[^>]*>2<\/span>/);
  assert.match(summary, /Initial manuscript<\/dt><dd[^>]*><div[^>]*><\/div><\/dd><dd>2 · \d+%<\/dd>/);
  assert.doesNotMatch(html, /Final manuscript/);
  assert.match(html, /Stage chart legend/);
});

test('desktop drawer exposes its target, direction and accessible action in both states', () => {
  for (const expanded of [true, false]) {
    const html = renderToStaticMarkup(<SidebarToggle expanded={expanded} onToggle={() => {}} />);
    const label = expanded ? 'Hide navigation sidebar' : 'Show navigation sidebar';
    assert.ok(html.includes('aria-controls="project-sidebar"'));
    assert.ok(html.includes(`aria-expanded="${expanded}"`));
    assert.ok(html.includes(`aria-label="${label}"`) && html.includes(`title="${label}"`));
    assert.ok(html.includes(expanded ? '←' : '→'));
  }
});

test('Theme invokes a native auto popover with labelled appearance and spacing choices', () => {
  const html = renderToStaticMarkup(<ThemeMenu appearance="classic" spacing="compact"
    appearanceSaving={false} appearanceError={false} spacingBusy={false} spacingError={false}
    changeAppearance={() => {}} changeSpacing={() => {}} />);
  assert.match(html, /<button[^>]*popovertarget="tracker-theme"[^>]*>Theme<\/button>/i);
  assert.match(html, /id="tracker-theme" popover="auto"/);
  assert.match(html, /Appearance<select.*Aubergine.*selected="">Classic White &amp; Blue/);
  assert.match(html, /Spacing<select.*Relaxed.*selected="">Compact/);
});

test('project word statistics include the active feedback-sent record when it is the only current count', () => {
  const chapter = createChapter({ id: 'CH07', title: 'Russia', contributorName: 'Yulia', submittedWordCount: '0' });
  chapter.submissions = [
    { id: 'old-manuscript', stage: 'initial-manuscript', effectiveOn: '2026-01-26', recordedAt: '2026-01-26T00:00:00Z', recordedBy: 'Editor', state: 'voided', wordCount: 16004 },
    { id: 'feedback', stage: 'feedback-sent', roundNumber: 1, effectiveOn: '2026-02-05', recordedAt: '2026-02-05T00:00:00Z', recordedBy: 'Editor', state: 'active', wordCount: 16006 },
  ];

  const html = renderToStaticMarkup(<Dashboard chapters={[chapter]} onOpenChapter={() => {}} />);

  assert.match(html, /Recorded words · 16,006/);
  assert.match(html, /Average per counted chapter · 16,006/);
});

test('editorial work and actionable classifications appear before stage charts', () => {
  const chapter = createChapter({ id: 'CH01', title: 'Needs classification', contributorName: 'A' });
  const html = renderToStaticMarkup(<Dashboard chapters={[chapter]} onOpenChapter={() => {}} />);
  assert.match(html, /chapter needs editorial classification/);
  assert.match(html, /<button[^>]*>Review CH01: Needs classification<\/button>/);
  const headings = ['Editorial work</h2>', 'chapter needs editorial classification', 'Publisher readiness', 'Chapter stages', 'Progress Breakdown', 'Current chapter stages'];
  let previous = -1;
  for (const heading of headings) {
    const index = html.indexOf(heading);
    assert.ok(index > previous, heading);
    previous = index;
  }
});

test('publisher panel shows the three chapter states and approval file status', () => {
  const chapter = (id: string, title: string) => createChapter({ id, title, contributorName: 'Editor' });
  const chapters = [
    { ...chapter('CH01', 'Open editorial work'), editorialWorkScope: 'contributor', editorialWorkStatus: 'open', editorialNextAction: 'revision', manuscriptReadiness: 'ready' },
    { ...chapter('CH02', 'Not ready'), editorialWorkScope: 'contributor', editorialWorkStatus: 'settled', manuscriptReadiness: 'not-ready' },
    { ...chapter('CH03', 'Accepted explicitly'), editorialWorkScope: 'contributor', editorialWorkStatus: 'settled', publisherManuscriptAcceptance: 'accepted' },
  ] as const;
  const html = renderToStaticMarkup(<Dashboard chapters={[...chapters]} onOpenChapter={() => {}} />);
  const panel = html.split('aria-label="Publisher readiness"')[1].split('</section>')[0];
  assert.match(panel, /1 accepted for publisher manuscript/);
  assert.match(panel, /Review publisher readiness for CH01: Open editorial work/);
  assert.match(panel, /Under revision · 1/);
  assert.match(panel, /Review publisher readiness for CH02: Not ready/);
  assert.match(panel, /Acceptance needed · 1/);
  assert.match(panel, /Review publisher readiness for CH03/);
  assert.match(panel, /Accepted for publisher manuscript · Approved Word file still needed/);
});

test('dashboard stage chart and summary follow canonical editorial order regardless of chapter input order', () => {
  const outOfOrder = [
    createChapter({ id: 'CH05', title: 'Five', contributorName: 'E', revision01Submitted: 'Yes' }),
    createChapter({ id: 'CH04', title: 'Four', contributorName: 'D', feedbackSent: 'Yes' }),
    createChapter({ id: 'CH03', title: 'Three', contributorName: 'C', initialAbstractSubmitted: 'Yes' }),
    createChapter({ id: 'CH02', title: 'Two', contributorName: 'B', initialChapterSubmission: 'Yes' }),
    createChapter({ id: 'CH06', title: 'Six', contributorName: 'F', revision01Submitted: 'Yes' }),
    { ...createChapter({ id: 'CH01', title: 'One', contributorName: 'A' }), publisherSubmission: 'Yes' },
    createChapter({ id: 'CH00', title: 'Zero', contributorName: 'Z' }),
  ];
  const html = renderToStaticMarkup(<Dashboard chapters={outOfOrder} onOpenChapter={() => {}} />);
  const legend = html.split('aria-label="Stage chart legend"')[1].split('</section>')[0];
  const summary = html.split('Chapter stages</h2>')[1].split('</section>')[0];
  const expectedOrder = [
    'No confirmed history',
    'Abstract',
    'Initial manuscript',
    'Feedback sent',
    'Revision 01',
    'Publisher submission',
  ];
  let prevLegend = -1;
  let prevSummary = -1;
  for (const label of expectedOrder) {
    const li = legend.indexOf(label);
    const si = summary.indexOf(label);
    assert.ok(li > prevLegend, `legend order for ${label}`);
    assert.ok(si > prevSummary, `summary order for ${label}`);
    prevLegend = li;
    prevSummary = si;
  }
  assert.match(legend, /Revision 01<\/span><\/div><div[^>]*><span[^>]*>2<\/span>/);
  assert.match(summary, /Revision 01<\/dt><dd[^>]*><div[^>]*><\/div><\/dd><dd>2 · \d+%<\/dd>/);
});
