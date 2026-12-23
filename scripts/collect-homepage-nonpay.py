#!/usr/bin/env python3
"""Find each clinic's own 비급여 안내 page on its registered homepage; record the link, not the amounts.

The user asked on 2026-12-24 to do "what can be done through homepages": clinics must post their 비급여
진료비 (의료법 시행규칙 제42조의2), and those with a homepage usually post it there too. A 10-clinic pilot found
the page on 3 of 10 sites, as an HTML table on one and as images on another, so the site shows a link to the
clinic's page and the date it was read, never amounts read off it.

Per distinct homepage URL in data/clinics.json, one pass:
1. read the homepage (robots.txt honored, public IPs only, through scripts/ddl/web.py) and one level of
   same-host frames;
2. pick the best link whose text names 비급여 (else 진료비/비용 안내/수가/가격표), on the same site only;
3. read that page once and record its form: html_table, html_text, image, pdf or no_amounts.
At most one request at a time per host, a second apart. Not finding a page is never read as "the clinic
does not post prices"; the site says nothing then.

Progress: data/research/homepage-nonpay.partial.json (gitignored), resumable. `--publish` moves a pass in
which every URL has a result to data/assets/homepage-nonpay.json, the file the site reads.
"""
import argparse
import html
import json
import os
import re
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ddl import web  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CLINICS = [ROOT / 'data/clinics.json']
WORK = ROOT / 'data/research/homepage-nonpay.partial.json'
OUT = ROOT / 'data/assets/homepage-nonpay.json'
AGENT = web.user_agent('clinic homepage non-covered fee notice check')
STRONG = re.compile(r'비급여')
WEAK = re.compile(r'진료비|비용\s*안내|수가|가격\s*안내|가격표|진료\s*비용')
HREF_HINT = re.compile(r'non.?pay|npay|nonbenefit|non_?cover|bigeup|price|cost|fee', re.I)
AMOUNT = re.compile(r'(?<![\d,])(\d{1,3}(?:,\d{3})+|\d{4,8})\s*원')
# A link the site may show reads like a menu entry for the notice: it names 비급여 and what the page holds, carries no
# amount, no advertising word and is not a post slug (or it is just 「비급여」). A page read as text must also say 비급여;
# a page of images or a file need not.
LABEL = re.compile(r'비급여|비보험')
NOTICE_WORD = re.compile(r'수가|진료비|비용|항목|가격|안내|고지|공지')
NOT_NOTICE = re.compile(r'이벤트|할인|특가|무료|후기|가능|없이|[가-힣]+-[가-힣]+-[가-힣]+')
LISTED_FORMS = {'html_table', 'html_text', 'image', 'pdf'}
GAP = 1.0  # seconds between requests to one host


def now():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds')


