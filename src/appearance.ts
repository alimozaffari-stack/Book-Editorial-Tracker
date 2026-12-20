export type Appearance = 'warm' | 'classic';
export type Spacing = 'relaxed' | 'compact';
const spacingKey = 'book-editorial-tracker:spacing';
export async function readSpacing(): Promise<Spacing> {
  try {
    const value = window.editorialTracker ? await window.editorialTracker.getSpacing() : localStorage.getItem(spacingKey);
    return value === 'compact' ? 'compact' : 'relaxed';
  } catch { return 'relaxed'; }
}
export async function saveSpacing(value: Spacing) {
  if (window.editorialTracker) await window.editorialTracker.setSpacing(value);
  else localStorage.setItem(spacingKey, value);
}

const storageKey = 'book-editorial-tracker:appearance';

export async function readAppearance(): Promise<Appearance> {
  try {
    const desktop = window.editorialTracker;
    const value = desktop ? await desktop.getAppearance() : localStorage.getItem(storageKey);
    return value === 'classic' ? 'classic' : 'warm';
  } catch {
    return 'warm';
  }
}

export async function saveAppearance(appearance: Appearance): Promise<void> {
  const desktop = window.editorialTracker;
  if (desktop) await desktop.setAppearance(appearance);
  else localStorage.setItem(storageKey, appearance);
}
