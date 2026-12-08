---
name: Book Editorial Tracker
description: Warm editorial desktop palette and restrained operational UI for managing edited-volume chapters, reviews, and manuscript compilation.
colors:
  accent: "#1e3a5f"
  accent-hover: "#162c48"
  accent-soft: "#e8eff6"
  accent-border: "#b8cbe0"
  link-underline: "#8aa7c7"
  focus: "#1d4ed8"
  canvas: "#f6f4ee"
  chrome: "#f1ede4"
  sidebar: "#fcfbf8"
  surface: "#fffdfa"
  surface-subtle: "#f3efe6"
  border: "#ded8cb"
  border-strong: "#c7bfb0"
  ink: "#1c1917"
  ink-secondary: "#3f3a34"
  ink-muted: "#575148"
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

Book Editorial Tracker is a calm, long-session desktop workspace for academic book editors managing chapters, contributor revisions, permissions, and publisher manuscript compilation. Its visual language is **Muted Warm Light**: warm paper surfaces soften glare during multi-hour reading and review sessions, while deep editorial navy anchors actions and links without decorative noise.

**Warm Light** is the default. The **Appearance** selector in the footer also offers **Classic White & Blue**, which restores the original white surfaces, cool neutrals, indigo actions, and chart colours. Both palettes use the same layouts, text labels, and keyboard focus treatment. The choice is saved locally for the app and does not travel with a project.

This is an operational tool, not a marketing site. Precision, scannability, predictable Windows desktop conventions, and plain editorial language outrank visual flair. Every accent, badge, and divider exists to clarify what needs editorial attention right now and keep audit records distinct from active tasks.

**Key Characteristics:**
- Warm paper canvas paired with alabaster cards and hairline stone borders to reduce glare while keeping dense chapter tables crisp.
- Deep editorial navy primary actions contrasted against a distinct cobalt keyboard focus ring so focus state is never confused with a filled button.
- Strict separation of active editorial work, recorded file references, and compiler-verified files on disk.
- Plain editorial wording in routine workflows, with exact technical identifiers retained for diagnosis.

## Colors

The palette pairs warm paper neutrals with a single deep editorial navy accent and restrained, high-contrast status tones. All tokens are defined in `src/index.css` as `--bet-*` custom properties and mapped into Tailwind's `@theme`.

### Primary
- **Editorial Navy** (`accent`): Primary buttons, active navigation labels, chapter links, and key action triggers. Provides ~11.6:1 contrast against warm alabaster surfaces and white button text.
- **Midnight Navy** (`accent-hover`): Hover and active state for primary buttons and underlined links.
- **Mist Navy** (`accent-soft`): Active navigation item fill, selected table row highlight, soft action buttons, and text selection highlight.
- **Slate Mist** (`accent-border`): Subtle border around soft action buttons and batch-action banners.
- **Soft Navy Underline** (`link-underline`): Restrained default underline on clickable chapter titles and report filters.
- **Cobalt Focus Ring** (`focus`): Exclusive 2px `:focus-visible` keyboard focus outline across controls, inputs, disclosure summaries, and jumped section headings.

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
- **The One Navy Voice Rule.** Editorial Navy (`accent`) is reserved for primary actions, active navigation, and interactive links. Do not introduce competing blue, purple, or saturated brand hues.
- **The Distinct Focus Ring Rule.** Keyboard focus always renders as a 2px Cobalt Focus Ring (`focus`) on `:focus-visible`, clearly distinguishable from navy button fills. Never suppress keyboard focus outlines; suppress focus ring on `<main>` only after pointer-initiated tab switches.
- **The Tinted Neutral Floor Rule.** Never use pure stark `#ffffff` page backgrounds or cool slate grays next to warm paper surfaces. Secondary and placeholder text must stay at or above `ink-muted` (≥4.5:1 contrast).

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

The desktop shell uses a full-viewport grid (`h-dvh`) with a fixed 32px frameless titlebar (`chrome`), a scrollable workspace row, and a persistent application-version footer. Inside an open project, a 256px pinned left sidebar (`sidebar`) stays visible while `<main>` scrolls independently.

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
- **Primary (`button-primary`):** Solid Editorial Navy fill with crisp white text; reserved for one primary action per view or dialog footer (`Open local project`, `Save Changes`, `Save report as CSV`, `Save publisher manuscript as Word`).
- **Soft Action (`button-soft`):** Mist Navy fill with Slate Mist border and Editorial Navy text for routine chapter actions (`Editor update`).
- **Secondary (`button-secondary`):** Warm Alabaster fill with Weathered Stone border and Graphite text for secondary actions (`Compile Manuscript`, `Back to Tasks`, `Close`).
- **Destructive:** Solid crimson (`danger-ink`) with white text only for confirmed destructive actions (`Delete Selected`, `Start new project`, `Confirm mistake`).

### Status Pills
- **Style:** Compact rounded pills (`pill`, `12px` medium text) using semantic status pairs (`success`, `warning`, `danger`) with explicit text labels — never colour alone.

### Cards & Disclosures
- **Style:** Warm Alabaster fill (`surface`), `1px` Warm Stone border (`border`), `12px` radius (`lg`), `16–20px` internal padding.
- **Progressive Disclosure:** Secondary audit tables (`Readiness summary`, `Chapter evidence — record checks`, `Advanced editorial & readiness imports`, technical IDs) use native `<details>` with rotating chevron indicators so primary tasks stay above the fold.

### Inputs & Selects
- **Style:** Warm Alabaster fill (`surface`), `1px` Weathered Stone border (`border-strong`), `8px` radius (`md`), `ink-muted` placeholders, and Editorial Navy caret/checkbox accent.
- **Focus:** `2px` Cobalt Focus Ring (`focus`) on `:focus-visible`.

### Navigation & Dialogs
- **Sidebar:** Fixed order (`Project & Help`, `Dashboard`, `Chapters`, `Figures & Tables`, `Tasks`, `Bios`, `Abstracts`, `Activity`, `Backups & intake`) with Mist Navy active highlight and `aria-current="page"`.
- **Dialogs:** Native `<dialog>` or ARIA modal (`role="dialog" aria-modal="true"`) with `Escape` dismiss, `Tab` focus trapping, contextual return button (`Back to Tasks`, `Back to Dashboard`, `Back to Chapters`), and exact scroll/focus restoration on close.

## Do's and Don'ts

### Do:
- **Do** use `--bet-*` tokens and mapped theme colors so every screen, modal, and chart shares the Muted Warm Light palette.
- **Do** keep keyboard focus visible in Cobalt (`#1d4ed8`) on every interactive element, summary, and jumped section heading.
- **Do** pair every semantic status colour with explicit text and wrap long filenames/identifiers (`break-words`) so `900×760` layouts never overflow horizontally.
- **Do** use plain editorial wording in routine actions while keeping exact diagnostic IDs and SHA-256 fingerprints accessible for verification.
- **Do** preserve all fail-closed compilation guards and typed `RESET` / JSON-backup safeguards.

### Don't:
- **Don't** introduce raw Tailwind violet-indigo (`#4f46e5` / `#6366f1`) or stark cool gray surfaces alongside warm paper tokens.
- **Don't** put decorative kickers, nested summary cards, or icon-only navigation buttons in operational views.
- **Don't** leave dead-end instructions like non-clickable `"Check in Compile Manuscript"` text when a direct action can open the right screen.
- **Don't** expose internal storage or legacy implementation terms (such as `"Firestore"` or `"Stage 3"`) in routine editor guidance.
