import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createChapter} from '../src/utils/chapterImport';
import {planReadiness,readinessTemplate,exportReadiness} from '../src/domain/manuscriptReadinessCsv';
import {isSafeChapterMetadata} from '../src/domain/chapterValidation';
import {Dashboard} from '../src/components/Dashboard';
import CompileManuscriptModal from '../src/components/CompileManuscriptModal';
import { ChapterPublisherReview, PublisherReview } from '../src/components/PublisherReview';
import { applyPublisherCommand } from '../src/domain/publisherWorkflow';
import type { Chapter, PublisherCommand, PublisherEvent } from '../src/types';

test('zero accepted chapters have a readiness recovery entry before export options', () => {
  const entry = { ...createChapter({ id: 'CH01', title: 'Example', contributorName: 'Editor' }), manuscriptReadiness: 'not-ready' as const };
  const html = renderToStaticMarkup(<CompileManuscriptModal chapters={[entry]} projectName="Example" onClose={() => {}} onOpenChapter={() => {}} />);
  assert.match(html, /No chapters are accepted for the publisher manuscript/);
  assert.match(html, /<button[^>]*>Review readiness for CH01: Example<\/button>/);
  assert.ok(html.indexOf('Review readiness for CH01') < html.indexOf('Export format'));
  assert.match(html, /<button[^>]* disabled=""[^>]*>.*?Save publisher manuscript as Word<\/button>/);
});
import type {ProjectState} from '../src/types';
const project:ProjectState={name:'Fictional',generationId:'test-project',startedAt:'2026-01-01',startedBy:'Test',updatedAt:'2026-01-01'};
const chapter=createChapter({id:'CH01',title:'Fictional',contributorName:'Example'});

test('Dashboard readiness links directly to its keyboard-focusable publisher review heading', () => {
  const html = renderToStaticMarkup(<Dashboard chapters={[chapter]} project={project} publisherReview={{events:[], revision:1}} onOpenChapter={()=>{}} />);
  assert.match(html, /Publisher readiness<\/h2><a href="#publisher-review"/);
  assert.match(html, /<h2 id="publisher-review" tabindex="-1"/i);
  assert.match(html, /<details class="[^"]+"><summary[^>]*>Publisher review &amp; Volume production/);
  const handoff = renderToStaticMarkup(<Dashboard chapters={[chapter]} project={project}
    publisherReview={{events:[], revision:1}} handoffRequest={{action:'publisher-review'}}
    onOpenChapter={()=>{}} onIncoming={()=>{}} />);
  assert.match(handoff, /<details open=""[^>]*><summary[^>]*>Publisher review &amp; Volume production/);
  assert.match(handoff, />Assisted chapter intake<\/button>/);
  assert.doesNotMatch(handoff, />(Compile Manuscript|Correspondence|Open Tasks &amp; reports|View chapters)<\/button>/);
});

test('recording an external submission allows incomplete evidence and labels it in review history', () => {
  const accepted: Chapter = { ...chapter, publisherManuscriptAcceptance: 'accepted' };
  const first = applyPublisherCommand([], [accepted], { kind: 'first-submission', effectiveOn: '', note: '' },
    'Editor', '2026-02-01T00:00:00.000Z');
  const render = (events: readonly PublisherEvent[]) => renderToStaticMarkup(<PublisherReview
    chapters={[accepted]} events={events} revision={events.length} onRecord={async () => {}} onOpenChapter={() => {}} />);

  const pending = render([]);
  assert.match(pending, /File evidence is incomplete for CH01/);
  assert.match(pending, /<button type="button" class="[^"]+">Record first submission/);
  const recorded = render(first.events);
  assert.match(recorded, /Round 1 · Awaiting publisher feedback/);
  assert.match(recorded, /First submission · Date unknown/);
  assert.match(recorded, /File fingerprint unknown/);
});

