#!/usr/bin/env python3
"""Fetch the 비급여 진료비 HIRA discloses for each 치과병원 (종별코드 41).

Source: 공공데이터포털 15001700 「건강보험심사평가원_비급여진료비정보조회서비스」 (공공누리 제1유형), operation
getNonPaymentItemHospDtlList (one row per price line an institution reported: HIRA item code and name, the
institution's own label, current amount, period), queried by 암호화요양기호 (`ykiho`), plus
getNonPaymentItemCodeList2 once for the item code table (중분류, HIRA's note such as "양측기준"). The user asked
for 병원급 prices on 2026-12-24; the API serves 병원급 이상 only, so 치과의원 stay out.
Ported from specialty-datalab (scripts/collect/nonpay-prices.py); the site side is scripts/nonpay.mjs.

Seeds: scripts/prepare-nonpay-seeds.mjs. Progress: data/research/nonpay-prices.partial.json (gitignored), rewritten
whole (atomically) as results come in, so a build during a run never sees part of a collection; a rerun resumes
from it (or from the published file), skips institutions already read unless --refresh, and retries errors only
with --retry-errors. HIRA's server-side errors (99 and the like) are tried again with growing waits.
`--publish` (no network) then moves a collection in which every seed has a result to
data/assets/nonpay-prices.json, the file the site reads; it refuses while institutions are errors unless
--allow-errors. The data.go.kr service key is read from $DATA_GO_KR_KEY or
~/.config/datalab/data-go-kr-key and is never printed, logged or written to the output.
A key, quota or access error stops the run at once; the results so far are kept.
"""
import argparse
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ddl import web  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SEEDS = ROOT / 'data/research/nonpay-seeds.json'
OUT = ROOT / 'data/assets/nonpay-prices.json'  # what the site reads; written only by --publish
WORK = ROOT / 'data/research/nonpay-prices.partial.json'  # progress, never read by a build (gitignored)
KEY_FILE = Path.home() / '.config/datalab/data-go-kr-key'
BASE = 'https://apis.data.go.kr/B551182/nonPaymentDamtInfoService/'
AGENT = web.user_agent('HIRA non-covered fee disclosure')
SOURCE = {
    'name': '건강보험심사평가원_비급여진료비정보조회서비스',
    'dataset': 'https://www.data.go.kr/data/15001700/openapi.do',
    'license': '공공누리 제1유형(출처표시)',
    'operations': ['getNonPaymentItemHospDtlList', 'getNonPaymentItemCodeList2'],
}
PAGE = 1000
# data.go.kr gateway codes that end the run: no key, expired, access denied, quota.
FATAL = {'12', '20', '22', '30', '31', '32', '33'}
# Server-side errors another try may clear: application, DB, HTTP, timeout, unknown. On 2026-12-24 HIRA answered
# about half the calls with 99 ("No resources currently available in pool dsOpenapi").
TRANSIENT = {'01', '02', '04', '05', '99'}
NO_DATA = '03'  # HIRA's NODATA_ERROR: the institution reported nothing
ATTEMPTS = 5


class Fatal(Exception):
    """A key, quota or access error: no later request would succeed."""


class Transient(ValueError):
    """A server-side error that another try may clear."""


STOP = threading.Event()  # set on the first Fatal, so no worker spends quota after it


def now():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds')


def service_key():
    key = os.environ.get('DATA_GO_KR_KEY') or (KEY_FILE.read_text().strip() if KEY_FILE.exists() else '')
    key = key.strip()
    if not key:
        sys.exit(f'no data.go.kr service key: set DATA_GO_KR_KEY or write it to {KEY_FILE}')
    # A key copied as the "Encoding" variant is already percent-encoded.
    return key if '%' in key else urllib.parse.quote(key, safe='')


class Throttle:
    """At most `rate` requests per second across all workers (the API allows 30 tps)."""

    def __init__(self, rate):
        self.gap, self.next, self.lock = 1.0 / rate, 0.0, threading.Lock()

    def wait(self):
        with self.lock:
            t = time.monotonic()
            start = max(t, self.next)
            self.next = start + self.gap
        time.sleep(max(0.0, start - t))


def text(el, tag):
    found = el.find(tag)
    return (found.text or '').strip() if found is not None and found.text else ''


