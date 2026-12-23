// 치과병원 비급여 prices from HIRA's API (scripts/nonpay.mjs: reading, grouping, the 진료비 panel and its QA check).
// The fixture is a small price file in a temporary root; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readNonpay, nonpayFor, priceGroups, shownLabel, amountText, feeSection, feeProblems, feesOf, NONPAY_FILE, NONPAY_CAVEATS, NO_FILE_NOTE, CLINIC_NOTE, readHomepageNonpay, HOMEPAGE_FILE} from '../scripts/nonpay.mjs';
import {buildNonpaySeeds} from '../scripts/prepare-nonpay-seeds.mjs';

const HOSPITAL = {id: 'c-h00000000001', name: '가나치과병원', typeCode: '41', type: '치과병원'};
const EMPTY = {id: 'c-h00000000002', name: '다라치과병원', typeCode: '41', type: '치과병원'};
const CLINIC = {id: 'c-a00000000001', name: '마바치과의원', typeCode: '51', type: '치과의원'};
const UNREAD = {id: 'c-h00000000003', name: '사아치과병원', typeCode: '41', type: '치과병원'};
const row = (sno, code, name, label, amount, from = '20240101', to = '99991231') => ({sno, code, name, label, amount, from, to});
const DOC = {
  source: {name: '건강보험심사평가원_비급여진료비정보조회서비스'}, state: 'complete',
  codes: {
    'UZ0010000': {name: '치과임플란트/지르코니아', mdiv: '치과임플란트', note: '1치당'},
    'UY0010000': {name: '치과교정료/고정식/금속', mdiv: '치과교정료', note: ''},
    'ABZ010001': {name: '상급병실료차액/1인실', mdiv: '상급병실료차액', note: ''},
  },
  results: [
    {id: HOSPITAL.id, status: 'read', checkedAt: '2026-12-24T03:00:00.000+00:00', totalCount: 6, rows: [
      row('3', 'UZ0010000', '치과임플란트/지르코니아', '임플란트(김철수 원장)', 1500000),
      row('2', 'UZ0010000', '치과임플란트/지르코니아', '국산 지르코니아', 1200000),
      row('1', 'UY0010000', '치과교정료 /고정식 /금속', '메탈 교정', 4500000),
      row('4', 'ABZ010001', '상급병실료차액/1인실', '상급병실료차액/1인실', 200000),
      row('5', 'UY0010000', '치과교정료 /고정식 /금속', '지난 가격', 3000000, '20200101', '20231231'),
      row('6', 'ABZ010001', '상급병실료차액/1인실', '이벤트 특가', 1000, '20270101'),
    ], error: null},
    {id: EMPTY.id, status: 'empty', checkedAt: '2026-12-24T03:01:00.000+00:00', totalCount: 0, rows: [], error: null},
    {id: UNREAD.id, status: 'error', checkedAt: '2026-12-24T03:02:00.000+00:00', totalCount: null, rows: [], error: 'http 500'},
    {id: CLINIC.id, status: 'read', checkedAt: '2026-12-24T03:03:00.000+00:00', totalCount: 1, rows: [row('1', 'UZ0010000', '임플란트', '', 50000)], error: null},
  ],
};
function fixture(doc = DOC) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nonpay-test-'));
  fs.mkdirSync(path.join(root, path.dirname(NONPAY_FILE)), {recursive: true});
  fs.writeFileSync(path.join(root, NONPAY_FILE), JSON.stringify(doc));
  return readNonpay(root);
}
const NO_FILE = readNonpay(fs.mkdtempSync(path.join(os.tmpdir(), 'nonpay-none-')));
const panel = (nonpay, c) => feesOf(feeSection(nonpay, c));

test('nonpayFor: 치과병원 only, lines that applied on the day read, grouped by HIRA code in code order', () => {
  const nonpay = fixture();
  assert.equal(nonpay.exists, true);
  assert.equal(NO_FILE.exists, false);
  assert.equal(nonpayFor(nonpay, CLINIC), null, '치과의원 gets nothing even if the file has rows');
  assert.equal(nonpayFor(nonpay, UNREAD), null, 'an error is not a reading');
  assert.deepEqual(nonpayFor(nonpay, EMPTY).groups, []);
  const n = nonpayFor(nonpay, HOSPITAL);
  assert.equal(n.day, '2026-12-24');
  assert.deepEqual(n.groups.map(g => g.code), ['ABZ010001', 'UY0010000', 'UZ0010000'], 'code order, not amount order');
  assert.deepEqual(n.groups.find(g => g.code === 'UY0010000').lines.map(l => l.amount), [4500000], 'an ended line is left out');
  assert.deepEqual(n.groups.find(g => g.code === 'ABZ010001').lines.map(l => l.amount), [200000], 'a line not yet begun is left out');
  const implant = n.groups.find(g => g.code === 'UZ0010000');
  assert.deepEqual(implant.lines.map(l => [l.label, l.amount]), [['국산 지르코니아', 1200000], [null, 1500000]], 'sno order; a label with a title is dropped');
  assert.equal(amountText(implant), '1,200,000원 ~ 1,500,000원');
  assert.equal(implant.note, '1치당');
});

