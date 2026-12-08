"""Keep the published ECG 762 transcriptions aligned with the downloadable reports."""
from html.parser import HTMLParser
from pathlib import Path
import re
import unittest
from xml.etree import ElementTree
from zipfile import ZipFile


BLOG = Path(__file__).resolve().parents[1] / 'blog'
WORD = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
MATH = '{http://schemas.openxmlformats.org/officeDocument/2006/math}'
EQUATION = '\N{OBJECT REPLACEMENT CHARACTER}'


def word_text(node):
    if node.tag == MATH + 'oMath':
        return EQUATION
    if node.tag == WORD + 't':
        return node.text or ''
    if node.tag in (WORD + 'br', WORD + 'tab'):
        return ' '
    text = ''.join(word_text(child) for child in node)
    return text + ' ' if node.tag == WORD + 'p' else text


class ReportText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == 'div':
            classes = dict(attrs).get('class', '').split()
            if self.depth or 'report-cover-content' in classes or 'homework-report' in classes:
                self.depth += 1
        if self.depth and tag == 'br':
            self.parts.append(' ')

    def handle_endtag(self, tag):
        if self.depth and tag in ('p', 'h2', 'h3', 'h4', 'th', 'td', 'div'):
            self.parts.append(' ')
        if self.depth and tag == 'div':
            self.depth -= 1

    def handle_data(self, data):
        if self.depth:
            self.parts.append(data)

    def text(self):
        return re.sub(r'\\\(.*?\\\)|\\\[.*?\\\]', EQUATION, ''.join(self.parts), flags=re.S)


class HomeworkReportsTests(unittest.TestCase):
    def test_prose_punctuation_and_equation_positions_match_word(self):
        for number in (10, 11, 12):
            with self.subTest(homework=number):
                slug = f'ecg762-hw{number}'
                with ZipFile(BLOG / 'files' / f'{slug}.docx') as document:
                    body = ElementTree.fromstring(document.read('word/document.xml')).find(WORD + 'body')
                page = ReportText()
                page.feed((BLOG / 'posts' / slug / 'index.html').read_text(encoding='utf-8'))
                page.close()
                # Web line breaks may differ. Every word, punctuation mark and equation slot must agree.
                tokens = r'\w+|[^\w\s]'
                self.assertEqual(re.findall(tokens, page.text()), re.findall(tokens, word_text(body)))
