"""Offline migration must not trust fields previously supplied by site visitors."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from sanitize_guestbook import clean_guestbook, migrate


class MigrationTests(unittest.TestCase):
    def test_keeps_message_ids_and_location_without_identity_or_votes(self):
        message = {'name': '访客', 'message': '读书笔记', 'city': 'London', 'country': 'United Kingdom',
                   'country_code': 'GB', 'ts': 1700000000000, 'likes': 2}
        original = {'-a_03': {**message, 'uid': 'owner', 'votes': {'a': True}, 'parentId': 'm',
                               'hidden': True, 'role': 'owner', 'author': True, 'extra': 1}}
        self.assertEqual(clean_guestbook(original), {'-a_03': message})
        self.assertEqual(original['-a_03']['uid'], 'owner')

    def test_never_overwrites_input_or_existing_output(self):
        with tempfile.TemporaryDirectory() as temp:
            source = Path(temp) / 'source.json'
            target = Path(temp) / 'target.json'
            original = '{"a":{"uid":"owner","message":"hello","ts":1}}'
            source.write_text(original, encoding='utf-8')
            with self.assertRaises(FileExistsError):
                migrate(source, source)
            migrate(source, target)
            self.assertEqual(json.loads(target.read_text(encoding='utf-8')), {
                'a': {'message': 'hello', 'ts': 1, 'name': 'Anonymous', 'likes': 0}})
            with self.assertRaises(FileExistsError):
                migrate(source, target)
            self.assertEqual(source.read_text(encoding='utf-8'), original)

    def test_rejects_bad_records_instead_of_silently_dropping_them(self):
        for records in (None, {}, [], {'guestbook': {'key': {'message': 'example', 'ts': 1}}},
                        {'a': {'message': 'hello', 'ts': False}}, {'b': {'message': [], 'ts': 1}},
                        {'c': {'message': 'hello', 'ts': 2, 'likes': -1}}):
            with self.subTest(records=records), self.assertRaises(ValueError):
                clean_guestbook(records)


if __name__ == '__main__':
    unittest.main()
