import React from 'react';
import type { Appearance, Spacing } from '../appearance';

export function SidebarToggle({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  const label = expanded ? 'Hide navigation sidebar' : 'Show navigation sidebar';
  return <button type="button" className="sidebar-toggle hidden md:grid md:place-items-center" aria-controls="project-sidebar"
    aria-expanded={expanded} aria-label={label} title={label} onClick={onToggle}>
    {expanded ? '←' : '→'}
  </button>;
}

export function ThemeMenu({ appearance, appearanceSaving, appearanceError, changeAppearance,
  spacing, spacingBusy, spacingError, changeSpacing }: {
  appearance: Appearance;
  appearanceSaving: boolean;
  appearanceError: boolean;
  changeAppearance: (next: Appearance) => void;
  spacing: Spacing;
  spacingBusy: boolean;
  spacingError: boolean;
  changeSpacing: (next: Spacing) => void;
}) {
  return <>
    <button type="button" className="sidebar-item" {...{ popoverTarget: 'tracker-theme' }}>Theme</button>
    <div id="tracker-theme" {...{ popover: 'auto' }} role="group" aria-label="Theme"
      className="m-auto max-w-[95vw] rounded-xl border bg-white p-4 text-sm text-gray-900 shadow-lg">
      <div className="grid gap-3">
        <label className="flex flex-wrap items-center justify-between gap-2">
          Appearance
          <select className="rounded-md border border-slate-300 bg-white px-2 py-1 text-gray-900" value={appearance} aria-busy={appearanceSaving}
            onChange={event => void changeAppearance(event.currentTarget.value === 'classic' ? 'classic' : 'warm')}>
            <option value="warm">Aubergine</option>
            <option value="classic">Classic White &amp; Blue</option>
          </select>
        </label>
        {appearanceError && <span role="status" className="text-red-700">Could not save appearance. Try again.</span>}
        <label className="flex flex-wrap items-center justify-between gap-2">Spacing
          <select className="rounded-md border border-slate-300 bg-white px-2 py-1 text-gray-900" value={spacing}
            aria-busy={spacingBusy} onChange={e => void changeSpacing(e.currentTarget.value === 'compact' ? 'compact' : 'relaxed')}>
            <option value="relaxed">Relaxed</option>
            <option value="compact">Compact</option>
          </select>
        </label>
        {spacingError && <span role="alert" className="text-red-700">Could not save spacing. Try again.</span>}
      </div>
    </div>
  </>;
}
