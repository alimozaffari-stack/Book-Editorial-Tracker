const crypto = require('node:crypto');
const JSZip = require('jszip');
const { combineDocx, inspectWordPackage } = require('./ooxml-combine.cjs');

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function extractDocxText(bytes) {
  const document = await inspectWordPackage(bytes, { markdown: true });
  const namespace = document.namespaceURI;
  const fields = [];
  const output = [];
  let line = '';
  const nodes = document.getElementsByTagName('*');
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes.item(i);
    if (el.namespaceURI !== namespace) continue;
    const tag = el.localName;
    if (tag === 'vanish' || tag === 'webHidden') throw new Error('Check hidden Word text before exporting Markdown.');
    if (tag === 'p') {
      if (line.trim()) output.push(line.trim());
      line = '';
    } else if (tag === 'fldChar') {
      const kind = el.getAttributeNS(namespace, 'fldCharType');
      if (kind === 'begin') fields.push('instruction');
      else if (kind === 'separate' && fields.at(-1) === 'instruction') fields[fields.length - 1] = 'result';
      else if (kind === 'end' && fields.length) fields.pop();
      else throw new Error('Ambiguous Word field. Check the original document.');
    } else if (!fields.includes('instruction')) {
      if (tag === 't') {
        if (el.getElementsByTagName('*').length) throw new Error('Cannot inspect nested Word text.');
        line += el.textContent;
      } else if (tag === 'tab') line += '\t';
      else if (tag === 'br' || tag === 'cr') line += '\n';
    }
  }
  if (fields.length) throw new Error('Unclosed Word field. Check the original document.');
  if (line.trim()) output.push(line.trim());
  return output;
}

function contentsEntry(section) {
  return `${section.id}: ${section.title}${section.contributorName ? ' — ' + section.contributorName : ''}`;
}

function markdownContents(sections) {
  return ['## Table of contents', '', ...sections.map(section => '- ' + contentsEntry(section)), ''];
}

function biographyLines(sections) {
  const bios = sections.filter(s => s.bioText?.trim());
  return bios.length ? ['## Contributor biographies', '', ...bios.flatMap(s => ['### ' + contentsEntry(s), '', s.bioText.trim(), ''])] : [];
}

function markdownForSections(projectName, sections, options) {
  const lines = [`# ${projectName || 'Compiled manuscript'}`, ''];
  if (options.includeMetadata) lines.push(`_Compiled ${new Date().toISOString()}_`, '');
  if (options.includeContents) lines.push(...markdownContents(sections));
  for (const section of sections) {
    lines.push(`## ${section.id}: ${section.title}`);
    if (options.publisher && section.contributorName) lines.push('', section.contributorName, '');
    if (options.includeMetadata) {
      if (!options.publisher && section.contributorName) lines.push(`**Contributor:** ${section.contributorName}`);
      if (section.contributorEmail) lines.push(`**Email:** ${section.contributorEmail}`);
      if (section.institutionalAffiliation) lines.push(`**Affiliation:** ${section.institutionalAffiliation}`);
      lines.push(`**Source stage:** ${section.stageLabel}`);
      if (section.effectiveOn) lines.push(`**Effective date:** ${section.effectiveOn}`);
      lines.push('');
    }
    if (options.includeAbstracts && section.abstractText) {
      lines.push('### Abstract', '', section.abstractText.trim(), '');
    }
    lines.push('### Manuscript', '', section.paragraphs.join('\n\n'), '');
  }
  lines.push(...biographyLines(sections));
  return `${lines.join('\n').trim()}\n`;
}

