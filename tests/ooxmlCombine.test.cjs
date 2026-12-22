'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const JSZip = require('jszip');
const { combineDocx } = require('../electron/ooxml-combine.cjs');
const { buildDocx } = require('../electron/manuscript-compiler.cjs');
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const P = 'http://schemas.openxmlformats.org/package/2006/relationships';
const pic = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==', 'base64');
const sect = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>';
const body = inner => `<?xml version="1.0"?><w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${inner}${sect}</w:body></w:document>`;
const relationship = (id,type,target) => `<Relationship Id="rId${id}" Type="${R}/${type}" Target="${target}"/>`;
const rels = text => `<?xml version="1.0"?><Relationships xmlns="${P}">${text}</Relationships>`;
const styles = label => `<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="Custom"><w:name w:val="${label}"/><w:basedOn w:val="Normal"/></w:style></w:styles>`;
const nums = '<w:numbering xmlns:w="'+W+'"><w:abstractNum w:abstractNumId="0"><w:nsid w:val="00000001"/><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num></w:numbering>';
const note = (type,id,text,withImage=false) => `<w:${type} w:id="${id}"><w:p><w:r><w:t>${text}</w:t></w:r>${withImage?'<w:r><w:drawing><a:blip r:embed="rId3"/></w:drawing></w:r>':''}</w:p></w:${type}>`;
const notes = (type,content)=> `<w:${type}s xmlns:w="${W}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}">${content}</w:${type}s>`;
const contentTypes = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`;
async function source(index, opts={}){
 const z = new JSZip(); z.file('[Content_Types].xml',contentTypes); z.file('_rels/.rels', rels('<Relationship Id="rId1" Type="'+R+'/officeDocument" Target="word/document.xml"/>'));
 const parts = `<w:p><w:pPr><w:pStyle w:val="Custom"/><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>List ${index}</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r><w:r><w:endnoteReference w:id="1"/></w:r></w:p>`;
 const bullet = `<w:p><w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Bullet ${index}</w:t></w:r></w:p>`;
 const table = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Table ${index}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;
 const img = `<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture"/><a:blip r:embed="rId2"/></wp:inline></w:drawing></w:r></w:p>`;
 const anchor = `<w:p><w:hyperlink r:id="rId3"><w:r><w:t>Link ${index}</w:t></w:r></w:hyperlink></w:p>`;
 z.file('word/document.xml',body(parts+bullet+table+img+anchor+(opts.altChunk?'<w:altChunk r:id="rId99"/>':'')));
 z.file('word/styles.xml',styles('List style '+index)); z.file('word/numbering.xml',nums);
 z.file('word/_rels/document.xml.rels',rels(relationship(1,'styles','styles.xml')+relationship(2,'image','media/image1.png')+`<Relationship Id="rId3" Type="${R}/hyperlink" Target="https://example.org/?a=1&amp;b=2" TargetMode="External"/>`));
 z.file('word/media/image1.png',pic);
 z.file('word/footnotes.xml',notes('footnote',note('footnote',-1,'separator')+note('footnote',0,'continuation')+note('footnote',1,'Foot '+index, true)));
 z.file('word/endnotes.xml',notes('endnote',note('endnote',-1,'separator')+note('endnote',0,'continuation')+note('endnote',1,'End '+index)));
 z.file('word/_rels/footnotes.xml.rels',rels(relationship(3,'image','media/image1.png')));
 if(opts.macro)z.file('word/vbaProject.bin','BAD');
 return z.generateAsync({type:'nodebuffer'});
}
async function template(){const z=new JSZip(); z.file('[Content_Types].xml',contentTypes.replace('wordprocessingml.document.main+xml','wordprocessingml.template.main+xml'));z.file('_rels/.rels', rels(`<Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/>`));z.file('word/document.xml',body('<w:p><w:r><w:t>EXAMPLE TEMPLATE CONTENT</w:t></w:r></w:p>').replace('12240','13000'));z.file('word/styles.xml',styles('Template'));z.file('word/_rels/document.xml.rels',rels(relationship(1,'styles','styles.xml')+relationship(2,'settings','settings.xml')));z.file('word/settings.xml',`<w:settings xmlns:w="${W}" xmlns:r="${R}"><w:attachedTemplate r:id="rId9"/></w:settings>`);z.file('word/_rels/settings.xml.rels',rels(`<Relationship Id="rId9" Type="${R}/attachedTemplate" Target="file:///Normal.dotm" TargetMode="External"/>`));return z.generateAsync({type:'nodebuffer'});}
const scaffold = body('<w:p><w:r><w:t xml:space="preserve">BET_COMPILE_MARKER_0</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">BET_COMPILE_MARKER_1</w:t></w:r></w:p>');

function count(xml,fragment){return (xml.match(new RegExp(fragment,'g'))||[]).length}

