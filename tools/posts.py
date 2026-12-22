"""Publish catalogued HTML articles and web editor Markdown without mutating their sources."""
from __future__ import annotations

from datetime import date
from html import escape
import json
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree as ET


SITE = 'https://yokiyuzi.github.io'
CLOCK = '/column/posts/exam-clock/'
RENDERER = Path(__file__).resolve().parents[1] / 'scripts' / 'render.mjs'
SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9'


def read(path: Path) -> str:
    return path.read_text(encoding='utf-8')


def write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def load_catalogs(root: Path) -> dict[str, list[dict]]:
    """Derive IDs from fixed URLs. Never accept paths or IDs supplied in Markdown metadata."""
    catalogs = {}
    for section in ('blog', 'column'):
        catalog = root / section / 'posts.json'
        if not catalog.exists():
            continue
        entries = json.loads(read(catalog))
        legacy = {post['path'] for post in entries if post['path'] != '#'}
        # Preserve the original subject order and stable ordering of same-day notes.
        for directory in sorted((root / 'content' / section).glob('*/')):
            if not directory.is_dir() or directory.name.startswith('.'):
                continue
            path = f'/{section}/posts/{directory.name}/'
            if path in legacy or (root / path.strip('/') / 'index.html').exists():
                raise ValueError(f'Cannot overwrite a legacy article: {path}')
            metadata = json.loads(read(directory / 'metadata.json'))
            fields = ('title', 'date', 'summary', 'category', 'lang', 'commentsEnabled', 'updatedAt', 'hidden')
            entries.append({key: metadata[key] for key in fields if key in metadata} | {'path': path})

        seen = set()
        for post in entries:
            path = post['path']
            if path == '#':
                continue
            match = re.fullmatch(rf'/{section}/posts/([a-z0-9]+(?:-[a-z0-9]+)*)/', path)
            if not match or path in seen:
                raise ValueError(f'Invalid or duplicate post path: {path}')
            seen.add(path)
            post['id'] = f'{section}-{match[1]}'
            post['format'] = 'html' if path in legacy else 'markdown'
            if not isinstance(post.get('title'), str) or not post['title'].strip():
                raise ValueError(f'Missing title for {path}')
            for key in ('summary', 'category', 'lang', 'updatedAt'):
                if not isinstance(post.get(key, ''), str):
                    raise ValueError(f'Invalid {key} for {path}')
            for key in ('commentsEnabled', 'hidden'):
                if not isinstance(post.get(key, True), bool):
                    raise ValueError(f'Invalid {key} for {path}')
            post['commentsEnabled'] = path != CLOCK and post.get('commentsEnabled', True)
            date.fromisoformat(post['date'])
            if post.get('updatedAt'):
                date.fromisoformat(post['updatedAt'][:10])
        catalogs[section] = entries
    return catalogs


def replace_once(pattern: str, source: str, replacement) -> str:
    """Treat a missing or duplicated insertion point as a build error."""
    text, count = re.subn(pattern, replacement, source, flags=re.S)
    if count != 1:
        raise ValueError(f'Expected exactly one match for {pattern}, found {count}')
    return text


def render_markdown(path: Path) -> str:
    # The same renderer as the editor preview disables raw HTML and renders math at build time.
    result = subprocess.run(['node', str(RENDERER)], input=read(path), capture_output=True,
                            encoding='utf-8', timeout=60)
    if result.returncode or not result.stdout.strip():
        raise ValueError(f'Cannot render {path}: {result.stderr[-1500:]}')
    return result.stdout


