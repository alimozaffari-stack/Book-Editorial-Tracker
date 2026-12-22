import { reportDocument } from './reportDocument';
import type { Chapter } from '../types';
import { materialKinds, permissionStatuses } from './chapterMaterials';
import { compareChaptersBySequence, defaultCompilerStages, latestCompilerSource } from './manuscriptCompiler';

export const materialsExportChoices = {
  figures: 'List of Figures',
  tables: 'List of Tables',
  permissions: 'Permissions register',
  permissionsMarkdown: 'Permissions register (Markdown)',
  permissionsWord: 'Permissions register (Word)',
  checklist: 'Materials checklist',
} as const;
export type MaterialsExportKind = keyof typeof materialsExportChoices;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}

function csv(rows: string[][]): string {
  const cell = (value: string) => {
    // Keep imported captions, names, labels and notes from becoming spreadsheet formulas.
    const safe = /^(?:\s*[=+\-@]|[\t\r\n])/u.test(value) ? "'" + value : value;
    return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
  };
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

const recorded = (value?: string) => value?.trim() ? 'Recorded' : 'Not recorded';
const recordedFlag = (value?: string) => /^(yes|true)$/i.test(value?.trim() ?? '') ? 'Marked supplied' : 'Not marked supplied';
const manuscriptStages = new Set(defaultCompilerStages);

export function buildMaterialsExport(chapters: Chapter[], kind: MaterialsExportKind) {
  const sorted = chapters.slice().sort(compareChaptersBySequence);
  const title = materialsExportChoices[kind];
  if (kind === 'figures' || kind === 'tables') {
    const listing = sorted.flatMap(chapter => {
      const rows = (chapter.materials ?? []).filter(row => kind === 'tables' ? row.kind === 'table' : row.kind !== 'table');
      if (!rows.length) return [];
      return ['<h2>' + escapeHtml(chapter.id + ' ' + chapter.title) + '</h2><dl>' + rows.map(row =>
        '<dt><strong>' + escapeHtml(row.label) + '</strong></dt><dd>' +
        escapeHtml(row.caption).replace(/\r\n|\r|\n/g, '<br>') +
        (row.credit ? '<br><em>Credit: ' + escapeHtml(row.credit) + '</em>' : '') + '</dd>',
      ).join('') + '</dl>'];
    }).join('');
    return {
      filename: kind === 'figures' ? 'list-of-figures.doc' : 'list-of-tables.doc',
      mimeType: 'application/msword;charset=utf-8',
      contents: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + title +
        '</title></head><body><h1>' + title + '</h1>' +
        (listing || '<p>' + (kind === 'figures' ? 'No figures or photos recorded.' : 'No tables recorded.') + '</p>') +
        '</body></html>',
    };
  }

  const rows: string[][] = [];
  if (kind !== 'checklist') {
    rows.push(['Chapter ID', 'Chapter title', 'Record type', 'Item type', 'Item label', 'Rights-holder status', 'Evidence file or link', 'Permission notes', 'Declared by', 'Evidence recorded']);
    for (const chapter of sorted) {
      const base = [chapter.id, chapter.title];
      for (const row of chapter.materials ?? []) {
        rows.push([...base, 'Rights-holder permission', materialKinds[row.kind], row.label, permissionStatuses[row.permissionStatus],
          row.permissionReference, row.permissionNotes, '', recorded(row.permissionReference)]);
      }
      for (const declaration of chapter.contributorDeclarations ?? []) {
        rows.push([...base, 'Contributor declaration', '', '', '', declaration.reference, '', declaration.contributor, recorded(declaration.reference)]);
      }
      if (!chapter.contributorDeclarations?.length) {
        rows.push([...base, 'Contributor declaration', '', '', '', '', '', '', 'No contributor declaration recorded']);
      }
    }
  } else {
    rows.push(['Chapter ID', 'Chapter title', 'Contributor', 'Record type', 'Item type', 'Item label', 'Item file status',
      'Item file or link', 'Caption', 'Credit', 'Rights-holder status', 'Permission evidence file or link',
      'Contributor declaration file or link', 'Submitted manuscript stage', 'Manuscript file reference',
      'Abstract text', 'Bio text', 'Index terms', 'Chapter or declaration notes']);
    for (const chapter of sorted) {
      const base = [chapter.id, chapter.title, chapter.contributorName ?? ''];
      const source = latestCompilerSource(chapter, manuscriptStages);
      const declarations = chapter.contributorDeclarations ?? [];
      const materials = chapter.materials ?? [];
      const notes = [materials.length ? materials.length + ' item(s) recorded' : 'No items recorded',
        declarations.length ? declarations.length + ' contributor declaration(s) recorded' : 'No contributor declaration recorded'].join('; ');
      rows.push([...base, 'Chapter', '', '', '', '', '', '', '', '', '', source?.stage ?? 'No file recorded',
        source?.sourceRelativePath || source?.sourceFileName || '', recorded(chapter.abstractText), recorded(chapter.bioText),
        recordedFlag(chapter.indexingTermsSubmitted), notes]);
      for (const row of materials) {
        rows.push([...base, 'Material', materialKinds[row.kind], row.label, row.reference.trim() ? 'File reference recorded' : 'No file recorded',
          row.reference, recorded(row.caption), recorded(row.credit), permissionStatuses[row.permissionStatus],
          row.permissionReference, '', '', '', '', '', '', '']);
      }
      for (const declaration of declarations) {
        rows.push([...base, 'Contributor declaration', '', '', '', '', '', '', '', '', declaration.reference,
          '', '', '', '', '', declaration.contributor]);
      }
    }
  }
  if (kind === 'permissionsMarkdown' || kind === 'permissionsWord') {
    const format = kind === 'permissionsMarkdown' ? 'md' : 'doc';
    return {
      filename: 'permissions-register.' + format,
      mimeType: format === 'md' ? 'text/markdown;charset=utf-8' : 'application/msword;charset=utf-8',
      contents: reportDocument(materialsExportChoices.permissions, rows, format),
    };
  }
  return { filename: kind === 'permissions' ? 'permissions-register.csv' : 'materials-checklist.csv', mimeType: 'text/csv;charset=utf-8', contents: csv(rows) };
}
