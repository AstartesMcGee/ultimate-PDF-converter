#!/usr/bin/env python3
"""Check that the bundled libraries match their recorded SHA-256 checksums."""
from pathlib import Path
import hashlib, json

root = Path(__file__).resolve().parent.parent / 'vendor'
failed = []
for entry in json.loads((root/'manifest.json').read_text()):
    path = root / entry['file']
    good = path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == entry['sha256']
    good = good and (root/entry['license']).is_file()
    print(('OK  ' if good else 'FAIL'), entry['name'], entry['version'])
    if not good:
        failed.append(entry['file'])
raise SystemExit(1 if failed else 0)