def article_html(root: Path, section: str, post: dict) -> str:
    """Reuse each section's navigation, theme initialization and footer as the page shell."""
    slug = post['path'].strip('/').split('/')[-1]
    body = render_markdown(root / 'content' / section / slug / 'index.md')
    title = escape(post['title'])
    summary = escape(post.get('summary') or post['title'])
    lang = post.setdefault('lang', 'zh-CN' if section == 'column' else 'en')
    category = escape(post.get('category') or ('Notes' if section == 'blog' else 'Column'))
    label = '返回博客' if section == 'blog' else '返回专栏'
    if not lang.startswith('zh'):
        label = 'Back to Blog' if section == 'blog' else 'Back to Column'
    content = f'''<main id="main-content" class="page-main" tabindex="-1">
    <div class="post-tools"><a class="back-link" href="/{section}/">{label}</a></div>
    <article class="post-body">
      <header class="post-header">
        <h1>{title}</h1>
        <p class="meta"><time datetime="{post['date']}">{post['date']}</time> · {category}</p>
      </header>
      {body}
    </article>
  </main>'''
    shell = read(root / section / 'index.html')
    shell = shell.replace('<html lang="en">', f'<html lang="{escape(lang)}">')
    shell = shell.replace(f'page page--{section}"', f'page page--{section} blog-post"')
    shell = shell.replace('aria-current="page"', 'aria-current="location"')
    shell = replace_once(r'<title>.*?</title>', shell, lambda _: f'<title>{title} | Chang Wang</title>')
    shell = replace_once(r'<meta name="description"[^>]*>', shell,
                         lambda _: f'<meta name="description" content="{summary}">')
    shell = replace_once(r'<link rel="canonical"[^>]*>', shell,
                         lambda _: f'<link rel="canonical" href="{SITE}{post["path"]}">')
    shell = shell.replace('</head>', '  <link rel="stylesheet" href="/vendor/katex/katex.min.css">\n</head>')
    shell = re.sub(r'  <script src="/js/(?:blog|column|livephotos)\.js"></script>\n', '', shell)
    scripts = '  <script src="/js/post.js"></script>\n'
    if lang.startswith('en'):
        scripts += '  <script src="/js/translator.js"></script>\n'
    shell = shell.replace('</body>', scripts + '</body>')
    return replace_once(r'<main\b[^>]*>.*?</main>', shell, lambda _: content)


def with_comments(source: str, post: dict) -> str:
    # Legacy KaTeX auto-render must never consume comment or account text.
    head, sep, body = source.partition('</head>')
    head = head.replace('renderMathInElement(document.body,',
                        "renderMathInElement(document.querySelector('main > article'),")
    # The editor verifies this timestamp against both the commit receipt and the public catalog.
    if post.get('updatedAt'):
        head += f'  <meta property="article:modified_time" content="{escape(post["updatedAt"])}">\n'
    if not post['commentsEnabled']:
        return head + sep + body
    mount = f'<section id="comments" data-article-id="{post["id"]}"></section>'
    head += '  <link rel="stylesheet" href="/css/comments.css">\n'
    body = replace_once(r'</article>', body, lambda _: '</article>\n    ' + mount)
    body = body.replace('</body>', '  <script type="module" src="/js/comments.js"></script>\n</body>')
    return head + sep + body


def prune_navigation(source: str, published: set[str]) -> str:
    """Only prune curated series navigation, leaving authored text and source HTML intact."""
    def prune(nav):
        links = re.sub(r'<a\b[^>]*href="(/blog/posts/[^"]+)"[^>]*>.*?</a>',
                       lambda m: m[0] if m[1] in published else '', nav[0], flags=re.S)
        return links if '<a ' in links else ''
    return re.sub(r'<nav class="(?:post-pager|homework-nav)"[^>]*>.*?</nav>', prune, source, flags=re.S)


def row(post: dict, *, archive: bool = False) -> str:
    title, path, day = escape(post['title']), post['path'], post['date']
    if archive:
        return f'<li><a href="{path}">{title}</a></li>'
    lang = escape(post.get('lang', 'en'))
    return (f'<li lang="{lang}"><a class="row row--dated" href="{path}">'
            f'<time datetime="{day}">{day.replace("-", ".")}</time><span class="row-title">{title}</span>'
            '<svg class="icon" aria-hidden="true"><use href="#i-chevron-right"/></svg></a></li>')


