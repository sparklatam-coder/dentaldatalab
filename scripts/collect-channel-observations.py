#!/usr/bin/env python3
"""Read the public page of each confirmed clinic channel once and keep a few public counts.

Seeds come from scripts/prepare-channel-seeds.mjs: Naver blog, YouTube and Kakao channel
roots that a clinic's verified homepage links to (or the public record registers). Only
pages robots.txt allows are read, without login, cookies or JS: the Naver mobile blog root
(not its /api/ post list), a YouTube channel's /videos tab (not /feeds/ or /youtubei/), and
a Kakao channel root. Instagram is never requested (its robots.txt disallows all crawlers).

One sequential worker per host with a fixed delay. A 401/403/429 or challenge page stops
that host for the rest of the run; the others continue. Existing results are checkpoints:
a rerun skips every channel already attempted unless --retry-errors is given.
Channel names are stored for identity review only and are not published by the site.
"""
import argparse
import json
import re
import signal
import sys
import threading
import time
import urllib.error
import urllib.parse
from collections import defaultdict
from html import unescape
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ddl import store, web  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SEEDS = ROOT / 'data/research/channel-seeds.json'
OUT = ROOT / 'data/assets/channel-observations.json'
AGENT = web.user_agent('public channel page counts')
LIMIT = 4 * 1024 * 1024
BLOCK_CODES = (401, 403, 429)
RETRYABLE = ('error', 'http_error', 'blocked', 'interrupted')

NUMBER = r'([\d.,]+)\s*(천|만)?'


def korean_count(number, unit):
    """'1.46', '만' -> 14600; '2,988', None -> 2988 (YouTube rounds, so this is approximate)."""
    value = float(number.replace(',', ''))
    return int(round(value * {'천': 1000, '만': 10000}.get(unit or '', 1)))


def first(pattern, body, cast=None):
    match = re.search(pattern, body)
    if not match:
        return None
    value = match.group(1)
    return cast(value) if cast else unescape(value)


def parse_naver(body, final_url):
    if 'MobileExceptionView' in final_url:
        return 'not_found', {}
    if 'MobileErrorView' in final_url:
        # errorType=noPost: the blog exists but shows no public post. Other error views are not interpreted.
        return ('no_posts', {'postCount': 0}) if 'errorType=noPost' in final_url else ('unparsed', {})
    fields = {
        'name': first(r'"blogName":"((?:[^"\\]|\\.)*)"', body),
        'postCount': first(r'"postCount":(\d+)', body, int),
        'neighborCount': first(r'"subscriberCount":(\d+)', body, int),
        'totalVisitorCount': first(r'"totalVisitorCount":(\d+)', body, int),
        'dayVisitorCount': first(r'"dayVisitorCount":(\d+)', body, int),
    }
    if fields['postCount'] is None and fields['name'] is None:
        return 'unparsed', {}
    return 'read', {k: v for k, v in fields.items() if v is not None}


def parse_youtube(body, final_url):
    name = first(r'"channelMetadataRenderer":\{"title":"((?:[^"\\]|\\.)*)"', body)
    if name is None:
        return 'unparsed', {}
    fields = {'name': name, 'channelId': first(r'"externalId":"(UC[\w-]{20,})"', body)}
    # The page header's label reads '구독자 747명 및 동영상 81개' (the subscriber part is absent when hidden).
    # Bare '동영상 N개' also occurs in UI strings, so only the header label is trusted for the video count.
    label = first(r'"accessibilityLabel":"((?:구독자\s*[\d.,]+\s*(?:천|만)?명\s*및\s*)?동영상\s*[\d.,]+\s*(?:천|만)?개)"', body)
    subscribers = re.search(r'구독자\s*' + NUMBER + r'명', label or body)
    videos = re.search(r'동영상\s*' + NUMBER + r'개', label) if label else None
    if subscribers:
        fields['subscriberCount'] = korean_count(*subscribers.groups())
        fields['subscriberText'] = subscribers.group(0)
    if videos:
        fields['videoCount'] = korean_count(*videos.groups())
        fields['videoText'] = videos.group(0)
    # The /videos tab lists uploads newest first; the first video's age sits in its metadata parts.
    latest = re.search(r'"content":"(\d+\s*(?:초|분|시간|일|주|개월|년)\s*전)"', body)
    if latest:
        fields['latestUploadAge'] = latest.group(1)
    return 'read', {k: v for k, v in fields.items() if v is not None}


def parse_kakao(body, final_url):
    # A blank og:title is recorded as 'empty': the channel may be closed or merely unnamed, so the site shows nothing.
    title = first(r'<meta property="og:title" content="([^"]*)"', body)
    if title is None:
        return 'unparsed', {}
    if not title.strip():
        return 'empty', {}
    return 'read', {'name': title.strip()}


PARSERS = {'naverBlog': parse_naver, 'youtube': parse_youtube, 'kakaoChannel': parse_kakao}


