export type Appearance = 'warm' | 'classic';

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
