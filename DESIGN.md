---
name: Book Editorial Tracker
description: Warm editorial desktop palette and restrained operational UI for managing edited-volume chapters, reviews, and manuscript compilation.
colors:
  accent: "#673054"
  accent-hover: "#461d39"
  accent-soft: "#eadde6"
  accent-border: "#d5c4cf"
  link-underline: "#87647c"
  focus: "#773e63"
  canvas: "#faf9f7"
  chrome: "#eee9ed"
  sidebar: "#f3eff2"
  surface: "#ffffff"
  surface-subtle: "#f4f1f3"
  border: "#dbd7db"
  border-strong: "#c3bdc2"
  ink: "#252429"
  ink-secondary: "#443c43"
  ink-muted: "#625a62"
  success-bg: "#e6f2ec"
  success-ink: "#166534"
  success-border: "#b7dec9"
  warning-bg: "#fdf6e7"
  warning-ink: "#92400e"
  warning-border: "#e8d09a"
  danger-bg: "#fae8e8"
  danger-ink: "#9f1239"
  danger-border: "#e7b8bf"
typography:
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: "0.04em"
  mono:
    fontFamily: "ui-monospace, 'Cascadia Code', Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-soft:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent}"
    rounded: "{rounded.md}"
    padding: "8px 14px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "20px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
---

# Design System: Book Editorial Tracker

## Overview

**Creative North Star: "The Editorial Desk"**

Book Editorial Tracker is a calm, long-session desktop workspace for academic book editors managing chapters, contributor revisions, permissions, and publisher manuscript compilation. Its visual language is **Aubergine**: warm paper surfaces soften glare during multi-hour reading and review sessions, while aubergine anchors actions and links without decorative noise.

**Aubergine** is the default. The **Appearance** selector under **Theme** in the sidebar also offers **Classic White & Blue**, which restores the original white surfaces, cool neutrals, indigo actions, and chart colours. Both palettes use the same layouts, text labels, and keyboard focus treatment. The choice is saved locally for the app and does not travel with a project.

This is an operational tool, not a marketing site. Precision, scannability, predictable Windows desktop conventions, and plain editorial language outrank visual flair. Every accent, badge, and divider exists to clarify what needs editorial attention right now and keep audit records distinct from active tasks.

**Key Characteristics:**
- Warm paper canvas paired with alabaster cards and hairline stone borders to reduce glare while keeping dense chapter tables crisp.
- Primary actions and keyboard focus rings use the active palette’s accent and focus tokens.
- Strict separation of active editorial work, recorded file references, and compiler-verified files on disk.
- Plain editorial wording in routine workflows, with exact technical identifiers retained for diagnosis.

## Colors

The palette pairs warm paper neutrals with a single aubergine accent and restrained, high-contrast status tones. All tokens are defined in `src/index.css` as `--bet-*` custom properties and mapped into Tailwind's `@theme`.

| Token | Aubergine (default) | Classic White & Blue |
| --- | --- | --- |
| `canvas` | `#faf9f7` | `#f9fafb` |
| `chrome` | `#eee9ed` | `#f1f5f9` |
| `sidebar` | `#f3eff2` | `#ffffff` |
| `surface` | `#ffffff` | `#ffffff` |
| `surface-subtle` | `#f4f1f3` | `#f8fafc` |
| `border` | `#dbd7db` | `#e5e7eb` |
| `border-strong` | `#c3bdc2` | `#cbd5e1` |
| `field-border` | `#81757e` | `#758298` |
| `ink` | `#252429` | `#111827` |
| `ink-secondary` | `#443c43` | `#374151` |
| `ink-muted` | `#625a62` | `#475569` |
| `accent` | `#673054` | `#4338ca` |
| `accent-hover` | `#461d39` | `#3730a3` |
| `accent-soft` | `#eadde6` | `#eef2ff` |
| `accent-border` | `#d5c4cf` | `#c7d2fe` |
| `link-underline` | `#87647c` | `#6366f1` |
| `focus` | `#773e63` | `#4338ca` |

### Primary
- **Aubergine** (`accent`): Primary buttons, active navigation labels, chapter links, and key action triggers.
- **Midnight Aubergine** (`accent-hover`): Hover and active state for primary buttons and underlined links.
- **Mist Aubergine** (`accent-soft`): Active navigation item fill, selected table row highlight, soft action buttons, and text selection highlight.
- **Slate Mist** (`accent-border`): Subtle border around soft action buttons and batch-action banners.
- **Soft Aubergine Underline** (`link-underline`): Restrained default underline on clickable chapter titles and report filters.
- **Focus Ring** (`focus`): Exclusive 2px `:focus-visible` keyboard focus outline across controls, inputs, disclosure summaries, and jumped section headings.

