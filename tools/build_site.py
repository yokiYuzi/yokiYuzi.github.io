"""Build the public site, including articles and column/media/**/*.livp."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from posts import load_catalogs, publish_posts

PUBLIC_DIRS = ['admin', 'archives', 'assets', 'blog', 'column', 'css', 'display', 'guestbook',
               'js', 'resume', 'vendor', 'visitors', 'write']
PUBLIC_FILES = ['index.html', 'robots.txt', 'sitemap.xml', 'CNAME', '404.html']
IGNORE = shutil.ignore_patterns('README.md', '.DS_Store', 'phoenix Photos', 'node_modules', '.env*')


def build(root: Path, output: Path, *, skip_livephotos: bool = False) -> list[dict]:
    root, output = root.resolve(), output.resolve()
    if output == root or root.is_relative_to(output):
        raise ValueError('Build output must not be the source directory or its parent.')
    if output.exists() and any(output.iterdir()):
        raise ValueError('Use a new or empty output directory to avoid stale published media.')
    catalogs = load_catalogs(root)
    hidden = {post['path'] for posts in catalogs.values() for post in posts if post.get('hidden')}
    hidden_dirs = {root / path.strip('/') for path in hidden}

    def omit(directory, names):
        return IGNORE(directory, names) | {name for name in names if Path(directory) / name in hidden_dirs}

    output.mkdir(parents=True, exist_ok=True)
    for name in PUBLIC_DIRS:
        if (root / name).exists():
            shutil.copytree(root / name, output / name, ignore=omit)
    for name in PUBLIC_FILES:
        if (root / name).exists():
            shutil.copy2(root / name, output / name)
    (output / '.nojekyll').touch()
    (output / 'revision.txt').write_text((os.environ.get('GITHUB_SHA') or 'local') + '\n', encoding='utf-8')
    publish_posts(root, output, catalogs)
    if (root / 'resume/index.html').exists():
        renderer = Path(__file__).resolve().parents[1] / 'scripts/papers.mjs'
        subprocess.run(['node', str(renderer), str(root), str(output)], check=True, timeout=30)
    if skip_livephotos:
        print(f'Built {output} for preview without Live Photos.', flush=True)
        return []

    # Article previews and their tests need neither HEIF support nor ffmpeg.
    from livephotos import convert, render_gallery

    media = root / 'column' / 'media'
    sources = sorted(p for p in media.rglob('*') if p.is_file() and p.suffix.lower() == '.livp')
    # Photo sidecars can outlive a withdrawn/deleted essay. Never attach them to a reused URL.
    essays = {p['path'] for p in catalogs.get('column', [])
              if p.get('format') == 'html' and not p.get('hidden')}
    items = []
    for source in sources:
        print(f'Converting: {source.relative_to(root)}', flush=True)
        try:
            item = convert(source, root, output)
            if not item['article'] or 'column' not in catalogs or item['article'] in essays:
                items.append(item)
        except Exception as error:
            raise RuntimeError(f'Could not publish {source.relative_to(root)}: {error}') from error
    items.sort(key=lambda item: (item['date'], item['title']), reverse=True)
    catalog = output / 'column' / 'livephotos.json'
    catalog.write_text(json.dumps(items, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    page = output / 'column' / 'index.html'
    source_html = page.read_text(encoding='utf-8')
    if items:
        source_html, replaced = re.subn(r'<!-- LIVE_PHOTOS_START -->.*?<!-- LIVE_PHOTOS_END -->',
            lambda _: '<!-- LIVE_PHOTOS_START -->\n' + render_gallery(items) + '\n<!-- LIVE_PHOTOS_END -->',
            source_html, flags=re.S)
        if replaced != 1:
            raise ValueError('The column page must contain exactly one live photo gallery placeholder.')
    page.write_text(source_html, encoding='utf-8')
    for article in sorted({item['article'] for item in items if item['article']}):
        article_page = output / article.lstrip('/') / 'index.html'
        article_html = article_page.read_text(encoding='utf-8')
        gallery = render_gallery(sorted((item for item in items if item['article'] == article),
                                        key=lambda item: (item['date'], item['title'])))
        article_html, replaced = re.subn(r'<!-- LIVE_PHOTOS_START -->.*?<!-- LIVE_PHOTOS_END -->',
            lambda _: '<!-- LIVE_PHOTOS_START -->\n' + gallery + '\n<!-- LIVE_PHOTOS_END -->',
            article_html, flags=re.S)
        if replaced != 1:
            raise ValueError(f'{article} must contain exactly one live photo gallery placeholder.')
        article_page.write_text(article_html, encoding='utf-8')
    print(f'Built {output}; {len(items)} Live Photo(s).', flush=True)
    return items


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--output', type=Path, default=Path('_site'))
    parser.add_argument('--skip-livephotos', action='store_true',
                        help='Local previews only. Skip Live Photo conversion and gallery generation.')
    args = parser.parse_args()
    build(args.root, args.output, skip_livephotos=args.skip_livephotos)
