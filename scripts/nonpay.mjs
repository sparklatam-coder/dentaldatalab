// 비급여 진료비 of 치과병원 (종별코드 41) as HIRA discloses them through its OpenAPI (data.go.kr 15001700,
// 「건강보험심사평가원_비급여진료비정보조회서비스」, operation getNonPaymentItemHospDtlList). The user asked for it on
// 2026-12-24 ("병원급의 내용들만 더 넣어주면 되지"). The API serves 병원급 이상 only, so 치과의원 (51) prices, which HIRA
// publishes on its web lookup and app with no API and no file, stay out; their pages say why and link the lookup.
//
// Input: data/assets/nonpay-prices.json, rewritten whole by scripts/collect-nonpay-prices.py from the seeds
// scripts/prepare-nonpay-seeds.mjs writes. Read here, never written. Without the file every page keeps the earlier note.
// Rules: amounts are shown as HIRA returned them, with the day they were read, HIRA's own caveats and the source; the
// order is HIRA's item-code order, never the amount; nothing compares or ranks institutions by price. The institution's
// own line label (yadmNpayCdNm) is shown only when it carries no title a person's name would come with.
//
// Also, for every clinic (치과의원 too): a link to the 비급여 안내 page on the clinic's own registered homepage, as
// scripts/collect-homepage-nonpay.py found it (data/assets/homepage-nonpay.json, user request 2026-12-24 "홈페이지로
// 할 수 있는 건 바로 진행해주세요"). The collector decides which results are fit to show (`listed`: a same-site link
// labelled like a 비급여 notice, a page that says 비급여). The link and the day it was read are shown, never amounts.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {esc, fmt, icon} from '../src/shared.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const NONPAY_FILE = 'data/assets/nonpay-prices.json';
export const NONPAY_DATASET_URL = 'https://www.data.go.kr/data/15001700/openapi.do';
export const NONPAY_DATASET_NAME = '건강보험심사평가원_비급여진료비정보조회서비스';
export const NONPAY_LICENSE = '공공누리 제1유형(출처표시)';
export const HIRA_NPAY_LOOKUP = 'https://www.hira.or.kr/npay/index.do';
/** 치과병원 is the only 병원급 종별 on this site; the API has no 치과의원. */
export const isHospitalLevel = c => c?.typeCode === '41';
// HIRA's caveats, from its own lookup page (hira.or.kr/npay), shortened only by leaving out the menu words.
export const NONPAY_CAVEATS = Object.freeze([
  '같은 비급여 항목이라도 인력, 시설, 장비 및 시술 난이도 등에 따라 의료기관마다 금액 차이가 있을 수 있으며 함께 제공되는 다른 진료나 치료재료에 따라 실제 총 진료비는 다를 수 있습니다.',
  '공개된 비급여 가격은 의료기관에서 자율적으로 정한 것입니다.',
  '금액이 바뀐 경우 의료기관의 변경 보고와 처리 기간에 따라 바로 반영되지 않으므로, 정확한 금액은 해당 의료기관에 확인해 주세요.',
]);
// A line label with one of these words may carry a dentist's name ("임플란트(김○○ 원장)"): it is left out.
export const PERSON_WORDS = /원장|교수|선생|과장|실장|부장|센터장|이사장|박사|의사\s*[가-힣]{2,4}|[가-힣]{2,4}\s*의사/;
// Advertising words this site never prints in its own text: a label with one is left out as well.
const NEVER = /최고의|베스트|1위|할인|이벤트|잘하는|강력 추천/;
const clean = s => String(s ?? '').replace(/\s+/g, ' ').replace(/\s*\/\s*/g, ' / ').trim();
/** The calendar day in Korea of an ISO time. */
export const kstDate = iso => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
const NONE = Object.freeze({exists: false, bytes: 0, lines: 0, from: null, to: null, state: null, codes: {}, byId: new Map()});