class Page(HTMLParser):
    """Anchors with their text, frames, images (with alt), table cells and the title."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.anchors, self.frames, self.images, self.text, self.title = [], [], [], [], ''
        self.skip, self.cur, self.cells, self.in_title = 0, None, 0, False

    def handle_starttag(self, tag, attrs):
        a = {k: v or '' for k, v in attrs}
        if tag in ('script', 'style'):
            self.skip += 1
        elif tag == 'title':
            self.in_title = True
        elif tag == 'a':
            self.cur = {'href': a.get('href', ''), 'text': [a.get('title', '')], 'onclick': a.get('onclick', '')}
        elif tag in ('frame', 'iframe') and a.get('src'):
            self.frames.append(a['src'])
        elif tag == 'img':
            self.images.append({'src': a.get('src', ''), 'alt': a.get('alt', '')})
            if self.cur is not None:
                self.cur['text'].append(a.get('alt', ''))
        elif tag in ('td', 'th'):
            self.cells += 1

    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.skip = max(0, self.skip - 1)
        elif tag == 'title':
            self.in_title = False
        elif tag == 'a' and self.cur is not None:
            self.cur['text'] = ' '.join(t.strip() for t in self.cur['text'] if t.strip())
            self.anchors.append(self.cur)
            self.cur = None

    def handle_data(self, data):
        if self.skip:
            return
        if self.in_title:
            self.title += data
            return
        self.text.append(data)
        if self.cur is not None:
            self.cur['text'].append(data)


def parse(body):
    page = Page()
    page.feed(body)
    return page


def site_of(url):
    """The host without www., for the same-site test."""
    return (urllib.parse.urlsplit(url).hostname or '').lower().removeprefix('www.')


def same_site(a, b):
    x, y = site_of(a), site_of(b)
    return bool(x) and (x == y or x.endswith('.' + y) or y.endswith('.' + x))


def target(base, anchor):
    """Absolute, percent-encoded URL an anchor leads to ('' if none); javascript: links via location/open."""
    href = anchor['href'].strip()
    if not href or href == '#' or href.lower().startswith('javascript'):
        m = re.search(r"""(?:location(?:\.href)?\s*=|window\.open\()\s*['"]([^'"]+)""", anchor['onclick'] + ' ' + href)
        href = m.group(1) if m else ''
    if not href or href.lower().startswith(('mailto:', 'tel:')):
        return ''
    url = urllib.parse.urljoin(base, html.unescape(href))
    return urllib.parse.quote(url.split('#')[0], safe=":/?[]@!$&'()*+,;=%~")


def score(anchor, url):
    s = 10 if STRONG.search(anchor['text']) else 3 if WEAK.search(anchor['text']) else 0
    plain = urllib.parse.unquote(url)
    if HREF_HINT.search(plain) or STRONG.search(plain):
        s += 2
    return s


def listed(r):
    """Whether the site may show this result as the clinic's own 비급여 notice page."""
    via = r.get('via') or ''
    if r.get('status') != 'found' or r.get('format') not in LISTED_FORMS or len(via) > 40:
        return False
    bare = re.sub(r'[\s·■>›→()\[\]]+', '', via) in ('비급여', '비보험')
    if not (LABEL.search(via) and (NOTICE_WORD.search(via) or bare)) or NOT_NOTICE.search(via) or AMOUNT.search(via):
        return False
    return r.get('format') in ('pdf', 'image') or r.get('mentionsNonpay') is True


def ascii_url(url):
    """Korean host names to punycode and Korean paths percent-encoded; http.client sends only ASCII."""
    parts = urllib.parse.urlsplit(url)
    host = (parts.hostname or '').encode('idna').decode('ascii')
    netloc = host + (f':{parts.port}' if parts.port else '')
    quote = lambda v, safe: urllib.parse.quote(v, safe=safe)
    return urllib.parse.urlunsplit((parts.scheme, netloc, quote(parts.path, "/%:@!$&'()*+,;=~"), quote(parts.query, "=&%:@!$'()*+,;/?~"), ''))


def classify(body):
    """Form of a 비급여 page read as HTML."""
    p = parse(body)
    text = re.sub(r'\s+', ' ', ' '.join(p.text))
    amounts = len(AMOUNT.findall(text))
    nonpay_images = sum(1 for i in p.images if STRONG.search(i['alt'] + ' ' + urllib.parse.unquote(i['src'])))
    if amounts >= 5 and p.cells >= 10:
        form = 'html_table'
    elif amounts >= 3:
        form = 'html_text'
    elif nonpay_images or p.images:
        form = 'image'
    else:
        form = 'no_amounts'
    return {'format': form, 'amounts': amounts, 'images': len(p.images),
            'mentionsNonpay': bool(STRONG.search(text + ' ' + p.title)) or nonpay_images > 0}


class Hosts:
    """One request at a time per host, GAP seconds apart."""

    def __init__(self):
        self.locks, self.last, self.guard = {}, {}, threading.Lock()

    def lock(self, url):
        host = site_of(url)
        with self.guard:
            return host, self.locks.setdefault(host, threading.Lock())

    def wait(self, host):
        gap = self.last.get(host, 0) + GAP - time.monotonic()
        if gap > 0:
            time.sleep(gap)
        self.last[host] = time.monotonic()


HOSTS = Hosts()
ROBOTS = web.RobotsCache(agent=AGENT)


def fetch(url):
    """(final_url, html or None, note). One attempt, robots.txt first."""
    url = ascii_url(url)
    web.resolve_public(url)
    if not ROBOTS.allowed(url):
        return url, None, 'robots_disallowed'
    host, lock = HOSTS.lock(url)
    with lock:
        HOSTS.wait(host)
        with web.open_url(url, headers={'Accept': 'text/html,application/pdf,image/*'}, timeout=12, agent=AGENT) as r:
            kind = (r.headers.get('Content-Type') or '').lower()
            if 'pdf' in kind:
                return r.url, None, 'pdf'
            if kind.startswith('image/'):
                return r.url, None, 'image'
            if 'html' not in kind:
                return r.url, None, 'not_html'
            raw, _ = web.read_limited(r, 2_000_000)
            return r.url, web.decode_html(raw, r.headers.get_content_charset()), 'ok'


def inspect(url, clinic_ids):
    result = {'url': url, 'clinicIds': clinic_ids, 'checkedAt': now(), 'status': 'error'}
    try:
        if web.is_platform(url):
            return dict(result, status='platform')
        home, body, note = fetch(url)
        result['finalUrl'] = home
        if body is None:
            return dict(result, status=note)
        if web.is_challenge(body):
            return dict(result, status='challenge')
        pages = [(home, parse(body))]
        for src in pages[0][1].frames[:2]:  # many clinic sites wrap the real menu in a frame
            frame = target(home, {'href': src, 'onclick': ''})
            if frame and urllib.parse.urlsplit(frame).hostname == urllib.parse.urlsplit(home).hostname:
                try:
                    fu, fb, _ = fetch(frame)
                    if fb:
                        pages.append((fu, parse(fb)))
                except Exception:  # noqa: BLE001 - the homepage itself was read
                    pass
        found = []
        for base, page in pages:
            for a in page.anchors:
                link = target(base, a)
                if link.startswith(('http://', 'https://')) and same_site(link, home) and link.rstrip('/') != home.rstrip('/'):
                    s = score(a, link)
                    if s >= 3:
                        found.append((s, link, re.sub(r'\s+', ' ', a['text'])[:40]))
        if not found:
            return dict(result, status='no_link')
        s, link, via = max(found)
        result.update(page=link, via=via, strength='nonpay' if s >= 10 else 'fee')
        pu, pb, pn = fetch(link)
        result['pageFinalUrl'] = pu
        if not same_site(pu, home):
            return dict(result, status='left_site')
        if pb is None:
            return dict(result, status='found' if pn in ('pdf', 'image') else 'page_' + pn,
                        format=pn if pn in ('pdf', 'image') else None)
        result.update(classify(pb))
        result['status'] = 'found'
    except Exception as error:  # noqa: BLE001 - recorded per URL
        result['error'] = (type(error).__name__ + ': ' + str(error))[:160]
    return result


def homepages():
    """{url: [clinic ids]} from every clinics file."""
    by_url = {}
    for path in CLINICS:
        data = json.loads(path.read_text())
        rows = data['clinics'] if isinstance(data, dict) else data
        for c in rows:
            url = (c.get('website') or '').strip()
            if url.startswith(('http://', 'https://')):
                by_url.setdefault(url, set()).add(c['id'])
    return {u: sorted(ids) for u, ids in sorted(by_url.items())}


def write(doc, path=None):
    path = path or WORK
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    os.replace(tmp, path)


def publish(urls):
    if not WORK.exists():
        print(f'not published: {WORK.relative_to(ROOT)} does not exist', file=sys.stderr)
        return 1
    doc = json.loads(WORK.read_text())
    done = {r['url'] for r in doc.get('results', [])}
    missing = sum(u not in done for u in urls)
    if doc.get('state') != 'complete' or missing:
        print(f'not published: state {doc.get("state")}, {missing} of {len(urls)} homepages not read', file=sys.stderr)
        return 1
    doc['publishedAt'] = now()
    write(doc, OUT)
    WORK.unlink()
    found = sum(r['status'] == 'found' for r in doc['results'])
    print(f'[{now()}] published {OUT.relative_to(ROOT)}: {len(urls)} homepages, {found} with a 비급여 page', flush=True)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--workers', type=int, default=8)
    parser.add_argument('--limit', type=int, default=0)
    parser.add_argument('--retry-errors', action='store_true')
    parser.add_argument('--refresh', action='store_true')
    parser.add_argument('--publish', action='store_true')
    parser.add_argument('--relist', action='store_true', help='apply the current listing rule to the saved results; no network')
    args = parser.parse_args()

    urls = homepages()
    if args.publish:
        sys.exit(publish(urls))
    source = WORK if WORK.exists() else OUT
    doc = json.loads(source.read_text()) if source.exists() else {}
    doc.pop('publishedAt', None)
    done = {r['url']: r for r in doc.get('results', [])}
    doc.update(startedAt=doc.get('startedAt') or now(), state='running',
               policy='robots.txt honored; public IPs only; one request at a time per host, 1 s apart; one attempt per URL; '
                      'same-site pages only; link and form recorded, amounts never published')
    todo = [] if args.relist else [u for u in urls if args.refresh or u not in done or (args.retry_errors and done[u]['status'] == 'error')]
    if args.limit:
        todo = todo[:args.limit]
    print(f'[{now()}] {len(todo)} homepages to read ({len(urls)} in all)', flush=True)
    try:
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            futures = {pool.submit(inspect, u, urls[u]): u for u in todo}
            for count, future in enumerate(as_completed(futures), 1):
                result = future.result()
                done[result['url']] = result
                if count % 100 == 0 or count == len(todo):
                    doc['results'] = sorted(done.values(), key=lambda r: r['url'])
                    write(doc)
                    print(f'[{now()}] {count}/{len(todo)}', flush=True)
        doc['state'] = 'complete' if all(u in done for u in urls) else 'partial'
    except KeyboardInterrupt:
        doc['state'] = 'interrupted'
    for r in done.values():  # clinic ids and the listing rule follow the current code and data
        r['clinicIds'] = urls.get(r['url'], r['clinicIds'])
        r['listed'] = listed(r)
    doc['results'] = sorted(done.values(), key=lambda r: r['url'])
    doc['checkedAt'] = now()
    write(doc)
    tally = {}
    for r in doc['results']:
        tally[r['status']] = tally.get(r['status'], 0) + 1
    print(f'[{now()}] {doc["state"]} · {tally} · listed {sum(r["listed"] for r in doc["results"])}', flush=True)


if __name__ == '__main__':
    main()