test('shownLabel: no person titles, no advertising words, nothing that repeats the item name', () => {
  assert.equal(shownLabel('메탈 교정', '치과교정료/고정식/금속'), '메탈 교정');
  assert.equal(shownLabel('임플란트(홍길동 원장)', '임플란트'), null);
  assert.equal(shownLabel('김영희 교수 진료', '진찰'), null);
  assert.equal(shownLabel('연말 이벤트가', '임플란트'), null);
  assert.equal(shownLabel('상급병실료차액 / 1인실', '상급병실료차액/1인실'), null);
  assert.equal(shownLabel('  ', 'x'), null);
});

test('priceGroups never orders by amount', () => {
  const groups = priceGroups([row('1', 'B2', 'b/x', '', 10), row('2', 'A1', 'a/y', '', 99999), row('3', 'B1', 'b/z', '', 5)], {B1: {mdiv: 'B'}, B2: {mdiv: 'B'}, A1: {mdiv: 'A'}});
  assert.deepEqual(groups.map(g => g.code), ['A1', 'B1', 'B2']);
});

test('seeds: 치과병원 records with their 암호화요양기호; a record the archive lacks stops the run', () => {
  const keyOf = new Map([[HOSPITAL.id, 'KEY1'], [EMPTY.id, 'KEY2']]);
  assert.deepEqual(buildNonpaySeeds([CLINIC, EMPTY, HOSPITAL], keyOf).map(s => [s.id, s.ykiho]), [[HOSPITAL.id, 'KEY1'], [EMPTY.id, 'KEY2']]);
  assert.throws(() => buildNonpaySeeds([UNREAD], keyOf), /no 암호화요양기호/);
});

test('the panel: unchanged without a file; prices with caveats and source for 치과병원, a reason for 치과의원', () => {
  const old = `<section class="fact-panel"><h2>진료비</h2><p class="subtle-note">${NO_FILE_NOTE}</p><a href="/guides/comparison-checklist/" class="text-link" style="margin-top:14px">비교 전 확인 목록 `;
  assert.ok(feeSection(NO_FILE, HOSPITAL).startsWith(old), 'without the file the panel is the one the site had');
  assert.ok(!feeSection(NO_FILE, HOSPITAL).includes('id="fees"'));
  const nonpay = fixture(), page = feeSection(nonpay, HOSPITAL);
  assert.match(page, /항목 3개, 가격 4개이며 2026-12-24에/);
  assert.match(page, /<td>1,200,000원 ~ 1,500,000원<ul class="nonpay-lines"><li>국산 지르코니아 1,200,000원<\/li><li>1,500,000원<\/li><\/ul>/);
  assert.match(page, /<td>4,500,000원<ul class="nonpay-lines"><li>메탈 교정 4,500,000원<\/li><\/ul>/);
  for (const caveat of NONPAY_CAVEATS) assert.ok(page.includes(caveat));
  assert.ok(page.includes('2026-12-24 조회</p>'));
  assert.ok(!/원장|김철수|이벤트|3,000,000|1,000원/.test(page), 'no name, no advertising word, no ended or future price');
  assert.ok(feeSection(nonpay, CLINIC).includes(CLINIC_NOTE));
  assert.ok(!/50,000원/.test(feeSection(nonpay, CLINIC)));
  assert.match(feeSection(nonpay, EMPTY), /data-nonpay="none"/);
  assert.match(feeSection(nonpay, UNREAD), /아직 심평원 공개 API에서 받지 못했습니다/);
});