/** The collector's file, or {exists:false}. `byId` maps an institution id to its newest result. */
export function readNonpay(root = ROOT) {
  const file = path.join(root, NONPAY_FILE);
  if (!fs.existsSync(file)) return NONE;
  const text = fs.readFileSync(file, 'utf8');
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Error(`${NONPAY_FILE} is not JSON; rerun the collector or remove the file`); }
  const results = Array.isArray(doc?.results) ? doc.results : [];
  const byId = new Map();
  for (const r of results) {
    if (!r?.id || !Number.isFinite(Date.parse(r.checkedAt))) continue;
    const seen = byId.get(r.id);
    if (!seen || Date.parse(r.checkedAt) >= Date.parse(seen.checkedAt)) byId.set(r.id, r);
  }
  const dates = [...byId.values()].filter(r => r.status === 'read' || r.status === 'empty').map(r => r.checkedAt).sort();
  return {exists: true, bytes: Buffer.byteLength(text), lines: results.length, from: dates[0] ?? null, to: dates.at(-1) ?? null,
    state: doc.state ?? null, codes: doc.codes && typeof doc.codes === 'object' ? doc.codes : {}, byId};
}

export const HOMEPAGE_FILE = 'data/assets/homepage-nonpay.json';
const HOMEPAGE_NONE = Object.freeze({exists: false, bytes: 0, byClinic: new Map()});

/** The homepage collector's file, or {exists:false}. `byClinic` maps a clinic id to its own 비급여 page. */
export function readHomepageNonpay(root = ROOT) {
  const file = path.join(root, HOMEPAGE_FILE);
  if (!fs.existsSync(file)) return HOMEPAGE_NONE;
  const text = fs.readFileSync(file, 'utf8');
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Error(`${HOMEPAGE_FILE} is not JSON; rerun the collector or remove the file`); }
  const byClinic = new Map();
  for (const r of Array.isArray(doc?.results) ? doc.results : []) {
    if (r?.listed !== true || r.status !== 'found' || !Number.isFinite(Date.parse(r.checkedAt))) continue;
    let url;
    try { url = new URL(r.page); } catch { continue; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    for (const id of Array.isArray(r.clinicIds) ? r.clinicIds : []) byClinic.set(id, {page: url.href, day: kstDate(r.checkedAt)});
  }
  return {exists: true, bytes: Buffer.byteLength(text), byClinic};
}

/** The clinic's own 비급여 page as found on its homepage, or null. */
export const homepageFor = (homepage, c) => (homepage?.exists ? homepage.byClinic.get(c.id) ?? null : null);
export const HOMEPAGE_NOTE = '그 페이지의 내용은 이 사이트에 옮기지 않았습니다. 항목과 금액은 그 페이지에서 확인해 주세요.';
const homepageAnchor = h => `<a href="${esc(h.page)}" target="_blank" rel="nofollow noopener noreferrer">기관 홈페이지의 비급여 안내</a>(${esc(h.day)} 확인)`;
const homepageLine = h => (h ? `<p data-homepage-nonpay>기관 홈페이지에 비급여 안내 페이지가 있습니다: ${homepageAnchor(h)}. ${HOMEPAGE_NOTE}</p>` : '');

/** What the page states for an institution: null for a 치과의원 or a 치과병원 without a finished reading. */
export function nonpayFor(nonpay, c) {
  if (!nonpay?.exists || !isHospitalLevel(c)) return null;
  const r = nonpay.byId.get(c.id);
  if (!r || !['read', 'empty'].includes(r.status)) return null;
  const day = kstDate(r.checkedAt), ymd = day.replaceAll('-', '');
  // A line counts when it applied on the day it was read; a line whose period ended or had not begun is left out.
  const rows = r.status === 'read' ? (r.rows ?? []).filter(x => x?.code && Number.isFinite(x.amount) && x.amount >= 0
    && (!x.from || x.from <= ymd) && (!x.to || x.to >= ymd)) : [];
  return {checkedAt: r.checkedAt, day, groups: priceGroups(rows, nonpay.codes)};
}

