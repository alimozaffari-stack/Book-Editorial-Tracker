import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createChapter} from '../src/utils/chapterImport';
import {planReadiness,readinessTemplate,exportReadiness} from '../src/domain/manuscriptReadinessCsv';
import {isSafeChapterMetadata} from '../src/domain/chapterValidation';
import {Dashboard} from '../src/components/Dashboard';
import CompileManuscriptModal from '../src/components/CompileManuscriptModal';

test('zero eligible chapters have a readiness recovery entry before export options', () => {
  const entry = { ...createChapter({ id: 'CH01', title: 'Example', contributorName: 'Editor' }), manuscriptReadiness: 'not-ready' as const };
  const html = renderToStaticMarkup(<CompileManuscriptModal chapters={[entry]} projectName="Example" onClose={() => {}} onOpenChapter={() => {}} />);
  assert.match(html, /No chapters are eligible for publisher compilation/);
  assert.match(html, /<button[^>]*>Review readiness for CH01: Example<\/button>/);
  assert.ok(html.indexOf('Review readiness for CH01') < html.indexOf('Export format'));
  assert.match(html, /<button[^>]* disabled=""[^>]*>.*?Save publisher manuscript as Word<\/button>/);
});
import type {ProjectState} from '../src/types';
const project:ProjectState={name:'Fictional',generationId:'test-project',startedAt:'2026-01-01',startedBy:'Test',updatedAt:'2026-01-01'};
const chapter=createChapter({id:'CH01',title:'Fictional',contributorName:'Example'});

test('publisher compiler shows the full approved roster and blocks saving when an exact source is pending', () => {
  const ready = { ...chapter, manuscriptReadiness: 'ready' as const, editorialWorkStatus: 'settled' as const };
  const rows = [
    { ...ready, id: 'P01', manuscriptReadyFile: 'approved/one.docx', manuscriptReadyFileSha256: 'b'.repeat(64) },
    { ...ready, id: 'P02' },
    { ...ready, id: 'P03', editorialWorkStatus: 'open' as const },
  ];
  const html = renderToStaticMarkup(<CompileManuscriptModal chapters={rows} projectName="Example" onClose={() => {}} />);
  assert.match(html, /2 editorially eligible · 1 file reference recorded/);
  assert.match(html, /P01 · Fictional — File reference recorded/);
  assert.match(html, /P02 · Fictional — File pending/);
  assert.match(html, /conflicting editorial and readiness decisions: P03/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*?Save publisher manuscript as Word/);
  const dashboard = renderToStaticMarkup(<Dashboard chapters={rows} onOpenChapter={() => {}} onViewChapters={() => {}} />);
  assert.match(dashboard, /2 chapters eligible/);
});
const row=(status:string,file='',sha='')=>`${readinessTemplate}1,test-project,CH01,Example,${status},${file},${sha}\n`;
test('readiness is independent from worklist and production stage; pending and linked remain distinct',()=>{
 const settled={...chapter,editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const};
 const ready={...chapter,id:'CH02',manuscriptReadiness:'ready' as const};
 const linked={...chapter,id:'CH03',manuscriptReadiness:'ready' as const,manuscriptReadyFile:'chapters/final.docx',manuscriptReadyFileSha256:'a'.repeat(64)};
 const html=renderToStaticMarkup(<Dashboard chapters={[settled,ready,linked]} onOpenChapter={()=>{}} onViewChapters={()=>{}} />);
 assert.match(html,/Publisher readiness/);assert.match(html,/Approved Word file still needed/);assert.match(html,/file reference recorded/i);assert.equal(settled.manuscriptReadiness,undefined);
 assert.equal(isSafeChapterMetadata(linked),true);assert.equal(isSafeChapterMetadata({...linked,manuscriptReadiness:'not-ready'}),false);assert.equal(isSafeChapterMetadata({...linked,manuscriptReadyFile:'../private.docx'}),false);
});
test('dashboard keeps settled, explicit readiness and submission history separate',()=>{
 const entries=[
  {...chapter,id:'CH01',editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const},
  {...chapter,id:'CH02',editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const,manuscriptReadiness:'ready' as const},
  {...chapter,id:'CH03',editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const,manuscriptReadiness:'not-ready' as const},
  {...chapter,id:'CH04',editorialWorkScope:'contributor' as const,editorialWorkStatus:'open' as const,manuscriptReadiness:'ready' as const},
  {...chapter,id:'CH00',editorialWorkScope:'introduction' as const,editorialWorkStatus:'not-started' as const},
 ];
 const before=JSON.stringify(entries);
 const html=renderToStaticMarkup(<Dashboard chapters={entries} onOpenChapter={()=>{}} onViewChapters={()=>{}} />);
 assert.match(html,/including the introduction/);assert.match(html,/Editorial work<\/h2>/);
 assert.match(html,/Eligible from settled editorial work/);
 assert.match(html,/Review publisher readiness for CH03: Fictional.*Editorial work settled · Marked not ready/);
 assert.match(html,/Review publisher readiness for CH04: Fictional.*Marked ready · Editorial work unfinished/);
 assert.match(html,/CH02: Fictional/);assert.match(html,/Approved Word file still needed/);
 assert.doesNotMatch(html,/CH01: Fictional<\/button> — Ready for publisher submission/);
 assert.equal(JSON.stringify(entries),before);
});
test('CSV matches project, identity and contributor and never overwrites or infers unknown',()=>{
 assert.equal(planReadiness(row('ready'),project,[chapter])[0].outcome,'update');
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
