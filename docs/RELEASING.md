# Release verification

Start with a clean checkout from `main` and commit the agreed release version before building. Build a fresh Windows candidate in a short, unused output directory outside the checkout. Publishing, pushing and signing are separate actions.

## Source checks

Run from this repository in PowerShell. Install from the lockfile with lifecycle scripts enabled, and complete the public build before running Forge:

```
npm ci
npm test
npm run lint
npm run build:public
git diff --check
```

Register each source test under `tests/` exactly once in the explicit `npm test` list, including nested `.test.*` and `.spec.*` files. Keep helpers outside those naming patterns. The archive test stays in `npm run test:package` because it requires the exact new artifact.

The Windows pull-request workflow checks the test list independently, runs the source checks and builds with a synthetic Gemini key. It verifies the public version and PR merge revision in the renderer and scans the full output for that synthetic value. It does not package the app or produce release receipts. Repeat the checks on the clean release commit and complete the gates below.

## Package checks

Package the public x64 application once. Set `BET_FORGE_OUT_DIR` to a fresh, short path and keep it set through installer creation:

```powershell
$env:BET_FORGE_OUT_DIR = Join-Path $env:TEMP 'bet-release-NEW'
$env:VITE_APP_VARIANT = 'public'
$env:BET_MAKE_PROFILE = 'squirrel'
npm run package -- --arch=x64
$env:BET_PUBLIC_ASAR_PATH = Join-Path $env:BET_FORGE_OUT_DIR 'Book Editorial Tracker-win32-x64/resources/app.asar'
node --test tests/publicPackageArchive.test.mjs
```

Forge checks the public renderer's version and source commit before packaging. A build from a dirty checkout or a different commit needs to be rebuilt with `npm run build:public` from the clean release checkout. If Squirrel's `7z.exe` or `7z.dll` is missing, run `npm rebuild electron-winstaller` to let the installed dependency select its bundled archiver, then retry.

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

## Make the Windows installer

Set `BET_ACCEPTANCE_RECEIPT` and `BET_ACCEPTANCE_EXPECTATIONS` to the absolute paths of the acceptance and independently reviewed expectations JSON files for the package above. Keep the same `BET_FORGE_OUT_DIR`.

```powershell
npm run make:public:installer -- --skip-package --arch=x64 --targets @electron-forge/maker-squirrel
```

Forge checks the packaged renderer and Squirrel archiver before running the acceptance gate and maker. `--skip-package` keeps the executable and ASAR identical to the runtime you accepted. If you rebuild the package, repeat acceptance for the new bytes.

## Post-build publishing gate

The Windows installer must include Electron's original `LICENSES.chromium.html` beside the installed executable. Compare the SHA-256 of that file in the pinned Electron distribution, the packaged runtime, the full NuGet payload and the clean Sandbox installation. Record the packaged hash as `chromiumNoticesSha256` in the installer verification and the installed hash as `installedChromiumNoticesSha256` in the installation receipt. Missing or changed notices block publication.

After making the installer, run `node scripts/verify-installer.mjs <packageDir> <installerDir> <version> <verification.json>` against the accepted package and the newly made installer under `make/squirrel.windows/x64` in the output directory. In Windows Sandbox, install that exact Setup.exe and launch the installed application. Record the SHA-256 of the installed executable and `resources/app.asar`, and retain the runtime acceptance receipt used for the accepted package.

Create a separate installation receipt JSON with `schema: 1`, `sourceCommit`, `setupSha256`, `installedExeSha256`, `installedAsarSha256`, `acceptanceReceiptSha256` (the SHA-256 of the exact acceptance JSON bytes), `installPassed: true`, `launchPassed: true`, and UTC `installedAt` and `launchedAt` timestamps. The install must follow installer verification and the launch must follow the install. The receipt is an operator attestation, not an automated proof of execution.

From a clean, committed checkout, run the following with explicit paths to the exact files and a new log path outside the checkout:

```
node scripts/publishing-gate.mjs <Setup.exe> <packageDir> <acceptance.json> <expectations.json> <verification.json> <installation.json> <new-log-path>
```

The gate checks the existing runtime acceptance against the current commit and package files, then checks the Setup.exe bytes, installer verification, installation receipt and installed hashes. Run it again if any of these change. This repository has no configured Forge publisher; this command is a required manual publication gate, and any future automated publisher must invoke equivalent checks on the exact artifacts it publishes. It does not itself upload or prevent distribution by other tools.

Publish the verified Setup.exe from the release commit. Confirm GitHub reports the same SHA-256 before deploying the website version and download link.