/** A line label fit to show: none when it repeats the item name or may carry a person's name. */
export function shownLabel(label, itemName) {
  const s = clean(label);
  if (!s || PERSON_WORDS.test(s) || NEVER.test(s)) return null;
  const bare = x => x.replace(/[\s/·()\-_,.]/g, '');
  return bare(s) === bare(clean(itemName)) ? null : s;
}

/**
 * Rows grouped by HIRA item code: [{code, name, category, note, lines:[{label, amount}], min, max}], in code order
 * within each 중분류 and 중분류 in the order their first code comes. Never ordered by amount.
 */
export function priceGroups(rows, codes = {}) {
  const groups = new Map();
  for (const x of rows) {
    const meta = codes[x.code] ?? {};
    const name = clean(meta.name || x.name), category = clean(meta.mdiv) || clean(name.split(' / ')[0]) || '기타';
    const g = groups.get(x.code) ?? groups.set(x.code, {code: x.code, name, category, note: clean(meta.note) || null, lines: []}).get(x.code);
    g.lines.push({label: shownLabel(x.label, name), amount: x.amount, sno: x.sno ?? null});
  }
  const list = [...groups.values()].sort((a, b) => a.code.localeCompare(b.code));
  for (const g of list) {
    g.lines.sort((a, b) => String(a.sno ?? '').localeCompare(String(b.sno ?? ''), 'en', {numeric: true}));
    g.min = Math.min(...g.lines.map(l => l.amount));
    g.max = Math.max(...g.lines.map(l => l.amount));
  }
  const order = [...new Set(list.map(g => g.category))];
  return list.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.code.localeCompare(b.code));
}

/** '739,000원', or '120,000원 ~ 250,000원' when the institution reported several prices for one item. */
export const amountText = g => g.min === g.max ? `${fmt(g.min)}원` : `${fmt(g.min)}원 ~ ${fmt(g.max)}원`;
const lineText = l => `${l.label ? `${esc(l.label)} ` : ''}${fmt(l.amount)}원`;
const listed = g => g.lines.length > 1 || Boolean(g.lines[0].label);

// ---------- the 진료비 panel of an institution page ----------
const checklist = () => `<a href="/guides/comparison-checklist/" class="text-link" style="margin-top:14px">비교 전 확인 목록 ${icon('arrow')}</a>`;
const npayLink = `<a href="${HIRA_NPAY_LOOKUP}" target="_blank" rel="noopener noreferrer">심평원 비급여 진료비 정보</a>`;
const npaySource = day => `<p class="nonpay-source">출처: 건강보험심사평가원 「${esc(NONPAY_DATASET_NAME)}」(<a href="${NONPAY_DATASET_URL}" target="_blank" rel="noopener noreferrer">공공데이터포털</a>, ${esc(NONPAY_LICENSE)}) · ${esc(day)} 조회</p>`;
const HEAD = '<section class="fact-panel" id="fees"><h2>진료비</h2>';
export const NO_FILE_NOTE = '이 버전에서는 비급여 가격을 수집하지 않았습니다. 0원 또는 가격 비공개라는 판단을 하지 않습니다. 치료 범위와 포함 항목을 기관에 직접 확인해 주세요.';
export const CLINIC_NOTE = '치과의원의 비급여 진료비는 싣지 않습니다. 심평원은 의원급 기관의 가격을 누리집과 앱으로만 공개하고, 공개 API로는 병원급 기관만 제공합니다. 0원 또는 가격 비공개라는 판단을 하지 않습니다.';