def parse(body):
    """(items, total) from an API body, or raise Fatal / ValueError with a short reason (never the URL)."""
    try:
        root = ET.fromstring(body)
    except ET.ParseError:
        snippet = body[:80].decode('utf-8', 'replace').replace('\n', ' ')
        raise ValueError(f'not XML: {snippet}')
    if root.tag == 'OpenAPI_ServiceResponse':  # gateway error envelope
        code = text(root, 'cmmMsgHeader/returnReasonCode')
        msg = text(root, 'cmmMsgHeader/returnAuthMsg') or text(root, 'cmmMsgHeader/errMsg')
        if code in FATAL:
            STOP.set()
            raise Fatal(f'gateway {code} {msg}')
        raise (Transient if code.zfill(2) in TRANSIENT else ValueError)(f'gateway {code} {msg[:80]}')
    code = text(root, 'header/resultCode')
    if code == NO_DATA:
        return [], 0
    if code not in ('00', '0', '0000'):
        msg = text(root, 'header/resultMsg')
        if code in FATAL:
            STOP.set()
            raise Fatal(f'result {code} {msg}')
        raise (Transient if code.zfill(2) in TRANSIENT else ValueError)(f'result {code} {msg[:80]}')
    total = int(text(root, 'body/totalCount') or 0)
    return root.findall('body/items/item'), total


def call(operation, params, key, throttle):
    query = '&'.join(f'{k}={urllib.parse.quote(str(v), safe="")}' for k, v in params.items())
    url = f'{BASE}{operation}?ServiceKey={key}&{query}'
    for attempt in range(ATTEMPTS):
        if STOP.is_set():
            raise Fatal('stopped by an earlier error')
        throttle.wait()
        try:
            # HIRA took 10-30 s per call on 2026-12-24, so a 30 s timeout threw away answers on their way.
            with web.open_url(url, headers={'Accept': 'application/xml'}, timeout=60, agent=AGENT) as response:
                body, truncated = web.read_limited(response, 16 * 1024 * 1024, deadline=120)
            if truncated:
                raise ValueError('response over 16 MiB')
            return parse(body)
        except urllib.error.HTTPError as error:
            if error.code in (401, 403):
                STOP.set()
                raise Fatal(f'http {error.code}: the key is not accepted for this API')
            if error.code == 429:
                STOP.set()
                raise Fatal('http 429: quota or rate limit')
            reason = f'http {error.code}'
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as error:
            reason = type(error).__name__
        except Transient as error:
            reason = str(error)
        if attempt < ATTEMPTS - 1:
            time.sleep(3 * 2 ** attempt)  # 3, 6, 12, 24 s
    raise ValueError(reason)


def fetch_codes(key, throttle):
    codes, page = {}, 1
    while True:
        items, total = call('getNonPaymentItemCodeList2', {'pageNo': page, 'numOfRows': PAGE}, key, throttle)
        for it in items:
            code = text(it, 'npayCd')
            if code:
                codes[code] = {'name': text(it, 'npayKorNm'), 'mdiv': text(it, 'npayMdivCdNm'), 'sdiv': text(it, 'npaySdivCdNm'),
                               'dtl': text(it, 'npayDtlDivCdNm'), 'note': text(it, 'cmmtTxt'),
                               'from': text(it, 'adtFrDd'), 'to': text(it, 'adtEndDd')}
        if not items or page * PAGE >= total:
            return codes
        page += 1


def fetch_institution(seed, key, throttle):
    result = {'id': seed['id'], 'status': 'error', 'checkedAt': now(), 'totalCount': None, 'rows': [], 'error': None}
    try:
        rows, page, total = [], 1, 0
        while True:
            items, total = call('getNonPaymentItemHospDtlList', {'pageNo': page, 'numOfRows': PAGE, 'ykiho': seed['ykiho']}, key, throttle)
            for it in items:
                if text(it, 'ykiho') and text(it, 'ykiho') != seed['ykiho']:
                    raise ValueError('a row of another institution')
                amount = text(it, 'curAmt')
                rows.append({'sno': text(it, 'sno'), 'code': text(it, 'npayCd'), 'name': text(it, 'npayKorNm'),
                             'label': text(it, 'yadmNpayCdNm'), 'amount': int(float(amount)) if amount else None,
                             'from': text(it, 'adtFrDd'), 'to': text(it, 'adtEndDd')})
            if not items or len(rows) >= total:
                break
            page += 1
        result.update(status='read' if rows else 'empty', totalCount=total, rows=rows, checkedAt=now())
    except Fatal:
        raise
    except Exception as error:  # noqa: BLE001 - recorded per institution
        result['error'] = str(error)[:200]
    return result


