# Changelog

## 0.10.0

- Redesign the opening **Book projects** screen into a clean identity card plus four equal-hierarchy accordions (`Open project`, `Start a new book / Import an existing book`, `Restore from JSON backup`, `Compare project copies`) with **Theme** and **Quick help** controls.
- Replace the top book bar and duplicate page buttons with a collapsible 3-group left sidebar (**Workspace**, **Book contents**, **Project**) and a **Theme** popover (`Aubergine` / `Classic White & Blue`, `Relaxed` / `Compact`).
- Add a docked split-pane **Chapter Side-Peek** (`← Prev` / `Next →`, `Expand`, `Ctrl+S`, `Alt+←/→`) with unified Bio status and a direct jump to chapter correspondence.
- Add saved-view filter pills (`All open`, `Waiting on contributors`, `With editors`, `Publisher blockers`, `Settled`) and **CSV**, **Markdown (`.md`)**, and **Word-compatible (`.doc`)** exports on **Tasks & reports** and **Permissions register**.
- Promote **Correspondence** (`Alt+Shift+0`) to a dedicated workspace with per-chapter saved email drafts (`Draft · Not sent`) persisted in `.betp.json` and v2 JSON backups, strictly separated from confirmed sent records and chapter milestones, with automatic recovery-copy prompts for co-editors on older versions.

## 0.9.0

- Choose a Word template in Compile Manuscript and save a preferred version for the book on this computer.
- Use a recognised Berghahn template to prepare one chapter or compile a volume. Check the layout report before saving and review inferred headings, biographies and captions in Word.
- Keep imported Word styles separate from template styles and preserve native notes. Publisher handoff still requires approved files and explicit confirmation.

## 0.8.1

- Confirm the incoming folder before inspection, even when Windows hides the documents in the folder chooser.
- See which chapter and stage each selection belongs to, which files stayed out and when the selected records have been saved.
- Choose a Word document directly from the chapter, then review its details. Cancelling the file chooser leaves the chapter unchanged.

## 0.8.0

- Use Assisted chapter intake from Chapters or Backups & intake to match Word documents against saved chapters by chapter ID, full title and stage.
- Review dates and word counts, then save selected records together. Ambiguous or conflicting matches stay out of the batch. Matching runs locally and leaves original files in place.

## 0.7.1

- Go from a submitted chapter to publisher feedback and back. An unfinished resubmission entry stays in place.
- Choose to reuse the previous editor name when opening another book in the same window. The name stays editable and clears on reload.
- Improve table spacing and the readability of footnote and endnote markers in combined Word documents without overriding existing styles or publisher templates.

## 0.7.0 — 21 December 2026

- Open the project status brief from the Dashboard, review publisher requirements and override linked choices for permissions and indexing terms.
- Prepare correspondence from templates, track chapter materials and compare conflict copies without changing the originals.
- Choose relaxed or compact spacing and use contextual help while editing.
- Recover an unchanged saved project with a verified copy when a JSON backup would exceed 25 MiB. Linked documents remain separate.
- Open recognised Google Drive projects as read-only snapshots. Use a separate local copy for editing.
- Show counts for stage records, proof cycles and requirement decisions in chapter-list CSV reports.

## 0.6.2

- Restore a version 2 JSON backup from Book projects. Preview the book and record counts, then save a separate local project with its chapters, stage history and Activity.
- Explain how to restore a backup when one is selected in a project file dialog. Linked documents remain separate.

## 0.6.1

- Keep dated feedback and its optional email link synchronized between Feedback & revisions and Stage history, without duplicate entries or changing publisher acceptance.
- Use the latest known word count from active manuscript or feedback-sent history in chapter and project word totals.

## 0.6.0 - local release candidate

- Track the next editorial action, project-specific publisher requirements, proposal and contract references, and project templates.
- Compile working drafts in a chosen chapter order with optional contents, author information, abstracts and biographies. Only explicitly accepted chapters can enter the publisher manuscript.
- Record first submission, publisher feedback and resubmission. Reopened chapters require fresh editorial sign-off. Unchanged chapters retain their acceptance.
- Record production clearance against a submitted chapter list, then track proof rounds, requested corrections and approval. Existing inconsistent records can be reviewed without silently changing them.
- Enlarge the sidebar pen to match the two-line application name on desktop.

## 0.5.9 - 2026-12-08

- Added Aubergine and Classic White & Blue appearances with matching layouts and a remembered local preference.
- Simplified Dashboard around editorial actions and publisher readiness, with compact production-stage summaries and optional project statistics.
- Streamlined Tasks & reports with grouped report selection, one shared finding per filtered report, contextual chapter navigation and save confirmations tied to the current results.
- Reorganized chapter sections and the Chapters table for clearer headings, column choices and horizontal scrolling at high zoom; added one-click cancellation of batch selections.
- Reduced compiler repetition and collapsed optional Word template controls while compilation is blocked, retaining export settings during chapter recovery.
- Clarified empty Bios, Abstracts and Figures & Tables pages, added report and permissions guidance, and explained how to reach the new-project folder builder.
- Removed the duplicated Export materials disclosure while preserving its export choices and save guards.

