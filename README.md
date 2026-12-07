# Book Editorial Tracker

Book Editorial Tracker is a Windows desktop application for managing chapter metadata, editorial stages, manuscript references and activity history. Version 0.5.8 refines the editorial workspace with a warm light interface, Tasks-first actionable workflow, one-click Compile Manuscript access with missing/pending chapter recovery, an unsaved-edit guard and keyboard save shortcut (`Ctrl+S`) in Chapter Details, and verified conflict-safe saves, while preserving v0.5.7 legacy eligibility and strict publisher compilation checks.

## Download

Download and run the Windows x64 **Setup.exe** installer from [GitHub Releases](https://github.com/alimozaffari-stack/Book-Editorial-Tracker/releases/latest) (see also the [Getting Started site](https://book-editorial-tracker.alimoz.chatgpt.site/)). Because the installer is unsigned, Windows may display a SmartScreen warning; verify the download came from the official release and check its SHA-256 checksum. Open Book Editorial Tracker and enter your name for the edit history. If you already have a book, open its existing project file or select it from recent projects. Upgrading requires no CSV import.

![Opening screen with recent projects](docs/screenshots/11-recent-projects.png)

## Storage choices

- Local project file: one editor at a time.
- Shared-folder project: one editor at a time; later conflicting saves are blocked, not merged.

Both modes store tracker data in a portable project file. Source Word documents remain separate. This build contains no owner Firebase configuration and exposes local/shared storage only.

## Working with a project

To create a local project, enter your editor label and book title, then choose or make a book folder in the Windows picker. Review the folder tree and any moves into **00 Existing files**, then confirm. Chapter folders appear when you add a chapter or import a chapter list.

Use Backups & intake to download a chapter-list template, review a CSV/JSON import, export backups, or scan an existing folder. During intake, selected source documents/folders are never edited, renamed, moved, or deleted.

The chapter-list CSV contains no later editorial history. The separate versioned history CSV reviews updates to existing chapters and requires individual sourced confirmation for conflicting No-to-Yes changes. Its status/date fields do not replace a full project backup.

Scanning proposes chapter metadata for review. It does not automatically add stage history. Add stage records from chapter details after reviewing the relevant document. Open document and Show in folder require the source to be available on this computer.

Use **Figures & Tables** in the main navigation to upload photos, figures and tables separately from manuscripts. Choose a chapter, add an item, and upload the file or link to an existing one. Captions, credits and rights-holder evidence are recorded per item; contributor copyright declarations are recorded separately. Uploads go next to the project file in **Tracker chapter materials**, without changing the original or inserting files into manuscripts. Keep that folder with the project when backing up or moving it. JSON backups include the records, not the files; CSV reports omit those records and permission links.

From **Chapters**, choose **Compile Manuscript** to export a Word document, Markdown file or ZIP of source files. You can select a Word .docx or .dotx template for page layout and matching styles. The compiler checks selected sources before saving and helps locate missing files.

![Compiler identifying missing chapter sources](docs/screenshots/12-compiler-sources.png)

Deleted chapters can be restored with **Undo deletion** while the project remains open. Multiple deletions can be undone in reverse order.

## Current work, readiness and recorded milestones

Dashboard, Chapters, Tasks and Compile Manuscript use the same project overview. **Open contributor chapters** includes work whose next action is still unclassified. On Dashboard, select **Next action unclassified** to see those chapters in Tasks. Select **Introduction work** for the introduction. Unconfirmed image-list or indexing requirements have a separate report. In Tasks, select a count to see chapters with evidence of receipt or dispatch, chapters without that evidence, or chapters with an outstanding action. Search by chapter or contributor to narrow the results, then select **Save report as CSV** to download the rows on screen.

The Dashboard charts and Chapter milestone labels show recorded history. Chapters distinguishes stage-history records from milestones derived from legacy fields. Use the separate current-work and compilation indicators for today’s decisions.

**Eligible for publisher compilation** is an editorial decision. A file reference records which document is expected. Compile Manuscript checks whether the document is available and matches its saved fingerprint. Missing or unmatched files stay on the roster and block an incomplete publisher compilation. The app does not record publisher delivery when a file is checked or exported. A combined Word export is an internal working copy.

## Saving and recovery

Successful edits persist to the project file. Shared mode verifies the editor lock before writes. Rejected stale saves leave the disk file intact and retain attempted changes for Save As conflict copy. A conflict copy opens in local mode; reconcile it explicitly with the shared project later.

Export JSON backups regularly. Backups contain tracker data, not manuscript documents. Starting a new project requires a JSON backup in the current session and confirmation in Project & Help. It creates a new project generation and clears the reviewed chapter inventory. CSV exports support reporting and chapter import; they do not restore every project field.

## Release validation

Follow [RELEASING.md](docs/RELEASING.md). Run the full source test suite, type check, public build and explicit archive check. Exercise create/edit/save/reopen, backup/restore and shared locking with synthetic data in the packaged application. Distribute only the resulting checked package, its hashes and acceptance record.

The executable may be unsigned; signing and Windows trust behaviour must be reported from actual checks. Do not include project files, locks, user-data, token caches, logs or development attachments in a release.

## More information

- [User guide](docs/USER_GUIDE.md)
- [Source-available non-commercial licence](LICENSE)
- [Changelog](CHANGELOG.md)

### Export figures, tables and permissions

Open **Figures, Tables & Permissions** (or **Materials & exports** beside
**Compile Manuscript**) and expand **Export materials**. Choose a separate
Word-compatible List of Figures (including photos), Word-compatible List of
Tables, Permissions register (CSV), or Materials checklist (CSV, readable by
Excel). Exports cover all saved chapters. The permissions register separates
item-specific rights-holder evidence from contributor declarations; the
checklist shows file references and missing records. A recorded path or link
does not verify availability or permission. Attached files are not copied by
this export or inserted into the compiled manuscript.
