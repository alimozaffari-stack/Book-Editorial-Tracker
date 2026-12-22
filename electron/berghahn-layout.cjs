'use strict';
const { DOMParser } = require('@xmldom/xmldom');
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const roles = {
  title:'Berghahn-ChapterTitle', author:'Berghahn-AuthorNames', body:'BerghahnBody',
  h1:'Berghahn-Heading1', h2:'Berghahn-Heading2', h3:'Berghahn-Heading3',
  quote:'Barghahn-longquotes', caption:'Berghahn-Captions', reference:'Berghahn-Bibliography',
  note:'Berghahn-endnotes', contents:'Berghahn-ToC',
};
function parse(xml) {
  return new DOMParser({onError(){ throw new Error('Cannot read Word layout.'); }}).parseFromString(xml,'application/xml');
}
const nodes = (el,name) => Array.from(el.getElementsByTagNameNS(W,name));
const child = (el,name) => Array.from(el.childNodes).find(n => n.namespaceURI === W && n.localName === name);
const normal = t => String(t || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
// Word can coalesce built-in styles by display name even with different IDs.
// Reserve template names and aliases. Only imported definitions are private.
function isolateStyles(xml,layout) {
  if(!xml)return xml;
  const doc=parse(xml);
  for(const s of nodes(doc,'style')){
    if(!s.getAttributeNS(W,'styleId'))throw new Error('A source Word style is missing its ID.');
    let label;
    do {label='BET source style '+(++layout.serial);} while(layout.reserved.has(normal(label)));
    layout.reserved.add(normal(label));
    s.removeAttributeNS(W,'default');
    for(const n of elements(s))if(n.namespaceURI===W && ['name','aliases'].includes(n.localName))s.removeChild(n);
    const name=doc.createElementNS(W,'w:name');
    name.setAttributeNS(W,'w:val',label);
    s.insertBefore(name,s.firstChild);
  }
  return doc.toString();
}
function profile(styles, document) {
  const definitions=nodes(parse(styles),'style');
  const ids = new Set(definitions.filter(s=>s.getAttributeNS(W,'type')==='paragraph').map(s=>s.getAttributeNS(W,'styleId')));
  const abstract = ids.has('Berghahn-ChapterAbstracts') ? 'Berghahn-ChapterAbstracts' : 'Berghahn-Chapterabstract';
  const body = nodes(parse(document),'body')[0];
  const sections = nodes(body,'sectPr');
  if (!Object.values({...roles,abstract}).every(id=>ids.has(id)) || sections.length!==3 ||
      sections[2].parentNode!==body || sections.some(n=>n.prefix!=='w')) return null;
  const characterIds=definitions.filter(s=>s.getAttributeNS(W,'type')==='character').map(s=>s.getAttributeNS(W,'styleId'));
  const reserved=new Set(definitions.flatMap(s=>['name','aliases'].flatMap(k=>
    (child(s,k)?.getAttributeNS(W,'val')||'').split(',').map(normal))));
  return { styles:{...roles,abstract}, characterIds, reserved,serial:0, sections:sections.map(s=>s.toString()), kind:abstract.endsWith('s')?'chapter':'volume' };
}

// Only change typography. Keep language, emphasis, native numbering, links,
// math, field instructions, symbol fonts and semantic character styles.
const elements=el=>Array.from(el.childNodes).filter(n=>n.nodeType===1);
const typography=['sz','szCs','rFonts','spacing','kern','w'];
const specialFont=rp=>/symbol|wingdings|webdings|dingbat|cambria math|mathjax|stix|music|phonetic|icons/i.test(child(rp,'rFonts')?.toString() || '');

// Discard a source character style only if its entire inheritance chain
// contributes typography alone. Keep mixed and unknown styles for review.
function typeOnlyStyles(xml,ids,lists,protectedGaps=new Set()) {
  const result=new Set();
  if(!xml)return result;
  const defs=new Map(nodes(parse(xml),'style').map(s=>[s.getAttributeNS(W,'styleId'),s]));
  for(const [id,mapped] of ids){
    let current=id,hasType=false;
    const seen=new Set();
    while(current && !seen.has(current)){
      seen.add(current);
      const s=defs.get(current);
      if(s?.getAttributeNS(W,'type')==='paragraph'){
        if(nodes(s,'numPr').length || /list/i.test(current))lists.add(mapped);
        if(['pageBreakBefore','pBdr','framePr','keepNext','sectPr','shd'].some(k=>nodes(s,k).length))
          protectedGaps.add(mapped);
        current=child(s,'basedOn')?.getAttributeNS(W,'val');
        continue;
      }
      if(!s || s.getAttributeNS(W,'type')!=='character')break;
      const rp=child(s,'rPr');
      if(rp && (specialFont(rp) || elements(rp).some(n=>n.namespaceURI!==W || !typography.includes(n.localName))))break;
      if(rp && elements(rp).length)hasType=true;
      current=child(s,'basedOn')?.getAttributeNS(W,'val');
      if(!current && hasType)result.add(mapped);
    }
  }
  return result;
}
function checkNamedFields(root,subject){
  const instructions=nodes(root,'instrText').map(n=>n.textContent).join('')+' '+
    nodes(root,'fldSimple').map(n=>n.getAttributeNS(W,'instr')).join(' ');
  if(/STYLEREF\b|\bTOC\b[^{}]*\\t\b/i.test(instructions))
    throw new Error(subject+' uses named styles in a field. Review the field in a separate copy before mapping styles.');
}
function cleanTypography(p,pr,counts,typeOnly) {
  function drop(parent,key) {
    const n=parent && child(parent,key);
    if(n)parent.removeChild(n);
  }
  drop(pr,'spacing');
  if(!child(pr,'numPr') && !nodes(p,'tab').length) {
    drop(pr,'ind'); drop(pr,'jc');
  }
  function cleanRun(rp) {
    if(!rp || specialFont(rp))return;
    if(typeOnly?.has(child(rp,'rStyle')?.getAttributeNS(W,'val')))drop(rp,'rStyle');
    for(const key of typography)drop(rp,key);
    // Ordinary black web text and clear white backing suppress Word's
    // automatic colour rendering. Keep actual highlighting and coloured ink.
    const colour=child(rp,'color'), shade=child(rp,'shd');
    const white=shade?.getAttributeNS(W,'val')==='clear' && shade.getAttributeNS(W,'fill')==='FFFFFF' &&
      !shade.hasAttributeNS(W,'themeFill');
    if(white && colour?.getAttributeNS(W,'val')==='000000' && !colour.hasAttributeNS(W,'themeColor') &&
       !child(rp,'rStyle') && !child(rp,'highlight') && !child(rp,'vanish')){
      drop(rp,'color');drop(rp,'shd');
    }
  }
  cleanRun(child(pr,'rPr'));
  const hasField=nodes(p,'fldChar').length>0;
  for(const r of nodes(p,'r')) {
    if(r.parentNode!==p && !(r.parentNode.localName==='hyperlink' && r.parentNode.parentNode===p))continue;
    if(child(r,'endnoteReference') || child(r,'footnoteReference'))continue;
    if(child(r,'t'))cleanRun(child(r,'rPr'));
    // Discretionary breaks are formatting. Never rewrite a hard hyphen or a URL.
    if(r.parentNode!==p || hasField)continue;
    for(const t of Array.from(r.childNodes)) {
      if(t.namespaceURI!==W)continue;
      if(t.localName==='softHyphen') {
        r.removeChild(t);
        counts.softHyphens=(counts.softHyphens||0)+1;
      } else if(t.localName==='t' && t.textContent.includes('\u00ad')) {
        t.textContent=t.textContent.replace(/\u00ad/g,()=>{
          counts.softHyphens=(counts.softHyphens||0)+1;
          return '';
        });
      }
    }
  }
}

function prepare(fragment, document, layout, section, options, last, sourceStyles='') {
  const {styles, sections} = layout;
  const doc=parse(document.replace(/<w:body\b[^>]*>[\s\S]*?<\/w:body>/,()=>'<w:body>'+fragment+'</w:body>'));
  const body=nodes(doc,'body')[0];
  if (nodes(body,'sectPr').length) throw new Error(section.id+' has internal section breaks. Use the original layout or review a copy in Word.');
  const issues=new Set(), counts={};
  const add = msg=>issues.add(msg);
  const create = name=>doc.createElementNS(W,'w:'+name);
  function ensure(el,name) {
    const prev=child(el,name);
    if(prev)return prev;
    const node=create(name);el.insertBefore(node,el.firstChild);return node;
  }
  function style(p,role) {
    const pr=ensure(p,'pPr');
    if(child(pr,'numPr') || layout.lists?.has(child(pr,'pStyle')?.getAttributeNS(W,'val'))){
      add('Source lists retained. Review numbering.');
      return;
    }
    ensure(pr,'pStyle').setAttributeNS(W,'w:val',styles[role]);
    counts[role]=(counts[role]||0)+1;
    cleanTypography(p,pr,counts,layout.typeOnly);
  }
  function insert(at,text,role) {
    const p=create('p'), run=create('r'), t=create('t');
    t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
    t.appendChild(doc.createTextNode(text));run.appendChild(t);p.appendChild(run);
    body.insertBefore(p,at);style(p,role);return p;
  }
  function end(at,index) {
    // A separate empty break paragraph can spill onto an otherwise blank page.
    let p=at ? at.previousSibling : body.lastChild;
    while(p && p.nodeType!==1)p=p.previousSibling;
    if(p?.nodeName!=='w:p' || nodes(p,'sectPr').length){
      p=create('p');body.insertBefore(p,at);
    }
    ensure(p,'pPr').appendChild(doc.importNode(parse(sections[index]).documentElement,true));
  }
  const original=Array.from(body.childNodes).filter(p=>p.nodeName==='w:p');
  const paras=original.map((p,i)=>{
    const text=nodes(p,'t').map(t=>t.textContent).join('').trim();
    const id=nodes(p,'pStyle')[0]?.getAttributeNS(W,'val')?.replace(/^BET\d+_/,'') || '';
    return {p,i:i+1,text,id};
  }).filter(a=>a.text);
  if (!paras.length) throw new Error(section.id+' has no identifiable body paragraphs. Review it in Word.');
  checkNamedFields(body,section.id);
  const folded=t=>String(t||'').normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();
  const first=paras[0], continuation=paras[1];
  // Join adjacent, text-only title lines only on a complete recorded-title match.
  // Do not move drawings, fields, links, bookmarks or revision boundaries.
  const simpleTitle=p=>Array.from(p.childNodes).every(n=>n.nodeType!==1 ||
    ['w:pPr','w:proofErr','w:r'].includes(n.nodeName)) &&
    nodes(p,'r').every(r=>Array.from(r.childNodes).every(n=>n.nodeType!==1 ||
      ['w:rPr','w:t','w:lastRenderedPageBreak'].includes(n.nodeName))) && !nodes(p,'numPr').length;
  let next=first.p.nextSibling;
  while(next?.nodeType===3 && !next.textContent.trim())next=next.nextSibling;
  if(continuation && folded(first.text+' '+continuation.text)===folded(section.title)){
    if(next!==continuation.p || !simpleTitle(first.p) || !simpleTitle(next) || nodes(next,'pageBreakBefore').length)
      throw new Error(section.id+': The chapter title spans two paragraphs with protected formatting. Join the title in a copy or use standard layout.');
    const lastText=nodes(first.p,'t').at(-1);
    if(!/\s$/u.test(lastText.textContent) && !/^\s/u.test(nodes(next,'t')[0].textContent)){
      const space=create('r'), t=create('t');
      t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
      t.appendChild(doc.createTextNode(' '));space.appendChild(t);first.p.appendChild(space);
    }
    for(const n of Array.from(next.childNodes))if(n.nodeName!=='w:pPr')first.p.appendChild(n);
    body.removeChild(next);
    first.text+=' '+continuation.text;
    paras.splice(1,1);
    add('Two opening lines matched the recorded title and were joined before the byline.');
  }
  const second=paras[1];
  const titleMatch=normal(first.text) && normal(first.text)===normal(section.title);
  const structural=/^(introduction|abstract|key ?words|references|bibliography|endnotes|author bios?|about the authors?|acknowledg[e]?ments?|works cited|conclusions?|preface|discussion)\s*[:.]?$/i;
  // Mapping replaces paragraph styles. Even an inherited visibility property
  // could expose source text in the body or in generated running text.
  const visibility=['vanish','webHidden','specVanish'];
  if(sourceStyles && /vanish|webHidden|specVanish/.test(sourceStyles)){
    const styleDoc=parse(sourceStyles);
    if(visibility.some(k=>nodes(styleDoc,k).some(n=>!['0','off','false'].includes(n.getAttributeNS(W,'val')))))
      throw new Error(section.id+': Word styles may hide text. Review hidden text and styles in a separate Word copy before applying publisher styles.');
  }
  const hidden=p=>visibility.some(k=>nodes(p,k).length);
  const contact=t=>/@|https?:\/\/|www\.|(?:\d[\s().-]*){7,}/i.test(t||'');
  const openingByline=normal(section.contributorName) &&
    normal(first.text.replace(/\S+@\S+/g,''))===normal(section.contributorName);
  const title=titleMatch || (!openingByline && !contact(first.text) && !structural.test(first.text) && (
    /^(Title|Berghahn-ChapterTitle)$/i.test(first.id) ||
    (first.text.length<=220 && second && second.text.length<=80 && !/[.!?]$/.test(first.text))));
  const author=title ? second : first;
  const authorMatch=author && normal(author.text) && normal(author.text)===normal(section.contributorName);
  const label=/^(abstract|introduction|chapter|keywords|references|bibliography|endnotes|author bio|about the author|acknowledg|works cited|conclusion|[IVX]+$)/i;
  const names=String(section.contributorName||'').split(/[^\p{L}]+/u).filter(n=>n.length>=3);
  const byline=author && !label.test(author.text) && (openingByline && !title || authorMatch || /^Berghahn-AuthorNames$/i.test(author.id) ||
    (title && author.text.length<=120 && !/^heading/i.test(author.id) &&
     names.some(n=>author.text.toLowerCase().split(/[^\p{L}]+/u).includes(n.toLowerCase()))));
  if (title) {
    style(first.p,'title');
    if(!titleMatch)add('Check the opening title against the chapter record.');
  } else {
    insert(body.firstChild,section.title || section.id,'title');
    add('Title supplied from Tracker. Check for a duplicate opening.');
  }
  const useOpening=title && !contact(first.text) && !hidden(first.p) && simpleTitle(first.p);
  const entry={id:section.id,title:useOpening ? first.text : contact(section.title) ? section.id : section.title || section.id,
    contributorName:contact(section.contributorName)?'':section.contributorName};
  if(title && !useOpening)add('Check the recorded title used for running text and contents. The opening has embedded formatting or contact details.');
  const start=title?first.p.nextSibling:first.p;
  if(byline) {
    style(author.p,'author');
    if(/\S+@\S+\.\S+/.test(author.text))add('The source byline contains an email address. Check consent before sharing. The address remains in the draft.');
    if(!authorMatch){
      const words=t=>folded(t).match(/[\p{L}]+/gu)||[];
      const saved=words(section.contributorName), actual=words(author.text);
      const initialsOnly=!hidden(author.p) && simpleTitle(author.p) && /^[\p{L}\p{M} .’'-]+$/u.test(author.text) &&
        actual.length===2 && saved.length>2 && saved[0]===actual[0] &&
        saved.at(-1)===actual[1] && saved.slice(1,-1).every(n=>n.length===1);
      if(initialsOnly)entry.contributorName=author.text;
      add(initialsOnly?'Source byline retained without the middle initials in Tracker. Confirm the publication name.':
        'Check the source byline against the contributor record.');
    }
  } else if(section.contributorName) {
    insert(start,section.contributorName,'author');
    add('Byline supplied from Tracker. Check names and affiliations.');
  } else add('No contributor identified.');
  const after=byline?author.p.nextSibling:start;
  const rest=paras.slice(Number(Boolean(title))+Number(Boolean(byline)));
  const abstractLabel=t=>/^abstract\s*[:.]?$/i.test(t);
  const explicitAbstract=a=>/^abstract\s*([:.—]|$)/i.test(a.text)||/abstract/i.test(a.id);
  const saved=folded(section.abstractText);
  const copies=saved?rest.filter(a=>folded(a.text)===saved):[];
  const abstractMatch=copies.find(a=>{
    const pos=rest.indexOf(a);
    return pos===0 || explicitAbstract(a) || abstractLabel(rest[pos-1].text);
  });
  const hasAbstract=rest.some(explicitAbstract);
  if(copies.length>1)add('Repeated abstract text found in the source. Check for duplicates.');
  if(options.includeAbstracts && section.abstractText?.trim()) {
    if(abstractMatch)add('Source abstract matches the saved text. No further copy added.');
    else if(copies.length)add('Saved abstract text occurs outside the opening. Check placement before adding another copy.');
    else if(rest.some((a,i)=>i>0 && abstractLabel(rest[i-1].text) && folded(a.text).replace(/[”"]$/u,'')===saved))
      add('The source abstract has an additional closing quotation mark. Source punctuation retained for review.');
    else if(hasAbstract)add('Abstract or heading found. Saved abstract omitted. Check the source has the complete text.');
    else {
      add('Abstract inserted from the saved chapter record. Check approval before submission.');
      insert(after,'Abstract','h1');
      for(const line of section.abstractText.split(/\r?\n/)) insert(after,line,'abstract');
    }
  } else if(!hasAbstract)add('No abstract included. Confirm whether one is required.');
  let references=false,bio=false,abstractNext=false,notesHeading=false;
  const notes=nodes(body,'endnoteReference').length;
  const foot=nodes(body,'footnoteReference').length;
  // Only collapse repeated, structurally empty spacers between prose.
  // Keep isolated gaps, breaks, bookmarks, fields, lists and drawing anchors.
  const siblings=elements(body);
  const prose=p=>p?.nodeName==='w:p' && nodes(p,'t').some(t=>t.textContent.trim()) &&
    !['numPr','drawing','pict','br','fldChar','object'].some(k=>nodes(p,k).length);
  const gaps=new Map();
  siblings.forEach((p,i)=>{
    if(p.nodeName!=='w:p' || !prose(siblings[i-1]) || !prose(siblings[i+1]))return;
    const pr=child(p,'pPr');
    if(elements(p).some(n=>n!==pr) || p.textContent.trim())return;
    const id=pr && child(pr,'pStyle')?.getAttributeNS(W,'val');
    if(layout.lists?.has(id) || layout.protectedGaps?.has(id) || !pr ||
       !elements(pr).every(n=>n.namespaceURI===W &&
       ['pStyle','spacing','rPr','jc','ind','tabs','suppressAutoHyphens'].includes(n.localName)))return;
    const spacing=child(pr,'spacing');
    if(!spacing || ['exact','atLeast'].includes(spacing.getAttributeNS(W,'lineRule')))return;
    gaps.set(i,p);
  });
  const spacers=[];
  for(const [i,p] of gaps){
    // Three or more nearby gaps, never an isolated intentional break.
    let nearby=0;
    for(let j=i-6;j<=i+6;j++)if(gaps.has(j))nearby++;
    if(nearby>=3)spacers.push(p);
  }
  if(spacers.length && !nodes(body,'fldChar').length){
    for(const p of spacers)body.removeChild(p);
    counts.spacers=spacers.length;
    add('Repeated empty paragraphs between text removed. Check paragraph spacing.');
  }
  const isNotes=a=>/^endnotes\s*:?$/i.test(a.text);
  const labels=rest.filter(isNotes);
  const terminal=rest.at(-1);
  const referenceTitle=/^(references|bibliography|works cited|literature cited|reference list)\s*[:.]?$/i;
  const biographyTitle=/^(author bios?|author biographies|author biography|about the authors?|biographical notes?)\s*:?$/i;
  const boundary=rest.find(a=>referenceTitle.test(a.text) || biographyTitle.test(a.text));
  if(notes && labels.length>1)throw new Error(section.id+' has multiple Endnotes headings. Review them in a separate copy.');
  if(notes && boundary && labels[0]?.i>boundary.i){
    if(labels[0]!==terminal || elements(body).at(-1)!==terminal.p ||
       !simpleTitle(terminal.p) || hidden(terminal.p) || nodes(terminal.p,'pageBreakBefore').length ||
       layout.lists?.has(nodes(terminal.p,'pStyle')[0]?.getAttributeNS(W,'val')) ||
       layout.protectedGaps?.has(nodes(terminal.p,'pStyle')[0]?.getAttributeNS(W,'val')) ||
       ['framePr','pBdr','keepNext','shd'].some(k=>nodes(terminal.p,k).length) ||
       ['fldChar','bookmarkStart','bookmarkEnd','permStart','permEnd'].some(k=>nodes(body,k).length))
      throw new Error(section.id+' has an ambiguous Endnotes heading after the section boundary. Review it in a separate copy.');
    body.insertBefore(terminal.p,boundary.p);
    style(terminal.p,'h1');
    rest.pop();
    notesHeading=true;
    add('The final empty Endnotes heading was moved to the native notes.');
  }
  add('Review running headers, section breaks, page numbers and any direct formatting in Word.');
  if(foot)add(foot+' footnote(s) retained. The template asks for endnotes.');
  if(nodes(body,'drawing').length || nodes(body,'tbl').length)add('Check illustration placement, table layout, captions and permissions.');
  function closeBody(at) {
    if(notes && !notesHeading)insert(at,'Endnotes','h1');
    end(at,0);
  }
  const marker=a=>/^[-–—]\s*\d+\s*[-–—]$/u.test(a.text);
  const numbered=rest.filter(marker).filter(a=>/^Heading1$/i.test(a.id)).length>=2;
  const boldLine=p=>{
    const runs=nodes(p,'r').filter(r=>nodes(r,'t').some(t=>t.textContent.trim()));
    return runs.length>0 && runs.every(r=>{
      const b=nodes(r,'b')[0];
      return b && !/^(0|false|off)$/i.test(b.getAttributeNS(W,'val')||'');
    });
  };
  let previousText='',quoteRun=false;
  for(const entry of rest) {
    const {p,text,id,i}=entry;
    let prior=p.previousSibling;
    while(prior?.nodeType===3 && !prior.textContent.trim())prior=prior.previousSibling;
    if(abstractNext && (structural.test(text) || /^(?:Berghahn-)?Heading[1-3]$/i.test(id))){
      abstractNext=false;
      add('Empty abstract heading before paragraph '+i+'. Check the source.');
    }
    const indent=nodes(p,'ind')[0];
    const indented=Number(indent?.getAttributeNS(W,'left')||0)>=360;
    const quotation=indented && (quoteRun || /\b(?:reads|wrote|writes|states|says|said)\s*:$/i.test(previousText));
    previousText=text;
    quoteRun=quotation;
    let role='body';
    if (referenceTitle.test(text) && !references && !bio) {
      closeBody(p);references=true;role='h1';
    } else if (biographyTitle.test(text) && !bio) {
      if(references) end(p,1); else closeBody(p);
      bio=true;role='h1';
    } else if (/^endnotes\s*:?$/i.test(text)) {notesHeading=true;role='h1';}
    else if (/^abstract\s*:?$/i.test(text)) {role='h1';abstractNext=true;}
    else if (abstractNext || entry===abstractMatch || /abstract/i.test(id) || /^abstract\s*[:.—]/i.test(text)) {role='abstract';abstractNext=false;}
    else if (/^(fig(?:ure)?\.?|table|plate)\s+\d+/i.test(text) || /caption/i.test(id) ||
      (/^photos?\s+(?:of|at|by|from)\b/i.test(text) && prior?.nodeName==='w:p' && nodes(prior,'drawing').length)) {
      role='caption'; if(!/caption/i.test(id))add('Check inferred caption at paragraph '+i+'.');
    } else if (/quote|quotation/i.test(id)) role='quote';
    else if (/^(?:Berghahn-)?Heading[1-3]$/i.test(id)) role='h'+id.slice(-1);
    else if (/^(introduction|conclusions?|acknowledg[e]?ments?|appendix|preface|discussion)$/i.test(text))role='h1';
    else if (!bio && (references || /bibliography/i.test(id)))role='reference';
    else if (/list/i.test(id) || nodes(p,'numPr').length) {add('Source lists retained. Review numbering.');continue;}
    else if (!bio && quotation)role='quote';
    else if (!bio && numbered && marker(entry))role='h1';
    else if (!bio && text.length<100 && !/[.!?:]$/.test(text) && boldLine(p)){
      role='h1';add('Check inferred heading level at paragraph '+i+'.');
    }
    else if (text.length<75 && !/[.!?:]$/.test(text))add('Check possible heading or credit at paragraph '+i+'.');
    style(p,role);
  }
  original.forEach((p,i)=>{
    if(!nodes(p,'drawing').length)return;
    const caption=q=>q && nodes(q,'pStyle')[0]?.getAttributeNS(W,'val')===styles.caption;
    if(![original[i-1],p,original[i+1]].some(caption))
      add('No adjacent caption identified for artwork at paragraph '+(i+1)+'. Check the caption and credit.');
  });
  if (!references) add('No explicit reference heading found. Check bibliography placement.');
  else add('Check citations and references against Berghahn author–date rules.');
  if(section.bioText?.trim()) {
    if(bio)add('Biography or heading found. Saved biography omitted. Check the source has the complete text.');
    else {
      if(references)end(null,1);else closeBody(null);
      bio=true;insert(null,'Author Bios','h1');
      const affiliation=section.institutionalAffiliation?.trim();
      const words=t=>' '+folded(t).replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
      const parts=affiliation?.split(/\s+and\s+/i) || [];
      const mentioned=affiliation && (words(section.bioText).includes(words(affiliation)) ||
        (parts.length>1 && parts.every(part=>/\bUniversity\b/i.test(part) && words(section.bioText).includes(words(part)))));
      if(mentioned)add('Affiliation already present in the biography. No extra line added.');
      const text=[section.bioText,mentioned?'':affiliation].filter(Boolean).join('\n');
      for(const line of text.split(/\r?\n/))insert(null,line,'body');
      if(text.trim().split(/\s+/).length>=150)add('Shorten the biography to fewer than 150 words including affiliation and links.');
    }
  } else if(!bio)add('No biography included.');
  if(bio)add('Verify the biography is under 150 words including identifiers.');
  if(!bio && !references && notes && !notesHeading)insert(null,'Endnotes','h1');
  const final=bio?2:references?1:0;
  if(!last)end(null,final);
  options.report.push({chapter:section.id,counts,notes,foot,issues:[...issues]});
  return {xml:Array.from(body.childNodes).map(n=>n.toString()).join(''), final:sections[final],entry};
}
async function runningText(zip,layout,options) {
  const section=options.sections[0];
  const heading=layout.kind==='chapter' ? [section.contributorName,section.title].filter(Boolean).join(' · ') : options.projectName;
  for(const name of Object.keys(zip.files).filter(n=>/^word\/(?:header|footer)\d+\.xml$/.test(n))) {
    const doc=parse(await zip.file(name).async('string'));
    for(const p of nodes(doc,'p')) {
      const texts=nodes(p,'t');
      const sample=texts.map(t=>t.textContent).join('').trim();
      if(['Header/footers and page numbers','Header (style=Berghahn Footer)',
        'Header: your surname and (the abbreviated or the first section of) your chapter title'].includes(sample)){
        texts.forEach((t,i)=>{t.textContent=i?'':heading || '';});
      }
      for(const t of texts)if(t.textContent.trim()==='(Berghahn) Footer: page numbers here')t.textContent='';
    }
    zip.file(name,doc.toString());
  }
}

function noteStyles(xml,kind,layout,reports) {
  const doc=parse(xml);
  for(const note of nodes(doc,kind)){
    if(note.getAttributeNS(W,'type') && note.getAttributeNS(W,'type')!=='normal')continue;
    const entry=reports.get(note.getAttributeNS(W,'id'));
    if(!entry)continue;
    const {report,custom}=entry;
    checkNamedFields(note,report.chapter || kind);
    const {counts,issues}=report;
    if(custom || ['vanish','webHidden','specVanish'].some(k=>nodes(note,k).length) ||
       nodes(note,kind+'Ref').some(m=>m.hasAttributeNS(W,'customMarkFollows'))){
      issues.push('Custom or hidden '+kind+' '+note.getAttributeNS(W,'id')+' retained. Check it in Word.');
      continue;
    }
    const paragraphs=Array.from(note.childNodes).filter(n=>n.namespaceURI===W && n.localName==='p');
    for(const p of paragraphs){
      let pr=child(p,'pPr');
      if(!pr){pr=doc.createElementNS(W,'w:pPr');p.insertBefore(pr,p.firstChild);}
      let s=child(pr,'pStyle');
      if(child(pr,'numPr') || layout.lists?.has(s?.getAttributeNS(W,'val'))){
        issues.push('Check list numbering in '+kind+' '+note.getAttributeNS(W,'id')+'.');
        continue;
      }
      if(!s){s=doc.createElementNS(W,'w:pStyle');pr.insertBefore(s,pr.firstChild);}
      s.setAttributeNS(W,'w:val',roles.note);
      cleanTypography(p,pr,counts,layout.typeOnly);
    }
    const marker=nodes(note,kind+'Ref');
    const refStyle=kind==='endnote'?'EndnoteReference':'FootnoteReference';
    const run=marker[0]?.parentNode;
    if(marker.length!==1 || run.parentNode!==paragraphs[0] || run.localName!=='r' ||
       elements(paragraphs[0]).find(n=>n.localName!=='pPr')!==run ||
       elements(run).some(n=>n!==marker[0] && (n.namespaceURI!==W || n.localName!=='rPr')) ||
       !layout.characterIds.includes(refStyle)) {
      issues.push('Check '+kind+' '+note.getAttributeNS(W,'id')+' numbering and spacing in Word.');
      continue;
    }
    let rp=child(run,'rPr');
    if(!rp){rp=doc.createElementNS(W,'w:rPr');run.insertBefore(rp,run.firstChild);}
    for(const key of ['rStyle','vertAlign','position','sz','szCs','rFonts']){
      const n=child(rp,key);if(n)rp.removeChild(n);
    }
    const style=doc.createElementNS(W,'w:rStyle');
    style.setAttributeNS(W,'w:val',refStyle);
    rp.insertBefore(style,rp.firstChild);
    // Only an explicit dot and a space immediately after a native marker
    // are a separator. Never consume an ellipsis, decimal or continuation.
    const pieces=[];
    let linkStart='';
    for(let r=run.nextSibling;r;r=r.nextSibling){
      if(r.nodeType===3 && !r.textContent.trim())continue;
      if(r.namespaceURI===W && r.localName==='hyperlink'){
        linkStart=nodes(r,'t')[0]?.textContent || '';
        break;
      }
      if(r.namespaceURI!==W || r.localName!=='r' ||
         Array.from(r.childNodes).some(n=>n.nodeType===1 && (n.namespaceURI!==W || !['rPr','t'].includes(n.localName))))break;
      pieces.push(...nodes(r,'t'));
      if(nodes(r,'t').some(t=>/[^. ]/.test(t.textContent)))break;
    }
    const text=pieces.map(t=>t.textContent).join('');
    // A bookmark, field or another boundary may split a spaced ellipsis.
    // Require visible evidence after the separator without editing the link.
    const prefix=/^ *\. +/.test(text) && !/^ *\. +[^.\s]/u.test(text+linkStart)
      ? null : text.match(/^ *\. +|^ +/);
    if(!prefix){
      issues.push('Check '+kind+' '+note.getAttributeNS(W,'id')+' separator in Word.');
    } else if(prefix[0]!==' '){
      let remaining=prefix[0].length;
      for(const t of pieces){
        if(!remaining)break;
        const length=t.textContent.length;
        if(!length)continue;
        t.textContent=(remaining===prefix[0].length?' ':'')+t.textContent.slice(remaining);
        t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
        remaining-=Math.min(remaining,length);
      }
      counts.noteSeparators=(counts.noteSeparators||0)+1;
    }
  }
  return doc.toString();
}
module.exports={profile,prepare,runningText,noteStyles,typeOnlyStyles,isolateStyles};
