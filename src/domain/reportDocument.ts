// Use labelled entries instead of squeezing a wide register onto a printed page.
export function reportDocument(title: string, [fields, ...rows]: string[][], format: 'md' | 'doc') {
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  if (format === 'md') {
    const literal = (value: string) => escape(value).replace(/[\\\[\]*_|!~#`]/g, '\\$&').replace(/\r\n?|\n/g, '<br>');
    return '# ' + literal(title) + '\n\n' + rows.map(row =>
      row.map((value, i) => '- **' + fields[i] + '** ' + (literal(value) || '—')).join('\n')
    ).join('\n\n---\n\n') + '\n';
  }
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + escape(title) +
    '</title></head><body><h1>' + escape(title) + '</h1>' + rows.map(row =>
      '<p>' + row.map((value, i) => '<strong>' + fields[i] + '</strong> ' +
        (escape(value).replace(/\r\n?|\n/g, '<br>') || '—')).join('<br>') + '</p>'
    ).join('') + '</body></html>';
}