## 0.5.8 - 2026-12-07

- Refined the desktop UI with a Muted Warm Light design system (`DESIGN.md`), calm sidebar navigation, high-contrast status tokens, and responsive wrapping in Activity at `900x760` and 200% zoom.
- Promoted **Tasks** to a Tasks-first actionable workflow and added one-click **Compile Manuscript** triggers from Dashboard, Tasks, and Chapters.
- Added in-modal compiler recovery for missing source files and pending chapters, pausing Compile Manuscript during chapter-detail fixes and returning to the paused compiler view on save or back.
- Hardened Chapter Details with accessible form labels, an unsaved-edits guard on close/Escape/back, a section jump bar, `Ctrl+S` save shortcut, dynamic lead-editor batch input, and conflict-safe batch-save validation.
- Standardized Dashboard production-stage chart ordering and refreshed the Help view with task-focused editorial guidance.

## 0.5.7 - 2026-12-07

- Handle legacy blank readiness on settled contributor chapters in the eligible publisher roster without overriding explicit editorial decisions or marking unfinished introductions eligible, and surface contradictory editorial/readiness fields for review.
- Reject publisher compilation at the desktop save boundary when required chapter files are missing, duplicated, or changed on disk instead of saving a partial package; label production-stage mode clearly as partial/internal.
- Verified the Windows x64 `Setup.exe` installer in a clean Windows Sandbox (networking disabled) and added a manual post-build publishing gate (`scripts/publishing-gate.mjs`) alongside schema v2 release-gate receipts.

## 0.5.6 - Candidate

- Read revision rounds from explicit labels and keep scanned folder names separate from dispatch evidence.
- Require review and recheck a scanned document before adding its record.
- Add a private acceptance receipt check to the release workflow.

## 0.5.5 - 2026-12-06

- Separate recorded chapter evidence from outstanding work in Tasks and provide a filtered CSV for each report.
- Show both recorded production-stage charts first on Dashboard.
- Keep project navigation and the version footer accessible while scrolling long views.

## 0.5.4 - 2026-12-04

- Surface open editorial work and unclassified actions consistently across Dashboard, Chapters, Tasks and Compile Manuscript.
- Separate introduction work, production requirement checks and recorded milestone history from current editorial actions.
- Show recorded and missing file references alongside the compiler’s independent file verification results.

## 0.5.3 - 2026-12-04

- Keep open editorial work visible in older projects even when a next action has not been recorded. Separate chapter content review from production requirements that need checking.
- Preview evidence-backed editorial actions and publisher-readiness decisions before applying each change.
- Use the same readiness roster in the dashboard and compiler, with pending or unavailable files shown explicitly. A combined Word export is an internal working copy.

## 0.5.1 - 2026-12-03

- Fix control-character validation in `isSafeText`, fail closed on navigation before local server readiness with exact origin checks, persist `selectedProjectRoot` only after a successful scan, and allow `..`-prefixed `.docx` filenames inside the selected project root.
- Cap `project-file-tokens.json` at 50 entries and reuse existing `(mode, path)` tokens while preserving most-recent ordering.
- Report a clear message when `linkSync` fails with `EPERM`, `ENOTSUP`, or `EXDEV` during folder setup, validate project contents before expiring the setup plan, and read chapter folders once when scaffolding multiple chapters.

## 0.5.0 - 2026-12-02

- Choose a Windows folder and review the editorial and publisher folder structure before creating a local project.
- Preview the move of existing material into **00 Existing files** before confirming setup in a populated folder.
- Create a chapter's folders when its chapter record is added by hand or imported.

## 0.4.1 - 2026-12-02

- Show the build version in the persistent footer across the app.
- Clarify publisher-readiness labels and distinguish editorial decisions from independently recorded readiness and production stages.

## 0.4.0 - 2026-12-01

- Add an independent editable editorial worklist and manuscript readiness summary.
- Record a ready chapter while its file is pending, or identify a Word file using a reference and SHA-256 fingerprint. Readiness does not imply publisher delivery.
- Add a versioned, identity-checked readiness CSV with per-chapter review.

## 0.3.1 - 2026-12-01

### Added

- Restore the dashboard stage distribution donut and production-stage bar chart.
- Track figures, tables, captions, credits, permissions and contributor declarations, and export materials reports.
- Add a versioned editorial-history CSV for reviewed updates to existing chapters, including individual sourced resolutions of conflicting status values.

