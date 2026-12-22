'use strict';

// File-only OOXML merger. Source manuscripts and Word installations are never modified or launched.
const JSZip = require('jszip');
const berghahn = require('./berghahn-layout.cjs');
const posix = require('node:path').posix;

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKGREL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const MAX_XML = 10 * 1024 * 1024;
const MAIN_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const PART_TYPES = {
  'styles.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
  'numbering.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
  'footnotes.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
  'endnotes.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml',
};

const esc = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const unesc = value => String(value).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<');
const attr = (xml, name) => new RegExp(`(?:^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}="([^"]*)"`).exec(xml)?.[1];

async function xml(zip, name, required = true) {
  const entry = zip.file(name);
  if (!entry) {
    if (required) throw new Error(`The Word document is missing ${name}.`);
    return '';
  }
  if (entry._data?.uncompressedSize > MAX_XML) throw new Error(`The Word part ${name} is too large.`);
  const value = await entry.async('string');
  if (Buffer.byteLength(value, 'utf8') > MAX_XML) throw new Error(`The Word part ${name} is too large.`);
  return value;
}

function children(xmlText, local) {
  const expression = new RegExp(`<w:${local}\\b[^>]*?(?:/>|>[\\s\\S]*?<\\/w:${local}>)`, 'g');
  return [...xmlText.matchAll(expression)].map(m => m[0]);
}

function rootOpen(text, local) {
  const result = new RegExp(`<w:${local}\\b[^>]*>`).exec(text);
  if (!result) throw new Error(`Unsupported Word XML: expected w:${local}.`);
  return result[0];
}

function innerBody(text) {
  const match = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/.exec(text);
  if (!match) throw new Error('The Word document has no supported w:body.');
  return match[1];
}

function trailingSection(body) {
  const positions = [...body.matchAll(/<w:sectPr\b/g)];
  if (!positions.length) return '';
  const tail = body.slice(positions[positions.length - 1].index);
  return /^(<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>|<w:sectPr\b[^>]*\/>)\s*$/.exec(tail)?.[1] || '';
}

function withoutTrailingSection(body) {
  const section = trailingSection(body);
  return section ? body.slice(0, body.lastIndexOf(section)).trimEnd() : body;
}

function mergeNamespaces(destination, incoming, rootName) {
  let opening = rootOpen(destination, rootName);
  const sourceOpening = rootOpen(incoming, rootName);
  const known = new Map([...opening.matchAll(/\bxmlns(?::([\w.-]+))?="([^"]+)"/g)].map(([, key, uri]) => [key || '', uri]));
  for (const [, key, uri] of sourceOpening.matchAll(/\bxmlns(?::([\w.-]+))?="([^"]+)"/g)) {
    const prefix = key || '';
    if (known.has(prefix) && known.get(prefix) !== uri) {
      throw new Error(`Conflicting XML namespace ${prefix || '(default)'} in source document.`);
    }
    if (!known.has(prefix)) {
      opening = opening.replace(/>$/, ` xmlns${prefix ? ':' + prefix : ''}="${uri}">`);
      known.set(prefix, uri);
    }
  }
  const ignorable = /\bmc:Ignorable="([^"]+)"/.exec(sourceOpening)?.[1]?.split(/\s+/) || [];
  if (ignorable.length) {
    const existing = /\bmc:Ignorable="([^"]+)"/.exec(opening)?.[1]?.split(/\s+/) || [];
    const joined = [...new Set([...existing, ...ignorable])].join(' ');
    opening = existing.length
      ? opening.replace(/\bmc:Ignorable="[^"]+"/, `mc:Ignorable="${joined}"`)
      : opening.replace(/>$/, ` mc:Ignorable="${joined}">`);
  }
  return destination.replace(rootOpen(destination, rootName), opening);
}

function replaceBody(destination, content) {
  return destination.replace(/(<w:body\b[^>]*>)[\s\S]*?(<\/w:body>)/, (_, start, end) => `${start}${content}${end}`);
}

function insertChildren(target, local, additions, before = '') {
  if (!additions) return target;
  if (before) {
    const first = new RegExp(`<w:${before}\\b`);
    if (first.test(target)) return target.replace(first, match => additions + match);
  }
  const close = `</w:${local}>`;
  if (!target.includes(close)) throw new Error(`Malformed Word ${local} part.`);
  return target.replace(close, () => additions + close);
}

function rels(text) {
  const result = new Map();
  for (const [entry] of text.matchAll(/<Relationship\b[^>]*\/?\s*>/g)) {
    const id = attr(entry, 'Id');
    const target = attr(entry, 'Target');
    const type = attr(entry, 'Type');
    if (!id || !target || !type || result.has(id)) throw new Error('Invalid or duplicate Word relationship.');
    result.set(id, { target: unesc(target), type: unesc(type), external: attr(entry, 'TargetMode') === 'External' });
  }
  return result;
}

function relXml(entries) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKGREL}">${entries.join('')}</Relationships>`;
}

