import { useState } from 'react';
import { EmptyCollection, type CollectionActions } from './EmptyCollection';
import { Download } from 'lucide-react';
import { deriveChapterProgress } from '../domain/chapterProgress';

export function AbstractsView({ chapters, onEditEntry, onViewChapters, editable = true }: CollectionActions) {
  const [message, setMessage] = useState('');
  const [savedPath, setSavedPath] = useState('');
  const [busy, setBusy] = useState(false);
  // Sort chapters by chapter ID (assuming CH00, CH01, etc.)
  const sortedChapters = [...chapters].sort((a, b) => 
    a.id.localeCompare(b.id)
  );

  const handleDownload = async () => {
    if (!window.editorialTracker) { setMessage('Abstract export is available in the desktop app.'); return; }
    setBusy(true); setMessage('');
    let content = `<html><head><meta charset="utf-8"><title>Abstracts</title></head><body>`;
    content += `<h1>Chapter Abstracts</h1>`;
    
    sortedChapters.forEach(chapter => {
      if (chapter.abstractText) {
        content += `<h2>${escapeHtml(chapter.title)}</h2>`;
        content += `<p><strong>${escapeHtml(chapter.contributorName)}</strong><br/>`;
        if (chapter.institutionalAffiliation) {
          content += `${escapeHtml(chapter.institutionalAffiliation)}<br/>`;
        }
        content += `${escapeHtml(chapter.contributorEmail)}</p>`;
        content += `<p>${escapeHtml(chapter.abstractText).replace(/\n/g, '<br/>')}</p>`;
        content += `<br/><hr/><br/>`;
      }
    });
    
    content += `</body></html>`;
    
    try {
      const result = await window.editorialTracker.saveLocalExport('Chapter_Abstracts.doc', content);
      if (result.cancelled) { setMessage('Export cancelled.'); return; }
      setSavedPath(result.filePath ?? ''); setMessage(result.filePath ? `Saved to ${result.filePath}` : 'Abstract export saved.');
    } catch { setMessage('Nothing was saved. Choose a destination and try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Chapter Abstracts</h1>
        {chapters.some(c => c.abstractText?.trim()) && <div className="flex flex-wrap items-center gap-3"><button
          onClick={handleDownload}
          disabled={busy}
          className="inline-flex items-center px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors"
        >
          <Download className="w-4 h-4 mr-2" />
          {busy ? 'Saving…' : 'Save Word document'}
        </button>{savedPath && <button onClick={() => window.editorialTracker?.openFolderForFile(savedPath)} className="text-sm font-medium text-indigo-700">Open folder</button>}</div>}
      </div>
      {message && <p className="text-sm text-gray-700" role="status">{message}</p>}

      <div className="space-y-6 rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
        {!sortedChapters.some(c => c.abstractText?.trim()) ? (
          <EmptyCollection chapters={sortedChapters} kind="abstract" onEditEntry={editable ? onEditEntry : undefined} onViewChapters={onViewChapters} />
        ) : (
          sortedChapters.map(chapter => chapter.abstractText ? (
            <div key={chapter.id} className="border-b border-gray-200 pb-8 last:border-0 last:pb-0">
              <h2 className="text-xl font-bold text-gray-900 mb-1 text-balance">{onEditEntry ? <button type="button" className="text-left text-accent underline underline-offset-4"
                onClick={e => onEditEntry(chapter, e.currentTarget, sortedChapters.filter(c => c.abstractText))}>{chapter.title}</button> : chapter.title}</h2>
              <p className="mb-2 text-sm text-gray-600">{chapter.id} · {deriveChapterProgress(chapter).currentStage.label}</p>
              <div className="text-sm text-gray-600 mb-4">
                <p className="font-semibold text-gray-900">{chapter.contributorName}</p>
                {chapter.institutionalAffiliation && <p>{chapter.institutionalAffiliation}</p>}
                <p>{chapter.contributorEmail}</p>
              </div>
              <div className="max-w-[70ch] whitespace-pre-wrap wrap-anywhere leading-relaxed text-gray-700">{chapter.abstractText}</div>
            </div>
          ) : null)
        )}
      </div>
    </div>
  );
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
