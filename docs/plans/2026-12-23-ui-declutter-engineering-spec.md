# Book Editorial Tracker — UI Declutter, Deduplication & Workflow Engineering Spec

**Branch:** `feat/ui-declutter-v1` (off `v0.9.0` `3b12482`)  
**Prototype reference branch:** `prototype/ui-layout-variants` (`177fc99`)  
**Visual rule:** Preserve live `v0.9.0` tokens (`src/index.css`: **Aubergine** `#673054` / `#faf9f7` & **Classic White & Blue** `#4338ca` / `#f9fafb`), system typography, `tabular-nums`, `:focus-visible` ring, and all verbatim original button labels except the explicitly approved Landing label simplifications below.

---

## Strict Approval Gates (Mandatory Hard Stops)

| Gate | Trigger | Required Automated Verification | Human Approval Required Before… |
|---|---|---|---|
| **GATE 1** | Phase 1 complete (Landing + Collapsible Sidebar + `Theme` menu + Dashboard & page deduplication) | `npm run lint` + full `npm test` + `npm run build` + independent reviewer check | Starting Phase 2 |
| **GATE 2** | Phase 2 complete (Variant B Side-Peek + Saved Views + CSV/Markdown/Word report exports) | `npm run lint` + full `npm test` + `npm run build` + independent reviewer check | Starting Phase 3 |
| **GATE 3** | Phase 3 complete (Unified `Correspondence` + Saved per-chapter email drafts in `.betp.json`) | `npm run lint` + full `npm test` (including round-trip/backup/`CompareCopies`) + `npm run build` + independent reviewer check | Merging to `main` or packaging release |

No runner agent may advance past a Gate, merge to `main`, or push to `origin` without explicit user approval.

---

## Phase 1 — Landing Accordion, Collapsible Sidebar, `Theme` Menu & Page Deduplication

### 1.1 Landing Page (`src/components/StorageModeChooser.tsx`)
- **Top identity card (always visible, separated from actions):**
  - Label: **`Editor's name`** with smaller muted **`(for the edit history)`** (retain `Step 1 · Required first`, `Use my previous name · <name>`, and help line `Tracker records this name with your edits. Use up to 80 characters.`).
- **Four equal-hierarchy exclusive `<details name="book-projects">` accordions** (same heading font size & weight; opening one closes the others):
  1. **`Open project`** *(open by default)*: flat single-line divider list for `Recent projects` (no nested cards), `Open local project`, `Open shared project file`, and the retained Google Drive / synced-folder help line.
  2. **`Start a new book / Import an existing book`**: retains existing toggle, help copy, `New project name`, `Choose project folder…`, and review preview unchanged.
  3. **`Restore from JSON backup`**: retains help copy, `Choose JSON backup…`, and backup preview unchanged.
  4. **`Compare project copies`**: same equal-hierarchy `<details name="book-projects">` styling (retains `CompareCopies` functionality intact).
- Preserve all existing `aria-*`, focus management, error alerts, and `storageChoiceFlow` behaviors.

### 1.2 Collapsible Left Sidebar & `Theme` Menu (`src/App.tsx`, `src/index.css`)
- **Zero top Book Bar.** All navigation and book-wide tools live in the single left sidebar (or Dashboard for book-state updates & status brief).
- **3-group sidebar structure (`trackerNavigation`):**
  1. **Workspace:** `Dashboard`, `Tasks & reports`, `Correspondence` *(opens existing `EditorialTools` correspondence flow for Phase 1; promoted to full unified page in Phase 3)*, `Compile Manuscript` *(opens existing `CompileManuscriptModal` directly from sidebar)*.
  2. **Book contents** *(always expanded)*: `Chapters`, `Figures & Tables`, `Bios`, `Abstracts`.
  3. **Project:** `Backups & intake`, `Activity`, `Project & Help`.
- **Sidebar bottom utility block (plain menu text matching sidebar items):**
  - **`Theme`** button — opens a compact, keyboard-accessible popover containing `Appearance` (`Aubergine` / `Classic White & Blue`) and `Spacing` (`Relaxed` / `Compact`), persisted via existing `saveAppearance` / `saveSpacing`.
  - **`Quick help`** (existing `QuickHelp` trigger).
  - **`Close project`**.
- **Collapsible sliding drawer on desktop (`>= 768px`):**
  - Edge arrow toggle button (`←` / `→`) slides the sidebar smoothly closed/open to the left, with accessible `aria-expanded`, `title`, and hover tooltip text (`Hide navigation sidebar` / `Show navigation sidebar`).
  - Narrow `< 768px` mobile `Menu` toggle continues working cleanly.
- **Bottom app footer:** Simplified to the single quiet credit line `Version <appVersion> · Built by Ali Mozaffari, 2026` (no cluttered dropdowns in the footer).

