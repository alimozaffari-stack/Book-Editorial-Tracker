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
function profile(styles, document) {
  const ids = new Set(nodes(parse(styles),'style').filter(s=>s.getAttributeNS(W,'type')==='paragraph').map(s=>s.getAttributeNS(W,'styleId')));
  const abstract = ids.has('Berghahn-ChapterAbstracts') ? 'Berghahn-ChapterAbstracts' : 'Berghahn-Chapterabstract';
  const body = nodes(parse(document),'body')[0];
  const sections = nodes(body,'sectPr');
  if (!Object.values({...roles,abstract}).every(id=>ids.has(id)) || sections.length!==3 ||
      sections[2].parentNode!==body || sections.some(n=>n.prefix!=='w')) return null;
  return { styles:{...roles,abstract}, sections:sections.map(s=>s.toString()), kind:abstract.endsWith('s')?'chapter':'volume' };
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
    ensure(pr,'pStyle').setAttributeNS(W,'w:val',styles[role]);
    counts[role]=(counts[role]||0)+1;
    // Leave character styles, emphasis, special fonts, numbering and field codes intact.
    if (!child(pr,'numPr') && !nodes(p,'tab').length) {
      for(const key of ['spacing','ind','jc']) {
        const n=child(pr,key); if(n)pr.removeChild(n);
      }
    }
    for(const run of Array.from(p.childNodes).filter(n=>n.nodeName==='w:r' && child(n,'t'))) {
      const rp=child(run,'rPr');
      if(!rp || child(rp,'rStyle') || child(rp,'vertAlign'))continue;
      for(const key of ['sz','szCs','rFonts']) {
        const n=child(rp,key);
        if(n && !(key==='rFonts' && /symbol|wingdings|webdings/i.test(n.toString())))rp.removeChild(n);
      }
    }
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
    if (/^(references|bibliography|works cited|literature cited|reference list)\s*[:.]?$/i.test(text) && !references && !bio) {
      closeBody(p);references=true;role='h1';
    } else if (/^(author bios?|author biographies|author biography|about the authors?|biographical notes?)\s*:?$/i.test(text) && !bio) {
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

function endnoteStyles(xml) {
  const doc=parse(xml);
  for(const note of nodes(doc,'endnote')){
    if(note.getAttributeNS(W,'type') && note.getAttributeNS(W,'type')!=='normal')continue;
    for(const p of nodes(note,'p')){
      let pr=child(p,'pPr');
      if(!pr){pr=doc.createElementNS(W,'w:pPr');p.insertBefore(pr,p.firstChild);}
      let s=child(pr,'pStyle');
      if(!s){s=doc.createElementNS(W,'w:pStyle');pr.insertBefore(s,pr.firstChild);}
      s.setAttributeNS(W,'w:val',roles.note);
    }
  }
  return doc.toString();
}
module.exports={profile,prepare,runningText,endnoteStyles};
