"""Independent, standard-library readback of verify-packaged-desktop.mjs outputs."""
import csv
import hashlib
import json
import logging
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

source, output, *lock_runs = map(Path, sys.argv[1:])
if lock_runs and (len(lock_runs) != 2 or not all(p.is_absolute() and p.is_dir() for p in lock_runs)):
    raise ValueError('Provide both absolute ownership and heartbeat evidence directories')
if not source.is_absolute() or not output.is_absolute() or not source.is_dir():
    raise ValueError('Supply the absolute test directory and a new absolute report directory')
output.mkdir(exist_ok=False)
logging.basicConfig(filename=output / 'readback.log', level=logging.INFO, format='%(asctime)s %(message)s')
logging.info('Input %s output %s', source, output)
checks = []


def record(name, passed):
    checks.append((name, 'passed' if passed else 'failed'))


def read(name):
    return json.loads((source / name).read_text(encoding='utf-8'))


def verify():
    if lock_runs:
        ownership, heartbeat = lock_runs
        logging.info('Ownership %s heartbeat %s', ownership, heartbeat)
        shared_path = Path('book/Shared.betp.json')
        original_bytes = (ownership / shared_path).read_bytes()
        original_book = json.loads(original_bytes)
        detached = json.loads((ownership / 'draft.betp.json').read_bytes())
        lock = json.loads((ownership / 'book/Shared.betp.json.lock').read_bytes())
        before = json.loads((ownership / 'prior-lock.json').read_bytes())
        record('successor still owns the unchanged shared book',
               lock == dict(before, instanceId='successor', editorLabel='Second')
               and original_book['chapters'][0]['title'] == 'First' and not original_book['activity'])
        record('one recovered title edit in separate project',
               detached['chapters'][0]['title'] == 'Retain my draft'
               and detached['projectRevision'] == 1 and len(detached['activity']) == 1
               and detached['activity'][0]['chapterId'] == 'CH01')
        record('heartbeat failure and reopen left no edits or locks',
               (heartbeat / shared_path).read_bytes() == original_bytes
               and (heartbeat / 'held-operation').is_dir()
               and not list((heartbeat / 'book').glob('*.lock*')))
    original = read('book/Synthetic.betp.json')
    copy = read('conflict.betp.json')
    shared = read('book/Shared.betp.json')
    backup = read('backup.json')
    restore = read('restored.betp.json')
    record('one retry committed once', original['projectRevision'] == 2 and len(original['activity']) == 1
           and original['project']['publisherRequirements'][0]['label'] == 'Keep the evidence')
    record('conflict copy kept both edits', copy['projectRevision'] == 3 and len(copy['activity']) == 2
           and copy['activity'][1:] == original['activity'] and copy['activity'][0]['id'] != copy['activity'][1]['id']
           and copy['project']['publisherRequirements'][0]['label'] == 'Recover this edit')
    record('shared handoff', shared['projectRevision'] == 1 and shared['project']['name'] == 'Notes / prose')
    record('no leftover test locks', not list((source / 'book').glob('*.lock*')))
    record('restore preserved book and multilingual history', restore['project'] == backup['project']
           and restore['activity'] == backup['collections']['auditEvents']
           and restore['activity'][0]['summary'] == 'Notes / فصل 一' and restore['projectRevision'] == 0)
    namespace = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    with ZipFile(source / 'compiled.docx') as doc:
        body = ET.fromstring(doc.read('word/document.xml'))
        text = ''.join(n.text or '' for n in body.iter(namespace + 't'))
        record('Word contains clean source', doc.testzip() is None and 'Verified clean source' in text
               and not list(body.iter(namespace + 'del')))
    record('Markdown contains clean source', 'Verified clean source' in (source / 'compiled.md').read_text(encoding='utf-8'))
    with ZipFile(source / 'compiled.zip') as archive:
        files = [n for n in archive.namelist() if n.endswith('.docx')]
        original_word = (source / 'book/compiled-source.docx').read_bytes()
        record('ZIP preserves approved source', archive.testzip() is None and len(files) == 1
               and archive.read(files[0]) == original_word[:-len(b'changed')] and original_word.endswith(b'changed'))
    marked = source / 'book/marked.docx'
    approval = read('book/Publisher.betp.json')['chapters'][0]
    with ZipFile(marked) as doc:
        footer = ET.fromstring(doc.read('word/footer1.xml'))
        record('refused source matches saved approval and contains deletion',
               hashlib.sha256(marked.read_bytes()).hexdigest() == approval['manuscriptReadyFileSha256']
               and footer.find(namespace + 'del') is not None)


try:
    verify()
except Exception:
    logging.exception('Incomplete evidence')
    record('readable complete evidence', False)

with (output / 'checks.csv').open('x', newline='', encoding='utf-8') as stream:
    writer = csv.writer(stream)
    writer.writerow(('check', 'status'))
    writer.writerows(checks)
failures = [name for name, status in checks if status == 'failed']
summary = f'processed={len(checks)} passed={len(checks)-len(failures)} failures={len(failures)}'
logging.info(summary)
print(summary)
with (output / 'discrepancies.md').open('x', encoding='utf-8') as stream:
    print('# Desktop readback\n', summary, file=stream)
    for failure in failures:
        print('- ' + failure, file=stream)
sys.exit(int(bool(failures)))
