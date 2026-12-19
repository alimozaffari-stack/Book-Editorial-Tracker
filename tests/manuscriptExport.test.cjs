const assert = require('node:assert/strict');
const test = require('node:test');
const JSZip = require('jszip');
const {
  buildDocx,
  buildSourceArchive,
  extractDocxText,
  markdownForSections,
} = require('../electron/manuscript-compiler.cjs');

const section = {
  id: 'CH01', title: 'A chapter', contributorName: 'A. Writer', contributorEmail: 'writer@example.test',
  institutionalAffiliation: 'University', stageLabel: 'Revision 02', effectiveOn: '2026-08-01',
  abstractText: 'A short abstract.', paragraphs: ['First paragraph.', 'Second & final paragraph.'],
};

test('Markdown refuses inherited hidden styles and alternate Word representations', async () => {
  for (const hidden of [true, false]) {
    const zip = await JSZip.loadAsync(await buildDocx('Source', [section], {}));
    const xml = await zip.file('word/document.xml').async('string');
    const run = '<w:r><w:rPr><w:rStyle w:val="Private"/></w:rPr><w:t>Private note</w:t></w:r>';
    if (hidden) zip.file('word/styles.xml', '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="character" w:styleId="Private"><w:rPr><w:vanish/></w:rPr></w:style></w:styles>');
    const choice = '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice>' + run + '</mc:Choice><mc:Fallback>' + run + '</mc:Fallback></mc:AlternateContent>';
    zip.file('word/document.xml', xml.replace('<w:body>', '<w:body><w:p>' + (hidden ? run : choice) + '</w:p>'));
    await assert.rejects(extractDocxText(await zip.generateAsync({type:'nodebuffer'})), /hidden|alternate/i);
  }
});

test('includes only selected biographies and keeps them separate from abstracts and source bytes', async () => {
  const raw = await buildDocx('Source', [section], {});
  const chapters = [{ ...section, bioText: 'Biography line one.\nSecond paragraph.' }, { ...section, id: 'CH02', bioText: '' }];
  const opts = { publisher: true, includeContents: true, includeAbstracts: true };
  const text = await extractDocxText(await buildDocx('Book', chapters.map(c => ({ ...c, sourceBytes: raw })), opts));
  assert.deepEqual(text.slice(text.indexOf('Contributor biographies')), ['Contributor biographies', 'CH01: A chapter — A. Writer', 'Biography line one.', 'Second paragraph.']);
  assert.doesNotMatch(markdownForSections('Book', [section], opts), /Contributor biographies/);
  const archive = await JSZip.loadAsync(await buildSourceArchive('Book', chapters.map(c=>({ section:c,sourceFileName:'source.docx',bytes:raw })),opts));
  assert.match(await archive.file('contributor-biographies.md').async('string'), /Second paragraph/);
  assert.doesNotMatch(await archive.file('chapter-abstracts.md').async('string'), /Biography line one/);
});

test('working draft Word layouts place selected material in the requested order without contact metadata', async () => {
  const item={...section,bioText:'Author biography'};
  for(const layout of ['grouped','chapter']){
    const lines=await extractDocxText(await buildDocx('Book',[item],{wordLayout:layout,wordBylines:true,includeContents:true,includeAbstracts:true,biographyHeading:'About the authors'}));
    const order = ['Table of contents', ...(layout==='grouped'?['About the authors','Author biography','Chapter abstracts',item.abstractText,item.contributorName]:[item.contributorName,'Author biography',item.institutionalAffiliation,item.abstractText]), 'Manuscript','First paragraph.'];
    let last=-1;
    for(const label of order){const i=lines.indexOf(label);assert.ok(i>last,layout+' '+label);last=i;}
    assert.ok(!lines.join(' ').includes(item.contributorEmail));
  }
});

test('generates readable Markdown and a valid minimal DOCX', async () => {
  const markdown = markdownForSections('Test Book', [section], { includeMetadata: true, includeAbstracts: true });
  assert.match(markdown, /# Test Book/);
  assert.match(markdown, /Second & final paragraph\./);

  const docx = await buildDocx('Test Book', [section], { includeMetadata: true, includeAbstracts: true });
  const zip = await JSZip.loadAsync(docx);
  assert.ok(zip.file('[Content_Types].xml'));
  assert.ok(zip.file('word/document.xml'));
  const extracted = await extractDocxText(docx);
  assert.deepEqual(extracted.slice(-2), ['First paragraph.', 'Second & final paragraph.']);
});

test('builds a source archive with safe chapter paths and optional companion files', async () => {
  const archive = await buildSourceArchive('Test Book', [{
    section,
    sourceFileName: '../unsafe.docx',
    bytes: Buffer.from('source'),
  }], { includeMetadata: true, includeAbstracts: true });
  const zip = await JSZip.loadAsync(archive);
  assert.ok(zip.file('CH01/unsafe.docx'));
  assert.ok(zip.file('manuscript-metadata.json'));
  assert.ok(zip.file('chapter-abstracts.md'));
});

test('publisher contents and bylines use chapter order across Word, Markdown and source ZIP', async () => {
  const items = [section, { ...section, id: 'CH02', title: 'Two & More', contributorName: '' }];
  const raw = await buildDocx('Source', [section], {});
  for (const includeContents of [true, false]) {
    const options = { publisher: true, includeContents, includeMetadata: false };
    const word = await buildDocx('Volume', items.map(s => ({ ...s, sourceBytes: raw })), options);
    const body = await extractDocxText(word);
    assert.equal(body.includes('Table of contents'), includeContents);
    assert.equal(body.includes('CH01: A chapter — A. Writer'), includeContents);
    const start = body.indexOf('CH01: A chapter');
    assert.ok(start > 0);
    assert.equal(body[start + 1], 'A. Writer');
    if (includeContents) assert.deepEqual(body.slice(2,4), ['CH01: A chapter — A. Writer', 'CH02: Two & More']);
    const md = markdownForSections('Volume', items, options);
    assert.equal(md.includes('## Table of contents'), includeContents);
    assert.match(md, /## CH01: A chapter\n\nA\. Writer\n/);
    assert.match(md, /## CH02: Two & More\n### Manuscript/);
    assert.doesNotMatch(md, /writer@example|Affiliation|undefined/);
    const archive = await JSZip.loadAsync(await buildSourceArchive('Volume', items.map(s => ({section:s,sourceFileName:'chapter.docx',bytes:raw})), options));
    assert.equal(!!archive.file('table-of-contents.md'),includeContents);
    assert.deepEqual(await archive.file('CH02/chapter.docx').async('nodebuffer'),raw);
    const index = JSON.parse(await archive.file('manuscript-metadata.json').async('string'));
    assert.deepEqual(index.chapters.map(c=>c.contributorName),['A. Writer','']);
    assert.equal('contributorEmail' in index.chapters[0],false);
  }
});