### 1.3 Page-by-Page Button Deduplication & Calm Dashboard
- **`src/components/Dashboard.tsx`:**
  - Header holds ONLY two non-overlapping actions: **`Assisted chapter intake`** (triggers incoming manuscript intake to update book state) and **`Project status brief`** (opens status brief dialog).
  - Remove duplicate `View chapters`, `Open Tasks & reports`, `Correspondence`, and `Compile Manuscript` buttons from Dashboard.
  - Keep `Editorial work` and `Publisher readiness` clean above the fold; wrap `Publisher review` + `Volume production` in one `<details>` disclosure and `Chapter stages` + `Recorded milestones` + `View project statistics` in a second `<details>` disclosure (auto-open `Publisher review & Volume production` when `handoffRequest` targets it so deep links & proof returns still focus cleanly!).
- **`src/components/ChapterList.tsx`:**
  - Remove duplicate `Assisted chapter intake`, `Compile Manuscript`, and `Figures & Tables` buttons from the Chapters header (keep `Add chapter`, `Search & tools`, `Columns`, and batch bar when rows are ticked).
- **`src/components/TasksView.tsx`:**
  - Remove duplicate `EditorialTools` (`Project status brief` / `Correspondence`) strip from the top of `Tasks & reports`.
- **`src/components/ChapterMaterialsView.tsx`:**
  - Remove redundant top `Chapter` `<select>` dropdown when the `Permissions by chapter` table is visible (clicking any row opens that chapter's materials directly).
- **`src/components/BiosView.tsx` & `src/components/AbstractsView.tsx`:**
  - Keep `Save Word document`; show `View chapters` only on the 0-chapter empty state.
- **`src/components/BackupIntakeView.tsx`:**
  - Remove duplicate `Assisted chapter intake` section if it is hosted from Dashboard (or keep `AssistedIntake` accessible via a single canonical handler so `projectSetupFocus === 'incoming'` still works cleanly without duplicating buttons across screens); tuck infrequent imports (`Import chapters`, `Import existing project`) cleanly under `<details>`.
- **`src/components/ProjectHelpView.tsx`:**
  - Hide `Set up this tracker` duplicate import buttons once `chapterCount > 0`.
- **`DESIGN.md`:** Update color token table to match live `src/index.css` (`Aubergine` `#673054` default + `Classic White & Blue` `#4338ca`).

### Phase 1 Acceptance Criteria & Test Gate
- [ ] `npm run lint` (`tsc --noEmit`) passes with 0 errors.
- [ ] Full `npm test` suite passes (updating any UI tests that asserted old duplicate button locations; adding tests for Landing accordion + collapsible sidebar + `Theme` popover).
- [ ] `npm run build` succeeds cleanly.
- [ ] No existing data-integrity, focus-return, or unsaved-change guard regressed.
- [ ] **GATE 1 STOP:** Report diff, test output, and screenshots/summary to user and wait for explicit approval before Phase 2.

---

## Phase 2 — Variant B Side-Peek, Saved Views & Multi-Format Report Exports *(Blocked until GATE 1 approved)*
- Introduce `ChapterSidePeek.tsx` (non-blocking right drawer with `← Prev`, `Next →`, `Expand` to full `ChapterDetail`, `Close`, pinned Twenty-style summary with `Open document` & `Show in folder`, and 3 lean tabs: `Editorial work`, `Stage & rounds`, `Materials & Bio`, plus 1-line `Correspondence` status jump).
- Enforce existing `askEditor` unsaved-change guard and revision checks when stepping `Prev / Next` or clicking another row.
- Add Plane-style saved-view filter chips on `Tasks & reports` (*Open*, *Waiting on contributors*, *With editors*, *Publisher blockers*, *Settled*).
- Upgrade report export on `Tasks & reports` and `Permissions register` on `Figures & Tables` to support **CSV**, **Markdown (`.md`)**, and **Word (`.doc` / `.docx`)**.
- **GATE 2 STOP:** Full `lint` + `test` + `build` + independent review + user approval before Phase 3.

---

## Phase 3 — Unified `Correspondence` Workspace & Saved Email Drafts *(Blocked until GATE 2 approved)*
- Promote `Correspondence` from a modal dialog to a dedicated full workspace view inside `<main>`, pre-filterable to any chapter jumped from the Side-Peek.
- Add optional `correspondenceDrafts?: ChapterEmailDraft[]` to `ProjectState` / `.betp.json` (`id`, `chapterId`, `templateLabel`, `subject`, `body`, `updatedAt`, `updatedBy`):
  - Strictly optional & backward-compatible with existing `v0.9.0` `.betp.json` files.
  - Strictly separate from `project.recordLinks` (`kind: 'sent'`); UI always labels saved drafts `Draft · Not sent` and never marks dispatch.
  - Covered by round-trip serialization, JSON backup/restore, and `CompareCopies` diff tests.
- **GATE 3 STOP:** Full `lint` + `test` + `build` + independent review + user approval before merging to `main`.
