# Book Editorial Tracker User Guide

This guide explains the Windows desktop application as it is currently built. It is written for editors managing an edited volume or book with chapter records, contributor material, stage history, and source-document references.

The tracker stores editorial data. It does not copy, rename, edit, or delete your Word documents or project folders.

## Contents

1. [Before you begin](#before-you-begin)
2. [Open or create a book project](#open-or-create-a-book-project)
3. [Navigation and editing permission](#navigation-and-editing-permission)
4. [Project and Help](#project-and-help)
5. [Dashboard](#dashboard)
6. [Chapters](#chapters)
7. [Chapter detail and stage history](#chapter-detail-and-stage-history)
8. [Tasks & reports](#tasks--reports)
9. [Bios and Abstracts](#bios-and-abstracts)
10. [Activity](#activity)
11. [Backups and intake](#backups-and-intake)
12. [Shared-folder projects](#shared-folder-projects)
13. [Common workflows](#common-workflows)
14. [Safety, privacy, and limitations](#safety-privacy-and-limitations)

## Before you begin

### What the application manages

Book Editorial Tracker records:

- project identity and generation information;
- chapter IDs, titles, contributors, affiliations, email addresses, and editorial contacts;
- abstracts and biographical statements;
- manuscript and workflow fields;
- stage records, including dates, word counts, and safe source-file references;
- activity history; and
- exports, backups, and reviewed intake results.

It does **not** embed the Word documents that you inspect. If a source document is later moved, deleted, or unavailable on the current computer, its tracker record remains, but `Open document` cannot open it.

### The footer, Theme menu and application version

The footer shows the application version and `Built by Ali Mozaffari, 2026`. Use **Theme** (top-right on **Book projects** and at the bottom of the left sidebar) to choose **Aubergine** or **Classic White & Blue** appearance and **Relaxed** or **Compact** spacing. Both themes share the same layout and actions, and the app remembers your choice on this computer. On desktop, use the sidebar arrow toggle (`←` / `→`) to hide or show the navigation sidebar; in compact windows, open **Menu**.

### Editing versus reading

Most summary screens remain visible in read-only mode. Actions that change tracker data require editing permission. In a shared-folder project, the editor who owns the shared lock has editing permission; another open copy is read-only.

In particular, the import controls in **Backups & intake** are hidden in read-only shared mode. This prevents two editors from importing or changing the same tracker at once.

## Open or create a book project

Enter **Editor's name (for the edit history)** (`Step 1 · Required first`) to enable the project actions. The tracker records this name alongside your edits. Below the identity card, four exclusive accordions organise **Open project** (open by default), **Start a new book / Import an existing book**, **Restore from JSON backup**, and **Compare project copies**. **Theme** and **Quick help** sit in the top-right header.

After closing a book, choose **Use my previous name** to fill the blank name field, or type another name. Check the name before opening the next book. Closing or reloading the app clears the suggestion.

### Local project file

Use this for a single editor working with one portable project file.

1. Enter your name.
2. To begin, enter a new project name and select **Choose project folder…** to select or create a book folder, review the folder preview, and select **Create project**.
3. To continue an existing tracker, select **Open local project**.
4. Select the existing `.betp.json` project file.

Only one copy should edit a local project file at a time.

### Shared-folder project

Use shared-folder mode when editors take turns opening the same file on a shared filesystem. Agree who will edit next and close the book before handing it over.

**Google Drive and other synced folders.** Tracker opens recognised Google Drive projects as read-only snapshots. For any synced folder, wait for sync to finish and save a separate local copy outside the synced folder before editing. Keep linked documents in the same relative folder layout. Two computers can each acquire a lock on their own replica before the changes sync. Agree on one current copy and one editor at a time.

For a shared file on a single filesystem, follow these steps.

1. Enter your name.
2. Select **Open shared project file**.
3. Choose the shared `.betp.json` file.
4. If no other editor owns the lock, the project opens for editing.
5. If another editor owns it, the project opens read-only and identifies the lock owner.

The tracker creates a companion `.lock` file while an editor owns the project. Do not delete this file manually.

### Recent projects

After entering your name, select a recent project on the opening screen to reopen it. The list shows whether each project uses local or shared mode. If a file has moved, use the relevant open button to select its current location.

![Opening screen showing recent projects](screenshots/11-recent-projects.png)

## Navigation and editing permission

The left sidebar contains these areas. In a narrow window, select **Menu** to reach them.

- **Project & Help**
- **Dashboard**
- **Chapters**
- **Figures & Tables**
- **Tasks & reports**
- **Bios**
- **Abstracts**
- **Activity**
- **Backups & intake**

Use **Close project** in the sidebar to return to the opening screen. The top status area reports the most recent refresh. If a refresh fails, select **Try again**.

To create a separate project and its folders, select **Close project**, enter a **New project name** on the opening screen, and select **Choose project folder…**. Review **Folders to create** before selecting **Create project**. The guarded reset in Project & Help starts a new generation in the current project file.

Some actions appear only when the current project is editable. A read-only shared project can be reviewed safely, but cannot be changed, imported into, or used to create new records.

## Project and Help

This page has project information, setup actions, safety guidance, and the controlled reset flow.

Use the proposal and contract records here to keep the proposal, agreement, amendments and publisher correspondence within reach. Save a link to a restricted online document if access is controlled by the publisher or your institution. Anyone with access to the tracker project can see the saved label and link. The document provider controls who can read the document.

New local projects include `01 Editorial/Templates` for reusable Word templates and forms. To apply a .docx or .dotx when compiling, use the Word template picker in **Compile Manuscript**. For an existing Tracker book with an `01 Editorial` directory, **Start a new book → Choose project folder…** detects the existing project and offers **Create Templates folder** after showing the destination.

From the opening screen, **Import an existing book** takes you to the reviewed intake workflow. Open an existing local or shared Tracker project as the destination, or create a destination in an empty folder. Review the records in **Backups & intake** before applying them.

### Project identity

For an existing project, this section shows:

- project name;
- generation identifier; and
- project start time.

For shared projects, it also reports the current shared-folder lock state.

### Set up this tracker

For a blank project, enter a short project name and choose one of these paths:

- **Start blank** creates an empty tracker with the supplied project name.
- **Import CSV/JSON** opens **Backups & intake** and focuses the chapter-import path.
- **Import chapters from backup** opens **Backups & intake** and focuses the JSON import path.
- **Scan an existing folder** opens **Backups & intake** and focuses the source-folder scan path.

**Import chapters from JSON backup** previews and creates new chapter records in the current destination. Its project identity, team membership and Activity are preserved. For full recovery, open a copy of the portable project file with its linked documents.

### Start a new project

Before resetting the current project, close it and make a separate portable copy with its linked documents. Reopen the current project to begin the reset. [Back up and recover a whole project](#back-up-and-recover-a-whole-project).

1. First create a JSON backup in **Backups & intake** during the current session.
2. Return to **Project & Help**.
3. Review the current project name, chapter count, and stage-record count.
4. Enter the new project name.
5. Type `RESET` exactly.
6. Confirm the action.

Starting a new project is not a remedy for a shared lock or an import problem. Use it only when intentionally beginning a fresh volume or project generation.

## Dashboard

The dashboard is the project overview. It derives its figures from the chapter records and active stage history.

**Editorial work** lists the current actions for contributor chapters and shows the introduction separately. Select an action to open the relevant chapter section, then use the contextual Back action to return.

Dashboard shows which chapters you have accepted for the publisher manuscript. Older readiness choices, settled tasks and imported milestones remain available as editorial records. To accept a chapter, open it, choose **Accept for publisher manuscript** and save. **Reopen for revision** takes it out of the publisher manuscript until you accept it again. **Production stages** summarizes recorded stage history. Expand **View project statistics** for chapter and word totals. Conflicting recorded milestones remain available for review.

Project word totals use the latest active saved word count from manuscript or sent-feedback history. A feedback entry without a word count leaves the latest counted manuscript unchanged.

## Chapters

The **Chapters** page is the main working table.

### Reading the table

Each row shows a chapter's:

- ID;
- title and contributor;
- derived current state;
- bio status;
- contact person;
- current word count;
- submission location; and
- feedback or revision link, where available.

Select a chapter title or its open/edit action to open the chapter detail panel. In read-only mode, the same action opens the record without edit controls.

Use the left and right arrow keys with the table focused to scroll horizontally, or use **Columns** to choose which secondary fields appear. At compact widths, use **Fields** instead. Expand a chapter’s **items to review** to read the issue details.

### Finding a chapter

Use **Find chapters** to search by ID, title or contributor.

### Add a chapter

When editing is available, use **Add chapter** to enter a chapter manually. Supply the required identifying and contributor information, then save. For many new records, prefer the reviewed CSV/JSON import flow described below.

### Bulk update

In editable mode, select one or more chapter checkboxes, choose a supported field and a value, then apply the batch update. Supported fields include feedback status, revision-submitted status, images submitted, indexing terms, and lead editor. Lead editor accepts your own entry and suggests names already recorded in the project. **Clear selection** cancels the selection and unapplied batch settings while retaining your search.

Review the selected rows carefully: a bulk action changes every selected record.

### Delete chapters

After deleting selected chapters, choose **Undo deletion** to restore the whole group. You can undo several deletions, most recent first, while the project is open. Closing the project clears the undo history. After closing, you can recover missing chapters with a JSON export made before deletion, or open a portable project copy made before deletion to recover that earlier book state.

### Publisher review

On the Dashboard, select **Publisher review** beside **Publisher readiness** to jump directly to the review record. Use **Record first submission** to record a submission after sending it outside Tracker. A compile only creates an output file. Tracking a submission does not send a manuscript, contact a publisher, or upload review correspondence. Use the review note to identify the package or correspondence if useful.

For an internal change, **Reopen for revision** removes the chapter’s acceptance when you save. It leaves the publisher’s submission history unchanged.

For a correction requested by the publisher, choose **Go to publisher feedback** in the submitted chapter’s **Publisher readiness** panel or go directly to **Publisher review** on the Dashboard. Choose **Record publisher feedback** or **Record additional publisher feedback**, enter the summary and select only the chapters that need corrections. Those chapters need a fresh sign-off. All other chapter acceptances carry over. Open a reopened chapter’s **Publisher review** panel, record what was corrected, review the revised version, and sign off. Record resubmission after sending the revised volume and response. Preserve the full review history with a portable project copy. [Back up and recover a whole project](#back-up-and-recover-a-whole-project).

### From publisher review to typeset proofs

On the Dashboard, **Publisher review** records submissions and feedback. **Volume production** records the publisher’s decision to proceed to typesetting. You can leave an unknown effective date blank. Neither compiling a file nor recording a resubmission grants production clearance.

When the publisher clears the volume, select the chapters covered by that decision. Check the chapter count, IDs and titles before recording it. An earlier project can contain proof or clearance records with incomplete submission history. Use **Record first submission → Record a historical submission** only when you can confirm which chapters were sent. A historical entry leaves today’s chapter acceptance unchanged. After the submission is recorded and the versions match, **Reconcile production clearance** lets you select the correct roster and record a reason. The earlier roster remains in the history. Do not enter a fictitious submission to unlock the next screen.

Open a chapter’s **Proofs** panel to record receipt of a typeset version and the editor and contributor reviews. If corrections are requested, record their return and the receipt of the revised proof. Review the new round before approving it. The Dashboard offers final volume approval once every chapter on the current roster has a valid approval for its latest proof.

### Compile manuscript

Open **Compile Manuscript** from Chapters or the Dashboard.

- Choose **Publisher manuscript** to assemble the chapters you explicitly accepted. Review their approved Word files and confirm handoff before saving. Opening an older project can show zero accepted chapters even where files are already linked.
- Choose **Working draft** to select any mix of chapters. For example, select an introduction and a chapter under revision for the next editorial meeting. For each chapter, select a recorded stage document, its approved Word file, or **Choose Word file for this draft**. Use **Exclude chapter** for chapters you want to leave out. Choosing a document for one draft leaves the saved chapter history and publisher acceptance unchanged.

Choose the export format. For an editable Word document you can optionally choose a local .docx or .dotx template for styles and page layout. The content options let you include chapter abstracts and source metadata. After saving, use **Show saved file** to open the output folder.

In a **Publisher manuscript**, each chapter's recorded contributor name appears with its title in Word and Markdown. Select **Table of contents with chapter titles and authors** to include the chapters in manuscript order. A ZIP keeps the original Word files intact and includes the selected contents list as a separate file. To correct a byline, edit the contributor name in the chapter record before compiling.

The compiler checks the selected source files before enabling Save. If several are missing, it lists their chapters and filenames. It checks again when saving in case a file has moved.

If a source has moved, use **Locate source file** in the compiler to choose the original Word document. The tracker checks that it matches the recorded version. For older sources stored only by relative path, use **Choose source folder** to confirm the folder for this export. Your template and export options stay selected while you locate the source.

![Compiler showing missing sources](screenshots/12-compiler-sources.png)

Choose **Word template** → **Choose Word template** to inspect a local .docx or .dotx up to 25 MiB. The preview reports style and section counts and the final section's header and footer references. Tracker uses the selected snapshot until you remove or replace it or close Compile Manuscript. Choosing a template does not copy it into the book. Keep a reusable copy in **01 Editorial/Templates** if desired.

In standard layout, Tracker replaces the template body, including placeholders and sample notes. It retains the final section layout and its linked headers and footers. Check these for sample text. Template styles are available but chapters retain their own styles and direct formatting. Tracker adds headings, so check for repeated titles and bylines, page breaks, notes, numbering and references in Word. This preview cannot certify publisher compliance. Use clean chapters and templates without review annotations or macros. Use **Source files** to export the original chapter files as a ZIP.

### Preparing Berghahn chapters and volumes

In **Compile Manuscript**, choose Word and select your template. Standard layout remains available. A compatible three-section template with the expected Berghahn paragraph styles offers an additional checkbox.

1. For one chapter, choose **Working draft**, include one original chapter file and select **Prepare one chapter with Berghahn styles** using the chapter template.
2. For a volume, select **Compile volume with Berghahn styles** using the manuscript template. Use the original files in the intended order. Prepared outputs have internal section breaks and are unsuitable as inputs. Publisher mode checks the approved roster and file fingerprints.
3. Choose whether to include contents, saved abstracts and biographies. Mapped exports omit internal metadata. Tracker uses the source opening where recognised, adds missing titles or bylines from saved records and preserves source text. A source abstract or biography heading takes precedence over a saved version. Check these entries for empty sections or competing versions.
   - Tracker joins adjacent plain title lines when they match the complete recorded title. For a title containing fields or protected formatting, review a separate copy in Word. The original remains unchanged.
   - Review the publication name, title and any contact details in the original byline. An email in the source can remain visible even with metadata turned off. Confirm consent or supply a cleaned chapter before sharing.
   - Check inferred headings, indented quotations and photo captions. A caption or credit does not establish permission. Verify the actual rights record separately.
   - Check saved abstracts and biographies against the latest author-approved versions. Tracker avoids appending an affiliation that is already present in the biography.
   - Mapped prose and note paragraphs use template spacing and drop ordinary font and size overrides. Tracker removes discretionary hyphens from ordinary text and keeps hard hyphens. Both note types use the publisher’s note paragraph style. Standard note labels use the template reference style when available, with a single space replacing an unambiguous typed full stop and spaces. Review custom marks, lists, special fonts, mixed character styles and ambiguous separators in Word.
   - Publisher layouts give imported Word styles private names so a contributor’s Normal style cannot replace the publisher’s settings. Review name-dependent fields such as STYLEREF in a separate source copy before compiling. Standard layout remains available.
   - Check the report for repeated empty spacers removed between paragraphs and for a terminal Endnotes heading moved above native notes. If a heading is ambiguous, check the source copy before proceeding. The compiler leaves the original file unchanged.
4. Select **Check layout** to inspect chapter findings without writing a document. Resolve concerns in the source or records and check again. The publisher handoff confirmation is required for saving. Saving recompiles the file and reports findings for that export.
5. In Word check the running text, headings, chapter and section breaks, lists, note placement, page numbers, captions, bibliography and biographies. The style mapping preserves inline emphasis and fields. It cannot establish citation correctness, image rights or publisher acceptance. Footnotes remain footnotes. Chapters without supplied biographies do not get empty biography sections.

**This book’s templates on this device** stores validated snapshots by book identity in the local app profile. Choose a file and select **Add version**, or **Set selected template as default** to remember both the file and the mapping choice. To replace a template, select the updated file and set it as default. Choose any earlier snapshot, **Use this version**, select the desired mapping and set the default again to roll back. **Clear default** keeps saved versions. **Remove saved version** affects only that local copy. Remove the current selection separately if needed. The library stays local to this profile and is excluded from project backups. Retain original templates separately.

## Chapter detail and stage history

From **Chapters**, select **Assisted chapter intake** to review a folder of incoming Word manuscripts. In the Windows picker, open the folder and click **Select Folder**. Word documents may be hidden in this picker because it selects folders.

Check the full path displayed in Tracker before confirming the folder. Inspect the matches, then confirm each filename, chapter, stage and date before saving. Leave held files out until their chapter and stage are known. For manual intake, open the chapter and click **Attach Word document** at the top of **Stage history** or **Feedback & revisions**. Select the file in Windows, then review the stage details in Tracker before saving.

Open **Figures & permissions** in the chapter record to edit figures, photos, tables, credits, permission evidence and contributor declarations. These are the same records shown in **Figures & Tables**, where you can still export the whole book. Change panels without losing the draft. **Save Changes** saves the chapter and its materials together. Granted permissions require a reference. Discarding a draft leaves uploaded file copies on disk.

Opening a chapter displays its complete editable record when the project is writable. The panel groups information so that routine editorial work and historical evidence remain separate.

### Chapter metadata

Use the top fields for chapter identity and contributor information, including chapter ID, title, contributor name, email, affiliation, and editorial contact.

### Editorial and submission tracking

The detail panel includes the current editorial fields used by the table and task summaries, such as abstract status, manuscript submission, feedback, revisions, images, indexing terms, links, dates, and word counts. Choose the visible `Yes`, `No`, or `N/A` values where offered, and complete dates in the requested format.

### Abstract and bio text

Use the dedicated text areas to store the contributor's abstract and biographical statement. These are then shown in the **Abstracts** and **Bios** tabs and can be exported there.

Use the chapter section links to move between chapter details, abstract and bio, editorial work, feedback and revisions, stage history, finalization and publisher readiness. Opening a chapter from a report or compiler takes you to the relevant section.

### Save, close, and conflicts

Use **Save Changes** or `Ctrl+S` to save changes to the tracker. Closing a changed record offers **Keep editing** or **Discard changes**. If the underlying record has changed since the panel was opened, the application protects the newer version instead of silently overwriting it. Reload or reopen the chapter, review the current data, and reapply the intended change.

### Stage history

Stage history is the audit trail for submitted source documents. Each record shows:

- stage;
- effective date;
- source-file information;
- word count; and
- active or voided status.

The current stage shown elsewhere in the app is derived from active records. Do not treat a historical stage row as a simple checkbox.

You can record dated feedback without attaching a Word document. Saving a feedback date and optional email link in **Feedback & revisions** also updates the corresponding Stage history entry. You can make the same update from Stage history; saving the same feedback round updates its existing entry instead of creating a duplicate.

### Add a stage file

1. Open a chapter.
2. In **Stage history**, select **Add stage file**.
3. Choose one Word document.
4. Review the detected filename, calculated word count, file size, checksum, document metadata, and proposed values.
5. Choose the correct stage.
6. For revision or feedback stages, provide the requested round number. Feedback round `0` is permitted only where that stage explicitly allows it.
7. Confirm the effective date and word count.
8. Select **Add stage record**.

Inspection is review-first. Selecting a Word file does not modify it.

### Open document and show in folder

For a recorded local source document, **Open document** opens the file with the computer's associated application. **Show in folder** opens its containing folder. These actions do not alter the document.

### Void a stage record

Use **Void** when a historical stage was entered in error or must be superseded without erasing the audit trail.

1. Select the stage record's void action.
2. Enter a clear reason.
3. Confirm the void.

The record remains visible as voided, together with the reason. This preserves audit history and recalculates the derived current stage from the remaining active records.

## Tasks & reports

Open **Project status brief** on the Dashboard or in Tasks & reports. It covers all saved chapters. Under **Publisher requirements**, choose **To decide** if applicability is unknown, **Outstanding** if required but unfinished, **Complete** for a finished publisher requirement or **Not applicable** to remove that reminder for the chapter. Select **Save status** after each change. For a chapter without images, mark both the image licence and image list not applicable. Existing permissions on individual figures and tables stay intact. Record actual image list and indexing receipts in Chapter details.

**Missing records** shows what Tracker has on file. A missing record alone does not prove the contributor owes you something. The brief includes internal notes. Review them before sharing the Markdown or Word-compatible .doc export (HTML for Word). Check files separately in the compiler.

**Correspondence** (in the sidebar, or via **Alt+Shift+0**) is a dedicated workspace where you choose a chapter and edit one of six templates. Use `{chapter}`, `{contributor}`, `{due}` and `{evidence}` where needed. Supply dates and evidence yourself. You can edit the draft subject and body directly, **Copy draft** into your email application, or **Save email draft** to keep a working per-chapter draft in the project file. Saved drafts are always labelled **Draft · Not sent**, reopen when you select that chapter, and stay separate from confirmed sent records and chapter milestones. Delete a chapter's saved draft before deleting that chapter. Save reusable template wording as a local Markdown file and load it again later. Saved final acceptance templates retain their purpose when loaded again. The draft is blocked until the chapter is accepted. Check imported plain text manually. Tracker recognises earlier stock acceptance wording but cannot classify arbitrary prose.

After sending, enter the actual subject, date and a project-relative message file or HTTPS reference. Confirm dispatch and choose **Record sent message**. Selecting a file outside the project copies it into the book folder immediately. Recording a reference never sends mail or advances a chapter stage. A read-only snapshot allows drafting only.

Confirmed messages share the 50-link project limit. **v0.6.2 cannot open a project containing these records.** Save the separate recovery copy when prompted. Cancelling leaves the original unchanged. Earlier correspondence links in Project & Help stay unverified, regardless of their labels. Confirmed records cannot be reassigned by editing the label. To correct an error, remove the reference and record it again. Deleting a chapter archives its sent references under Project & Help. Reusing the chapter ID does not transfer them.

Use **Next actions** for current editorial work, with saved-view filter pills (**All open**, **Waiting on contributors**, **With editors**, **Publisher blockers**, **Settled**) and live search. The introduction is listed separately from contributor chapters.

Select **Find a report**, choose a report group and report, and filter by chapter or contributor. A finding above the table applies to all listed chapters. Export filtered reports as **CSV**, **Markdown (`.md`)**, or **Word-compatible (`.doc`)**. Changing the search or report clears the previous save confirmation.

Select a chapter title to open the docked split-pane **Chapter Side-Peek** (`← Prev`, `Next →`, `Expand`, `Ctrl+S`, `Alt+←/→`), where you can update editorial notes, inspect stage rounds and inventory, or jump straight to **Correspondence**. Choose **Expand** for full chapter details. **Compile Manuscript** (in the sidebar) checks file availability and offers recovery for missing files. At publisher export, every format checks the approved document bytes and any selected template. Unresolved comments, tracked revisions and incomplete inspection block saving. Resolve issues in a separate Word copy and review that version before approving it. Working Markdown includes field results and omits field instructions. Check formatting, equations and notes separately in Word. Optional Word template controls start collapsed when compilation is blocked and can be expanded without losing the chosen template.

When you combine Word chapters without a template, Tracker adds spacing to bare tables and superscripts unformatted footnote and endnote markers. It inserts a nonbreaking space where unformatted markers would run together or touch the note text. These defaults apply only to the exported copy. Check table columns and notes in Word before sending the manuscript.

### Figures, tables and permissions

In **Figures & Tables**, choose a chapter and select **Add photo, figure or table**. Enter its **Number or label**, caption and credit as needed. For permission status **Granted**, record the **Rights-holder permission letter / evidence**, then **Save materials**.

Expand **Export materials** once to choose a List of Figures, List of Tables, Permissions register or Materials checklist. These exports cover saved chapter records. They do not copy the linked files or insert them into the manuscript.

## Bios and Abstracts

### Bios

The **Bios** tab lists available biographical statements by contributor and chapter. Select its export action to create an HTML export, then choose **Open folder** if you want to view the saved file in Windows.

### Abstracts

The **Abstracts** tab lists chapter abstracts, contributor information, and each chapter's derived current stage. Its export action creates an HTML export and can open the output folder.

These views report data already stored in chapter records. Edit the source data in the chapter detail panel.

## Activity

The **Activity** tab provides an audit-oriented timeline of tracker changes, newest first.

### Filters

Use the three filters to narrow the visible events:

- **Person**: editor or actor;
- **Chapter**: chapter ID; and
- **Action**: a word or phrase from the recorded action.

The filters do not change the stored activity history.

### Export activity CSV

Select **Export activity CSV** to save the currently relevant activity report, then use **Open folder** to locate it. Use **Show all activity** to switch between the usual display and the complete activity list.

## Backups and intake

**Compare project copies** is available here and on the opening screen. Choose two saved .betp.json files from the same project generation. Copy A and Copy B are neutral labels. Neither file is treated as the latest. Check the filenames, hashes, revisions, editors and save times before reviewing the changes. Chapter IDs determine matches. Changing an ID produces two one-sided entries. Expand a field to see both saved values. An absent field differs from an explicitly empty field. For one-sided chapters and matched collections, positions count from 1 in the saved order.

Comparison reads the selected snapshots without writing files, acquiring project locks, opening linked documents or merging changes. It excludes unsaved drafts. Select fresh copies after either file changes. Backup JSON and lock files are not comparison inputs. Use **Clear comparison** when finished.

### Working with editors using older versions (v0.6.2 / v0.9.0)

The project keeps its entire activity history in one file. The first save crossing 5,000 events, adding confirmed correspondence, or saving an email draft requires a separate recovery copy because older versions either reject those records (v0.6.2) or drop saved email drafts when saving (v0.6.2 and v0.9.0). The 25 MiB file limit still applies. At 20 MiB, save a fresh JSON backup and preserve a copy of the project and linked documents. A near-limit JSON backup may use compact formatting. This changes no records.

Before saving literal paths, backslashes or leading slashes in editorial prose, update every editor's copy of Tracker. Version 0.6.2 can reject that text even in an unchanged project format. At the first incompatible edit Tracker asks you to save a separate copy of the previous project. Choose a new filename outside your working book. Cancelling leaves the original file unchanged.

Keep the newer file and all linked documents. To return to v0.6.2, work from a duplicate of the earlier copy with the matching document tree. It excludes the triggering edit and subsequent work. Use the newer Tracker to recover those later records. Never overwrite either version during recovery.

Use this tab to export tracker data, import chapter records or review a source-folder scan.

### Export JSON and CSV

- **Save JSON backup** exports tracker data for safekeeping and later chapter import. The guarded reset requires a fresh export in the current session.
- **Export chapter list (CSV)** saves the chapter table as a CSV report.
- **Open folder** appears after a save and opens the location of the exported file.

### Back up and recover a whole project

1. Save your work and choose **Close project**. For a shared project, make the copy while nobody is editing it.
2. Copy the `.betp.json` project file and its linked files to a separate local folder. Keep their relative folder layout and include **Tracker chapter materials** if present. Leave any shared `.lock` file with the original.
3. To recover or inspect the backup, choose **Open local project** on the opening screen and select the copied `.betp.json`. Keep the original project and source files in place. The copy retains the project identity, chapter and stage records, Activity, publisher review and production records.

### Import chapters from CSV or JSON

These controls appear only in editable mode.

1. Use **Download chapter-list template** if preparing a new CSV from scratch.
2. Fill the template with the intended chapter records.
3. Select **Choose CSV**, or select **Import chapters from JSON backup**.
4. Review the **Review import** dialog.
5. Check which IDs are new, unchanged, invalid, or unavailable for creation.
6. Select **Add N new chapters** only after reviewing the preview.

This flow adds new chapters and supported stage records from the JSON export while preserving existing chapter IDs, project identity, team membership and Activity in the destination. Publisher acceptance, publisher and typeset submissions, publisher requirement checks, production clearance and proof records stay with the source book.

### Import an existing project folder

This is the workflow shown in the screenshot accompanying this guide.

1. Select **Choose project folder**.
2. Choose the book folder or its **02 Chapters** folder. Legacy chapter folders still work. Confirm the stage of each submission. Working drafts and figures stay out of stage intake. Feedback and approval folders alone establish neither dispatch nor acceptance.
   Tracker remembers the folder and located documents separately for each saved book on this device. After moving a book or upgrading from an unbound folder preference, choose the folder again. Save exports outside the book and its associated sources.
3. The initial scan reads filenames, relative locations, sizes, and dates only. It does not open document contents or alter the folder.
4. Review each proposed entry in the scan table.
5. Select only the files that should be considered.
6. For each selected item, confirm or change the chapter ID, proposed stage, round where relevant, effective date, and word count.
7. Review the outcome label:
   - **Ready**: suitable for explicit Word-document inspection.
   - **Needs review**: classification or required information needs attention before use.
   - **Unsupported**: not suitable for the bounded Word-document inspection flow.
8. Use **Save scan CSV** or **Save scan Markdown** to retain the reviewed scan report if needed.
9. Select **Inspect N selected Word files**. This performs bounded inspection of only the checked Word documents.
10. Review the inspected stage records and the affected-chapter summary.
11. Select **Add N stage records** only when the selections and proposed values are correct.

The intake flow never silently writes to the source folder, renames a source file, or overwrites an existing chapter.

### Create a chapter inventory from a scan

When a scan identifies likely new chapters, use **Create chapter inventory from scan**.

1. Open the review screen.
2. Check the rows to create.
3. Correct chapter ID, title, and contributor name where necessary.
4. Select **Create selected chapters**.

This creates reviewed chapter records only. It does not create stage records or alter source documents.

## Shared-folder projects

Shared-folder mode is intentionally conservative.

### Normal editing

One editor opens the project and acquires the lock. That editor can save and use imports. Other editors can review the project but cannot make changes.

### Read-only message

When the screen identifies a current shared lock owner, another editor is considered active. Do not attempt imports, edits, or reset actions in that copy.

### Force unlock

Ask every editor to close the book, including on sleeping or disconnected devices. Wait for synchronisation and keep a separate backup. Five minutes without a heartbeat only makes recovery available. It cannot prove that an editor has stopped working.

1. Check the displayed owner and heartbeat. If anyone is unavailable, stay read-only.
2. Type `FORCE UNLOCK`, select **Force unlock shared project** and confirm closure in the second prompt.
3. Tracker checks the owner and timestamps again. If unchanged and old enough, it preserves the old lock under a unique `.abandoned-` name and attempts to acquire a new lock. Editing starts only after rereading and validating the current project. Reopen if another editor got there first.
4. If a lock is unreadable or a `.lock.operation` directory persists after a crash, stay read-only. Have the project custodian verify closure everywhere, preserve the original files and investigate on a separate copy. Never clear a guard just because it is old.

The automated checks cover cooperating clients on one Windows filesystem. Synced replicas can disagree about ownership. Use a coordinated handoff, with one editor at a time, and keep all editors on the same version.

### If a save is blocked

The application prevents a later conflicting save from overwriting a changed shared project. Preserve your intended work, reopen the shared project, review the current data, and use the appropriate conflict-copy or re-entry path. Shared-folder mode never auto-merges independently edited copies.

## Common workflows

### Start a new edited volume

1. Create a local project file.
2. Name the project.
3. In **Backups & intake**, download the CSV template.
4. Prepare the initial chapter list.
5. Import the CSV and review the preview.
6. Open **Chapters** to complete or correct records.
7. Use **Dashboard** and **Tasks** to manage work.

### Add an incoming revision

1. Open **Chapters**.
2. Open the relevant chapter.
3. Use **Add stage file** in its stage history.
4. Select the Word document and review metadata.
5. Choose `Revision`, enter the round, date, and word count.
6. Add the stage record.
7. Confirm the new state on the chapter and dashboard.

### Import a legacy project folder safely

1. Back up the tracker first.
2. Go to **Backups & intake**.
3. Choose the project folder.
4. Review metadata-only scan results.
5. Inspect only the Word files you deliberately selected.
6. Review proposed stage records.
7. Add only the records you approve.

### Hand the project to another editor

1. Finish and save your changes.
2. Close the application so the shared lock is released.
3. Tell the next editor that the project is available.
4. The next editor opens the same shared project file and acquires the lock.

## Safety, privacy, and limitations

- Keep `.betp.json` project files and their `.lock` files out of public Git repositories and release downloads.
- Do not distribute `user-data`, logs, token caches, or local preferences.
- Do not upload unredacted screenshots containing contributor names, email addresses, folder paths, document names, or project data.
- The tracker is a Windows/Electron desktop application distributed as an unsigned Windows x64 installer (`Setup.exe`). Windows SmartScreen may warn about an unsigned installer.
- Local and shared-folder projects are one-editor-at-a-time workflows.
- Shared-folder mode is advisory and sequential; it does not provide live collaboration or automatic conflict merging.
- Source scanning and document inspection are designed to be review-first and source-read-only.
- Keep copies of linked source documents with the portable project file so those links can resolve on another computer.

## Screenshot placeholders for a public GitHub guide

Add only redacted screenshots to this guide:

1. Dashboard with the application credit visible.
2. Chapters table with non-sensitive sample data.
3. Chapter detail with a safe sample stage-history record.
4. Backups & intake showing the three import areas.
5. Existing-project folder scan with names, paths, and document titles redacted.
6. Shared-project read-only notice using fictional editor names.