/** The #fees section: the earlier note without the file; prices, a reason or the state of the reading with it. */
export function feeSection(nonpay, c, homepage = null) {
  const hp = homepageLine(homepageFor(homepage, c));
  // Byte for byte the panel the site had before prices (no id), so a build without the file changes nothing.
  if (!nonpay?.exists) return `<section class="fact-panel"><h2>진료비</h2><p class="subtle-note">${NO_FILE_NOTE}</p>${hp}${checklist()}</section>`;
  if (!isHospitalLevel(c)) return `${HEAD}<p class="subtle-note">${CLINIC_NOTE} ${npayLink}에서 이 기관을 찾아볼 수 있습니다.</p>${hp}${checklist()}</section>`;
  const n = nonpayFor(nonpay, c);
  if (!n) return `${HEAD}<p class="subtle-note">이 기관의 비급여 진료비는 아직 심평원 공개 API에서 받지 못했습니다. 0원 또는 가격 비공개라는 판단을 하지 않습니다. ${npayLink}에서 이 기관을 찾아볼 수 있습니다.</p>${hp}${checklist()}</section>`;
  if (!n.groups.length) return `${HEAD}<p data-nonpay="none">${esc(n.day)}에 심평원 공개 API에서 이 기관을 조회했을 때 공개된 비급여 가격 행이 없었습니다. 보고하지 않은 기관이라고 단정할 수 없습니다.</p><p class="subtle-note">${npayLink}나 기관에 직접 확인해 주세요.</p>${npaySource(n.day)}${hp}${checklist()}</section>`;
  const lines = n.groups.reduce((sum, g) => sum + g.lines.length, 0), categories = [...new Set(n.groups.map(g => g.category))];
  const row = g => `<tr data-nonpay-code="${esc(g.code)}"><th scope="row">${esc(g.name)}<small>${esc(g.code)}${g.note ? ` · ${esc(g.note)}` : ''}</small></th><td>${esc(amountText(g))}${listed(g) ? `<ul class="nonpay-lines">${g.lines.map(l => `<li>${lineText(l)}</li>`).join('')}</ul>` : ''}</td></tr>`;
  const blocks = categories.map(cat => { const list = n.groups.filter(g => g.category === cat); return `<details class="nonpay-group"><summary>${esc(cat)} · ${fmt(list.length)}항목</summary><table class="fact-table nonpay-table"><tbody>${list.map(row).join('')}</tbody></table></details>`; }).join('');
  return `${HEAD}<p data-nonpay="read">이 기관이 심평원에 보고해 공개된 비급여 진료비입니다. 항목 ${fmt(n.groups.length)}개, 가격 ${fmt(lines)}개이며 ${esc(n.day)}에 심평원 공개 API에서 받은 값입니다.</p>${blocks}<p class="subtle-note">${NONPAY_CAVEATS.map(esc).join(' ')} 표의 순서는 심평원 항목 코드 순서이며, 금액으로 기관을 비교하거나 줄 세우지 않습니다. 항목 옆 설명은 심평원 항목 코드표의 설명이고, 기관이 적은 특이사항은 ${npayLink}에서 볼 수 있습니다.</p>${npaySource(n.day)}${hp}${checklist()}</section>`;
}

// ---------- QA (scripts/qa.mjs) ----------
const plain = html => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
/** The #fees section of a built page, or null. */
export const feesOf = html => html.match(/<section class="fact-panel"(?: id="fees")?><h2>진료비<\/h2>([\s\S]*?)<\/section>/)?.[1] ?? null;

/**
 * The #fees section against the price file the build read, re-derived here from the file. Without the file: the
 * earlier note, no amount. 치과의원: the note that 의원급 prices are not carried, no amount. 치과병원 with prices: every
 * HIRA item code once, in the file's code order, with its name, amount or range and each reported price; HIRA's
 * caveats, the source and the day of the reading; no title a person's name comes with.
 */
export function feeProblems(nonpay, c, fees, homepage = null) {
  if (fees == null) return ['the fee section is missing'];
  return [...priceProblems(nonpay, c, fees), ...homepageProblems(homepage, c, fees)];
}

