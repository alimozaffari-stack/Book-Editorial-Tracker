import { useState } from 'react';
import { EmptyCollection, type CollectionActions } from './EmptyCollection';
import { Download } from 'lucide-react';
import { deriveChapterProgress } from '../domain/chapterProgress';

export function BiosView({ chapters, onEditEntry, onViewChapters, editable = true }: CollectionActions) {
  const [message, setMessage] = useState('');
  const [savedPath, setSavedPath] = useState('');
  const [busy, setBusy] = useState(false);
  // Sort chapters by contributorName alphabetically
  const sortedChapters = [...chapters].sort((a, b) => 
    a.contributorName.localeCompare(b.contributorName)
  );

  const handleDownload = async () => {
    if (!window.editorialTracker) { setMessage('Biography export is available in the desktop app.'); return; }
    setBusy(true); setMessage('');
    let content = `<html><head><meta charset="utf-8"><title>Biographical Statements</title></head><body>`;
    content += `<h1>Biographical Statements</h1>`;
    
    sortedChapters.forEach(chapter => {
      if (chapter.bioText) {
        content += `<h2>${escapeHtml(chapter.contributorName)}</h2>`;
        content += `<p>${escapeHtml(chapter.bioText).replace(/\n/g, '<br/>')}</p>`;
        content += `<br/>`;
      }
    });
    
    content += `</body></html>`;
    
    try {
      const result = await window.editorialTracker.saveLocalExport('Biographical_Statements.doc', content);
      if (result.cancelled) { setMessage('Export cancelled.'); return; }
      setSavedPath(result.filePath ?? ''); setMessage(result.filePath ? `Saved to ${result.filePath}` : 'Biography export saved.');
    } catch { setMessage('Nothing was saved. Choose a destination and try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Biographical Statements</h1>
        {chapters.some(c => c.bioText?.trim()) && <div className="flex flex-wrap items-center gap-3"><button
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
        {!sortedChapters.some(c => c.bioText?.trim()) ? (
          <EmptyCollection chapters={sortedChapters} kind="bio" onEditEntry={editable ? onEditEntry : undefined} onViewChapters={onViewChapters} />
        ) : (
          sortedChapters.map(chapter => chapter.bioText ? (
            <div key={chapter.id} className="border-b border-gray-100 pb-6 last:border-0 last:pb-0">
              <h2 className="text-lg font-bold text-gray-900 mb-2">{onEditEntry ? <button type="button" className="text-left text-accent underline underline-offset-4"
                onClick={e => onEditEntry(chapter, e.currentTarget, sortedChapters.filter(c => c.bioText))}>{chapter.contributorName}</button> : chapter.contributorName}</h2>
              <p className="text-xs text-indigo-700 mb-2">{chapter.id} · Current stage: {deriveChapterProgress(chapter).currentStage.label}</p>
              <div className="max-w-[70ch] whitespace-pre-wrap wrap-anywhere leading-relaxed text-gray-700">{chapter.bioText}</div>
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
