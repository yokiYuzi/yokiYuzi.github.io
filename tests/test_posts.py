"""Integration tests for the Pages artifact. No network or live backend is required."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from build_site import build
from posts import CLOCK, SITE, load_catalogs, read, write_json


class PublicationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='article-tests-')
        self.addCleanup(temp.cleanup)
        self.source = Path(temp.name) / 'source'
        self.output = Path(temp.name) / 'site'
        # Real page shells and historical article layouts without copying any photo albums.
        for pattern in ('index.html', 'archives/index.html', 'sitemap.xml', '*/posts.json',
                        'blog/index.html', 'column/index.html', '*/posts/*/index.html'):
            for path in ROOT.glob(pattern):
                target = self.source / path.relative_to(ROOT)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, target)

    def markdown(self, section='blog', slug='new-article', **extra):
        folder = self.source / 'content' / section / slug
        folder.mkdir(parents=True)
        write_json(folder / 'metadata.json', {
            'title': 'A & B <sample>', 'summary': 'A "quote" & a link',
            'lang': 'zh-CN', 'date': '2030-04-03', 'updatedAt': '2030-04-10T00:30:12.000Z',
            'category': 'Notes', 'id': 'ignored', 'path': '/must-not-be-used/', **extra
        })
        (folder / 'index.md').write_text(
            '## 测试\n\n$x^2$\n\n|A|B|\n|-|-|\n|1|2|\n\n<script>alert(1)</script>\n', encoding='utf-8')

    def test_legacy_markup_and_article_index(self):
        def body(text):
            article = text.split('<article', 1)[1].split('</article>')[0]
            # A previous withdrawal may prune the series links, but never the report.
            return re.sub(r'<nav class="(?:post-pager|homework-nav)"[^>]*>.*?</nav>', '', article, flags=re.S)

        with patch.dict(os.environ, {'GITHUB_SHA': 'test-sha'}):
            build(self.source, self.output, skip_livephotos=True)
        self.assertEqual(read(self.output / 'revision.txt').strip(), 'test-sha')
        expected = {}
        for section in ('blog', 'column'):
            catalog = json.loads(read(self.output / section / 'posts.json'))
            for post in catalog:
                if post['path'] == '#':
                    continue
                slug = post['path'].strip('/').split('/')[-1]
                article = Path(section) / 'posts' / slug / 'index.html'
                source = read(self.source / article)
                page = read(self.output / article)
                if post['path'] == CLOCK:
                    self.assertEqual(source, page)
                    continue
                self.assertEqual(post['format'], 'html')
                expected[f'{section}-{slug}'] = post['commentsEnabled']
                self.assertNotIn('renderMathInElement(document.body', page)
                self.assertEqual(body(source), body(page))
                if post['commentsEnabled']:
                    marker = f'<section id="comments" data-article-id="{section}-{slug}"></section>'
                    self.assertEqual(page.count(marker), 1)
                    self.assertLess(page.index('</article>'), page.index(marker))
                    self.assertLess(page.index(marker), page.index('</main>'))
                    self.assertEqual(page.count('/css/comments.css'), 1)
                    self.assertEqual(page.count('/js/comments.js'), 1)
        self.assertEqual(json.loads(read(self.output / 'articles.json')), expected)
        home = read(self.output / 'index.html')
        self.assertNotIn(CLOCK, home.split('id="home-column-list">')[1].split('</ul>')[0])

    def test_markdown_publication_and_escaping(self):
        self.markdown()
        self.markdown('column', commentsEnabled=False)
        build(self.source, self.output, skip_livephotos=True)
        self.assertFalse((self.output / 'content').exists())
        allowed = json.loads(read(self.output / 'articles.json'))
        self.assertIs(allowed['blog-new-article'], True)
        self.assertIs(allowed['column-new-article'], False)
        sitemap = ET.parse(self.output / 'sitemap.xml')
        home = read(self.output / 'index.html')

        def research(page):
            return page.split('id="home-research-list">')[1].split('</ul>')[0]

        self.assertEqual(research(home), research(read(self.source / 'index.html')))
        for section, listing in [('blog', 'archives'), ('column', 'column')]:
            route = f'/{section}/posts/new-article/'
            page = read(self.output / route.strip('/') / 'index.html')
            self.assertIn(f'<link rel="canonical" href="{SITE}{route}">', page)
            self.assertIn('<meta property="article:modified_time" content="2030-04-10T00:30:12.000Z">', page)
            self.assertIn('<html lang="zh-CN">', page)
            self.assertIn('<h1>A &amp; B &lt;sample&gt;</h1>', page)
            self.assertIn('A &quot;quote&quot; &amp; a link', page)
            self.assertIn('<h2>测试</h2>', page)
            self.assertIn('class="katex"', page)
            self.assertIn('/vendor/katex/katex.min.css', page)
            self.assertIn('<div class="table-scroll"><table>', page)
            self.assertNotIn('<script>alert(1)</script>', page)
            self.assertIn('/js/post.js', page)
            self.assertNotIn('/js/livephotos.js', page)
            self.assertEqual('id="comments"' in page, section == 'blog')
            index = json.loads(read(self.output / section / 'posts.json'))
            entry, = [item for item in index if item['path'] == route]
            self.assertEqual(entry['format'], 'markdown')
            self.assertEqual(entry['id'], section + '-new-article')
            self.assertIn(f'href="{route}"', read(self.output / listing / 'index.html'))
            self.assertEqual(f'href="{route}"' in home, section == 'column')
            self.assertEqual([node.findtext('{*}lastmod') for node in sitemap.getroot()
                              if node.findtext('{*}loc') == SITE + route], ['2030-04-10'])

    def test_withdrawal_and_closed_comments(self):
        self.markdown(hidden=True)
        path = self.source / 'blog' / 'posts.json'
        posts = json.loads(read(path))
        for post in posts:
            if post['path'] == '/blog/posts/ecg762-hw12/':
                post['hidden'] = True
            if post['path'] == '/blog/posts/ecg762-hw11/':
                post['hidden'] = False
                post['commentsEnabled'] = False
        write_json(path, posts)
        build(self.source, self.output, skip_livephotos=True)
        for slug in ('ecg762-hw12', 'new-article'):
            self.assertFalse((self.output / 'blog' / 'posts' / slug).exists())
            for name in ('articles.json', 'index.html', 'blog/posts.json', 'archives/index.html', 'sitemap.xml'):
                self.assertNotIn(slug, read(self.output / name))
        self.assertTrue((self.source / 'blog/posts/ecg762-hw12/index.html').exists())
        page = read(self.output / 'blog/posts/ecg762-hw11/index.html')
        self.assertNotIn('href="/blog/posts/ecg762-hw12/"', page)
        self.assertNotIn('id="comments"', page)
        self.assertNotIn('/js/comments.js', page)
        self.assertIs(json.loads(read(self.output / 'articles.json'))['blog-ecg762-hw11'], False)

    def test_orphaned_live_photos_after_essay_deletion(self):
        path = self.source / 'column' / 'posts.json'
        route = '/column/posts/lake-mead-autumn/'
        write_json(path, [post for post in json.loads(read(path)) if post['path'] != route])
        essay = self.source / route.strip('/') / 'index.html'
        essay.unlink(missing_ok=True)
        media = self.source / 'column/media'
        media.mkdir()
        (media / 'orphan.livp').touch()
        converter = Mock()
        converter.convert.return_value = {'article': route}
        with patch.dict(sys.modules, {'livephotos': converter}):
            self.assertEqual(build(self.source, self.output), [])
        self.assertNotIn(route, read(self.output / 'column/index.html'))
        self.assertNotIn(route, read(self.output / 'sitemap.xml'))

    def test_reject_unsafe_metadata_and_path_collisions(self):
        self.markdown(slug='ecg762-hw11')
        with self.assertRaisesRegex(ValueError, 'Cannot overwrite'):
            load_catalogs(self.source)
        folder = self.source / 'content/blog/ecg762-hw11'
        folder.rename(folder.with_name('new-slug'))
        path = self.source / 'blog/posts.json'
        posts = json.loads(read(path))
        for override in ({'path': '/blog/posts/../'}, {'path': posts[1]['path']},
                         {'hidden': 'false'}, {'commentsEnabled': 'yes'}, {'date': '2026-02-31'}):
            with self.subTest(override=override), self.assertRaises(ValueError):
                write_json(path, [posts[0] | override, *posts[1:]])
                load_catalogs(self.source)


if __name__ == '__main__':
    unittest.main()