### Neutral
- **Warm Paper** (`canvas`): Primary workspace background behind cards and tables.
- **Recessed Linen** (`chrome`): Window titlebar, recessed table headers, and muted utility strips.
- **Warm Parchment** (`sidebar`): Persistent left navigation rail, subtly distinct from both canvas and cards.
- **Warm Alabaster** (`surface`): Primary cards, table cells, dialogs, and form inputs.
- **Soft Linen** (`surface-subtle`): Secondary inset bands (such as the separately tracked Introduction strip) and table row hover fills.
- **Warm Stone** (`border`): Default hairline borders, card outlines, and horizontal dividers.
- **Weathered Stone** (`border-strong`): Input borders and secondary button outlines.
- **Charcoal Ink** (`ink`): Page titles, section headings, chapter titles, and primary metric values (~16:1 on alabaster).
- **Editorial Graphite** (`ink-secondary`): Body copy, table values, and form labels (~10.8:1 on alabaster).
- **Muted Umber** (`ink-muted`): Helper text, metadata captions, and placeholders (~7.5:1 on alabaster, ~6.8:1 on paper — exceeds WCAG AA 4.5:1 everywhere).

### Semantic Statuses
- **Success / Verified** (`success-bg`, `success-ink`, `success-border`): Confirmed receipts, verified compiler files, and save confirmations.
- **Warning / Attention** (`warning-bg`, `warning-ink`, `warning-border`): Missing or pending compiler sources, workflow conflicts, and shared-folder cautions.
- **Danger / Destructive** (`danger-bg`, `danger-ink`, `danger-border`): Missing required items, error alerts, mistake-voiding controls, and the typed `RESET` Danger Zone.

### Named Rules
- **The One Aubergine Voice Rule.** Aubergine (`accent`) is reserved for primary actions, active navigation, and interactive links. Do not introduce competing blue, purple, or saturated brand hues.
- **The Distinct Focus Ring Rule.** Keyboard focus always renders as a 2px Focus Ring (`focus`) on `:focus-visible`, clearly distinguishable from primary button fills. Never suppress keyboard focus outlines; suppress focus ring on `<main>` only after pointer-initiated tab switches.
- **The Tinted Neutral Floor Rule.** Use the selected palette’s canvas and surface tokens. Secondary and placeholder text must stay at or above `ink-muted` (≥4.5:1 contrast).

## Typography

**Interface Font:** Platform UI sans (`system-ui, -apple-system, 'Segoe UI', sans-serif`) for crisp Windows desktop rendering without external font dependencies.
**Identifier Font:** System monospace (`ui-monospace, 'Cascadia Code', Consolas, monospace`) reserved exclusively for diagnostic identifiers (project IDs, file fingerprints, relative paths).

**Character:** Clear, calm hierarchy built through modest size steps, semibold headings, balanced display lines, and tabular numerals (`tabular-nums`) for all chapter IDs (`CH04`, `CH10`), counts, word totals, and dates.

### Hierarchy
- **Headline** (`headline`): Page titles (`Tasks`, `Chapters`, `Dashboard`, `Project & Help`, startup heading).
- **Title** (`title`): Section and dialog headings (`Next actions`, `Compile Manuscript`, `Help`).
- **Body** (`body`): Routine copy, form controls, table cells, and activity summaries, constrained to 65–75ch for prose paragraphs.
- **Label** (`label`): Table column headers and chapter section dividers; uppercase only for compact structural table headers and form section rules.
- **Monospace** (`mono`): Exact diagnostic identifiers inside disclosures or verification fields.

### Named Rules
- **The Tabular Alignment Rule.** Every chapter ID, word count, and status tally uses `tabular-nums` so columns and metric rows align cleanly while scanning.

## Layout

The desktop shell uses a full-viewport grid (`h-dvh`) with a fixed 32px frameless titlebar (`chrome`), a scrollable workspace row, and a persistent application-version footer. Inside an open project, the 14rem sidebar collapses on desktop. Narrow screens use the Menu button.