function newRel(state, type, target, external = false) {
  const id = `rId${++state.next}`;
  state.entries.push(`<Relationship Id="${id}" Type="${esc(type)}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`);
  return id;
}

function relState(text) {
  const entries = [...text.matchAll(/<Relationship\b[^>]*\/?\s*>/g)].map(m => m[0]);
  const next = Math.max(0, ...entries.map(tag => Number(/^rId(\d+)$/.exec(attr(tag, 'Id') || '')?.[1] || 0)));
  return { entries, next };
}

function ensureCoreRel(state, type, target) {
  const existing = state.entries.find(item => attr(item, 'Type') === REL + '/' + type);
  return existing ? attr(existing, 'Id') : newRel(state, REL + '/' + type, target);
}

function contentTypeState(xmlText) {
  const defaults = new Map();
  const overrides = new Map();
  for (const [tag] of xmlText.matchAll(/<Default\b[^>]*\/?\s*>/g)) defaults.set(attr(tag, 'Extension')?.toLowerCase(), unesc(attr(tag, 'ContentType')));
  for (const [tag] of xmlText.matchAll(/<Override\b[^>]*\/?\s*>/g)) overrides.set(unesc(attr(tag, 'PartName')), unesc(attr(tag, 'ContentType')));
  return { defaults, overrides };
}

function setContentType(ct, path, type) {
  ct.overrides.set('/' + path, type);
}

function writeContentTypes(output, text, ct) {
  const has = contentTypeState(text);
  let additions = '';
  if (!has.defaults.has('rels')) additions += `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`;
  for (const [name, type] of ct.overrides) {
    if (has.overrides.get(name) === type) continue;
    // Replace a template's .dotx main-part override with a .docx override.
    if (has.overrides.has(name)) {
      text = text.replace(new RegExp(`<Override\\b(?=[^>]*\\bPartName="${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}")[^>]*/>`),
        `<Override PartName="${esc(name)}" ContentType="${esc(type)}"/>`);
    } else additions += `<Override PartName="${esc(name)}" ContentType="${esc(type)}"/>`;
  }
  output.file('[Content_Types].xml', text.replace('</Types>', additions + '</Types>'));
}

function changeTagAttribute(markup, tag, field, mapping) {
  if (!mapping.size) return markup;
  const expression = new RegExp(`<${tag}\\b[^>]*>`, 'g');
  const fieldExpression = new RegExp(`(\\s${field}=")[^"]+(?=")`);
  return markup.replace(expression, element => element.replace(fieldExpression, capture => {
    const original = capture.slice(field.length + 3);
    return mapping.has(original) ? ` ${field}="${mapping.get(original)}` : capture;
  }));
}

function remapStyles(markup, ids) {
  markup = changeTagAttribute(markup, 'w:style', 'w:styleId', ids);
  for (const tag of ['pStyle', 'rStyle', 'tblStyle', 'basedOn', 'next', 'link', 'styleLink', 'numStyleLink']) {
    markup = changeTagAttribute(markup, `w:${tag}`, 'w:val', ids);
  }
  return markup;
}

function remapNumbers(markup, nums, abstracts) {
  markup = changeTagAttribute(markup, 'w:num', 'w:numId', nums);
  markup = changeTagAttribute(markup, 'w:numId', 'w:val', nums);
  markup = changeTagAttribute(markup, 'w:abstractNum', 'w:abstractNumId', abstracts);
  return changeTagAttribute(markup, 'w:abstractNumId', 'w:val', abstracts);
}

function remapNotes(markup, kind, ids) {
  return changeTagAttribute(changeTagAttribute(markup, `w:${kind}`, 'w:id', ids), `w:${kind}Reference`, 'w:id', ids);
}

function remapRelations(markup, sourceRels, destination, prefix, sourceZip) {
  const mapping = new Map();
  for (const [, id] of markup.matchAll(/\b(?:r:id|r:embed|r:link|o:relid)="([^"]+)"/g)) {
    if (mapping.has(id)) continue;
    const rel = sourceRels.get(id);
    if (!rel) throw new Error(`A Word drawing or hyperlink refers to a missing relationship: ${id}.`);
    if (/(?:\/attachedTemplate|\/vbaProject)$/.test(rel.type)) throw new Error('Attached templates and macros are not supported in the combined export.');
    if (rel.external && !rel.type.endsWith('/hyperlink')) throw new Error('Externally linked media cannot be safely preserved. Embed it in the source document.');
    let target = rel.target;
    if (!rel.external) {
      const resolved = target.startsWith('/') ? target.slice(1) : posix.normalize(posix.join('word', target));
      if (!resolved.startsWith('word/') || resolved.includes('..')) throw new Error('Unsupported relationship target outside the Word package.');
      if (!sourceZip.file(resolved)) throw new Error(`The source document is missing related part ${resolved}.`);
      if (['word/styles.xml', 'word/numbering.xml', 'word/footnotes.xml', 'word/endnotes.xml'].includes(resolved)) {
        throw new Error('Unexpected structural Word part referenced from chapter content.');
      }
      target = `${prefix}/${resolved.slice('word/'.length)}`;
    }
    mapping.set(id, newRel(destination, rel.type, target, rel.external));
  }
  return markup.replace(/\b(r:id|r:embed|r:link|o:relid)="([^"]+)"/g, (whole, name, id) => `${name}="${mapping.get(id) || id}"`);
}