### Changed

- Chapter-list imports leave unrecorded editorial history unknown and report unsupported columns.
- The history CSV supports six status/date pairs and feedback evidence; full stage records remain in project backups.

## 0.3.0 - 2026-11-21

### Added

- Compile selected chapter documents to Word, Markdown or a ZIP of source files. Word exports can use an uploaded DOCX or DOTX template.
- Check source availability before saving and provide recovery for moved documents.
- Show recent local and shared projects at startup.
- Undo successive chapter deletions during the current project session.

### Changed

- Refined chapter navigation, project dashboard, compiler controls and accessibility feedback.

## Unreleased

### Changed

- Prepared a portable-only Windows release package at `out\portable-exe\public-release-20260827-clean\Book Editorial Tracker-win32-x64` and documented that the public release path is currently portable, not installer-based.
- Documented the existing-project open fix and the persistent in-app credit `Built by Ali Mozaffari, 2026`.
- Documented the release boundary that excludes project files, lock files, logs, `user-data`, and token residue from any distributable package.

## 0.2.0 - 2026-08-24

### Changed

- Added `initial_chapter_submission` (Yes/No) and `initial_chapter_date` (YYYY-MM-DD) columns to the CSV chapter import template. Chapters with `initial_chapter_submission = Yes` now arrive at Initial Manuscript stage directly on import, and the abstract-submitted flag is implied automatically.
- Fixed the Bio column in the Chapters table so that `Bio: Yes` and `Bio: No` display as a single inline badge rather than appearing split across two visual columns.

## 0.1.9 - 2026-08-19

### Changed

- Fixed the local-backend storage lifecycle so local-file and shared-folder modes no longer clear the selected backend during storage-kind cleanup.

## 0.1.7 - 2026-08-17

### Changed

- Added local project-file, advisory shared-folder, and user-owned Firebase team storage modes for the public beta.
- Added scan-based chapter inventory creation with explicit review and confirmation before chapter creation.
- Added public-package Firebase-boundary protection so owner Firebase configuration is excluded from public artifacts.
- Fixed the local-mode startup correction so shared-lock release stays scoped to shared-folder mode.
- Added storage-choice back navigation from Firebase setup to the opening chooser.

## 0.1.6 - 2026-08-16

### Changed

- Added public-beta storage boundaries for Team Firebase, user-owned public Firebase, local project files, and advisory shared-folder projects.
- Added portable local project-file support with stale-write protection and atomic file replacement.
- Added advisory shared-folder locking with one-editor-at-a-time enforcement, ownership checks, and conflict-copy recovery instead of merge behavior.
- Added public build boundary checks so owner Firebase identifiers, API key material, owner email, and `firebase-applet-config.json` are excluded from public renderer artifacts.
- Added the public Firebase setup navigation correction so `Back to storage choices` returns to the opening chooser without deleting a saved Firebase profile or changing project data.
- Documented that source-document and source-folder selection is read-only and that the application never modifies those source materials.

### Known limitations

- Shared-folder mode is advisory and sequential only; it never merges concurrent edits.
- Public Firebase mode requires each user to create and operate their own Firebase project and deploy the supplied Firestore rules themselves.
- This small-team public beta does not make production availability or production support claims.

## 0.1.4 - 2026-08-13

### Changed

- Retired the legacy Google Drive JSON sync path in favour of reviewed local intake and backups.
- Replaced the working-folder audit/override subsystem with reviewed, source-read-only initial-project import.
- Added revision-safe stage history, small-team roles, Activity, safe chapter-list imports, and bounded DOCX inspection.

## 0.1.3 - 2026-08-11

### Changed

- Renamed the Windows application and installer to Book Editorial Tracker.
- Added Squirrel installer lifecycle handling that creates Start-menu and Desktop shortcuts on install/update, and removes them on uninstall.

## 0.1.2 - 2026-08-11

### Added

- Email/password sign-in, password-reset flow, and optional Google sign-in.
- Firestore-backed live collaboration with admin/editor user roles.
- Manual chapter entry, CSV import template, CSV chapter export, and accessible bulk deletion.
- Local JSON project backup including chapters, users, and audit events.
- Working-folder audit with manifest matching, CSV ledger, Markdown discrepancy report, and logged overrides.
- Event-based audit records for tracker changes.
- Private Windows installer with a branded app icon and title bar.

### Changed

- Kept the existing white, sans-serif dashboard and graph colours.
- External links now open in the default browser instead of a blank Electron child window.
- Google OAuth pop-ups are allowed only for the Firebase authentication handler.

### Known limitations

- The Google Drive JSON sync described in this historical release was removed after 0.1.3.
- JSON backup restore is not yet an in-app action; retain exports as controlled recovery material.
- The Windows installer is unsigned and may trigger SmartScreen.
