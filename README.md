# Book Editorial Tracker

Version 0.10.0 streamlines the entire editorial desk: a cleaner **Book projects** opening screen with four equal-hierarchy accordions and a **Theme** / **Quick help** header, a collapsible 3-group left sidebar with zero duplicate page buttons, a docked split-pane **Chapter Side-Peek** (`← Prev` / `Next →` / `Expand`) for fast chapter triage, saved-view filter pills and **CSV / Markdown / Word** report exports on **Tasks & reports** and **Permissions register**, and a dedicated **Correspondence** workspace (`Alt+Shift+0`) with per-chapter saved email drafts (`Draft · Not sent`) kept strictly separate from confirmed sent records.

Version 0.9.0 adds a local Word template library to **Compile Manuscript**. Choose a supported Word template, then select the Berghahn layout option when available. Use **Working draft** for a single chapter or compile a volume with the publisher template. Select **Check layout** to review the findings before saving. Verify headings, captions and permissions before sharing the manuscript.

Book Editorial Tracker is a Windows desktop application for editors managing a book from contributor drafts through publisher review and proofs. [Version 0.7.0](https://github.com/alimozaffari-stack/Book-Editorial-Tracker/releases/tag/v0.7.0) brings the project status brief to the Dashboard. Review chapter work and publisher requirements, prepare correspondence, track chapter materials and compare conflict copies.

Version 0.8.1 makes chapter intake clearer. Open **Assisted chapter intake** under Chapters or Backups & intake. Choose the folder containing Word documents such as `CH01 Harbour economies initial.docx` or `CH01 Harbour economies revision 1.docx`. Windows may hide the documents while you choose the folder. Confirm the folder in Tracker and inspect the matches. Tracker checks the chapter ID, full title and stage locally.

Select the records you want, choose **Save selected records** and check the confirmation. Keep the originals in place. To attach a document manually, open the chapter and choose **Attach Word document**, then review the details before saving. Check the published release page below for download availability.

Edit a local project with one editor at a time. Recognised Google Drive projects open as read-only snapshots. Save a separate local copy to edit. The chapter-list CSV is a summary report. Use the import template to add chapters or a JSON backup to restore a separate local project. Keep linked documents alongside your project.

## Download

Download and run the Windows x64 **Setup.exe** from the [latest published release](https://github.com/alimozaffari-stack/Book-Editorial-Tracker/releases/latest). Because the installer is unsigned, Windows may display a SmartScreen warning. Verify the download came from the official release and check its SHA-256 checksum. Open Book Editorial Tracker and enter your name for the edit history. If you already have a book, open its existing project file or select it from recent projects. Upgrading requires no CSV import. See the [Getting Started site](https://book-editorial-tracker.alimoz.chatgpt.site/) for more help.

Before upgrading, close your book and keep a separate copy of its `.betp.json` project file and linked documents. Earlier installers are available in the [release archive](https://github.com/alimozaffari-stack/Book-Editorial-Tracker/releases).

## Theme and spacing

Use **Theme** (top-right on **Book projects** and at the bottom of the left sidebar) to choose **Aubergine** or **Classic White & Blue** appearance and **Relaxed** or **Compact** spacing. Both themes share the same pages and actions, and your choice is remembered on this computer. **Quick help** sits beside **Theme** on the opening screen and in the sidebar footer.

![Book projects opening screen](docs/screenshots/01-landing.png)

![Dashboard and collapsible left sidebar](docs/screenshots/02-dashboard.png)

## Storage choices

- Local project file: one editor at a time.
- Shared-folder project: one editor at a time; later conflicting saves are blocked, not merged.

Both modes store tracker data in a portable project file. Source Word documents remain separate. This build contains no owner Firebase configuration and exposes local/shared storage only.

## Working with a project

To create a local project, enter your editor label and book title, then choose or make a book folder in the Windows picker. Review the folder tree and any moves into **00 Existing files**, then confirm. Chapter folders appear when you add a chapter or import a chapter list.

If a project is already open, select **Close project** at the bottom of the sidebar to return to the opening screen. Enter a **New project name**, select **Choose project folder…**, review **Folders to create**, and select **Create project**. This creates a separate project. The guarded reset in Project & Help starts a new generation within the current project file.

Use Backups & intake to download a chapter-list template, review a CSV/JSON import, export backups, or scan an existing folder. During intake, selected source documents/folders are never edited, renamed, moved, or deleted.

The chapter-list CSV contains no later editorial history. The separate versioned history CSV reviews updates to existing chapters and requires individual sourced confirmation for conflicting No-to-Yes changes. Its status/date fields do not replace a full project backup.

Scanning proposes chapter metadata for review. It does not automatically add stage history. Add stage records from chapter details after reviewing the relevant document. Open document and Show in folder require the source to be available on this computer.

Use **Figures & Tables** in the main navigation to upload photos, figures and tables separately from manuscripts. Choose a chapter, add an item, and upload the file or link to an existing one. Captions, credits and rights-holder evidence are recorded per item; contributor copyright declarations are recorded separately. Uploads go next to the project file in **Tracker chapter materials**, without changing the original or inserting files into manuscripts. Keep that folder with the project when backing up or moving it. JSON backups include the records, not the files; CSV reports omit those records and permission links.

Choose **Compile Manuscript** in the sidebar to export a Word document, Markdown file or ZIP of source files. You can select a Word .docx or .dotx template for page layout and matching styles. The compiler checks selected sources before saving and helps locate missing files.

![Compiler identifying missing chapter sources](docs/screenshots/12-compiler-sources.png)

Deleted chapters can be restored with **Undo deletion** while the project remains open. Multiple deletions can be undone in reverse order.

## Current work, readiness and recorded milestones

Dashboard puts **Editorial work** and **Publisher readiness** first, with **Assisted chapter intake** and **Project status brief** in the header and collapsible disclosures for **Publisher review & Volume production** and **Chapter stages & Recorded milestones**. Open a chapter from its listed action to reach the relevant section.

In **Tasks & reports**, use the saved-view filter pills (**All open**, **Waiting on contributors**, **With editors**, **Publisher blockers**, **Settled**) or **Find a report** to choose a report group and report. Filter by chapter or contributor to narrow the rows. A shared finding appears once above a filtered report. Export filtered reports as **CSV**, **Markdown (`.md`)**, or **Word-compatible (`.doc`)**.

![Tasks and reports with saved views](docs/screenshots/04-tasks-reports.png)

In **Chapters**, search and use **Columns** (or **Fields** in compact windows) to choose the information you need. Selecting a chapter opens the docked split-pane **Chapter Side-Peek** (`← Prev`, `Next →`, `Expand`, `Ctrl+S`, `Alt+←/→`) so you can review notes, stage rounds, bio/abstract/materials status, and jump straight to chapter correspondence without losing your place in the table. Choose **Expand** for full chapter details with named section links. Closing a changed record asks whether to keep editing or discard the changes.

![Chapters with docked split-pane Side-Peek](docs/screenshots/03-chapters-sidepeek.png)

Open **Correspondence** in the sidebar (`Alt+Shift+0`) to draft contributor emails from templates (expand **Customize template** when editing template text), save per-chapter working drafts labelled **Draft · Not sent** inside `.betp.json` and v2 JSON backups, copy drafts to your mail app, and log confirmed sent messages separately.

![Unified Correspondence workspace with saved draft](docs/screenshots/05-correspondence.png)

To include a chapter in the **Publisher manuscript**, open its record, choose **Accept for publisher manuscript** and save. Existing projects start with their historical milestones, readiness decisions and file links intact. Each chapter needs an explicit acceptance for the publisher manuscript. Reopening a chapter for revision removes it from that manuscript until you accept it again. The compiler checks every accepted chapter’s approved Word file before export.

For an editorial meeting or a revision round, choose **Working draft** in Compile Manuscript. Select the chapters you want, including chapters at different stages. Saving a draft leaves each chapter’s acceptance and delivery history unchanged.

## Saving and recovery

To recover a version 2 JSON backup, enter your name on **Book projects**, select **Restore from JSON backup**, and review the book and record counts. Save under a new local filename ending in `.betp.json`. The copy opens with the project information, chapters and Activity from the export. Existing projects stay unchanged. Linked documents are separate. Keep their relative folder layout alongside the copy. The export does not record the original file revision or managed folder setting.

Successful edits persist to the project file. Shared mode verifies the editor lock before writes. Rejected stale saves leave the disk file intact and retain attempted changes for Save As conflict copy. A conflict copy opens in local mode; reconcile it explicitly with the shared project later.

For whole-project recovery, close the project and copy its `.betp.json` file and linked documents to a separate location. Keep the same relative folder layout, including **Tracker chapter materials** if present. Open the copied `.betp.json` as a project to recover its identity, chapters, stage history, Activity, publisher review and production records. Keep the original files as your backup.

Use **Import chapters from JSON backup** to preview and add new chapter IDs and supported stage records to a destination project. The destination keeps its own identity and Activity. The guarded reset in **Project & Help** requires a fresh JSON export in the current session and confirmation. It starts a new generation in the current file and clears the chapter inventory.

## Release validation

Run the full source test suite, type check, public build and explicit archive check. In the packaged application, use synthetic data to exercise project creation, edits and reopening, JSON chapter import, portable project recovery and shared locking. Distribute only the checked package, its hashes and acceptance record. See the [release checklist](docs/RELEASING.md).

Chromium's third-party notices are installed as `LICENSES.chromium.html` beside the application executable. You can read them offline in a browser.

The executable may be unsigned; signing and Windows trust behaviour must be reported from actual checks. Do not include project files, locks, user-data, token caches, logs or development attachments in a release.

## More information

- [User guide](docs/USER_GUIDE.md)
- [Source-available non-commercial licence](LICENSE)
- [Changelog](CHANGELOG.md)

### Export figures, tables and permissions

Open **Figures & Tables** in the sidebar and expand **Export materials**. Choose a separate
Word-compatible List of Figures (including photos), Word-compatible List of
Tables, Permissions register (CSV, Markdown `.md`, or Word-compatible `.doc`), or Materials checklist (CSV, readable by
Excel). Exports cover all saved chapters. The permissions register separates
item-specific rights-holder evidence from contributor declarations; the
checklist shows file references and missing records. A recorded path or link
does not verify availability or permission. Attached files are not copied by
this export or inserted into the compiled manuscript.
