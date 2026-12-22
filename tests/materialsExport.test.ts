import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMaterialsExport } from '../src/domain/materialsExport';
import type { Chapter } from '../src/types';

const evidence = 'Permissions/licence.pdf';
const figure = { id: 'f', kind: 'figure' as const, label: 'Figure 2.1', caption: '<Hill> & trees', credit: 'A. Author', reference: 'Images/a.png', permissionStatus: 'granted' as const, permissionReference: evidence, permissionNotes: '=1+1' };
const chapters = [
  { id: 'CH10', title: 'No records' },
  { id: 'CH2', title: 'Landscape', contributorName: 'A. Author', indexingTermsSubmitted: 'Yes', submissions: [{stage:'final-manuscript', state:'active', sourceRelativePath:'Chapters/final.docx'}],
    materials: [
      figure,
      {...figure, id:'p', kind:'photo', label:'Photo 2.2', permissionStatus:'pending', permissionReference:'', reference:''},
      {...figure, id:'t', kind:'table', label:'Table 2.1', permissionStatus:'not-required', permissionReference:'', caption:'Numbers'},
    ],
    contributorDeclarations: [{ id:'c', contributor:'A. Author', reference:'Declarations/author.pdf' }],
  },
] as Chapter[];

test('the two publisher lists are separate, preserve the labels, and omit private evidence', () => {
  const figures = buildMaterialsExport(chapters, 'figures');
  const tables = buildMaterialsExport(chapters, 'tables');
  assert.match(figures.filename, /list-of-figures\.doc$/);
  assert.match(figures.contents, /Figure 2\.1/);
  assert.match(figures.contents, /Photo 2\.2/);
  assert.match(figures.contents, /&lt;Hill&gt; &amp; trees/);
  assert.doesNotMatch(figures.contents, /Table 2\.1|licence\.pdf|author\.pdf|Images\/a\.png/);
  assert.match(tables.contents, /Table 2\.1/);
  assert.doesNotMatch(tables.contents, /Photo 2\.2|Figure 2\.1/);
});

test('permissions and contributor declarations remain separate; spreadsheet cells are treated as text', () => {
  const { contents } = buildMaterialsExport(chapters, 'permissions');
  assert.match(contents, /Rights-holder permission,Figure,Figure 2\.1,Granted,Permissions\/licence\.pdf,'=1\+1/);
  assert.match(contents, /Rights-holder permission,Photo,Photo 2\.2,Pending,,/);
  assert.match(contents, /Contributor declaration,,,,Declarations\/author\.pdf/);
  assert.doesNotMatch(contents, /Images\/a\.png|<Hill>/);
});

test('checklist includes every chapter, links recorded files, and marks missing item details and evidence distinctly', () => {
  const { contents } = buildMaterialsExport(chapters, 'checklist');
  assert.match(contents, /CH2,Landscape,A\. Author,Chapter,/);
  assert.match(contents, /Chapters\/final\.docx/);
  assert.match(contents, /Images\/a\.png/);
  assert.match(contents, /Photo,Photo 2\.2,No file recorded/);
  assert.match(contents, /Permissions\/licence\.pdf/);
  assert.match(contents, /CH10,No records,,Chapter,/);
  assert.match(contents, /No items recorded/);
  assert.ok(contents.indexOf('CH2,') < contents.indexOf('CH10,'));
});

test('empty exports explain what was not recorded without claiming that nothing is required', () => {
  assert.match(buildMaterialsExport([], 'figures').contents, /No figures or photos recorded/);
  assert.match(buildMaterialsExport(chapters.slice(0, 1), 'permissions').contents, /No contributor declaration recorded/);
});

test('permissions formats preserve order, evidence and declarations and escape imported data', () => {
  const book = [...chapters, {...chapters[0], id:'CH11', title:'<b> & |'}];
  for (const [kind, ext] of [['permissions','csv'], ['permissionsMarkdown','md'], ['permissionsWord','doc']] as const) {
    const {filename, contents, mimeType} = buildMaterialsExport(book,kind);
    assert.equal(filename, 'permissions-register.'+ext);
    assert.ok(contents.indexOf('CH2') < contents.indexOf('CH10'));
    for (const value of [evidence, 'Declarations/author.pdf', 'No contributor declaration recorded', 'Photo 2.2']) assert.ok(contents.includes(value));
    if (ext === 'csv') assert.match(contents, /'=1\+1/);
    else assert.ok(contents.includes('&lt;b&gt; &amp;'));
    if (ext === 'doc') assert.match(mimeType, /msword/);
    if (ext === 'md') assert.ok(contents.startsWith('# Permissions register'));
  }
});