function paragraph(text, style, pageBreakBefore = false) {
  const properties = style || pageBreakBefore
    ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${pageBreakBefore ? '<w:pageBreakBefore/>' : ''}</w:pPr>`
    : '';
  return `<w:p>${properties}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function paragraphsFromText(text, style) {
  return String(text ?? '').split(/\r?\n/).map(line => paragraph(line, style)).join('');
}

function documentXml(projectName, sections, options) {
  if (options.profile) {
    const items = [];
    if (options.includeContents) items.push(paragraph('Table of contents', 'Berghahn-Heading1'),
      ...sections.map(s=>paragraph(contentsEntry(s), 'Berghahn-ToC')), '<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    for (const s of sections) items.push(paragraph(s.paragraphs[0]));
    return '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+items.join('')+'</w:body></w:document>';
  }
  const body = [paragraph(projectName || 'Compiled manuscript', 'Title')];
  if (options.includeContents) body.push(paragraph('Table of contents', 'Heading2'), ...sections.map(section => paragraph(contentsEntry(section))));
  const grouped = options.wordLayout === 'grouped', inline = options.wordLayout === 'chapter';
  const bioTitle = options.biographyHeading || 'Contributor biographies';
  const biographies = sections.filter(s => s.bioText?.trim());
  if (grouped && biographies.length) {
    body.push(paragraph(bioTitle, 'Heading1', true));
    for (const s of biographies) {
      body.push(paragraph(contentsEntry(s), 'Heading2'), paragraphsFromText(s.bioText.trim()));
      if (s.institutionalAffiliation) body.push(paragraph(s.institutionalAffiliation));
    }
  }
  const abstracts = sections.filter(s => s.abstractText?.trim());
  if (grouped && options.includeAbstracts && abstracts.length) {
    body.push(paragraph('Chapter abstracts', 'Heading1', true));
    for (const s of abstracts) body.push(paragraph(contentsEntry(s), 'Heading2'), paragraphsFromText(s.abstractText));
  }
  sections.forEach((section, index) => {
    body.push(paragraph(`${section.id}: ${section.title}`, 'Heading1', grouped || options.includeContents || index > 0));
    if ((options.wordBylines || options.publisher) && section.contributorName) body.push(paragraph(section.contributorName));
    if (inline && section.bioText?.trim()) body.push(paragraph('Contributor biography', 'Heading2'), paragraphsFromText(section.bioText.trim()));
    if (inline && section.institutionalAffiliation) body.push(paragraph(section.institutionalAffiliation));
    if (options.includeMetadata) {
      if (!options.publisher && !options.wordBylines && section.contributorName) body.push(paragraph(`Contributor: ${section.contributorName}`));
      if (section.contributorEmail) body.push(paragraph(`Email: ${section.contributorEmail}`));
      if (!inline && section.institutionalAffiliation) body.push(paragraph(`Affiliation: ${section.institutionalAffiliation}`));
      body.push(paragraph(`Source stage: ${section.stageLabel}`));
      if (section.effectiveOn) body.push(paragraph(`Effective date: ${section.effectiveOn}`));
    }
    if (!grouped && options.includeAbstracts && section.abstractText) {
      body.push(paragraph('Abstract', 'Heading2'), paragraphsFromText(section.abstractText));
    }
    body.push(paragraph('Manuscript', 'Heading2'));
    section.paragraphs.forEach(text => body.push(paragraph(text)));
  });
  if (!grouped && !inline && biographies.length) {
    body.push(paragraph(bioTitle, 'Heading1', true));
    for (const s of biographies) body.push(paragraph(contentsEntry(s), 'Heading2'), paragraphsFromText(s.bioText.trim()));
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
}

async function buildPlainDocx(projectName, sections, options) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  zip.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style></w:styles>');
  zip.file('word/document.xml', documentXml(projectName, sections, options));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function buildDocx(projectName, sections, options = {}) {
  if (options.profile) {
    if (!options.templateBytes || !sections.length || options.includeMetadata ||
        !['chapter','volume'].includes(options.profile) || (options.profile==='chapter' && sections.length!==1))
      throw new Error('Choose one chapter for chapter preparation, or the manuscript template for a volume. Turn off internal metadata.');
    options.report = [];
    for (const s of sections) {
      try { await inspectWordPackage(s.sourceBytes); }
      catch (error) { throw new Error(s.id + ': ' + error.message); }
    }
  }
  if (!sections.some(section => section.sourceBytes)) {
    return buildPlainDocx(projectName, sections, options);
  }
  if (!sections.every(section => section.sourceBytes)) {
    throw new Error('Every combined Word chapter requires its original DOCX bytes.');
  }
  // Keep generated headings, abstracts and metadata, but replace each marker with
  // the original chapter's OOXML body (and its linked parts), not extracted text.
  const scaffold = documentXml(projectName, sections.map((section, index) => ({
    ...section,
    paragraphs: [`BET_COMPILE_MARKER_${index}`],
  })), options);
  const base = options.templateBytes || await buildPlainDocx(projectName, [], options);
  return combineDocx(base, scaffold, sections.map(section => ({ bytes: section.sourceBytes })), {
    usePlainLayout: !options.templateBytes,
    editorial: options.profile ? {...options,sections,projectName} : undefined,
  });
}

function safeFileName(value, fallback) {
  const baseName = String(value ?? '').split(/[\\/]/).pop() ?? '';
  const name = baseName.replace(/[<>:"|?*\x00-\x1F]/g, '_').replace(/^\.+/, '').trim();
  return name || fallback;
}

async function buildSourceArchive(projectName, sources, options) {
  const zip = new JSZip();
  const seenPaths = new Set();
  const manifestChapters = [];
  sources.forEach((item, index) => {
    const entryPath = `${safeFileName(item.section.id, 'chapter')}/${safeFileName(item.sourceFileName, 'source.docx')}`;
    const collisionKey = entryPath.toLowerCase();
    if (seenPaths.has(collisionKey)) {
      throw new Error(`Duplicate archive entry path: ${entryPath}`);
    }
    seenPaths.add(collisionKey);
    zip.file(entryPath, item.bytes);
    manifestChapters.push({
      sequence: index + 1,
      id: item.section.id,
      title: item.section.title,
      entryPath,
      bytes: item.bytes.length,
      sha256: crypto.createHash('sha256').update(item.bytes).digest('hex'),
      contributorName: item.section.contributorName,
      contributorEmail: item.section.contributorEmail,
      institutionalAffiliation: item.section.institutionalAffiliation,
      stage: item.section.stage,
      roundNumber: item.section.roundNumber,
      effectiveOn: item.section.effectiveOn,
    });
  });
  const bios = biographyLines(sources.map(item => item.section));
  if (bios.length) zip.file('contributor-biographies.md', bios.join('\n'));
  if (options.includeContents) zip.file('table-of-contents.md', markdownContents(sources.map(item => item.section)).join('\n'));
  if (options.includeMetadata || options.publisher) {
    zip.file('manuscript-metadata.json', JSON.stringify({
      projectName,
      compiledAt: new Date().toISOString(),
      chapters: options.includeMetadata ? manifestChapters : manifestChapters.map(({sequence,id,title,entryPath,contributorName}) => ({sequence,id,title,entryPath,contributorName})),
    }, null, 2));
  }
  if (options.includeAbstracts) {
    const abstractSections = sources.filter(({ section }) => section.abstractText).map(({ section }) => section);
    if (abstractSections.length) zip.file('chapter-abstracts.md', markdownForSections(projectName, abstractSections.map(section => ({ ...section, bioText: undefined, paragraphs: [] })), { includeMetadata: false, includeAbstracts: true }).replace(/### Manuscript\n*/g, ''));
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = {
  buildDocx,
  buildSourceArchive,
  extractDocxText,
  markdownForSections,
};