test('publisher review offers fresh sign-off if a corrected chapter changes after sign-off', () => {
  const first: Chapter = { ...chapter, publisherManuscriptAcceptance: 'accepted' };
  const second: Chapter = { ...first, id: 'CH02', title: 'Unaffected' };
  const commands: PublisherCommand[] = [
    { kind: 'first-submission', effectiveOn: '', note: '' },
    { kind: 'feedback', effectiveOn: '', note: 'Correct the caption', chapterIds: ['CH01'] },
    { kind: 'correction', effectiveOn: '', note: 'Caption corrected', chapterId: 'CH01' },
    { kind: 'sign-off', effectiveOn: '', note: '', chapterId: 'CH01' },
  ];
  const state = commands.reduce((current, command) => applyPublisherCommand(current.events, current.chapters, command,
    'Editor', '2026-02-01T00:00:00.000Z'), { events: [] as PublisherEvent[], chapters: [first, second] });
  const changed = { ...state.chapters[0], title: 'Changed title' };
  const volume = renderToStaticMarkup(<PublisherReview chapters={[changed, state.chapters[1]]} events={state.events}
    revision={4} onRecord={async () => {}} onOpenChapter={() => {}} />);
  const detail = renderToStaticMarkup(<ChapterPublisherReview chapter={changed} events={state.events} revision={4}
    onRecord={async () => {}} onOpenReadiness={() => {}} onOpenEditorialWork={() => {}} hasEditableChanges={false} />);

  assert.match(volume, /Round 1 · Chapter corrections in progress/);
  assert.match(volume, /Open corrections for CH01: Changed title/);
  assert.doesNotMatch(volume, /Open corrections for CH02/);
  assert.match(volume, /<button[^>]* disabled=""[^>]*>Record resubmission/);
  assert.match(detail, /Round 1 · Sign-off needed/);
  assert.match(detail, /<button[^>]*>Sign off correction/);

  const reopened = applyPublisherCommand(state.events, state.chapters, {
    kind: 'feedback', effectiveOn: '', note: 'Check the caption translation', chapterIds: ['CH01'],
  }, 'Editor', '2026-02-01T00:00:00.000Z');
  const repeat = renderToStaticMarkup(<ChapterPublisherReview chapter={reopened.chapters[0]} events={reopened.events} revision={5}
    onRecord={async () => {}} onOpenReadiness={() => {}} onOpenEditorialWork={() => {}} hasEditableChanges={false} />);
  assert.match(repeat, /Round 1 · Correction needed/);
  assert.match(repeat, /Check the caption translation/);
  assert.match(repeat, /<button[^>]*>Record correction/);
  assert.doesNotMatch(repeat, /<button[^>]*>Sign off correction/);
  assert.equal(reopened.chapters[1].publisherManuscriptAcceptance, 'accepted');
});