/** The clinic's own 비급여 link: there exactly when the homepage file has it, with its address, form and day. */
function homepageProblems(homepage, c, fees) {
  const h = homepageFor(homepage, c), shown = fees.includes('data-homepage-nonpay');
  if (!h) return shown ? ['fees: a homepage 비급여 link the homepage file does not have'] : [];
  const out = [];
  if (!fees.includes(homepageAnchor(h))) out.push('fees: the homepage 비급여 link differs from the file');
  if (!fees.includes(HOMEPAGE_NOTE)) out.push('fees: the note that the homepage content is not copied is missing');
  return out;
}

function priceProblems(nonpay, c, fees) {
  const out = [], need = (text, what) => { if (!fees.includes(text)) out.push(`fees: ${what} is missing`); };
  // Any amount, apart from the fixed words "0원 또는 가격 비공개" of the notes.
  const amounts = /[\d,]+원/.test(plain(fees).replaceAll('0원 또는 가격 비공개', ''));
  if (!nonpay?.exists) {
    need(NO_FILE_NOTE, 'the note');
    if (amounts || fees.includes('data-nonpay')) out.push('fees: an amount although no price file was read');
    return out;
  }
  if (!isHospitalLevel(c)) {
    need(CLINIC_NOTE, 'the 치과의원 note');
    need(`href="${HIRA_NPAY_LOOKUP}"`, 'the link to the HIRA lookup');
    if (amounts || fees.includes('data-nonpay')) out.push('fees: an amount on a 치과의원 page');
    return out;
  }
  const n = nonpayFor(nonpay, c);
  if (!n) {
    need('아직 심평원 공개 API에서 받지 못했습니다', 'the not-yet-read note');
    if (amounts || fees.includes('data-nonpay')) out.push('fees: an amount without a reading');
    return out;
  }
  need(`${n.day} 조회</p>`, 'the source line with the day of the reading');
  need(esc(NONPAY_DATASET_NAME), 'the dataset name');
  if (!n.groups.length) {
    need('data-nonpay="none"', 'the empty-reading note');
    need('보고하지 않은 기관이라고 단정할 수 없습니다', 'the caution on an empty reading');
    if (amounts) out.push('fees: an amount although the reading had none');
    return out;
  }
  const lines = n.groups.reduce((sum, g) => sum + g.lines.length, 0);
  need('data-nonpay="read"', 'the reading note');
  need(`항목 ${fmt(n.groups.length)}개, 가격 ${fmt(lines)}개이며 ${n.day}에`, 'the count of items and prices');
  for (const caveat of NONPAY_CAVEATS) need(esc(caveat), 'a HIRA caveat');
  need('금액으로 기관을 비교하거나 줄 세우지 않습니다', 'the no-ranking note');
  const codes = [...fees.matchAll(/data-nonpay-code="([^"]+)"/g)].map(m => m[1]);
  if (codes.join() !== n.groups.map(g => g.code).join()) out.push(`fees: item codes on the page (${codes.length}) differ from the file's (${n.groups.length}) or their order`);
  const rows = new Map([...fees.matchAll(/<tr data-nonpay-code="([^"]+)">([\s\S]*?)<\/tr>/g)].map(m => [m[1], m[2]]));
  for (const g of n.groups) {
    const row = rows.get(g.code);
    if (!row) continue;
    if (!row.includes(`<th scope="row">${esc(g.name)}<small>${esc(g.code)}`)) out.push(`fees: ${g.code} without its HIRA name`);
    if (!row.includes(`<td>${esc(amountText(g))}`)) out.push(`fees: ${g.code} shows another amount than ${amountText(g)}`);
    const shown = [...row.matchAll(/<li>([^<]*)<\/li>/g)].map(m => m[1]);
    const wanted = listed(g) ? g.lines.map(lineText) : [];
    if (shown.join('|') !== wanted.join('|')) out.push(`fees: ${g.code} lists other prices than the file`);
  }
  if (PERSON_WORDS.test(plain(fees))) out.push("fees: a title a person's name comes with is on the page");
  return out;
}
