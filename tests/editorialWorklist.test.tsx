import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Dashboard } from '../src/components/Dashboard';
import { createChapter } from '../src/utils/chapterImport';
import { isSafeChapterMetadata } from '../src/domain/chapterValidation';
import { deriveChapterProgress } from '../src/domain/chapterProgress';

const chapter = () => createChapter({id:'CH01',title:'Fictional',contributorName:'Example'});
test('work status is explicit and leaves production stages unchanged', () => {
  const original = {...chapter(),feedbackSent:'Yes'};
  const changed = {...original,editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const};
  assert.equal(deriveChapterProgress(original).currentStage.key, 'feedback-sent');
  assert.equal(deriveChapterProgress(changed).currentStage.key, 'feedback-sent');
  assert.equal(original.editorialWorkStatus, undefined);
  assert.equal(isSafeChapterMetadata(changed), true);
  assert.equal(isSafeChapterMetadata({...changed,editorialWorkStatus:'other' as never}), false);
});
test('dashboard separates reviewed work from unclassified and introduction', () => {
  const entries = [
    {...chapter(),id:'CH01',editorialWorkScope:'contributor' as const,editorialWorkStatus:'settled' as const},
    {...chapter(),id:'CH02',editorialWorkScope:'contributor' as const,editorialWorkStatus:'open' as const},
    {...chapter(),id:'CH00',editorialWorkScope:'introduction' as const,editorialWorkStatus:'not-started' as const},
    {...chapter(),id:'CH03'},
  ];
  const html=renderToStaticMarkup(<Dashboard chapters={entries} onOpenChapter={()=>{}} onViewChapters={()=>{}} />);
  const visibleWork = html.split('aria-label="Publisher readiness"')[0];
  assert.match(visibleWork, /Editorial work<\/h2>/);
  assert.match(visibleWork, /1 contributor chapter marked settled/);
  assert.match(visibleWork, /Introduction · <button[^>]*>CH00[^<]*<\/button> · Not started/);
  assert.match(visibleWork, /1 chapter needs editorial classification/);
  assert.match(visibleWork, /CH03/);
});