function noteRoot(kind) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${kind}s xmlns:w="${W}"><w:${kind} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:${kind}><w:${kind} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:${kind}></w:${kind}s>`;
}

function simpleRoot(local) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${local} xmlns:w="${W}"></w:${local}>`;
}

// Supply spacing only for bare Word structures. Keep text, note numbers,
// custom marks and explicitly formatted runs under the author's control.
function plainLayout(text) {
  if (!/<w:(?:tbl|(?:foot|end)noteRef(?:erence)?)\b/.test(text)) return text;
  // Use the DOM only to identify insertion points. Serializing the whole part
  // can normalize encoded line breaks and collapse empty note definitions.
  const doc = new DOMParser({
    locator:true, normalizeLineEndings: raw => raw,
    onError() { throw new Error('Invalid Word layout XML.'); },
  }).parseFromString(text, 'application/xml');
  const lines = [0];
  for (const br of text.matchAll(/\r\n?|\n/g)) lines.push(br.index + br[0].length);
  const edits = [];
  function insert(node, markup, emptyTableProps = false) {
    const start = lines[node.lineNumber - 1] + node.columnNumber - 1;
    if (node.prefix !== 'w' || !Number.isInteger(start) || !text.startsWith('<' + node.nodeName, start)) return;
    let end = start;
    if (emptyTableProps) {
      const empty = /<w:tblPr\s*(?:\/>|>\s*<\/w:tblPr\s*>)/y;
      empty.lastIndex = start;
      if (!empty.test(text)) return;
      end = empty.lastIndex;
    }
    edits.push({start, end, markup});
  }
  const elements = node => Array.from(node.childNodes).filter(child => child.nodeType === 1);
  const tableProps = '<w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr>';
  for (const table of Array.from(doc.getElementsByTagNameNS(W, 'tbl'))) {
    const first = elements(table)[0];
    if (!first || first.namespaceURI !== W) continue;
    if (first.localName === 'tblPr') insert(first, tableProps, true);
    else if (['tblGrid','tr'].includes(first.localName)) insert(first, tableProps);
  }
  for (const tag of ['footnoteReference','endnoteReference','footnoteRef','endnoteRef']) {
    for (const marker of Array.from(doc.getElementsByTagNameNS(W, tag))) {
      const run = marker.parentNode;
      if (run.namespaceURI !== W || run.localName !== 'r' || elements(run).length !== 1 ||
          marker.hasAttributeNS(W, 'customMarkFollows')) continue;
      insert(marker, '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>');
      // Word ignores character spacing on automatic note numbers. Supply a
      // separate nonbreaking space only where two bare runs would touch.
      let next = run.nextSibling;
      while (next?.nodeType === 3 && !next.data.trim()) next = next.nextSibling;
      if (next?.namespaceURI !== W || next.localName !== 'r') continue;
      const following = elements(next)[0];
      if (following?.namespaceURI !== W) continue;
      const touches = tag.endsWith('Ref')
        ? following.localName === 't' && /^[\p{L}\p{N}\p{Pi}\p{Ps}"']/u.test(following.textContent)
        : ['footnoteReference','endnoteReference'].includes(following.localName) &&
          !following.hasAttributeNS(W, 'customMarkFollows');
      if (touches) insert(next, '<w:r><w:t xml:space="preserve">&#160;</w:t></w:r>');
    }
  }
  if (!edits.length) return text;
  let cursor = 0;
  const result = [];
  for (const {start, end, markup} of edits.sort((a,b) => a.start - b.start)) {
    result.push(text.slice(cursor, start), markup);
    cursor = end;
  }
  return result.join('') + text.slice(cursor);
}

// Retain layout dependencies before adding source chapters. A template can have
// sample content outside its body, even when Word shows no trace of it.
async function retainTemplateLayout(zip, section) {
  const parse = text => new DOMParser({ onError() { throw new Error('Invalid template XML.'); } })
    .parseFromString(text, 'application/xml');
  const keep = new Set(['[Content_Types].xml', 'word/document.xml']);
  const queue = ['', 'word/document.xml'];
  const references = node => {
    const ids = new Set();
    for (const el of Array.from(node.getElementsByTagName('*'))) {
      for (const a of Array.from(el.attributes)) if (a.namespaceURI === REL) ids.add(a.value);
    }
    return ids;
  };
  const layout = replaceBody(await xml(zip, 'word/document.xml'), section);
  const ids = new Map([['word/document.xml', references(parse(layout))]]);
  for (const kind of ['footnote', 'endnote']) {
    const name = 'word/' + kind + 's.xml';
    if (!zip.file(name)) continue;
    const doc = parse(await xml(zip, name));
    for (const node of Array.from(doc.documentElement.childNodes)) {
      if (node.nodeType !== 1) continue;
      if (!wordNamespaces.has(node.namespaceURI) || node.localName !== kind)
        throw new Error('Use a template with standard Word note separators.');
      const type = node.getAttributeNS(node.namespaceURI, 'type');
      if (!['separator', 'continuationSeparator', 'continuationNotice'].includes(type))
        doc.documentElement.removeChild(node);
    }
    ids.set(name, references(doc));
    zip.file(name, doc.toString());
  }
  for (const owner of queue) {
    const dir = owner ? posix.dirname(owner) : '';
    const name = posix.join(dir, '_rels', posix.basename(owner) + '.rels');
    if (!zip.file(name)) continue;
    keep.add(name);
    const relationships = new Map();
    const doc = parse(await xml(zip, name));
    for (const r of Array.from(doc.documentElement.childNodes)) {
      if (r.nodeType !== 1) continue;
      const id = r.getAttribute('Id'), type = r.getAttribute('Type'), target = r.getAttribute('Target');
      if (r.namespaceURI !== PKGREL || r.localName !== 'Relationship' || !id || !type || !target || relationships.has(id))
        throw new Error('Invalid template relationship.');
      relationships.set(id, { type, target, external: r.getAttribute('TargetMode') === 'External' });
    }
    for (const id of ids.get(owner) || []) {
      if (!relationships.has(id)) throw new Error('Missing template layout relationship.');
    }
    const retained = [];
    for (const [id, rel] of relationships) {
      const kind = rel.type.split('/').pop();
      if (!owner && kind !== 'officeDocument') continue;
      if (kind === 'attachedTemplate') continue;
      if (ids.has(owner) && !ids.get(owner).has(id) &&
          !['styles','stylesWithEffects','numbering','fontTable','theme','settings','webSettings','footnotes','endnotes'].includes(kind)) continue;
      if (!rel.external) {
        const target = posix.normalize(rel.target.startsWith('/') ? rel.target.slice(1) : posix.join(dir, rel.target));
        if (!zip.file(target)) throw new Error('Missing template layout part: ' + target);
        if (!keep.has(target)) { keep.add(target); queue.push(target); }
      }
      retained.push('<Relationship Id="' + esc(id) + '" Type="' + esc(rel.type) + '" Target="' + esc(rel.target) + '"' +
        (rel.external ? ' TargetMode="External"' : '') + '/>');
    }
    zip.file(name, relXml(retained));
  }
  const types = parse(await xml(zip, '[Content_Types].xml'));
  for (const node of Array.from(types.documentElement.childNodes)) {
    if (node.localName === 'Override' && !keep.has(node.getAttribute('PartName').replace(/^\//, '')))
      types.documentElement.removeChild(node);
  }
  zip.file('[Content_Types].xml', types.toString());
  for (const name of Object.keys(zip.files)) {
    if (!zip.files[name].dir && !keep.has(name)) zip.remove(name);
  }
}

async function combineDocx(templateOrBaseBytes, scaffoldXml, sourceChapters, { usePlainLayout = false, editorial } = {}) {
  const output = await JSZip.loadAsync(templateOrBaseBytes, { checkCRC32: true });
  if (Object.keys(output.files).some(p => /(?:^|\/)vbaProject\.bin$/i.test(p))) {
    throw new Error('Macro-enabled Word templates are not permitted. Choose a .docx or .dotx without macros.');
  }
  let document = await xml(output, 'word/document.xml');
  rootOpen(document, 'document');
  if (Object.keys(output.files).some(name => /^word\/comments[^/]*\.xml$/i.test(name))
    || /<w:comment(?:Reference|RangeStart|RangeEnd)\b/.test(document)) {
    throw new Error('Choose a clean Word template without review annotations.');
  }
  let body = innerBody(scaffoldXml);
  body = withoutTrailingSection(body);
  let baseSection = trailingSection(innerBody(document));
  const layout = editorial && berghahn.profile(await xml(output,'word/styles.xml'), document);
  if (editorial && (!layout || layout.kind !== editorial.profile))
    throw new Error('Choose the corresponding three-section Berghahn template for this layout.');
  if (!usePlainLayout) await retainTemplateLayout(output, layout ? layout.sections.join('') : baseSection);
  const displayEntries=[];
  let styles = await xml(output, 'word/styles.xml', false) || simpleRoot('styles');
  let numbering = await xml(output, 'word/numbering.xml', false) || simpleRoot('numbering');
  let footnotes = await xml(output, 'word/footnotes.xml', false) || noteRoot('footnote');
  let endnotes = await xml(output, 'word/endnotes.xml', false) || noteRoot('endnote');
  const docRels = relState(await xml(output, 'word/_rels/document.xml.rels', false));
  const footRels = relState(await xml(output, 'word/_rels/footnotes.xml.rels', false));
  const endRels = relState(await xml(output, 'word/_rels/endnotes.xml.rels', false));
  const typesText = await xml(output, '[Content_Types].xml');
  const extraTypes = { overrides: new Map() };
  const usedStyles = new Set([...styles.matchAll(/<w:style\b[^>]*\bw:styleId="([^"]+)"/g)].map(m => m[1]));
  let nextAbs = Math.max(0, ...[...numbering.matchAll(/<w:abstractNum\b[^>]*\bw:abstractNumId="(\d+)"/g)].map(m => Number(m[1]))) + 1;
  let nextNum = Math.max(0, ...[...numbering.matchAll(/<w:num\b[^>]*\bw:numId="(\d+)"/g)].map(m => Number(m[1]))) + 1;
  let nextFoot = Math.max(0, ...children(footnotes, 'footnote').map(part => Number(attr(rootOpen(part, 'footnote'), 'w:id') || 0))) + 1;
  let nextEnd = Math.max(0, ...children(endnotes, 'endnote').map(part => Number(attr(rootOpen(part, 'endnote'), 'w:id') || 0))) + 1;
  const abstractsToAdd = [], numsToAdd = [], stylesToAdd = [], notesToAdd = { footnote: [], endnote: [] };
  const noteReports={footnote:new Map(),endnote:new Map()};
  let hasFoot = false, hasEnd = false, hasNum = false;
  let nextDrawingId = Math.max(0, ...[...document.matchAll(/<wp:docPr\b[^>]*\bid="(\d+)"/g)].map(m => Number(m[1]))) + 1;

  for (let index = 0; index < sourceChapters.length; index += 1) {
    const sourceZip = await JSZip.loadAsync(sourceChapters[index].bytes, { checkCRC32: true });
    if (Object.keys(sourceZip.files).some(p => /(?:^|\/)vbaProject\.bin$/i.test(p))) {
      throw new Error(`Chapter ${index + 1} contains a macro-enabled Word part.`);
    }
    const sourceDoc = await xml(sourceZip, 'word/document.xml');
    rootOpen(sourceDoc, 'document');
    const sourceBody = innerBody(usePlainLayout ? plainLayout(sourceDoc) : sourceDoc);
    if (/<w:altChunk\b/.test(sourceBody)) throw new Error(`Chapter ${index + 1} contains a Word altChunk that cannot be combined safely.`);
    if (Object.keys(sourceZip.files).some(name => /^word\/comments[^/]*\.xml$/i.test(name))
      || /<w:comment(?:Reference|RangeStart|RangeEnd)\b/.test(sourceBody)) {
      throw new Error('Choose a clean manuscript without review annotations for Combined Word export.');
    }
    const sourceStyles = await xml(sourceZip, 'word/styles.xml', false);
    const sourceNumbers = await xml(sourceZip, 'word/numbering.xml', false);
    const styleIds = new Map();
    for (const style of children(sourceStyles, 'style')) {
      const id = attr(rootOpen(style, 'style'), 'w:styleId');
      if (!id) continue;
      let mapped = `BET${index + 1}_${id}`.slice(0, 240);
      while (usedStyles.has(mapped)) mapped += '_';
      styleIds.set(id, mapped);
      usedStyles.add(mapped);
    }
    const nums = new Map(), abstracts = new Map();
    if (/<w:numPicBullet\b/.test(sourceNumbers)) throw new Error('Picture-bullet lists are not supported by this compiler.');
    for (const item of children(sourceNumbers, 'abstractNum')) {
      const id = attr(rootOpen(item, 'abstractNum'), 'w:abstractNumId');
      if (id != null) abstracts.set(id, String(nextAbs++));
    }
    for (const item of children(sourceNumbers, 'num')) {
      const id = attr(rootOpen(item, 'num'), 'w:numId');
      if (id != null) nums.set(id, String(nextNum++));
    }
    const referencedNumbers = [...(sourceBody + sourceStyles).matchAll(/<w:numId\b[^>]*\bw:val="(\d+)"/g)].map(m => m[1]);
    if (referencedNumbers.some(id => id !== '0' && !nums.has(id))) {
      throw new Error('A numbered list has no matching numbering definition.');
    }
    const imported=layout ? berghahn.isolateStyles(sourceStyles,layout) : sourceStyles;
    for (const sourceItem of children(imported, 'style')) {
      let item = remapStyles(sourceItem, styleIds);
      item = remapNumbers(item, nums, abstracts).replace(/\s+w:default="1"/, '');
      stylesToAdd.push(item);
    }
    for (const sourceItem of children(sourceNumbers, 'abstractNum')) {
      let item = remapNumbers(remapStyles(sourceItem, styleIds), nums, abstracts);
      // Ensure pasted chapters cannot share a list identity accidentally.
      item = item.replace(/<w:nsid\b[^>]*\bw:val="[^"]+"\s*\/>/, `<w:nsid w:val="${String(nextAbs++).padStart(8, '0')}"/>`);
      abstractsToAdd.push(item);
    }
    for (const sourceItem of children(sourceNumbers, 'num')) {
      numsToAdd.push(remapNumbers(remapStyles(sourceItem, styleIds), nums, abstracts));
    }
    hasNum ||= nums.size > 0 || abstracts.size > 0;

    const prefix = `compiled/ch${index + 1}`;
    // Relocated parts keep their original relative paths, including chart rels and embedded media.
    const sourceContentTypes = contentTypeState(await xml(sourceZip, '[Content_Types].xml'));
    for (const [name, entry] of Object.entries(sourceZip.files)) {
      if (entry.dir || !name.startsWith('word/')) continue;
      const relative = name.slice(5);
      if (/^(?:document|styles|numbering|footnotes|endnotes|settings)\.xml$/i.test(relative)
        || /^_rels\/(?:document|styles|numbering|footnotes|endnotes|settings)\.xml\.rels$/i.test(relative)) continue;
      const target = `word/${prefix}/${relative}`;
      output.file(target, await entry.async('nodebuffer'));
      const sourceType = sourceContentTypes.overrides.get('/' + name) || sourceContentTypes.defaults.get(name.split('.').pop().toLowerCase());
      if (!sourceType && !target.endsWith('.rels')) throw new Error(`The Word part ${name} has no declared content type.`);
      if (sourceType && !target.endsWith('.rels')) setContentType(extraTypes, target, sourceType);
    }

    let fragment = remapNumbers(remapStyles(withoutTrailingSection(sourceBody), styleIds), nums, abstracts);
    const originalFoot = await xml(sourceZip, 'word/footnotes.xml', false);
    const originalEnd = await xml(sourceZip, 'word/endnotes.xml', false);
    const chapterNotes=[];
    if(layout){
      layout.typeOnly ??= new Set();
      layout.lists ??= new Set();
      layout.protectedGaps ??= new Set();
      for(const id of berghahn.typeOnlyStyles(sourceStyles,styleIds,layout.lists,layout.protectedGaps))layout.typeOnly.add(id);
    }
    for (const kind of ['footnote', 'endnote']) {
      const original = kind === 'footnote' ? originalFoot : originalEnd;
      const refs = new Set([...fragment.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*\\bw:id="([^"]+)"`, 'g'))].map(m => m[1]));
      if (!refs.size) continue;
      if (!original) throw new Error(`Chapter ${index + 1} references missing ${kind}s.`);
      const definitions = usePlainLayout ? plainLayout(original) : original;
      const defs = new Map(children(definitions, kind).map(item => [attr(rootOpen(item, kind), 'w:id'), item]));
      const ids = new Map();
      for (const old of refs) {
        if (!defs.has(old)) throw new Error(`Chapter ${index + 1} has an unresolved ${kind} reference ${old}.`);
        ids.set(old, String(kind === 'footnote' ? nextFoot++ : nextEnd++));
      }
      const custom=new Set([...fragment.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*>`,'g'))]
        .filter(([tag])=>/\bcustomMarkFollows\s*=/.test(tag)).map(([tag])=>attr(tag,'w:id')));
      fragment = remapNotes(fragment, kind, ids);
      const noteRelText = await xml(sourceZip, `word/_rels/${kind}s.xml.rels`, false);
      const noteRelSrc = rels(noteRelText);
      const noteRelTarget = kind === 'footnote' ? footRels : endRels;
      for (const old of refs) {
        let definition = remapNumbers(remapStyles(defs.get(old), styleIds), nums, abstracts);
        definition = remapNotes(definition, kind, ids);
        definition = remapRelations(definition, noteRelSrc, noteRelTarget, prefix, sourceZip);
        notesToAdd[kind].push(definition);
        if(layout)chapterNotes.push([kind,ids.get(old),custom.has(old)]);
      }
      if (kind === 'footnote') {
        footnotes = mergeNamespaces(footnotes, original, 'footnotes');
        hasFoot = true;
      } else {
        endnotes = mergeNamespaces(endnotes, original, 'endnotes');
        hasEnd = true;
      }
    }
    fragment = remapRelations(fragment, rels(await xml(sourceZip, 'word/_rels/document.xml.rels', false)), docRels, prefix, sourceZip);
    fragment = fragment.replace(/<wp:docPr\b[^>]*>/g, tag => tag.replace(/\bid="\d+"/, `id="${nextDrawingId++}"`));
    document = mergeNamespaces(document, sourceDoc, 'document');
    if (layout) {
      const mapped = berghahn.prepare(fragment, document, layout, editorial.sections[index], editorial, index === sourceChapters.length - 1, sourceStyles);
      fragment = mapped.xml;
      for(const [kind,id,custom] of chapterNotes)noteReports[kind].set(id,{report:editorial.report.at(-1),custom});
      displayEntries.push(mapped.entry);
      baseSection = mapped.final;
    }
    if (sourceStyles) styles = mergeNamespaces(styles, sourceStyles, 'styles');
    if (sourceNumbers) numbering = mergeNamespaces(numbering, sourceNumbers, 'numbering');
    const marker = `<w:p><w:r><w:t xml:space="preserve">BET_COMPILE_MARKER_${index}</w:t></w:r></w:p>`;
    if (!body.includes(marker)) throw new Error('The compiler chapter placement marker was not found.');
    body = body.replace(marker, () => fragment);
  }

  if(layout){
    await berghahn.runningText(output, layout, {...editorial,sections:displayEntries});
    if(editorial.includeContents)body=editorial.contents(displayEntries)+body;
  }
  styles = insertChildren(styles, 'styles', stylesToAdd.join(''));
  numbering = insertChildren(numbering, 'numbering', abstractsToAdd.join(''), 'num');
  numbering = insertChildren(numbering, 'numbering', numsToAdd.join(''));
  footnotes = insertChildren(footnotes, 'footnotes', notesToAdd.footnote.join(''));
  endnotes = insertChildren(endnotes, 'endnotes', notesToAdd.endnote.join(''));
  // Drop the template's sample text; its styles, page geometry, headers and footers remain.
  document = replaceBody(document, body + baseSection);
  output.file('word/document.xml', document);
  output.file('word/styles.xml', styles);
  ensureCoreRel(docRels, 'styles', 'styles.xml');
  setContentType(extraTypes, 'word/document.xml', MAIN_TYPE);
  setContentType(extraTypes, 'word/styles.xml', PART_TYPES['styles.xml']);
  if (hasNum) {
    output.file('word/numbering.xml', numbering);
    ensureCoreRel(docRels, 'numbering', 'numbering.xml');
    setContentType(extraTypes, 'word/numbering.xml', PART_TYPES['numbering.xml']);
  }
  if (hasFoot) {
    if(layout)footnotes=berghahn.noteStyles(footnotes,'footnote',layout,noteReports.footnote);
    output.file('word/footnotes.xml', footnotes);
    ensureCoreRel(docRels, 'footnotes', 'footnotes.xml');
    setContentType(extraTypes, 'word/footnotes.xml', PART_TYPES['footnotes.xml']);
    output.file('word/_rels/footnotes.xml.rels', relXml(footRels.entries));
  }
  if (hasEnd) {
    if(layout){
      const settings=await xml(output,'word/settings.xml',false);
      if(!/<w:endnotePr\b[^>]*>\s*<w:pos\b[^>]*w:val="sectEnd"/.test(settings))
        throw new Error('Set Word endnotes to the end of each section in this template.');
      endnotes=berghahn.noteStyles(endnotes,'endnote',layout,noteReports.endnote);
    }
    output.file('word/endnotes.xml', endnotes);
    ensureCoreRel(docRels, 'endnotes', 'endnotes.xml');
    setContentType(extraTypes, 'word/endnotes.xml', PART_TYPES['endnotes.xml']);
    output.file('word/_rels/endnotes.xml.rels', relXml(endRels.entries));
  }
  output.file('word/_rels/document.xml.rels', relXml(docRels.entries));
  // An attached template must never be followed, copied or regenerated.
  const settings = await xml(output, 'word/settings.xml', false);
  if (settings) output.file('word/settings.xml', settings.replace(/<w:attachedTemplate\b[^>]*\/?\s*>/g, ''));
  const settingRels = await xml(output, 'word/_rels/settings.xml.rels', false);
  if (settingRels) output.file('word/_rels/settings.xml.rels', settingRels.replace(/<Relationship\b(?=[^>]*\bType="[^"]*\/attachedTemplate")[^>]*\/?\s*>/g, ''));
  writeContentTypes(output, typesText, extraTypes);
  // JSZip stamps rewritten parts (including folders) with the wall clock.
  // Fix only the internal container timestamps, never manuscript metadata.
  if(layout)output.forEach((_,entry)=>{entry.date=new Date(Date.UTC(1980,0,1));});
  return output.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}


// Inspect the same bytes that will be exported, including parts that are
// copied without rendering (for example, the original documents in a ZIP).
const { DOMParser } = require('@xmldom/xmldom');
const revision = /^(?:ins|del|delText|delInstrText|moveFrom|moveTo|move(?:From|To)Range(?:Start|End)|customXml(?:Ins|Del|MoveFrom|MoveTo|ConflictInsertion|ConflictDeletion)Range(?:Start|End)|cellIns|cellDel|cellMerge|conflictIns|conflictDel|numberingChange|[a-zA-Z]+PrChange|tblGridChange|tblPrExChange)$/;
const wordNamespaces = new Set([W, 'http://purl.oclc.org/ooxml/wordprocessingml/main']);

async function inspectWordPackage(bytes, { template = false, markdown = false } = {}) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
    const entries = Object.values(zip.files).filter(item => !item.dir);
    const total = entries.reduce((sum, item) => sum + item._data.uncompressedSize, 0);
    if (!Number.isSafeInteger(total) || total > 128 * 1024 * 1024 || entries.length > 4096) throw new Error();
    if (entries.some(item => item.unsafeOriginalName && item.unsafeOriginalName !== item.name)) throw new Error();
    await JSZip.loadAsync(bytes, { checkCRC32: true });
  } catch {
    throw new Error('Cannot inspect this Word package. Check its format, size and integrity.');
  }
  const invalid = name => new Error('Cannot inspect Word part ' + name + '.');
  const parser = new DOMParser({ onError() { throw new Error('Invalid XML'); } });
  let document;
  let mainType = false;
  let officeDocument = false;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const name = entry.name;
    if (/^word\/comments[^/]*\.xml$/i.test(name)) throw new Error('Unresolved comments in ' + name + '.');
    if (/vbaProject\.bin$|^word\/(?:embeddings|activeX|afchunk)\//i.test(name)) throw invalid(name);
    if (!/\.(?:xml|rels)$/i.test(name)) {
      if (/^word\//i.test(name) && !/^word\/(?:media|fonts|printerSettings)\//i.test(name)) throw invalid(name);
      continue;
    }
    let part;
    try {
      if (entry._data.uncompressedSize > MAX_XML) throw invalid(name);
      const raw = await entry.async('nodebuffer');
      if (raw.length > MAX_XML) throw invalid(name);
      const text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
      if (/<!DOCTYPE|<!ENTITY|[\x00-\x08\x0b\x0c\x0e-\x1f]/i.test(text)) throw invalid(name);
      part = parser.parseFromString(text, 'application/xml');
      if (!part.documentElement) throw invalid(name);
    } catch { throw invalid(name); }
    if (name === 'word/document.xml') {
      document = part.documentElement;
      if (document.localName !== 'document' || !wordNamespaces.has(document.namespaceURI)
        || document.getElementsByTagNameNS(document.namespaceURI, 'body').length !== 1) throw invalid(name);
    }
    const nodes = part.getElementsByTagName('*');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes.item(i);
      const tag = el.localName;
      // Plain text cannot preserve Word visibility rules or select a supported fallback.
      if (markdown && tag === 'AlternateContent') throw new Error('Resolve alternate Word content before exporting Markdown.');
      if (markdown && wordNamespaces.has(el.namespaceURI) && ['vanish', 'webHidden', 'specVanish'].includes(tag)) {
        throw new Error('Check hidden Word text and styles before exporting Markdown.');
      }
      if (name === '[Content_Types].xml' && tag === 'Override' && el.getAttribute('PartName') === '/word/document.xml') {
        const type = el.getAttribute('ContentType');
        mainType = type === MAIN_TYPE || (template && type === MAIN_TYPE.replace('.document.', '.template.'));
      }
      if (name === '_rels/.rels' && tag === 'Relationship' && /\/officeDocument$/.test(el.getAttribute('Type'))) {
        officeDocument = /^\/?word\/document\.xml$/.test(el.getAttribute('Target')) && el.getAttribute('TargetMode') !== 'External';
      }
      if (tag === 'Relationship' && /\/comments[^/]*$/i.test(el.getAttribute('Type'))) throw new Error('Unresolved comment reference in ' + name + '.');
      if (tag === 'altChunk' || (tag === 'Relationship' && /\/aFChunk$/i.test(el.getAttribute('Type')))) throw invalid(name);
      if (el.prefix === 'w' && !wordNamespaces.has(el.namespaceURI)) throw invalid(name);
      if (!wordNamespaces.has(el.namespaceURI) && !/^http:\/\/schemas\.microsoft\.com\/office\/word\//.test(el.namespaceURI)) continue;
      if (revision.test(tag)) throw new Error('Unresolved revision (' + tag + ') in ' + name + '.');
      if (/^comment(?:s|Reference|RangeStart|RangeEnd)?$/.test(tag)) throw new Error('Unresolved comment in ' + name + '.');
    }
  }
  if (!mainType || !document || !officeDocument) throw new Error('Cannot inspect the main Word document and its package references.');
  return document;
}

async function previewWordTemplate(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 100 || bytes.length > 25 * 1024 * 1024)
    throw new Error('Choose a Word template up to 25 MiB.');
  const doc = await inspectWordPackage(bytes, { template: true });
  const zip = await JSZip.loadAsync(bytes);
  const section = trailingSection(innerBody(await xml(zip, 'word/document.xml')));
  const count = name => doc.getElementsByTagNameNS(doc.namespaceURI, name).length;
  const styles = await xml(zip, 'word/styles.xml', false);
  const layout = styles && berghahn.profile(styles, doc.toString());
  const retained = layout ? layout.sections.join('') : section;
  await retainTemplateLayout(zip, retained);
  return {
    ...(layout ? {profile:layout.kind} : {}),
    paragraphs: count('p'), sections: count('sectPr'), controls: count('sdt'),
    finalSection: Boolean(section), styles: children(styles, 'style').length,
    headers: children(retained, 'headerReference').length, footers: children(retained, 'footerReference').length,
  };
}

module.exports = { combineDocx, inspectWordPackage, previewWordTemplate };
