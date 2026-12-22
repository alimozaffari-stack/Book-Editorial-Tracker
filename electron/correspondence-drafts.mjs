// Drafts are plain text, never dispatch evidence or file references.
const fields = ['id','chapterId','templateLabel','subject','body','updatedAt','updatedBy'];
const line = (value, limit) => typeof value === 'string' && value.length <= limit &&
  !!value.trim() && !/[\x00-\x1f\x7f]/.test(value);

export function validateCorrespondenceDrafts(rows, chapters = undefined) {
  if (!Array.isArray(rows) || rows.length > 50) throw Error('Invalid email draft list.');
  const ids = new Set(), owners = new Set();
  return Array.from(rows, row => {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        Object.keys(row).some(key => !fields.includes(key))) throw Error('Invalid email draft.');
    const {id, chapterId, templateLabel, subject, body, updatedAt, updatedBy} = row;
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,100}$/i.test(id) || ids.has(id) ||
        !line(chapterId,100) || owners.has(chapterId) || /[\\/]/.test(chapterId) ||
        (chapters && chapters.filter(c => c?.id === chapterId).length !== 1))
      throw Error('Each email draft must have a unique ID and belong to one distinct chapter.');
    if (!line(templateLabel,120) || !line(subject,500) || !line(updatedBy,120) ||
        typeof body !== 'string' || body.length > 32000 || !body.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body) ||
        typeof updatedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(updatedAt) ||
        !Number.isFinite(Date.parse(updatedAt)) || new Date(updatedAt).toISOString() !== (updatedAt.length === 20 ? updatedAt.slice(0,-1) + '.000Z' : updatedAt))
      throw Error('Invalid email draft text or update details.');
    ids.add(id);
    owners.add(chapterId);
    return {id, chapterId, templateLabel, subject, body, updatedAt, updatedBy};
  });
}
