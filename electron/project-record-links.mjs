export const PROJECT_RECORD_KINDS = ['proposal', 'contract', 'amendment', 'correspondence'];
export const PROJECT_RECORD_EXTENSIONS = ['pdf', 'docx', 'txt', 'eml', 'msg'];
export const MAX_PROJECT_RECORD_LINKS = 50;

const controls = /[\u0000-\u001f\u007f]/;
const reservedFilename = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;

/** @param {unknown} value */
export function projectRecordReferenceKind(value) {
  if (typeof value !== 'string' || !value || value !== value.trim() || value.length > 2048 || controls.test(value)) return;
  if (/^https:\/\/[^/\s]/i.test(value)) {
    if (/\s|\\/.test(value) || /^https:\/\/[^/?#]*@/i.test(value)) return;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) return 'https';
    } catch { return; }
    return;
  }
  if (/[\\:*?"<>|]/.test(value)) return;
  const parts = value.split('/');
  if (parts.some(part => !part || /[. ]$/.test(part) || reservedFilename.test(part))) return;
  const extension = /\.([a-z0-9]+)$/i.exec(parts.at(-1) ?? '')?.[1]?.toLowerCase();
  if (PROJECT_RECORD_EXTENSIONS.includes(extension)) return 'file';
}

/** @param {unknown} value */
export function validateProjectRecordLinks(value) {
  if (!Array.isArray(value) || value.length > MAX_PROJECT_RECORD_LINKS) throw new Error('Invalid proposal and contract records.');
  const ids = new Set();
  return value.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Invalid proposal or contract record.');
    const { id, kind, label, reference } = entry;
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,100}$/i.test(id) || ids.has(id)) throw new Error('Invalid or duplicate proposal or contract record ID.');
    if (!PROJECT_RECORD_KINDS.includes(kind) || typeof label !== 'string' || !label.trim() || label.length > 160 || controls.test(label)) throw new Error('Choose a record type and enter a name of up to 160 characters.');
    if (!projectRecordReferenceKind(reference)) throw new Error('Use a valid HTTPS link without embedded credentials or choose a supported file in the project folder.');
    ids.add(id);
    return { id, kind, label: label.trim(), reference };
  });
}
