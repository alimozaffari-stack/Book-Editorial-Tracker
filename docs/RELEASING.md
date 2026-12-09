# Release verification

Build a fresh Windows candidate from this isolated recovery checkout. Do not reuse a historical installer as evidence for current source. Keep the source version unchanged until a release version is explicitly chosen. Publishing, pushing and signing are separate actions.

## Source checks

Run from this repository in a Windows terminal:

```
npm test
npm run lint
npm run build:public
git diff --check
```

The default test command includes every source test file. The archive test is a separate post-package gate because it requires the exact new artifact.

## Package checks

Run `npm run make:public:installer` to prepare the Windows installer, or `npm run package` with VITE_APP_VARIANT=public for a portable application directory. Use a fresh output directory. In PowerShell, set BET_PUBLIC_ASAR_PATH to the exact new resources/app.asar and run:

```
node --test tests/publicPackageArchive.test.mjs
```

Check the sibling app.asar.unpacked dependency tree as well. Verify JSZip loads at runtime; inspect the complete package for development attachments, project data, locks, logs, credentials and token files. Record the source commit, dirty diff/source hashes, commands, exit statuses, executable and archive hashes. Test archive integrity after compression.

## Runtime acceptance

Use synthetic data in an isolated application profile:

1. Launch the packaged executable and verify no startup exception.
2. Create a project, add/edit a chapter, save, close, reopen and verify the saved values.
3. Export JSON and CSV. Use **Import chapters from JSON backup** in a separate synthetic destination. Verify that the new chapter and a supported non-publisher stage record are imported, and that the destination's project identity and existing Activity are preserved.
   Separately, close the source project and copy its `.betp.json` file and linked files to a new location with the same relative layout. Open the portable project copy and verify project identity, chapter and stage records, and Activity. Verify the original project and source files remain byte-identical.
4. Append and void a stage record; verify revision and activity history after reopening.
5. Open the shared project in two instances; verify the second cannot edit, ownership loss blocks later saves, and reopening after lock release enables editing.
6. Simulate an external change and verify the original remains intact and Save As conflict copy preserves attempted changes.
7. Scan a source folder and verify its files remain byte-identical.

Passing source tests does not replace packaged runtime acceptance. Record any untested clean-machine, installer, signing or synchronized-folder behaviour explicitly. Release status remains HOLD until required acceptance is complete. Owner approval is required before external publication.

## Post-build publishing gate

The Windows installer must include Electron's original `LICENSES.chromium.html` beside the installed executable. Compare the SHA-256 of that file in the pinned Electron distribution, the packaged runtime, the full NuGet payload and the clean Sandbox installation. Record the packaged hash as `chromiumNoticesSha256` in the installer verification and the installed hash as `installedChromiumNoticesSha256` in the installation receipt. Missing or changed notices block publication.

After making the installer, run `scripts/verify-installer.mjs` against the accepted package and the newly made installer to obtain its verification JSON. In a disposable Windows environment, install that exact Setup.exe and launch the installed application. Record the SHA-256 of the installed executable and `resources/app.asar`, and retain the runtime acceptance receipt used for the accepted package. Do not claim an install or launch passed without actually testing it.

Create a separate installation receipt JSON with `schema: 1`, `sourceCommit`, `setupSha256`, `installedExeSha256`, `installedAsarSha256`, `acceptanceReceiptSha256` (the SHA-256 of the exact acceptance JSON bytes), `installPassed: true`, `launchPassed: true`, and UTC `installedAt` and `launchedAt` timestamps. The install must follow installer verification and the launch must follow the install. The receipt is an operator attestation, not an automated proof of execution.

From a clean, committed checkout, run the following with explicit paths to the exact files and a new log path outside the checkout:

```
node scripts/publishing-gate.mjs <Setup.exe> <packageDir> <acceptance.json> <expectations.json> <verification.json> <installation.json> <new-log-path>
```

The gate checks the existing runtime acceptance against the current commit and package files, then checks the Setup.exe bytes, installer verification, installation receipt and installed hashes. Run it again if any of these change. This repository has no configured Forge publisher; this command is a required manual publication gate, and any future automated publisher must invoke equivalent checks on the exact artifacts it publishes. It does not itself upload or prevent distribution by other tools.