test('publisher compiler shows the full approved roster and blocks saving when an exact source is pending', () => {
  const ready = { ...chapter, publisherManuscriptAcceptance: 'accepted' as const, editorialWorkStatus: 'settled' as const };
  const rows = [
    { ...ready, id: 'P01', manuscriptReadyFile: 'approved/one.docx', manuscriptReadyFileSha256: 'b'.repeat(64) },
    { ...ready, id: 'P02' },
    { ...ready, id: 'P03', editorialWorkStatus: 'open' as const, editorialNextAction: 'revision' as const },
  ];
  const html = renderToStaticMarkup(<CompileManuscriptModal chapters={rows} projectName="Example" onClose={() => {}} />);
  assert.match(html, /<input type="checkbox" checked=""\/>\s*Table of contents with chapter titles and authors/);
  assert.match(html, /<input type="checkbox"\/>\s*Additional metadata/);
  assert.match(html, /2 accepted for publisher manuscript · 1 file reference recorded/);
  assert.match(html, /P01 · Fictional — File reference recorded/);
  assert.match(html, /P02 · Fictional — File pending/);
  assert.match(html, /P03: Fictional<\/span> · Under revision/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*?Save publisher manuscript as Word/);
  const dashboard = renderToStaticMarkup(<Dashboard chapters={rows} onOpenChapter={() => {}} />);
  assert.match(dashboard, /2 accepted for publisher manuscript/);
});
const row=(status:string,file='',sha='')=>`${readinessTemplate}1,test-project,CH01,Example,${status},${file},${sha}\n`;
test('readiness is independent from worklist and production stage; pending and linked remain distinct',()=>{
 const settled={...chapter,editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const,publisherManuscriptAcceptance:'accepted' as const};
 const ready={...chapter,id:'CH02',publisherManuscriptAcceptance:'accepted' as const};
 const linked={...chapter,id:'CH03',publisherManuscriptAcceptance:'accepted' as const,manuscriptReadyFile:'chapters/final.docx',manuscriptReadyFileSha256:'a'.repeat(64)};
 const html=renderToStaticMarkup(<Dashboard chapters={[settled,ready,linked]} onOpenChapter={()=>{}} />);
 assert.match(html,/Publisher readiness/);assert.match(html,/2 approved Word files to link/);assert.match(html,/file reference recorded/i);assert.equal(settled.manuscriptReadiness,undefined);
 assert.equal(isSafeChapterMetadata(linked),true);assert.equal(isSafeChapterMetadata({...linked,manuscriptReadiness:'not-ready'}),true);assert.equal(isSafeChapterMetadata({...linked,manuscriptReadyFile:'../private.docx'}),false);
});
test('dashboard keeps settled, explicit readiness and submission history separate',()=>{
 const entries=[
  {...chapter,id:'CH01',editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const},
  {...chapter,id:'CH02',editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const,publisherManuscriptAcceptance:'accepted' as const},
  {...chapter,id:'CH03',editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const,manuscriptReadiness:'not-ready' as const},
  {...chapter,id:'CH04',editorialWorkScope:'contributor' as const,editorialWorkStatus:'open' as const,editorialNextAction:'revision' as const,manuscriptReadiness:'ready' as const},
  {...chapter,id:'CH00',editorialWorkScope:'introduction' as const,editorialWorkStatus:'not-started' as const},
 ];
 const before=JSON.stringify(entries);
 const html=renderToStaticMarkup(<Dashboard chapters={entries} onOpenChapter={()=>{}} />);
 assert.match(html,/including the introduction/);assert.match(html,/Editorial work<\/h2>/);
 assert.match(html,/1 accepted for publisher manuscript/);
 assert.match(html,/Review publisher readiness for CH03: Fictional[^<]*[^]*?Fictional<\/button><p[^>]*>Acceptance needed/);
 assert.match(html,/Review publisher readiness for CH04: Fictional[^<]*[^]*?Fictional<\/button><p[^>]*>Under revision/);
 assert.match(html,/CH02: Fictional<\/button><p[^>]*>Accepted for publisher manuscript · Approved Word file still needed/);
 assert.equal(JSON.stringify(entries),before);
});
test('CSV matches project, identity and contributor and never overwrites or infers unknown',()=>{
 const readyPlan = planReadiness(row('ready'),project,[chapter])[0];
 assert.equal(readyPlan.outcome,'update');
 assert.deepEqual(readyPlan.changes, { manuscriptReadiness: 'ready' });
 assert.equal(planReadiness(row(''),project,[chapter])[0].outcome,'unchanged');
 assert.equal(planReadiness(row('yes'),project,[chapter])[0].outcome,'invalid');
 assert.equal(planReadiness(row('ready','../bad.docx'),project,[chapter])[0].outcome,'invalid');
 assert.equal(planReadiness(row('ready'),{...project,generationId:'other'},[chapter])[0].outcome,'invalid');
 assert.equal(planReadiness(row('ready'),project,[{...chapter,contributorName:'Different'}])[0].outcome,'conflict');
 assert.equal(planReadiness(row('ready'),project,[{...chapter,manuscriptReadiness:'not-ready'}])[0].outcome,'conflict');
 assert.equal(planReadiness(readinessTemplate+'1,test-project,CH01,Example,ready,,\n1,test-project,CH01,Example,ready,,\n',project,[chapter])[0].outcome,'invalid');
 assert.equal(planReadiness(readinessTemplate.replace('chapter_file','other')+'1,test-project,CH01,Example,ready,,\n',project,[chapter])[0].outcome,'invalid');
 assert.equal(planReadiness(row('ready','folder/final.docx'),project,[chapter])[0].outcome,'invalid');
 assert.equal(planReadiness(row('ready','folder/final.docx','a'.repeat(64)),project,[chapter])[0].outcome,'update');
 const withFile={...chapter,manuscriptReadiness:'ready' as const,manuscriptReadyFile:'folder/final.docx',manuscriptReadyFileSha256:'a'.repeat(64)};
 assert.equal(planReadiness(exportReadiness(project,[withFile]),project,[withFile])[0].outcome,'unchanged');
 assert.equal(planReadiness(row('ready','folder/final.docx','invalid'),project,[chapter])[0].outcome,'invalid');
 assert.equal(planReadiness(readinessTemplate+'1,test-project,CH01,"Example,ready,,\n',project,[chapter])[0].outcome,'invalid');
 const updated={...chapter,manuscriptReadiness:'ready' as const}; assert.equal(planReadiness(exportReadiness(project,[updated]),project,[updated])[0].outcome,'unchanged');
 assert.equal(planReadiness(row('ready','chapters/final.docx','a'.repeat(64)),project,[updated])[0].outcome,'update');
});

test('ChapterList batch editor aligns leadEditor label, has no hardcoded personal names, and avoids connection-error copy', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/components/ChapterList.tsx', import.meta.url), 'utf8');
  assert.match(source, /<option value="leadEditor">Lead editor<\/option>/);
  assert.doesNotMatch(source, /Ali Mozaffari|David Harvey|Jeremy Smith/);
  assert.doesNotMatch(source, /Check your connection/i);
  assert.match(source, /datalist id="batch-lead-editor-options"/);
});
