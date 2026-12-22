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

function prepare(fragment, document, layout, section, options, last) {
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
  const paras=Array.from(body.childNodes).filter(p=>p.nodeName==='w:p').map((p,i)=>{
    const text=nodes(p,'t').map(t=>t.textContent).join('').trim();
    const id=nodes(p,'pStyle')[0]?.getAttributeNS(W,'val')?.replace(/^BET\d+_/,'') || '';
    return {p,i:i+1,text,id};
  }).filter(a=>a.text);
  if (!paras.length) throw new Error(section.id+' has no identifiable body paragraphs. Review it in Word.');
  const [first,second]=paras;
  const titleMatch=normal(first.text) && normal(first.text)===normal(section.title);
  const structural=/^(introduction|abstract|key ?words|references|bibliography|endnotes|author bios?|about the authors?|acknowledg[e]?ments?|works cited|conclusions?|preface|discussion)\s*[:.]?$/i;
  const title=titleMatch || (!structural.test(first.text) && (
    /^(Title|Berghahn-ChapterTitle)$/i.test(first.id) ||
    (first.text.length<=220 && second && second.text.length<=80 && !/[.!?]$/.test(first.text))));
  const author=title ? second : first;
  const authorMatch=author && normal(author.text) && normal(author.text)===normal(section.contributorName);
  const label=/^(abstract|introduction|chapter|keywords|references|bibliography|endnotes|author bio|about the author|acknowledg|works cited|conclusion|[IVX]+$)/i;
  const names=String(section.contributorName||'').split(/[^\p{L}]+/u).filter(n=>n.length>=3);
  const byline=author && !label.test(author.text) && (authorMatch || /^Berghahn-AuthorNames$/i.test(author.id) ||
    (title && author.text.length<=120 && !/^heading/i.test(author.id) &&
     names.some(n=>author.text.toLowerCase().split(/[^\p{L}]+/u).includes(n.toLowerCase()))));
  if (title) {
    style(first.p,'title');
    if(!titleMatch)add('Check the opening title against the chapter record.');
  } else {
    insert(body.firstChild,section.title || section.id,'title');
    add('Title supplied from Tracker. Check for a duplicate opening.');
  }
  const start=title?first.p.nextSibling:first.p;
  if(byline) {
    style(author.p,'author');
    if(!authorMatch)add('Check the source byline against the contributor record.');
  } else if(section.contributorName) {
    insert(start,section.contributorName,'author');
    add('Byline supplied from Tracker. Check names and affiliations.');
  } else add('No contributor identified.');
  const after=byline?author.p.nextSibling:start;
  const rest=paras.slice(Number(Boolean(title))+Number(Boolean(byline)));
  const hasAbstract=rest.some(a=>/^abstract\s*([:.—]|$)/i.test(a.text)||/abstract/i.test(a.id)||
    (normal(section.abstractText) && normal(a.text)===normal(section.abstractText)));
  if(options.includeAbstracts && section.abstractText?.trim()) {
    if(hasAbstract)add('Abstract or heading found. Saved abstract omitted. Check the source has the complete text.');
    else {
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
  for(const {p,text,id,i} of rest) {
    let role='body';
    if (/^(references|bibliography|works cited|literature cited|reference list)\s*[:.]?$/i.test(text) && !references && !bio) {
      closeBody(p);references=true;role='h1';
    } else if (/^(author bios?|author biographies|author biography|about the authors?|biographical notes?)\s*:?$/i.test(text) && !bio) {
      if(references) end(p,1); else closeBody(p);
      bio=true;role='h1';
    } else if (/^endnotes\s*:?$/i.test(text)) {notesHeading=true;role='h1';}
    else if (/^abstract\s*:?$/i.test(text)) {role='h1';abstractNext=true;}
    else if (abstractNext || /abstract/i.test(id) || /^abstract\s*[:.—]/i.test(text)) {role='abstract';abstractNext=false;}
    else if (/^(fig(?:ure)?\.?|table|plate)\s+\d+/i.test(text) || /caption/i.test(id)) {
      role='caption'; if(!/caption/i.test(id))add('Check inferred caption at paragraph '+i+'.');
    } else if (/quote|quotation/i.test(id)) role='quote';
    else if (/^(?:Berghahn-)?Heading[1-3]$/i.test(id)) role='h'+id.slice(-1);
    else if (/^(introduction|conclusions?|acknowledg[e]?ments?|appendix|preface|discussion)$/i.test(text))role='h1';
    else if (!bio && (references || /bibliography/i.test(id)))role='reference';
    else if (/list/i.test(id) || nodes(p,'numPr').length) {add('Source lists retained. Review numbering.');continue;}
    else if (text.length<75 && !/[.!?]$/.test(text))add('Check possible heading or credit at paragraph '+i+'.');
    style(p,role);
  }
  if (!references) add('No explicit reference heading found. Check bibliography placement.');
  else add('Check citations and references against Berghahn author–date rules.');
  if(section.bioText?.trim()) {
    if(bio)add('Biography or heading found. Saved biography omitted. Check the source has the complete text.');
    else {
      if(references)end(null,1);else closeBody(null);
      bio=true;insert(null,'Author Bios','h1');
      const text=[section.bioText,section.institutionalAffiliation].filter(Boolean).join('\n');
      for(const line of text.split(/\r?\n/))insert(null,line,'body');
      if(text.trim().split(/\s+/).length>=150)add('Shorten the biography to fewer than 150 words including affiliation and links.');
    }
  } else if(!bio)add('No biography included.');
  if(bio)add('Verify the biography is under 150 words including identifiers.');
  if(!bio && !references && notes && !notesHeading)insert(null,'Endnotes','h1');
  const final=bio?2:references?1:0;
  if(!last)end(null,final);
  options.report.push({chapter:section.id,counts,notes,foot,issues:[...issues]});
  return {xml:Array.from(body.childNodes).map(n=>n.toString()).join(''), final:sections[final]};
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