test('QA: each rendered case passes; a changed amount, a dropped caveat, a name or a price on a 치과의원 page is found', () => {
  const nonpay = fixture();
  for (const c of [HOSPITAL, EMPTY, CLINIC, UNREAD]) assert.deepEqual(feeProblems(nonpay, c, panel(nonpay, c)), [], c.name);
  for (const c of [HOSPITAL, CLINIC]) assert.deepEqual(feeProblems(NO_FILE, c, panel(NO_FILE, c)), [], c.name + ' without a file');
  assert.deepEqual(feeProblems(nonpay, HOSPITAL, null), ['the fee section is missing']);
  const good = panel(nonpay, HOSPITAL), found = (html, c = HOSPITAL) => feeProblems(nonpay, c, html).join('\n');
  assert.match(found(good.replace('4,500,000원<ul', '4,400,000원<ul')), /UY0010000 shows another amount/);
  assert.match(found(good.replace(NONPAY_CAVEATS[0], '')), /a HIRA caveat is missing/);
  assert.match(found(good.replace('국산 지르코니아 1,200,000원', '국산 지르코니아 김철수 원장 1,200,000원')), /lists other prices|person/);
  assert.match(found(good.replace(/<tr data-nonpay-code="ABZ010001">[\s\S]*?<\/tr>/, '')), /item codes on the page/);
  assert.match(found(panel(nonpay, CLINIC).replace('</p>', ' 50,000원</p>'), CLINIC), /an amount on a 치과의원 page/);
  assert.match(found(panel(nonpay, EMPTY).replace('보고하지 않은 기관이라고 단정할 수 없습니다.', ''), EMPTY), /caution on an empty reading/);
  assert.match(feeProblems(NO_FILE, HOSPITAL, panel(NO_FILE, HOSPITAL).replace('</p>', ' 30,000원</p>')).join(), /no price file/);
});

// Each clinic's own 비급여 page on its homepage (scripts/collect-homepage-nonpay.py): a link and a day, never amounts.
const HP_DOC = {state: 'complete', results: [
  {url: 'https://ga.example/', clinicIds: [CLINIC.id], status: 'found', listed: true, page: 'https://ga.example/sub/nonpay.php?a=1&b=2', checkedAt: '2026-12-24T05:00:00.000+00:00'},
  {url: 'https://na.example/', clinicIds: [HOSPITAL.id], status: 'found', listed: false, page: 'https://na.example/fee', checkedAt: '2026-12-24T05:00:00.000+00:00'},
  {url: 'https://da.example/', clinicIds: [EMPTY.id], status: 'found', page: 'javascript:alert(1)', listed: true, checkedAt: '2026-12-24T05:00:00.000+00:00'},
  {url: 'https://ra.example/', clinicIds: [UNREAD.id], status: 'no_link', listed: true, checkedAt: '2026-12-24T05:00:00.000+00:00'},
]};
function homepageFixture(doc = HP_DOC) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'homepage-nonpay-test-'));
  fs.mkdirSync(path.join(root, path.dirname(HOMEPAGE_FILE)), {recursive: true});
  fs.writeFileSync(path.join(root, HOMEPAGE_FILE), JSON.stringify(doc));
  return readHomepageNonpay(root);
}

test('homepage 비급여 links: only results the collector listed, with a web address', () => {
  const hp = homepageFixture();
  assert.deepEqual([...hp.byClinic.keys()], [CLINIC.id]);
  assert.equal(readHomepageNonpay(fs.mkdtempSync(path.join(os.tmpdir(), 'hp-none-'))).exists, false);
});

test('homepage 비급여 links: shown with the day read, no amount; QA finds a changed or stray link', () => {
  const hp = homepageFixture(), none = {exists: false};
  // Without either file the panel is unchanged; with the homepage file only, the line joins the earlier note.
  assert.equal(feeSection(none, CLINIC, null), feeSection(none, CLINIC));
  const html = feeSection(none, CLINIC, hp);
  assert.match(html, /<a href="https:\/\/ga\.example\/sub\/nonpay\.php\?a=1&amp;b=2" target="_blank" rel="nofollow noopener noreferrer">기관 홈페이지의 비급여 안내<\/a>\(2026-12-24 확인\)/);
  assert.deepEqual(feeProblems(none, CLINIC, feesOf(html), hp), []);
  const np = fixture();
  for (const c of [CLINIC, HOSPITAL, EMPTY, UNREAD]) assert.deepEqual(feeProblems(np, c, feesOf(feeSection(np, c, hp)), hp), [], c.name);
  assert.deepEqual(feeProblems(np, CLINIC, feesOf(feeSection(np, CLINIC, hp).replace('nonpay.php', 'other.php')), hp), ['fees: the homepage 비급여 link differs from the file']);
  assert.deepEqual(feeProblems(np, HOSPITAL, feesOf(feeSection(np, CLINIC, hp)), hp).filter(p => p.includes('homepage')), ['fees: a homepage 비급여 link the homepage file does not have']);
});
