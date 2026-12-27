import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifiedStaffUpdates, staffPanel} from '../scripts/hira-staff.mjs';
import {clinicMetadata, directorySummary, directorySummaryPanel} from '../scripts/directory-content.mjs';
import {card, comparisonTable} from '../src/shared.mjs';
import {conditionBySlug, registerConditionPages} from '../scripts/condition-pages.mjs';
import {validateHospitalConfirmations, reportedRegistrationHours} from '../scripts/hospital-profile.mjs';

const read = path => JSON.parse(readFileSync(new URL('../data/' + path, import.meta.url)));
const file = read('content/hira-staff.json');
const row = file.records.find(r => r.clinicId === 'c-c8092b4b5868' && r.checkedOn === '2026-12-27');
const quarter = '2026-09-30';
const raw = {
  id: row.clinicId, name: row.name, phone: row.phone, address: row.address, city: '서초구', sido: '서울',
  cityCode: '110021', sidoCode: '110000', typeCode: '51', type: '치과의원',
  doctors: {general: 1, specialist: 0, intern: 0, resident: 0, total: 1, totalDerived: false},
  specialties: [{code: '50', name: '구강악안면외과', specialists: 0}, {code: '61', name: '통합치의학과', specialists: 0}],
};
const input = (...records) => ({schemaVersion: 1, records});
const updates = (r = row, clinic = raw) => verifiedStaffUpdates(input(r), [clinic], quarter);

test('a dated HIRA check changes only the one matching clinic, leaving the original staff and unrelated fields intact', () => {
  const before = structuredClone(raw);
  const effective = {...raw, ...updates().get(raw.id)};
  assert.deepEqual(raw, before);
  assert.deepEqual(effective.doctors, {...raw.doctors, general: 0, specialist: 1, generalDerived: true});
  assert.deepEqual(effective.specialties.map(s => s.specialists), [0, 1]);
  assert.equal(directorySummary([raw]).specialists, 0);
  assert.equal(directorySummary([effective]).specialists, 1);
  assert.match(directorySummaryPanel([effective], {name: raw.city, snapshot: quarter}), /2026-12-27 확인/);
  assert.match(clinicMetadata(effective, quarter).description, /치과전문의 등록 1명.*2026-12-27/);
  assert.match(card(effective), /인력 2026-12-27 확인/);
  assert.match(comparisonTable([effective]), /통합치의학과 1명.*심평원 기관 상세 · 2026-12-27 확인/);
  const listing = conditionBySlug('specialist');
  assert(!listing.test(raw) && listing.test(effective));
  assert.match(listing.detail(effective), /통합치의학과 1.*2026-12-27/);
  const clinics = [effective, ...Array.from({length:4}, (_,i) => ({...raw, id:'c-'+i, name:'검증'+i, doctors:{specialist:1}}))];
  const pages = new Map();
  registerConditionPages({page: (url,p) => pages.set(url,p), clinics, snapshotDate:quarter, domain:'https://example.org',
    regions: [{sidoCode:raw.sidoCode,name:raw.sido,clinics,count:5,cities:[{name:raw.city,code:raw.cityCode,clinics}]}]});
  for (const route of ['/conditions/','/conditions/specialist/','/regions/110000/110021/specialist/']) {
    assert.match(pages.get(route).body, /2026-12-27 확인/);
    assert.doesNotMatch(pages.get(route).body, /숫자가 일치합니다/);
  }
});

test('conflicting identity, specialist counts and source URLs cannot change staffing', () => {
  for (const patch of [{name:'다른 치과'}, {address:'다른 주소'}, {phone:'02-000-0000'}, {specialtyCode:'52'},
    {checkedOn:'2026-02-29'}, {requestedOn:'2026-12-30'}, {sourceUrl:row.sourceUrl+'x'},
    {sourceUrl:row.sourceUrl.replace('www.hira.or.kr','example.org')}, {specialists:0}, {dentists:2}])
    assert.throws(() => updates({...row, ...patch}));
  assert.throws(() => updates(row,{...raw, doctors:{...raw.doctors, total:2}}));
  assert.throws(() => updates(row,{...raw, specialties:[]}));
  assert.throws(() => verifiedStaffUpdates(input(row,row),[raw],quarter));
});

test('a new snapshot retires the update, warns on disagreement, and never reapplies the earlier record', () => {
  const newer = {...row, checkedOn:'2026-12-28'};
  for (const records of [[row, newer],[newer,row]])
    assert.equal(verifiedStaffUpdates(input(...records),[raw],quarter).get(raw.id).staffCheckedOn, newer.checkedOn);
  const messages = [];
  const matched = {...raw, ...updates().get(raw.id)};
  for (const date of [row.checkedOn, '2026-12-31']) {
    assert.equal(verifiedStaffUpdates(input(row), [matched], date, s=>messages.push(s)).size, 0);
  }
  assert.equal(messages.length, 0);
  assert.equal(verifiedStaffUpdates(input(row), [raw], '2026-12-31', s=>messages.push(s)).size,0);
  assert.match(messages[0], /재확인 필요.*c-c8092b4b5868/);
});

test('quarterly values are separate and the map link requires a matching body and date', () => {
  const effective = {...raw, ...updates().get(raw.id)};
  const observation = read('assets/naver-national-04.json').records[0].naverPlaceObservations[0];
  const render = o => staffPanel(effective,{naverPlaceObservations:[o]},quarter,'original-table');
  const html = render({...observation,identityMatch:true});
  assert(html.includes(row.sourceUrl) && html.includes(observation.sourceUrl));
  assert.match(html, /치과일반의<\/th><td>0명.*계산했습니다/);
  assert.match(html, /<details[^>]*>[\s\S]*2026-09-30[\s\S]*original-table<\/details>/);
  assert(!render(observation).includes(observation.sourceUrl));
  assert(!render({...observation,identityMatch:true,checkedAt:'2026-12-21T00:00:00Z'}).includes(observation.sourceUrl));
});

const source=read('clinics.json');
test('September source, previous hours corrections, and live directory totals remain distinct', {skip:source.snapshotDate!==quarter}, () => {
  const clinics=source.clinics;
  const records=validateHospitalConfirmations(read('content/hospital-confirmed.json'),clinics);
  for(const id of ['c-a9d52cf719d3','c-d772a111f15a','c-243306a950e8']) assert(records.get(id)?.[0].fields.hours);
  assert(reportedRegistrationHours(records,quarter).has('c-a9d52cf719d3'));
  const changes=updates(row,clinics.find(c=>c.id===row.clinicId));
  const view=clinics.map(c=>changes.has(c.id)?{...c,...changes.get(c.id)}:c);
  const count=list=>[list.filter(c=>c.doctors.specialist>0).length,list.filter(c=>c.specialties.some(s=>s.code==='61'&&s.specialists>0)).length];
  assert.deepEqual(count(clinics),[7436,3911]);
  assert.deepEqual(count(view),[7437,3912]);
  assert.deepEqual(count(view.filter(c=>c.cityCode==='110021')),[145,48]);
});
