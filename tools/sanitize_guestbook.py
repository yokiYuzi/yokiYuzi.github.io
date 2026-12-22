"""Prepare an offline, one-time migration of the original /guestbook export."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re


def clean_guestbook(records: dict) -> dict:
    if not isinstance(records, dict) or not records:
        raise ValueError('Expected a non-empty JSON export of /guestbook only.')
    clean = {}
    for key, row in records.items():
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', key) or not isinstance(row, dict):
            raise ValueError(f'Invalid guestbook entry {key!r}. Check the export path.')
        # Do not trust identity, moderation, thread, or voting metadata from public writes.
        message = row.get('message')
        ts, likes = row.get('ts'), row.get('likes', 0)
        if not isinstance(message, str) or not message.strip() or len(message) > 1000:
            raise ValueError(f'Check the message in entry {key}.')
        if type(ts) is not int or not 0 <= ts <= 8_640_000_000_000_000:
            raise ValueError(f'Check the timestamp in entry {key}.')
        if type(likes) is not int or not 0 <= likes < 2**53:
            raise ValueError(f'Check the like count in entry {key}.')
        item = {'message': message, 'ts': ts, 'likes': likes}
        for field, limit in [('name', 40), ('city', 80), ('country', 80), ('country_code', 2)]:
            value = row.get(field)
            if value is None:
                continue
            if not isinstance(value, str) or len(value) > limit:
                raise ValueError(f'Check {field} in entry {key}.')
            item[field] = value
        if item.get('country_code') and not re.fullmatch('[A-Z]{2}', item['country_code']):
            raise ValueError(f'Check country_code in entry {key}.')
        item['name'] = item.get('name') or 'Anonymous'
        clean[key] = item
    return clean


def migrate(source: Path, output: Path) -> None:
    original = json.loads(source.read_text(encoding='utf-8-sig'))
    cleaned = clean_guestbook(original)
    payload = json.dumps(cleaned, ensure_ascii=False, indent=2) + '\n'
    with open(output, 'x', encoding='utf-8', opener=lambda path, flags: os.open(path, flags, 0o600)) as file:
        file.write(payload)
    count = sum(len(set(raw) - set(cleaned[key])) for key, raw in original.items())
    print(f'Prepared {len(cleaned)} messages. Removed {count} extra fields. Check the output before import.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Original /guestbook node export (JSON)')
    parser.add_argument('output', type=Path, help='A new private file outside the site repository')
    args = parser.parse_args()
    try:
        migrate(args.source, args.output)
    except (ValueError, OSError) as error:
        parser.error(str(error))