def write(doc, path=None):
    path = path or WORK
    tmp = path.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    os.replace(tmp, path)


def publish(seeds, allow_errors):
    """Move a finished collection from WORK to OUT; an exit status. A build never sees part of a collection."""
    if not WORK.exists():
        print(f'not published: {WORK.relative_to(ROOT)} does not exist', file=sys.stderr)
        return 1
    doc = json.loads(WORK.read_text())
    done = {r['id']: r for r in doc.get('results', [])}
    missing = sum(s['id'] not in done for s in seeds)
    errors = sum(s['id'] in done and done[s['id']]['status'] == 'error' for s in seeds)
    if doc.get('state') != 'complete' or missing:
        print(f'not published: state {doc.get("state")}, {missing} of {len(seeds)} institutions not read', file=sys.stderr)
        return 1
    if errors and not allow_errors:
        print(f'not published: {errors} institutions are still errors; run again with --retry-errors, '
              'or publish with --allow-errors (their pages then say the reading is not done)', file=sys.stderr)
        return 1
    doc['publishedAt'] = now()
    write(doc, OUT)
    WORK.unlink()
    print(f'[{now()}] published {OUT.relative_to(ROOT)}: {len(seeds)} institutions, {errors} errors', flush=True)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--rate', type=float, default=8.0, help='requests per second across workers (API max 30)')
    parser.add_argument('--limit', type=int, default=0, help='stop after this many institutions (0 = all)')
    parser.add_argument('--retry-errors', action='store_true')
    parser.add_argument('--refresh', action='store_true', help='read every institution again')
    parser.add_argument('--publish', action='store_true',
                        help=f'move a finished collection to {OUT.relative_to(ROOT)}, the file the site reads (no network)')
    parser.add_argument('--allow-errors', action='store_true', help='with --publish: publish although some institutions are errors')
    args = parser.parse_args()

    seeds = json.loads(SEEDS.read_text())['seeds']
    if args.publish:
        sys.exit(publish(seeds, args.allow_errors))
    key, throttle = service_key(), Throttle(args.rate)
    source = WORK if WORK.exists() else OUT  # resume, or start a refresh from what is published
    doc = json.loads(source.read_text()) if source.exists() else {}
    doc.pop('publishedAt', None)
    done = {r['id']: r for r in doc.get('results', [])}
    doc.update(source=SOURCE, startedAt=doc.get('startedAt') or now(), state='running')
    WORK.parent.mkdir(parents=True, exist_ok=True)

    try:
        if not doc.get('codes') or args.refresh:
            doc['codes'] = fetch_codes(key, throttle)
            doc['codesAt'] = now()
            print(f'[{now()}] {len(doc["codes"])} item codes', flush=True)
        todo = [s for s in seeds if args.refresh or s['id'] not in done
                or (args.retry_errors and done[s['id']]['status'] == 'error')]
        if args.limit:
            todo = todo[:args.limit]
        print(f'[{now()}] {len(todo)} institutions to read ({len(seeds)} seeds)', flush=True)
        count = 0
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            futures = {pool.submit(fetch_institution, s, key, throttle): s for s in todo}
            for future in as_completed(futures):
                result = future.result()  # Fatal propagates
                done[result['id']] = result
                count += 1
                if count % 50 == 0 or count == len(todo):
                    doc['results'] = sorted(done.values(), key=lambda r: r['id'])
                    doc['checkedAt'] = now()
                    write(doc)
                    print(f'[{now()}] {count}/{len(todo)} · last {result["status"]} ({len(result["rows"])} rows)', flush=True)
        # complete: every seed has a result (errors included); a --limit run leaves the rest unread
        doc['state'] = 'complete' if all(s['id'] in done for s in seeds) else 'partial'
    except Fatal as error:
        doc['state'] = 'stopped'
        doc['stopReason'] = str(error)
        print(f'[{now()}] stopped: {error}', flush=True)
    except KeyboardInterrupt:
        doc['state'] = 'interrupted'
    doc['results'] = sorted(done.values(), key=lambda r: r['id'])
    doc['checkedAt'] = now()
    write(doc)
    tally = {}
    for r in doc['results']:
        tally[r['status']] = tally.get(r['status'], 0) + 1
    print(f'[{now()}] {doc["state"]} · {tally} · rows {sum(len(r["rows"]) for r in doc["results"])}', flush=True)
    if doc['state'] == 'stopped':
        sys.exit(2)


if __name__ == '__main__':
    main()