def update_list(page: Path, selector: str, posts: list[dict], *, archive: bool = False) -> None:
    rows = '\n'.join('          ' + row(post, archive=archive) for post in posts)
    source = replace_once(rf'(<ul\b[^>]*{selector}[^>]*>).*?</ul>', read(page),
                          lambda match: match[1] + '\n' + rows + '\n        </ul>')
    if archive:
        source = source.replace('<span class="num"></span>', f'<span class="num">{len(posts)}</span>')
    elif selector == 'id="column-list"':
        count = '1 entry' if len(posts) == 1 else f'{len(posts)} entries'
        source = replace_once(r'(id="column-count">).*?</p>', source, lambda m: m[1] + count + '</p>')
    page.write_text(source, encoding='utf-8')


def update_sitemap(path: Path, catalogs: dict[str, list[dict]]) -> None:
    ET.register_namespace('', SITEMAP_NS)
    ns = '{' + SITEMAP_NS + '}'
    tree = ET.parse(path)
    urls = tree.getroot()
    by_path = {url.findtext(ns + 'loc').removeprefix(SITE): url for url in urls}
    for section, entries in catalogs.items():
        active = {p['path']: p for p in entries if p['path'] != '#' and not p.get('hidden')}
        for route, url in by_path.items():
            if route.startswith(f'/{section}/posts/') and route not in active:
                urls.remove(url)
        for route, post in active.items():
            url = by_path.get(route)
            if url is None:
                url = ET.SubElement(urls, ns + 'url')
                ET.SubElement(url, ns + 'loc').text = SITE + route
            lastmod = url.find(ns + 'lastmod')
            if lastmod is None:
                lastmod = ET.SubElement(url, ns + 'lastmod')
            lastmod.text = post.get('updatedAt', '')[:10] or lastmod.text or post['date']
        # A withdrawal or edit also changes the list pages.
        latest = max((p.get('updatedAt', '')[:10] or p['date'] for p in entries if p['path'] != '#'),
                     default='')
        for route in ['/', f'/{section}/'] + (['/archives/'] if section == 'blog' else []):
            if route in by_path:
                lastmod = by_path[route].find(ns + 'lastmod')
                if lastmod is not None:
                    lastmod.text = max(lastmod.text or '', latest)
    ET.indent(tree)
    tree.write(path, encoding='utf-8', xml_declaration=True)


def publish_posts(root: Path, output: Path, catalogs: dict[str, list[dict]]) -> None:
    comments = {}
    for section, entries in catalogs.items():
        visible = [post for post in entries if not post.get('hidden')]
        published = sorted((post for post in visible if post['path'] != '#'),
                           key=lambda post: post['date'], reverse=True)
        routes = {post['path'] for post in published}
        for post in published:
            if post['path'] == CLOCK:
                continue
            article = output / post['path'].strip('/') / 'index.html'
            if post['format'] == 'markdown':
                source = article_html(root, section, post)
                article.parent.mkdir(parents=True, exist_ok=True)
            else:
                source = read(article)
                if section == 'blog':
                    source = prune_navigation(source, routes)
                match = re.search(r'<html lang="([^"]+)"', source)
                lang = post.setdefault('lang', match[1] if match else 'en')
                if match and match[1] != lang:
                    source = source.replace(match[0], f'<html lang="{escape(lang)}"', 1)
            article.write_text(with_comments(source, post), encoding='utf-8')
            comments[post['id']] = post['commentsEnabled']
        write_json(output / section / 'posts.json', visible)
        recent = [post for post in published if post['path'] != CLOCK][:3]
        update_list(output / 'index.html', f'id="home-{section}-list"', recent)
        page = output / section / 'index.html'
        if section == 'blog':
            count = f'<span class="num">{len(published)}</span>'
            page.write_text(read(page).replace('<span class="num"></span>', count), encoding='utf-8')
            update_list(output / 'archives' / 'index.html', 'class="archive-fallback"', published, archive=True)
        else:
            update_list(page, 'id="column-list"', published)
    write_json(output / 'articles.json', comments)
    if catalogs:
        update_sitemap(output / 'sitemap.xml', catalogs)