def observe(seed, robots):
    url = seed['fetchUrl']
    result = {'key': seed['key'], 'kind': seed['kind'], 'fetchUrl': url, 'assetUrls': seed['assetUrls'],
              'clinicIds': seed['clinicIds'], 'checkedAt': store.now(), 'status': 'error', 'fields': {}}
    if not web.safe_url(url):
        result['status'] = 'unsafe_url'
        return result
    if not robots.allowed(url):
        result['status'] = 'robots_disallowed'
        return result
    try:
        # No Accept header: Kakao serves its og: tags only when the request does not ask for text/html.
        with web.open_url(url, headers={'Accept-Language': 'ko-KR,ko;q=0.9'},
                          timeout=15, agent=AGENT) as response:
            raw, truncated = web.read_limited(response, LIMIT)
            result['httpStatus'], result['finalUrl'] = response.status, response.geturl()
            body = web.decode_html(raw, response.headers.get_content_charset())
    except urllib.error.HTTPError as error:
        result['httpStatus'] = error.code
        result['status'] = 'blocked' if error.code in BLOCK_CODES else ('not_found' if error.code in (404, 410) else 'http_error')
        return result
    except Exception as error:  # transport errors are recorded, not fatal
        result['error'] = type(error).__name__
        return result
    if web.is_challenge(body):
        result['status'] = 'blocked'
        return result
    result['truncated'] = truncated
    result['status'], result['fields'] = PARSERS[seed['kind']](body, result['finalUrl'])
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--delay', type=float, default=3.0, help='seconds each worker waits between its requests')
    parser.add_argument('--per-host', type=int, default=1, help='sequential workers per host (each keeps --delay)')
    parser.add_argument('--limit', type=int, default=0, help='stop after this many new channels (0 = all)')
    parser.add_argument('--kinds', default='naverBlog,youtube,kakaoChannel')
    parser.add_argument('--retry-errors', action='store_true', help='retry ' + ', '.join(RETRYABLE) + ' results')
    parser.add_argument('--retry', default='', help='also retry results with these comma-separated statuses (e.g. unparsed)')
    args = parser.parse_args()

    seeds = json.loads(SEEDS.read_text(encoding='utf-8'))['seeds']
    kinds = set(args.kinds.split(','))
    previous = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {}
    results = {r['key']: r for r in previous.get('results', [])}
    retry = (set(RETRYABLE) if args.retry_errors else set()) | {x for x in args.retry.split(',') if x}
    todo = [s for s in seeds if s['kind'] in kinds and (s['key'] not in results or results[s['key']]['status'] in retry)]
    if args.limit:
        todo = todo[:args.limit]
    queues = defaultdict(list)
    for seed in todo:
        queues[urllib.parse.urlsplit(seed['fetchUrl']).hostname].append(seed)

    state = {'schemaVersion': 1, 'startedAt': previous.get('startedAt') or store.now(),
             'scope': 'Naver blog, YouTube and Kakao channel roots linked from verified clinic homepages or registered in the public record',
             'requestPolicy': {'userAgent': AGENT, 'delaySecondsPerWorker': args.delay, 'workersPerHost': args.per_host, 'robotsTxt': 'obeyed',
                               'login': False, 'javascript': False, 'instagram': 'not requested (robots.txt disallows all)',
                               'stopOnHostBlock': list(BLOCK_CODES) + ['challenge']},
             'blockedHosts': [] if args.retry_errors else list(previous.get('blockedHosts', []))}
    lock, robots = threading.Lock(), web.RobotsCache(agent=AGENT)
    done = {'count': 0}

    def save(final=False):
        state['checkedAt'] = store.now()
        state['state'] = 'complete' if final else 'running'
        ordered = sorted(results.values(), key=lambda r: r['key'])
        store.atomic_json(OUT, {**state, 'results': ordered}, indent=None, separators=(',', ':'))

    def worker(host, items):
        for seed in items:
            if host in state['blockedHosts']:
                break
            result = observe(seed, robots)
            with lock:
                results[seed['key']] = result
                done['count'] += 1
                if result['status'] == 'blocked' and host not in state['blockedHosts']:
                    state['blockedHosts'] = sorted(state['blockedHosts'] + [host])
                    print(f'[{store.now()}] {host} blocked (HTTP {result.get("httpStatus")}); stopping this host', flush=True)
                if done['count'] % 25 == 0:
                    save()
                    print(f'[{store.now()}] {done["count"]}/{len(todo)} · last {seed["key"]} {result["status"]}', flush=True)
            time.sleep(args.delay)

    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    print(f'[{store.now()}] {len(todo)} channels: ' + ', '.join(f'{h} {len(q)}' for h, q in queues.items()), flush=True)
    workers = max(1, args.per_host)
    threads = [threading.Thread(target=worker, args=(host, items[i::workers]), daemon=True)
               for host, items in queues.items() for i in range(workers)]
    try:
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
    except KeyboardInterrupt:
        with lock:
            save()
        raise
    with lock:
        save(final=True)
    counts = defaultdict(int)
    for r in results.values():
        counts[(r['kind'], r['status'])] += 1
    print(f'[{store.now()}] done · ' + ' · '.join(f'{k} {s} {n}' for (k, s), n in sorted(counts.items())), flush=True)


if __name__ == '__main__':
    main()
