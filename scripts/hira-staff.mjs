// Dated HIRA institution checks are independent of clinic-supplied confirmations and the quarterly import.
import {clinicId} from './import-hira.mjs';
import {isIsoDate} from './common.mjs';
import {externalLink} from './html.mjs';
import {esc, fmt, localDate} from '../src/shared.mjs';
import {currentNaverPlaceObservations} from './clinic-hours.mjs';

// Only the single-dentist case is unambiguous here. HIRA specialty rows may count the same person twice.
export function verifiedStaffUpdates(file, clinics, snapshot, warn = console.warn) {
  if (file?.schemaVersion !== 1 || !Array.isArray(file.records) || !isIsoDate(snapshot)) throw new Error('Invalid HIRA staffing file or snapshot');
  const byId = new Map(clinics.map(c => [c.id, c]));
  const latest = new Map(), seen = new Set(), updates = new Map();
  for (const r of file.records) {
    const key = r.clinicId + '/' + r.checkedOn;
    if (seen.has(key) || !isIsoDate(r.checkedOn) || !isIsoDate(r.requestedOn) || r.requestedOn > r.checkedOn) throw new Error('Duplicate or invalid HIRA check: ' + key);
    seen.add(key);
    const url = new URL(r.sourceUrl);
    const ykiho = url.searchParams.get('ykiho');
    if (!ykiho || r.sourceUrl !== 'https://www.hira.or.kr/ra/hosp/hospInfoAjax.do?ykiho=' + ykiho || clinicId(ykiho) !== r.clinicId) throw new Error('HIRA identity mismatch: ' + key);
    if (r.dentists !== 1 || r.specialists !== 1) throw new Error('Ambiguous HIRA staffing: ' + key);
    if (!latest.has(r.clinicId) || latest.get(r.clinicId).checkedOn < r.checkedOn) latest.set(r.clinicId, r);
  }
  for (const [id, r] of latest) {
    const c = byId.get(id);
    const subject = c?.specialties.find(s => s.code === r.specialtyCode && s.name === r.specialtyName);
    // A later file may include a genuine staffing change or a closure. Never carry old staffing across it.
    if (snapshot >= r.checkedOn) {
      if (!c || c.doctors.general !== 0 || c.doctors.specialist !== 1 || subject?.specialists !== 1)
        warn(`인력 재확인 필요 · ${id} · ${snapshot} 분기 자료가 ${r.checkedOn} 확인 기록과 다릅니다. 새 분기 자료를 사용합니다.`);
      continue;
    }
    if (!subject || c.typeCode !== '51' || !['name','address','phone'].every(k => c[k] && c[k] === r[k])) throw new Error('Review HIRA clinic or specialty: ' + id);
    const d = c.doctors;
    if (d.total !== 1 || d.totalDerived || d.intern !== 0 || d.resident !== 0 ||
        d.general !== 1 || d.specialist !== 0 || !c.specialties.every(s => s.specialists === 0))
      throw new Error('Unexpected quarterly staffing, review before applying: ' + id);
    updates.set(id, {
      staffCheckedOn: r.checkedOn, staffSource: r.sourceUrl,
      doctors: {...d, specialist: r.specialists, general: r.dentists - r.specialists, generalDerived: true},
      specialties: c.specialties.map(s => s === subject ? {...s, specialists: r.specialists} : s),
    });
  }
  return updates;
}

export function staffNote(clinics) {
  const updated = clinics.filter(c => c.staffCheckedOn);
  if (!updated.length) return '';
  const dates = [...new Set(updated.map(c => c.staffCheckedOn))].sort();
  return `전문의 수는 심평원 기관 상세에서 다시 확인한 ${fmt(updated.length)}곳의 변경 사항을 반영했습니다(${dates.join(', ')} 확인). 리포트는 분기 원자료 기준입니다.`;
}

export function staffPanel(c, asset, snapshot, originalRows) {
  const subject = c.specialties.find(s => s.specialists > 0);
  const map = currentNaverPlaceObservations(asset).find(o => o.bodyStatus === 'read' && o.identityMatch === true &&
    localDate(o.checkedAt) === c.staffCheckedOn && o.fields?.specialties === `전문의 ${subject.name} ${subject.specialists}명`);
  const links = [externalLink(c.staffSource, '심평원 기관 상세', {className:'text-link'})];
  if (map) links.push(externalLink(map.sourceUrl, '네이버 지도 전문의 안내', {className:'text-link', rel:'noopener noreferrer nofollow'}));
  return `<section class="fact-panel" id="staff"><h2>등록 인력과 진료과목</h2>
    <p class="subtle-note">건강보험심사평가원 기관 상세 · ${esc(c.staffCheckedOn)} 확인</p>
    <table class="fact-table"><tbody>
    <tr><th scope="row">치과전문의</th><td>${c.doctors.specialist}명 · ${esc(subject.name)} ${subject.specialists}명</td></tr>
    <tr><th scope="row">치과일반의</th><td>${c.doctors.general}명 <small>치과의사 총 ${c.doctors.total}명이 ${esc(subject.name)} 전문의이므로 일반의 수를 ${c.doctors.general}명으로 계산했습니다.</small></td></tr>
    <tr><th scope="row">치과의사 합계</th><td>${c.doctors.total}명</td></tr></tbody></table>
    <p class="subtle-note">기관의 등록 인원입니다. 방문일에 진료할 의료진은 치과에 확인해 주세요.</p>
    <div class="condition-links">${links.join(' ')}</div>
    <details class="hours-registered"><summary>이전 분기 인력과 진료과목 · ${esc(snapshot)} 기준</summary>
    <p>아래는 당시 공개 파일입니다. 검색·비교와 지역별 목록에는 위의 확인 인원을 반영했습니다.</p>${originalRows}</details></section>`;
}
