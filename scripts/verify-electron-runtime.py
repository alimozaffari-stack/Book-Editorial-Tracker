"""Compare untouched Forge runtime files to the pinned Windows Electron ZIP."""
import csv
import hashlib
import json
import logging
from pathlib import Path
import sys
from zipfile import ZipFile

package, archive, checksums, output = map(Path, sys.argv[1:])
if not all(p.is_absolute() for p in (package, archive, checksums, output)):
    raise ValueError('Use absolute paths for all inputs and the new evidence folder')
output.mkdir(exist_ok=False)
logging.basicConfig(filename=output / 'runtime.log', level=logging.INFO, format='%(asctime)s %(message)s')
logging.info('package=%s archive=%s checksums=%s output=%s', package, archive, checksums, output)


def digest(stream):
    return hashlib.file_digest(stream, 'sha256').hexdigest()


def verify():
    expected = json.loads(checksums.read_text(encoding='utf-8'))[archive.name]
    with archive.open('rb') as source:
        if digest(source) != expected:
            raise ValueError('Electron ZIP does not match the locally pinned checksum')
    rows = []
    seen = set()
    with ZipFile(archive) as runtime:
        for item in runtime.infolist():
            if item.is_dir() or item.filename in {'electron.exe', 'resources/default_app.asar'}:
                continue
            file = package / item.filename
            if not file.resolve().is_relative_to(package.resolve()):
                raise ValueError('Runtime path leaves package')
            key = item.filename.casefold()
            if key in seen:
                status = 'ambiguous'
            elif not file.is_file():
                status = 'missing'
            else:
                with runtime.open(item) as original, file.open('rb') as installed:
                    status = 'matched' if digest(original) == digest(installed) else 'different'
            rows.append((item.filename, status))
            seen.add(key)
    with (output / 'runtime.csv').open('x', newline='', encoding='utf-8') as stream:
        writer = csv.writer(stream)
        writer.writerow(('path', 'status'))
        writer.writerows(rows)
    errors = [row for row in rows if row[1] != 'matched']
    result = f'processed={len(rows)} matched={len(rows)-len(errors)} failures={len(errors)}'
    logging.info(result)
    print(result)
    with (output / 'discrepancies.md').open('x', encoding='utf-8') as stream:
        print('# Electron runtime check\n', result, file=stream)
        print('\nForge replaces electron.exe and default_app.asar. Check the application separately.\n', file=stream)
        for name, status in errors:
            print(f'- {status} `{name}`', file=stream)
    return 1 if errors or not rows else 0


try:
    sys.exit(verify())
except Exception:
    logging.exception('Runtime check failed')
    raise