async function layoutFixture(styled) {
  const zip = await JSZip.loadAsync(await source(1));
  const marker = (kind, tag) => `<w:r>${styled ? '<w:rPr><w:rStyle w:val="Custom"/></w:rPr>' : ''}<w:${kind}${tag}/></w:r>`;
  const kinds = ['footnote', 'endnote'];
  const cells = ['Entry', 'Value'].map(text => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`).join('');
  const table = `<w:tbl>${styled ? '<w:tblPr><w:tblStyle w:val="Custom"/></w:tblPr>' : '<w:tblPr/>'}<w:tblGrid/><w:tr>${cells}</w:tr></w:tbl>`;
  zip.file('word/document.xml', body('<w:p>' + kinds.map(k => marker(k, 'Reference w:id="1"')).join('') + '</w:p>' + table));
  for (const k of kinds) {
    zip.file('word/' + k + 's.xml', notes(k, `<w:${k} w:id="1"><w:p>${marker(k,'Ref')}<w:r><w:t>Note text</w:t></w:r></w:p></w:${k}>`));
  }
  return zip.generateAsync({ type:'nodebuffer' });
}

test('plain combined Word separates bare cells and note markers, retaining source text and note IDs', async () => {
  const sourceBytes = await layoutFixture(false);
  const before = Buffer.from(sourceBytes);
  const out = await JSZip.loadAsync(await buildDocx('Trial', [{id:'CH01',title:'One',sourceBytes}]));
  assert.deepEqual(sourceBytes, before);
  const main = await out.file('word/document.xml').async('string');
  assert.match(main, /<w:tblCellMar>.*<w:left .*<w:right .*<\/w:tblCellMar>/);
  assert.equal(count(main, 'w:vertAlign w:val="superscript"'), 2);
  assert.equal(count(main, '&#160;'), 1);
  for (const kind of ['footnote','endnote']) {
    assert.ok(main.includes('<w:' + kind + 'Reference w:id="1"'));
    const xml = await out.file('word/' + kind + 's.xml').async('string');
    assert.equal(count(xml, '&#160;'), 1);
    assert.match(xml, /<w:vertAlign w:val="superscript"/);
    assert.match(xml, /<w:t>Note text<\/w:t>/);
  }
});

test('existing note spacing, authored separators and custom marks are left alone', async () => {
  const source = await JSZip.loadAsync(await layoutFixture(false));
  const main = await source.file('word/document.xml').async('string');
  source.file('word/document.xml', main.replace('<w:footnoteReference', '<w:footnoteReference w:customMarkFollows="1"')
    .replace('<w:r><w:endnoteReference', '<w:r><w:t>*,</w:t></w:r><w:r><w:endnoteReference'));
  for (const part of ['footnotes','endnotes']) {
    const name = 'word/' + part + '.xml';
    const separator = part === 'footnotes' ? '<w:tab/>' : '<w:t xml:space="preserve"> </w:t>';
    source.file(name, (await source.file(name).async('string')).replace('<w:t>Note', separator + '<w:t>Note'));
  }
  const sourceBytes = await source.generateAsync({type:'nodebuffer'});
  const out = await JSZip.loadAsync(await buildDocx('Trial', [{id:'CH01',title:'One',sourceBytes}]));
  for (const part of ['document','footnotes','endnotes']) {
    const xml = await out.file('word/' + part + '.xml').async('string');
    assert.doesNotMatch(xml, /&#160;/);
    if (part==='document') assert.match(xml, /<w:r><w:footnoteReference w:customMarkFollows="1"/);
  }
});

test('note labels keep adjoining punctuation without an inserted space', async () => {
  const source = await JSZip.loadAsync(await layoutFixture(false));
  for (const part of ['footnotes','endnotes']) {
    const name = 'word/' + part + '.xml';
    source.file(name, (await source.file(name).async('string')).replace('Note text', '. Note text'));
  }
  const sourceBytes = await source.generateAsync({type:'nodebuffer'});
  const out = await JSZip.loadAsync(await buildDocx('Trial', [{id:'CH01',title:'One',sourceBytes}]));
  for (const part of ['footnotes','endnotes']) {
    const xml = await out.file('word/' + part + '.xml').async('string');
    assert.doesNotMatch(xml, /&#160;/);
    assert.match(xml, /<w:t>\. Note text<\/w:t>/);
  }
});

test('layout preserves encoded line breaks and empty separators in the original XML', async () => {
  const source = await JSZip.loadAsync(await layoutFixture(false));
  const literal = 'one&#13;&#10;two&#x85;&#x2028;&#x2029;three';
  for (const part of ['document','footnotes','endnotes']) {
    const file = 'word/' + part + '.xml';
    const xml = await source.file(file).async('string');
    const kind = part.slice(0,-1);
    source.file(file, xml.replace('<w:p>', '\r\n<w:p>').replace('<w:t>', '<w:t>' + literal)
      .replace(`<w:${kind} w:id="1">`, `<w:${kind} w:type="separator" w:id="-1"></w:${kind}><w:${kind} w:id="1">`));
  }
  const sourceBytes = await source.generateAsync({type:'nodebuffer'});
  const out = await JSZip.loadAsync(await buildDocx('Trial', [{id:'CH01',title:'One',sourceBytes}]));
  for (const part of ['document','footnotes','endnotes']) {
    const xml = await out.file('word/' + part + '.xml').async('string');
    assert.ok(xml.includes(literal));
    assert.ok(xml.includes('w:val="superscript"'));
  }
});

test('self-closing Word separator does not consume the next note in plain or template exports', async () => {
  const source = await JSZip.loadAsync(await layoutFixture(false));
  for (const kind of ['footnote','endnote']) {
    const name = 'word/' + kind + 's.xml';
    const xml = await source.file(name).async('string');
    source.file(name, xml.replace(`<w:${kind} w:id="1">`, `<w:${kind} w:type="separator" w:id="-1"/><w:${kind} w:id="1">`));
  }
  const sourceBytes = await source.generateAsync({type:'nodebuffer'});
  for (const templateBytes of [undefined, await template()]) {
    const out = await JSZip.loadAsync(await buildDocx('Trial', [{id:'CH01',title:'One',sourceBytes}], {templateBytes}));
    for (const kind of ['footnote','endnote']) {
      const xml = await out.file('word/' + kind + 's.xml').async('string');
      assert.match(xml, /<w:t>Note text<\/w:t>/);
    }
  }
});

test('Word fallback leaves source styles and publisher templates in charge of layout', async () => {
  for (const styled of [true,false]) {
    const sourceBytes = await layoutFixture(styled);
    const output = await buildDocx('Trial', [{id:'CH01',title:'One',sourceBytes}], styled ? {} : {templateBytes:await template()});
    const out = await JSZip.loadAsync(output);
    for (const part of ['document','footnotes','endnotes']) {
      const xml = await out.file('word/' + part + '.xml').async('string');
      assert.doesNotMatch(xml, /w:tblCellMar|w:vertAlign|w:spacing|&#160;/);
      if (styled) assert.match(xml, /w:rStyle w:val="BET1_Custom"/);
      if (styled && part==='document') assert.match(xml, /w:tblStyle w:val="BET1_Custom"/);
    }
  }
});

test('preserves chapter tables, images, numbered lists and distinct footnotes/endnotes with template', async()=>{
 const bytes=await combineDocx(await template(),scaffold,[{bytes:await source(1)},{bytes:await source(2)}]);
 const z=await JSZip.loadAsync(bytes,{checkCRC32:true});
 const text=async p=>z.file(p).async('string');
 const doc=await text('word/document.xml'), foot=await text('word/footnotes.xml'), end=await text('word/endnotes.xml');
 const numbering=await text('word/numbering.xml'), styleText=await text('word/styles.xml');
 assert.equal(count(doc,'<w:tbl>'),2);
 assert.equal(count(doc,'<w:footnoteReference'),2);
 assert.match(doc,/<w:footnoteReference w:id="1"/);
 assert.match(doc,/<w:footnoteReference w:id="2"/);
 assert.match(doc,/<w:endnoteReference w:id="1"/);
 assert.match(doc,/<w:endnoteReference w:id="2"/);
 assert.match(foot,/Foot 1/);assert.match(foot,/Foot 2/);
 assert.match(end,/End 1/);assert.match(end,/End 2/);
 assert.match(doc,/w:numId w:val="1"/); assert.match(doc,/w:numId w:val="2"/);
 assert.match(numbering,/w:num w:numId="1"/);assert.match(numbering,/w:num w:numId="2"/);
 assert.match(numbering,/w:num w:numId="3"/);assert.match(numbering,/w:num w:numId="4"/);
 assert.match(doc,/Bullet 1/);assert.match(doc,/Bullet 2/);
 assert.match(styleText,/w:styleId="BET1_Custom"/);assert.match(styleText,/w:styleId="BET2_Custom"/);
 assert.ok(z.file('word/compiled/ch1/media/image1.png'));
 assert.ok(z.file('word/compiled/ch2/media/image1.png'));
 assert.match(await text('word/_rels/document.xml.rels'),/compiled\/ch1\/media\/image1.png/);
 assert.match(await text('word/_rels/document.xml.rels'),/compiled\/ch2\/media\/image1.png/);
 assert.match(await text('word/_rels/footnotes.xml.rels'),/compiled\/ch1\/media\/image1.png/);
 assert.match(await text('word/_rels/footnotes.xml.rels'),/compiled\/ch2\/media\/image1.png/);
 assert.doesNotMatch(doc,/EXAMPLE TEMPLATE CONTENT/);
 assert.match(doc,/w:w="13000"/);
 assert.doesNotMatch(await text('word/settings.xml'),/attachedTemplate/);
 assert.doesNotMatch(await text('word/_rels/settings.xml.rels'),/attachedTemplate/);
 assert.match(await text('[Content_Types].xml'),/wordprocessingml.document.main\+xml/);
});

test('rejects altChunks and macro-bearing source documents',async()=>{
 const base=await template();
 await assert.rejects(()=>source(1,{altChunk:true}).then(bytes=>combineDocx(base,scaffold,[{bytes}])),/altChunk/);
 await assert.rejects(()=>source(1,{macro:true}).then(bytes=>combineDocx(base,scaffold,[{bytes}])),/macro|vbaProject/i);
});

test('public compiler entry point combines sources without flattening them to text', async () => {
  const { buildDocx } = require('../electron/manuscript-compiler.cjs');
  const chapter = await JSZip.loadAsync(await source(1));
  const sourceXml = await chapter.file('word/document.xml').async('string');
  chapter.file('word/document.xml', sourceXml.replace('List 1', () => "Cost: $12. Literal: $' and $$"));
  const input = await chapter.generateAsync({ type: 'nodebuffer' });
  const docx = await buildDocx('Edited Book', [{
    id: 'CH01', title: 'Source chapter', stageLabel: 'Final manuscript',
    paragraphs: [], abstractText: 'Abstract prose', sourceBytes: input,
  }], { includeAbstracts: true, includeMetadata: false });
  const zip = await JSZip.loadAsync(docx);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /Edited Book/);
  assert.match(xml, /CH01: Source chapter/);
  assert.match(xml, /Abstract prose/);
  assert.ok(xml.includes("Cost: $12. Literal: $' and $$"));
  assert.doesNotMatch(xml, /BET_COMPILE_MARKER/);
  assert.match(xml, /<w:tbl>/);
  assert.match(xml, /<w:footnoteReference/);
  assert.ok(zip.file('word/compiled/ch1/media/image1.png'));
});


test('preserves paragraphs around intermediate section definitions', async () => {
  const sourceZip = await JSZip.loadAsync(await source(1));
  const original = await sourceZip.file('word/document.xml').async('string');
  const breakParagraph = '<w:p><w:pPr><w:sectPr><w:pgSz w:w="10000" w:h="18000"/></w:sectPr></w:pPr>'
    + '<w:r><w:t>Intermediate section text</w:t></w:r></w:p>';
  sourceZip.file('word/document.xml', original.replace('<w:sectPr>', breakParagraph + '<w:sectPr>'));
  const merged = await combineDocx(await template(), scaffold, [
    {bytes: await sourceZip.generateAsync({type:'nodebuffer'})},
    {bytes: await source(2)},
  ]);
  const zip = await JSZip.loadAsync(merged);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /Intermediate section text/);
  assert.match(xml, /Bullet 2/);
  assert.equal((xml.match(/<w:p\b[^>]*>/g)||[]).length, (xml.match(/<\/w:p>/g)||[]).length);
  assert.equal((xml.match(/<w:pPr\b[^>]*>/g)||[]).length, (xml.match(/<\/w:pPr>/g)||[]).length);
});

test('discards template sample notes and media but keeps a shared header image and note separators', async () => {
  const z = await JSZip.loadAsync(await template());
  z.file('word/document.xml', body('<w:p/>').replace('<w:sectPr>', '<w:sectPr><w:headerReference w:type="default" r:id="rId3"/>'));
  z.file('word/_rels/document.xml.rels', rels(relationship(1,'styles','styles.xml') +
    relationship(2,'endnotes','endnotes.xml') + relationship(3,'header','header1.xml') +
    relationship(4,'image','media/sample.png') + relationship(5,'image','media/logo.png')));
  z.file('word/header1.xml', '<w:hdr xmlns:w="'+W+'" xmlns:r="'+R+'"><w:p r:id="rId1"/></w:hdr>');
  z.file('word/_rels/header1.xml.rels', rels(relationship(1,'image','media/logo.png')));
  z.file('word/media/logo.png', pic);
  z.file('word/media/sample.png', pic);
  z.file('word/endnotes.xml', notes('endnote','<w:endnote w:type="separator" w:id="-1"/><w:endnote w:id="1"><w:p><w:r><w:t>PRIVATE SAMPLE</w:t></w:r></w:p></w:endnote>'));
  z.file('word/_rels/endnotes.xml.rels', rels('<Relationship Id="rId8" Type="'+R+'/hyperlink" Target="https://example.invalid/" TargetMode="External"/>'));
  for (const withNotes of [true, false]) {
    const bytes = withNotes ? await source(1) : await template();
    const out = await JSZip.loadAsync(await buildDocx('Test', [{id:'CH01',title:'One',sourceBytes:bytes}],
      {templateBytes:await z.generateAsync({type:'nodebuffer'})}));
    assert.ok(out.file('word/media/logo.png'));
    assert.equal(out.file('word/media/sample.png'), null);
    assert.doesNotMatch(await out.file('word/_rels/endnotes.xml.rels').async('string'), /example.invalid/);
    const end = await out.file('word/endnotes.xml').async('string');
    assert.doesNotMatch(end, /PRIVATE SAMPLE/);
    assert.match(end, /separator/);
    if (withNotes) assert.match(end, /End 1/);
  }
});

test('preview measures template structure without returning sample text and refuses unsafe input', async () => {
  const { previewWordTemplate } = require('../electron/ooxml-combine.cjs');
  const bytes = await template();
  assert.deepEqual(await previewWordTemplate(bytes), {
    paragraphs:1, styles:1, sections:1, finalSection:true, headers:0, footers:0, controls:0,
  });
  await assert.rejects(previewWordTemplate(Buffer.alloc(99)), /25 MiB/);
  const dirty = await JSZip.loadAsync(bytes);
  dirty.file('word/comments.xml','<w:comments xmlns:w="'+W+'"/>');
  await assert.rejects(previewWordTemplate(await dirty.generateAsync({type:'nodebuffer'})), /comments/);
});

async function editorialTemplate(chapter) {
  const z=await JSZip.loadAsync(await template());
  const ids=['Berghahn-ChapterTitle','Berghahn-AuthorNames','BerghahnBody','Berghahn-Heading1',
    'Berghahn-Heading2','Berghahn-Heading3','Barghahn-longquotes','Berghahn-Captions',
    'Berghahn-Bibliography','Berghahn-endnotes','Berghahn-ToC',chapter?'Berghahn-ChapterAbstracts':'Berghahn-Chapterabstract'];
  z.file('word/styles.xml','<w:styles xmlns:w="'+W+'">'+ids.map(id=>'<w:style w:type="paragraph" w:styleId="'+id+'"/>').join('')+'</w:styles>');
  z.file('word/document.xml',body(('<w:p><w:pPr>'+sect+'</w:pPr><w:r><w:t>SAMPLE</w:t></w:r></w:p>').repeat(2)));
  z.file('word/settings.xml','<w:settings xmlns:w="'+W+'"><w:endnotePr><w:pos w:val="sectEnd"/></w:endnotePr></w:settings>');
  return z.generateAsync({type:'nodebuffer'});
}

test('Berghahn chapter uses real sections and explicit styles without duplicating opening text',async()=>{
  const templateBytes=await editorialTemplate(true);
  const z=await JSZip.loadAsync(await source(1));
  const p=t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>';
  z.file('word/document.xml',body(['Title','A Writer','Introduction','Abstract art in collections.',
    'Figure 1. Photo','References','Citation.'].map(p).join('')));
  const original=await z.generateAsync({type:'nodebuffer'});
  const s={id:'CH01',title:'Title',contributorName:'A Writer',sourceBytes:original,abstractText:'Synopsis.',bioText:'Editor. '.repeat(150)};
  const opts={profile:'chapter',templateBytes,includeAbstracts:true};
  const out=await JSZip.loadAsync(await buildDocx('Book',[s],opts));
  const doc=await out.file('word/document.xml').async('string');
  assert.equal(count(doc,'<w:sectPr'),3);
  for(const text of ['Title','A Writer','Synopsis.','Author Bios'])assert.equal(count(doc,'>'+text+'<'),1);
  assert.match(doc,/Berghahn-Captions/);
  assert.match(doc,/Berghahn-ChapterAbstracts/);
  assert.doesNotMatch(doc,/SAMPLE|>Manuscript</);
  assert.match(opts.report[0].issues.join(' '),/150 words/);
  await assert.rejects(buildDocx('Book',[s,s],opts),/one chapter/);
  await assert.rejects(buildDocx('Book',[s],{...opts,profile:'volume'}),/corresponding/);
  await assert.rejects(buildDocx('Book',[s],{...opts,includeMetadata:true}),/metadata/);
});

async function mappedChapter(inner, data={}) {
  const z=await JSZip.loadAsync(await source(1));
  z.file('word/document.xml',body(inner));
  const opts={profile:'chapter',templateBytes:await editorialTemplate(true),includeAbstracts:true,includeContents:true};
  const bytes=await buildDocx('Editorial trial',[{id:'CH01',title:'First part second part',contributorName:'Example Author',
    ...data,sourceBytes:await z.generateAsync({type:'nodebuffer'})}],opts);
  const xml=await (await JSZip.loadAsync(bytes)).file('word/document.xml').async('string');
  return {xml,issues:opts.report[0].issues.join(' '),counts:opts.report[0].counts};
}

test('mapped split title precedes byline, abstract and evidence-based roles without losing emphasis',async()=>{
  const p=t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>';
  const opening=p('First part')+'\n<w:p><w:r><w:rPr><w:i/></w:rPr><w:t>Second part</w:t></w:r></w:p>';
  const result=await mappedChapter(opening+p('Introduction')+
    '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Section two</w:t></w:r></w:p>'+
    '<w:p><w:r><w:drawing/></w:r></w:p>\n'+p('Photo of harbour')+p('The sign reads:')+
    '<w:p><w:pPr><w:ind w:left="720"/></w:pPr><w:r><w:t>Quote.</w:t></w:r></w:p>'+
    p('References')+p('Work.'),{abstractText:'Synopsis.',bioText:'Author at Example University.',institutionalAffiliation:'Example University'});
  assert.match(result.xml,/First part.*<w:i\/>.*Second part.*Example Author.*Synopsis\..*Introduction/s);
  assert.equal(result.counts.title,1);
  assert.equal(result.counts.caption,1);
  assert.equal(result.counts.quote,1);
  assert.equal(result.counts.h1,5);
  assert.equal(count(result.xml,'Example University'),1);
  await assert.rejects(mappedChapter(opening.replace('<w:p><w:r><w:rPr>', '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:rPr>')),/CH01.*protected formatting/);
  await assert.rejects(mappedChapter(p('First part')+'<w:bookmarkStart w:id="3" w:name="a"/>'+p('second part')),/protected formatting/);
});

test('mapped review distinguishes byline contact details, abstract differences and distinct affiliations',async()=>{
  const content=lines=>lines.map(t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>').join('');
  const chapter=(lines,extra={})=>mappedChapter(content(['First part second part','Example Author author@example.org','Abstract',...lines]),
    {abstractText:'Summary.',bioText:'School of Art. Design research.',institutionalAffiliation:'School of Art and Design',...extra});
  const same=await chapter(['Summary.','Introduction','Body.']);
  assert.match(same.issues,/matches the saved text/);
  assert.match(same.issues,/email address/);
  assert.equal(count(same.xml,'Summary.'),1);
  assert.match(same.xml,/School of Art and Design/);
  const quote=await chapter(['Summary.”']);
  assert.match(quote.issues,/additional closing quotation/);
  assert.match(quote.xml,/Summary.”/);
  const empty=await chapter(['Introduction','Body.']);
  assert.match(empty.issues,/Empty abstract/);
  assert.ok(!empty.counts.abstract);
  assert.match((await chapter(['Summary.','Summary.'])).issues,/Repeated abstract/);
});

test('mapped contents follow source title and name variants and do not repeat private contact details',async()=>{
  const parts=lines=>lines.map(t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>').join('');
  const name=await mappedChapter(parts(['Revised source title','Ava Moss','Body.']),{contributorName:'Ava J. Moss'});
  assert.match(name.xml,/CH01: Revised source title — Ava Moss/);
  assert.doesNotMatch(name.xml,/Ava J\. Moss/);
  const mail=await mappedChapter(parts(['Revised source title','Ava Moss ava@example.org','Body.']),{contributorName:'Ava Moss'});
  assert.equal(count(mail.xml,'ava@example.org'),1);
  assert.match(mail.issues,/email address/);
  const opening=await mappedChapter(parts(['Ava Moss ava@example.org','Abstract','Text.']),{contributorName:'Ava Moss'});
  assert.match(opening.xml,/CH01: First part second part — Ava Moss</);
  assert.equal(count(opening.xml,'ava@example.org'),1);
  const numeric=await mappedChapter(parts(['First part second part','Ava Moss 100@123.45','Introduction']),{contributorName:'Ava J Moss'});
  assert.equal(count(numeric.xml,'100@123.45'),1);
  const hidden=await mappedChapter('<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>Private</w:t></w:r></w:p>'+parts(['Example Author','Body.']));
  assert.equal(count(hidden.xml,'Private'),1);
});

test('inherited hidden text blocks mapping before body or contents can expose it',async()=>{
  const z=await JSZip.loadAsync(await source(1));
  z.file('word/styles.xml',styles('Source').replace('</w:styles>',
    '<w:style w:type="paragraph" w:styleId="Normal"><w:rPr><w:vanish/></w:rPr></w:style></w:styles>'));
  z.file('word/document.xml',body('<w:p><w:pPr><w:pStyle w:val="Custom"/></w:pPr><w:r><w:t>Hidden label</w:t></w:r></w:p><w:p><w:r><w:t>Author</w:t></w:r></w:p>'));
  const opts={profile:'volume',templateBytes:await editorialTemplate(false),includeContents:true};
  await assert.rejects(buildDocx('Book',[{id:'CH01',title:'Recorded',contributorName:'Author',
    sourceBytes:await z.generateAsync({type:'nodebuffer'})}],opts),/CH01.*hide text/);
  const original=await z.file('word/styles.xml').async('string');
  z.file('word/styles.xml',original.replace('<w:vanish/>','<w:vanish w:val="0"/>'));
  assert.ok(await buildDocx('Book',[{id:'CH01',title:'Recorded',contributorName:'Author',
    sourceBytes:await z.generateAsync({type:'nodebuffer'})}],opts));
});

test('an opening Introduction is a heading even when followed by short text',async()=>{
  const z=await JSZip.loadAsync(await source(1));
  z.file('word/document.xml',body('<w:p><w:r><w:t>Introduction</w:t></w:r></w:p><w:p><w:r><w:t>A short opening.</w:t></w:r></w:p>'));
  const opts={profile:'chapter',templateBytes:await editorialTemplate(true)};
  const bytes=await buildDocx('Book',[{id:'CH01',title:'Recorded title',contributorName:'A Writer',
    sourceBytes:await z.generateAsync({type:'nodebuffer'})}],opts);
  const xml=await (await JSZip.loadAsync(bytes)).file('word/document.xml').async('string');
  assert.match(xml,/Berghahn-ChapterTitle.*Recorded title.*Berghahn-AuthorNames.*A Writer.*Berghahn-Heading1.*Introduction/s);
});

const publisherLayout=require('../electron/berghahn-layout.cjs');
function mappedNote(content,kind='endnote',custom=false) {
  const report={counts:{},issues:[]};
  const xml=publisherLayout.noteStyles(
    `<w:${kind}s xmlns:w="${W}"><w:${kind} w:id="8">${content}</w:${kind}></w:${kind}s>`,
    kind,{characterIds:['EndnoteReference','FootnoteReference'],lists:new Set(['InheritedList'])},
    new Map([['8',{report,custom}]]));
  return {xml,report};
}
const marker='<w:r><w:rPr><w:vertAlign w:val="baseline"/></w:rPr><w:endnoteRef/></w:r>';
test('publisher note typography follows the template across paragraphs, retaining emphasis and hard hyphens',()=>{
  const {xml,report}=mappedNote('<w:p><w:pPr><w:spacing w:line="240"/></w:pPr>'+marker+
    '<w:r><w:t>.</w:t></w:r><w:r><w:rPr><w:i/><w:sz w:val="17"/></w:rPr><w:t> imag</w:t><w:softHyphen/><w:t>inary</w:t></w:r></w:p>'+
    '<w:p><w:r><w:t>re-created so\u00adcial</w:t></w:r><w:hyperlink><w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:sz w:val="24"/></w:rPr><w:t>link</w:t></w:r></w:hyperlink></w:p>');
  assert.equal(count(xml,'Berghahn-endnotes'),2);
  assert.match(xml,/EndnoteReference.*endnoteRef.*<w:i\/>.*imag.*inary.*re-created social.*Hyperlink.*link/);
  assert.doesNotMatch(xml,/baseline|w:spacing|w:sz|softHyphen|<w:t>\./);
  assert.deepEqual(report.counts,{softHyphens:2,noteSeparators:1});
});
test('custom marks, spaced ellipses, mixed marker runs, hidden notes and lists stay intact',()=>{
  const note='<w:p>'+marker+'<w:r><w:t>. Text</w:t></w:r></w:p>';
  for(const text of ['. . . text','.5','... more'])assert.ok(mappedNote(note.replace('. Text',text)).xml.includes(text));
  assert.match(mappedNote(note,'endnote',true).xml,/baseline.*\. Text/);
  const split=note.replace('Text','</w:t></w:r><w:bookmarkStart w:id="4"/><w:r><w:t>. . Text');
  assert.match(mappedNote(split).xml,/>\. <\/w:t>.*bookmarkStart/);
  assert.match(mappedNote(note.replace('<w:endnoteRef/>','<w:tab/><w:endnoteRef/>')).xml,/baseline.*\. Text/);
  assert.match(mappedNote(note.replace('<w:rPr>','<w:rPr><w:vanish/>')).xml,/vanish.*baseline.*\. Text/);
  assert.match(mappedNote(note+'<w:p><w:pPr><w:pStyle w:val="InheritedList"/></w:pPr></w:p>').xml,/InheritedList/);
});
test('native footnotes remain footnotes and use the template reference',()=>{
  const {xml}=mappedNote('<w:p><w:r><w:footnoteRef/></w:r><w:r><w:t>   Note</w:t></w:r></w:p>','footnote');
  assert.match(xml,/FootnoteReference.*footnoteRef.*xml:space="preserve"> Note/);
  assert.doesNotMatch(xml,/w:endnoteRef/);
});
test('only purely typographic character inheritance is stripped',()=>{
  const ids=new Map(['size','mixed','child','numbered','listChild'].map(k=>[k,'BET1_'+k]));
  const lists=new Set();
  const styles=publisherLayout.typeOnlyStyles(`<w:styles xmlns:w="${W}">
    <w:style w:styleId="size" w:type="character"><w:rPr><w:sz w:val="17"/></w:rPr></w:style>
    <w:style w:styleId="child" w:type="character"><w:basedOn w:val="size"/></w:style>
    <w:style w:styleId="mixed" w:type="character"><w:basedOn w:val="size"/><w:rPr><w:i/></w:rPr></w:style>
    <w:style w:styleId="numbered" w:type="paragraph"><w:pPr><w:numPr/></w:pPr></w:style>
    <w:style w:styleId="listChild" w:type="paragraph"><w:basedOn w:val="numbered"/></w:style></w:styles>`,ids,lists);
  assert.deepEqual([...styles],['BET1_size','BET1_child']);
  assert.ok(lists.has('BET1_listChild'));
});

test('a bibliography paragraph with inherited numbering keeps its paragraph style',async()=>{
  const z=await JSZip.loadAsync(await source(1));
  const doc=await z.file('word/document.xml').async('string');
  const defs=await z.file('word/styles.xml').async('string');
  z.file('word/styles.xml',defs.replace('</w:styles>','<w:style w:type="paragraph" w:styleId="Steps"><w:pPr><w:numPr/></w:pPr></w:style></w:styles>'));
  z.file('word/document.xml',doc.replace('<w:body>','<w:body><w:p><w:r><w:t>References</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Steps"/></w:pPr><w:r><w:t>Numbered work</w:t></w:r></w:p>'));
  const out=await JSZip.loadAsync(await buildDocx('Book',[{id:'C1',title:'Title',sourceBytes:await z.generateAsync({type:'nodebuffer'})}],
    {profile:'volume',templateBytes:await editorialTemplate(false)}));
  assert.match(await out.file('word/document.xml').async('string'),/BET1_Steps.*Numbered work/s);
});

const paraC03=t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>';
async function compileC03(inner,extra='',template=null){
  const z=await JSZip.loadAsync(await source(1));
  z.file('word/document.xml',body(paraC03('Title')+paraC03('A Writer')+inner));
  z.file('word/styles.xml',styles('Normal').replace('</w:styles>',extra+'</w:styles>'));
  const section={id:'CH01',title:'Title',contributorName:'A Writer',sourceBytes:await z.generateAsync({type:'nodebuffer'})};
  const options={profile:'chapter',templateBytes:template||await editorialTemplate(true)};
  const result=await JSZip.loadAsync(await buildDocx('Book',[section],options));
  return {xml:await result.file('word/document.xml').async('string'),styles:await result.file('word/styles.xml').async('string'),report:options.report[0]};
}
test('mapped source defaults, names and aliases cannot override template styles or break linked IDs',async()=>{
  const z=await JSZip.loadAsync(await editorialTemplate(true));
  const defs=await z.file('word/styles.xml').async('string');
  z.file('word/styles.xml',defs.replace('</w:styles>','<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:aliases w:val="BET source style 1,Body"/></w:style></w:styles>'));
  const out=await compileC03(paraC03('A sentence.'),'<w:style w:styleId="Normal" w:type="paragraph" w:default="true"><w:name w:val="Normal"/><w:aliases w:val="Normal,Body"/><w:link w:val="Custom"/></w:style>',await z.generateAsync({type:'nodebuffer'}));
  assert.equal(count(out.styles,'w:default='),1);
  assert.equal(count(out.styles,'w:name w:val="Normal"'),1);
  assert.equal(count(out.styles,'w:aliases'),1);
  assert.match(out.styles,/BET source style 2.*BET1_Normal.*BET source style 3.*BET1_Custom/s);
});
const withNote='<w:p><w:r><w:t>Body.</w:t></w:r><w:r><w:endnoteReference w:id="1"/></w:r></w:p>';
test('terminal Endnotes heading moves once, before references or biography',async()=>{
  for(const title of ['References','Author Bios']){
    const {xml}=await compileC03(withNote+paraC03(title)+paraC03('A record.')+paraC03('Endnotes'));
    assert.equal(count(xml,'>Endnotes<'),1);
    assert.ok(xml.indexOf('>Endnotes<')<xml.indexOf('>'+title+'<'));
    assert.match(xml,/Endnotes.*sectPr/s);
  }
});
test('ambiguous, bookmarked and populated headings cannot be moved and named fields are protected',async()=>{
  const tail=paraC03('References')+paraC03('Endnotes');
  for(const input of [tail+paraC03('Text.'),paraC03('Endnotes')+tail,
    '<w:bookmarkStart w:id="5" w:name="x"/>'+paraC03('References')+'<w:bookmarkEnd w:id="5"/>'+paraC03('Endnotes')])
    await assert.rejects(compileC03(withNote+input),/Endnotes/);
  assert.throws(()=>mappedNote('<w:p><w:r><w:instrText> STYLE</w:instrText><w:instrText>REF Normal </w:instrText></w:r></w:p>'),/named styles/);
  await assert.rejects(compileC03(withNote+'<w:p><w:fldSimple w:instr="TOC \\t Custom"/></w:p>'),/named styles/);
});
test('a terminal label with an inherited page break requires review',async()=>{
  const heading=paraC03('Endnotes').replace('<w:p>','<w:p><w:pPr><w:pStyle w:val="Final"/></w:pPr>');
  const defs='<w:style w:type="paragraph" w:styleId="Final"><w:basedOn w:val="StartPage"/></w:style>'+
    '<w:style w:type="paragraph" w:styleId="StartPage"><w:pPr><w:pageBreakBefore/></w:pPr></w:style>';
  await assert.rejects(compileC03(withNote+paraC03('References')+heading,defs),/ambiguous Endnotes/);
});

test('spacer cleanup respects isolated gaps, inherited breaks and anchors',async()=>{
  const blank='<w:p><w:pPr><w:spacing w:line="480"/></w:pPr></w:p>';
  const special=blank.replace('<w:spacing','<w:pStyle w:val="Break"/><w:spacing');
  const text=paraC03('Plain text.');
  const result=await compileC03((text+blank).repeat(3)+text+special+text.repeat(8)+blank+text+'<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
    '<w:style w:type="paragraph" w:styleId="Break"><w:basedOn w:val="Parent"/></w:style><w:style w:type="paragraph" w:styleId="Parent"><w:pPr><w:pageBreakBefore/></w:pPr></w:style>');
  assert.equal(result.report.counts.spacers,3);
  assert.equal(count(result.xml,'w:line="480"'),2);
  assert.match(result.xml,/BET1_Break.*w:br w:type="page"/s);
});

test('publisher DOCX bytes and findings are reproducible without a clock dependency',async()=>{
  const templateBytes=await editorialTemplate(false);
  const sections=[{id:'C1',title:'Title',sourceBytes:await source(1)}];
  const first={profile:'volume',templateBytes},second={...first};
  const bytes=await buildDocx('Book',sections,first);
  const zip=await JSZip.loadAsync(bytes);
  for(const entry of Object.values(zip.files))assert.equal(entry.date.toISOString(),'1980-01-01T00:00:00.000Z');
  assert.deepEqual(await buildDocx('Book',sections,second),bytes);
  assert.deepEqual(first.report,second.report);
});

test('mapped volume preserves notes, lists and pictures, and never treats References as an author',async()=>{
  const opts={profile:'volume',templateBytes:await editorialTemplate(false)};
  const z=await JSZip.loadAsync(await source(1));
  const doc=await z.file('word/document.xml').async('string');
  z.file('word/document.xml',doc.replace('<w:body>','<w:body><w:p><w:r><w:t>Title</w:t></w:r></w:p><w:p><w:r><w:t>References</w:t></w:r></w:p>'));
  const out=await JSZip.loadAsync(await buildDocx('Book',[
    {id:'C1',title:'Title',contributorName:'Jane Doe',sourceBytes:await z.generateAsync({type:'nodebuffer'})},
    {id:'C2',title:'Other',sourceBytes:await source(2)}],opts));
  const result=await out.file('word/document.xml').async('string');
  assert.match(result,/Jane Doe.*References/s);
  assert.equal(count(result,'<w:endnoteReference'),2);
  assert.equal(count(result,'<w:footnoteReference'),2);
  assert.equal(count(result,'<w:drawing>'),2);
  assert.match(await out.file('word/endnotes.xml').async('string'),/Berghahn-endnotes/);
  assert.equal(opts.report.length,2);
  assert.match(opts.report[1].issues.join(' '),/footnote/);
});

test('requires clean sources and templates rather than attempting to merge annotations', async () => {
  const annotated = await JSZip.loadAsync(await source(1));
  const sourceXml = await annotated.file('word/document.xml').async('string');
  annotated.file('word/document.xml', sourceXml.replace('<w:sectPr>',
    '<w:p><w:r><w:commentReference w:id="1"/></w:r></w:p><w:sectPr>'));
  const badSource = await annotated.generateAsync({type:'nodebuffer'});
  const base = await template();
  await assert.rejects(() => combineDocx(base, scaffold, [{bytes:badSource}]), /clean manuscript/);
  const badTemplate = await JSZip.loadAsync(base);
  badTemplate.file('word/comments.xml', '<w:comments/>');
  const bytes = await badTemplate.generateAsync({type:'nodebuffer'});
  const cleanSource = await source(2);
  await assert.rejects(() => combineDocx(bytes, scaffold, [{bytes:cleanSource}]), /clean Word template/);
});

test('inspection rejects unresolved alternate-prefix revisions and incomplete XML across Word parts', async () => {
  const { inspectWordPackage } = require('../electron/ooxml-combine.cjs');
  const bytes = await source(1);
  for (const [part, marker] of [
    ['document','ins'], ['document','del'], ['footnotes','moveFrom'], ['endnotes','moveTo'],
    ['header1','pPrChange'], ['footer1','rPrChange'], ['document','tblPrChange'],
    ['numbering','numberingChange'], ['document','cellMerge'], ['document','commentRangeStart'],
    ['document','commentReference'], ['document','delText'], ['styles','sectPrChange'],
  ]) {
    const zip = await JSZip.loadAsync(bytes);
    const name = 'word/' + part + '.xml';
    const original = zip.file(name) ? await zip.file(name).async('string') : '<w:hdr xmlns:w="' + W + '"></w:hdr>';
    zip.file(name, original.replace(/<\/w:[^>]+>$/, '<other:' + marker + ' xmlns:other="' + W + '"/>$&'));
    await assert.rejects(inspectWordPackage(await zip.generateAsync({ type:'nodebuffer' })), /revision|comment/i);
  }
  for (const [part, xml] of [['comments.xml','<comments/>'], ['footer1.xml','<broken>'], ['endnotes.xml','<!DOCTYPE body><body/>']]) {
    const zip = await JSZip.loadAsync(bytes);
    zip.file('word/' + part, xml);
    await assert.rejects(inspectWordPackage(await zip.generateAsync({ type:'nodebuffer' })), /inspect|comment/i);
  }
});

test('working Markdown uses visible results and refuses deleted text and broken fields', async () => {
  const { extractDocxText } = require('../electron/manuscript-compiler.cjs');
  const zip = await JSZip.loadAsync(await source(1));
  const make = content => {
    zip.file('word/document.xml', body('<w:p><w:r>' + content + '</w:r></w:p>'));
    return zip.generateAsync({ type:'nodebuffer' });
  };
  const citation = '<w:fldChar w:fldCharType="begin"/><w:instrText>CITATION secret</w:instrText><w:fldChar w:fldCharType="separate"/><w:t>Ali &amp; Lin (2026)</w:t><w:fldChar w:fldCharType="end"/>';
  assert.deepEqual(await extractDocxText(await make(citation)), ['Ali & Lin (2026)']);
  await assert.rejects(extractDocxText(await make('<w:delText>removed</w:delText>')), /revision/i);
  await assert.rejects(extractDocxText(await make('<w:fldChar w:fldCharType="begin"/>')), /field/i);
});
