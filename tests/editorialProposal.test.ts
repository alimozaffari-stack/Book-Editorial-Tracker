import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planProposal} from '../src/domain/editorialProposal';
import type {Chapter} from '../src/types';
const chapter = {id:'X1', contributorName:'Fictional Author', editorialWorkStatus:'open', editorialWorkScope:'contributor'} as Chapter;
const row = {id:'X1', contributor:'Fictional Author', field:'editorialNextAction', value:'editor-update', evidence:'Editor requested changes.'};
const plan = (ch:Chapter, entries:unknown[]= [row]) => planProposal({version:1,projectId:'book',entries},'book',[ch]);
test('legacy proposal fills only an absent field after review and repeat is unchanged',()=>{
  assert.equal(plan(chapter)[0].outcome,'update');
  assert.equal(plan({...chapter, editorialNextAction:'editor-update', editorialActionNote:row.evidence})[0].outcome,'unchanged');
  assert.equal(plan({...chapter, editorialNextAction:'editor-update', editorialActionNote:'Different instruction'})[0].outcome,'conflict');
  assert.equal(plan({...chapter, editorialNextAction:'revision'})[0].outcome,'conflict');
});
test('refuses mismatches, duplicate entries and unsupported fields',()=>{
  assert.throws(()=>plan(chapter,[{...row,contributor:'Other'}]));
  assert.throws(()=>plan(chapter,[row,row]));
  assert.throws(()=>plan(chapter,[{...row,field:'publisherSubmission'}]));
  assert.throws(()=>planProposal({version:1,projectId:'other',entries:[row]},'book',[chapter]));
});
test('settled readiness requires explicit proposal and preserves an explicit conflict',()=>{
  const settled={...chapter,editorialWorkStatus:'settled' as const};
  const ready={...row,field:'manuscriptReadiness',value:'ready'};
  assert.equal(plan(settled,[ready])[0].outcome,'update');
  assert.equal(plan({...settled,manuscriptReadiness:'not-ready'},[ready])[0].outcome,'conflict');
  assert.equal(plan(chapter,[ready])[0].outcome,'conflict');
});
