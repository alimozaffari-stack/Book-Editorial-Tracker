# Editorial workflow and release gates

Draft for editor review, 9 December 2026. Scope is the local Windows candidate. This document authorises no migration, acceptance decision or publication.

## What the tracker records

| Stage | Editor's decision or observed event | App behaviour to preserve or deliver |
| --- | --- | --- |
| Set up the volume | Create, open or import a project | Keep proposal, contract and template references available. Existing projects open without creating folders or changing records. |
| Internal review | Receive a chapter, give feedback, receive revisions, identify the final version | Show who acts next. Allow repeated rounds and per-chapter applicability of project requirements, including revised bios, abstracts, figures, tables and permissions. Missing dates or optional evidence prompt reminders. |
| Prepare the manuscript | Editor explicitly accepts a chapter for the publisher manuscript | Preserve the separate working-draft compiler with arbitrary chapters and user-selected order. File links, imported milestones and completed tasks cannot confer acceptance. Verify publisher sources at export. Compiling never records submission. |
| Submit and review | Editor records actual first submission, publisher feedback, affected chapters, corrections and resubmission | Link each submission to its chapter versions. Only reopened chapters require fresh sign-off. Volume-level feedback may leave every chapter unchanged. |
| Enter production | Editor records an actual publisher clearance against the current submission and confirms the chapter roster | Block clearance without a submission or with unresolved requested changes. No-change acceptance may proceed directly. Resubmission alone never implies clearance. |
| Review proofs | Record proof receipt, editor and contributor reviews, corrections returned and revised proof receipt | Keep each round and reviewer separate. Record explicit contributor N/A where applicable. New proofs require fresh review. Final volume approval requires explicit approval of every current roster chapter's latest proof. |

The publisher and contributors do their work outside the app. Recording an event is an editor action. Software release to GitHub is separate from submitting a book to its publisher.

## Work order and stop conditions

1. **Write the failing tests first.** Preserve the existing successful two-round proof fixture, adding legitimate publisher submission and clearance to its setup. Change the positive empty-history clearance case in `tests/projectFilePolicy.test.cjs` to expect rejection. Use synthetic chapters and isolated project copies only.
2. **Enforce the handoff at the save boundary.** Link clearance to the latest submitted round and its recorded versions. Only allow explicitly selected members of that submission. Reject stale selection, unresolved corrections, or chapters that changed since the current submission. Keep editor acceptance, publisher clearance and proof approval distinct. If new feedback arrives after clearance, preserve both events, visibly flag the conflict and require explicit resolution before further approval.
3. **Handle projects already in progress.** An editor may explicitly record a historical submission with unknown date and confirm its roster. Never infer a past event from an imported milestone, file link or proof. Existing inconsistent projects must open without mutation. Show what conflicts and offer a deliberate, auditable reconciliation. Preserve existing proofs and history.
4. **Make the next action reachable.** Use the same state and wording on Dashboard, Chapters, chapter detail, compiler and reports wherever they display that status. In Proofs, offer a direct action to the missing prerequisite and return to the same chapter. Before saving clearance, show count, chapter IDs and titles. After saving, show the persisted roster. Preserve Chapter Detail layout and both themes.
5. **Verify on a fresh copy.** Run the matrix below, reopen the saved copy and compare persisted IDs and statuses. Record both expected rejections and successful actions. Keep evidence and project material outside Git. Stop on any discrepancy.
6. **Review the working interface and let the editor try it.** Run the Impeccable critique on populated Classic and Aubergine previews at normal and 200% zoom. Walk the same routes in each. Record build identity, screens, issues, before/after evidence and residual limitations. The editor must be able to find the next action without coaching. Design scores do not satisfy workflow or installer gates.
7. **Verify the software release.** After user acceptance, review the diff, version and docs. Test a clean committed candidate, verify the public package and its runtime acceptance, compare the installer payload, install and launch the exact Setup.exe in a clean Windows Sandbox, and run both positive and missing-receipt publication checks under `docs/RELEASING.md`. Preserve older releases. A changed candidate requires matching evidence.

## Acceptance matrix

| Fixture or action | Required result |
| --- | --- |
| Never submitted, CH03 internally accepted | Publisher compiler may use verified accepted sources. Production clearance and proof entry are blocked. Both screens offer Record first submission. |
| Submitted, publisher accepts without corrections | Explicit clearance succeeds with no fabricated feedback or resubmission. Blank effective date is allowed. |
| Two submitted chapters, publisher reopens one | Only that chapter loses acceptance. Correction, fresh sign-off and actual resubmission precede clearance. Unaffected chapter retains acceptance. |
| Select CH03 only, with CH00 visible | Confirmation, save payload, disk, reopened Dashboard and Proofs all contain exactly CH03. CH00 cannot record a proof. Include keyboard navigation and a stale second editor. |
| Existing clearance with no submission or mismatched roster | Opening or cancelling preserves the saved file. Guidance identifies the exact conflict. Explicit reconciliation preserves history after reopening the project and after opening a separate copy of its portable `.betp.json` project file and linked files. |
| New feedback or version drift after clearance | No silently current clearance or final approval. Test through the UI and storage APIs in local and shared modes. |
| Two proof rounds, review requests a correction | No approval of the unresolved or superseded round. Revised proof begins with no prior approvals. Stored final approval without required reviews cannot confer volume approval. |
| Working draft includes unaccepted chapters | Word output follows selected chapter order in content and contents, with configured authors, bios and abstracts. Drafting changes no acceptance, submission or clearance. |
| Full app trial | Dashboard, chapter panels, reports and compiler agree on the same chapter IDs. Each blocked action explains why and links to the remedy. Reopening returns the same decisions. |

Existing automation and earlier installer checks are baseline evidence. The new handoff and reconciliation matrix remains open until exercised against the repaired candidate. Separately verify any promised PDF or spreadsheet deliverables against actual generated files before listing those formats as supported.
