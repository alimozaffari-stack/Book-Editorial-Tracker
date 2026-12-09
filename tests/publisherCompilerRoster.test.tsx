import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import CompileManuscriptModal from '../src/components/CompileManuscriptModal';
import {createChapter} from '../src/utils/chapterImport';
import type { Chapter, PublisherEvent } from '../src/types';

test('publisher compiler distinguishes the submitted roster from other accepted chapters', () => {
  const accepted = (id: string): Chapter => ({ ...createChapter({id, title: id, contributorName: 'Editor'}), editorialWorkScope:'contributor', editorialWorkStatus:'settled', publisherManuscriptAcceptance:'accepted' });
  const chapters = [accepted('CH00'), accepted('CH03')];
  const events: PublisherEvent[] = [{kind:'first-submission', round:1, chapterIds:['CH03'], note:'', effectiveOn:'', recordedBy:'Editor', recordedAt:'2026-12-09T00:00:00Z', snapshot:[{chapterId:'CH03',title:'CH03',file:'',sha256:''}]}];
  const html=renderToStaticMarkup(<CompileManuscriptModal chapters={chapters} publisherEvents={events} projectName="Synthetic" onClose={()=>{}}/>);
  assert.ok(html.includes('1 accepted chapter in the recorded submission'), 'compiler should identify the scope of the count');
  assert.ok(!html.includes('2 accepted for publisher manuscript'), 'unsubmitted chapters must stay outside this export');
});