- **Desktop standard (`1440×900`):** Full sidebar visible; multi-column summary grids (2-column Dashboard worklist/readiness, 3-column Tasks readiness strip, 2-column Help guide).
- **Compact desktop (`900×760`):** Sidebar remains pinned; tables scroll horizontally inside dedicated keyboard-focusable regions with sticky left/right columns; zero main-pane horizontal overflow.
- **Narrow window (`740×800`):** Sidebar collapses into a single-row top header with an expandable `Menu` toggle (`aria-expanded`), keeping content full-width and unclipped.

## Elevation & Depth

Surfaces are **flat by default**, using warm tonal layering (`canvas` → `sidebar` → `surface`) and hairline stone borders (`border`) rather than drop shadows. Ambient shadows appear only on floating modal dialogs (`ChapterDetail`, `CompileManuscriptModal`, `ChapterIntake`) and dropdown popovers (`Columns` menu) to separate foreground tasks from the workspace behind them.

### Named Rules
- **The Flat-By-Default Rule.** Cards, tables, and summary strips rely on surface contrast and `1px` `border` strokes, never heavy card shadows.

## Shapes

Restrained desktop geometry: `8px` (`md`) for buttons and form inputs, `12px` (`lg`) for cards and disclosure panels, `16px` (`xl`) for modal dialogs, and full pills (`pill`) solely for compact status badges (`Yes`, `No`, feedback links).

## Components

### Buttons
- **Shape:** Gently curved (`8px`).
- **Primary (`button-primary`):** Solid Aubergine fill with crisp white text; reserved for one primary action per view or dialog footer (`Open local project`, `Save Changes`, `Save report as CSV`, `Save publisher manuscript as Word`).
- **Soft Action (`button-soft`):** Mist Aubergine fill with Slate Mist border and Aubergine text for routine chapter actions (`Editor update`).
- **Secondary (`button-secondary`):** Warm Alabaster fill with Weathered Stone border and Graphite text for secondary actions (`Compile Manuscript`, `Back to Tasks`, `Close`).
- **Destructive:** Solid crimson (`danger-ink`) with white text only for confirmed destructive actions (`Delete Selected`, `Start new project`, `Confirm mistake`).

### Status Pills
- **Style:** Compact rounded pills (`pill`, `12px` medium text) using semantic status pairs (`success`, `warning`, `danger`) with explicit text labels — never colour alone.

### Cards & Disclosures
- **Style:** Warm Alabaster fill (`surface`), `1px` Warm Stone border (`border`), `12px` radius (`lg`), `16–20px` internal padding.
- **Progressive Disclosure:** Secondary audit tables (`Readiness summary`, `Chapter evidence — record checks`, `Advanced editorial & readiness imports`, technical IDs) use native `<details>` with rotating chevron indicators so primary tasks stay above the fold.

### Inputs & Selects
- **Style:** Warm Alabaster fill (`surface`), `1px` Weathered Stone border (`border-strong`), `8px` radius (`md`), `ink-muted` placeholders, and Aubergine caret/checkbox accent.
- **Focus:** `2px` Focus Ring (`focus`) on `:focus-visible`.

### Navigation & Dialogs
- **Sidebar:** Workspace, Book contents and Project group the navigation links. Theme, Quick help and Close project sit below them. The active page uses `aria-current="page"`.
- **Dialogs:** Native `<dialog>` or ARIA modal (`role="dialog" aria-modal="true"`) with `Escape` dismiss, `Tab` focus trapping, contextual return button (`Back to Tasks`, `Back to Dashboard`, `Back to Chapters`), and exact scroll/focus restoration on close.

## Do's and Don'ts

### Do:
- **Do** use `--bet-*` tokens and mapped theme colors so every screen, modal, and chart shares the Aubergine palette.
- **Do** keep keyboard focus visible using `focus` on every interactive element, summary, and jumped section heading.
- **Do** pair every semantic status colour with explicit text and wrap long filenames/identifiers (`break-words`) so `900×760` layouts never overflow horizontally.
- **Do** use plain editorial wording in routine actions while keeping exact diagnostic IDs and SHA-256 fingerprints accessible for verification.
- **Do** preserve all fail-closed compilation guards and typed `RESET` / JSON-backup safeguards.

### Don't:
- **Don't** introduce raw Tailwind violet-indigo (`#4f46e5` / `#6366f1`) or stark cool gray surfaces alongside warm paper tokens.
- **Don't** put decorative kickers, nested summary cards, or icon-only navigation buttons in operational views.
- **Don't** leave dead-end instructions like non-clickable `"Check in Compile Manuscript"` text when a direct action can open the right screen.
- **Don't** expose internal storage or legacy implementation terms (such as `"Firestore"` or `"Stage 3"`) in routine editor guidance.
