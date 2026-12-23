import fs from 'node:fs';
import path from 'node:path';
import {safeWebsite, SOURCE_URL} from '../src/shared.mjs';
import {currentNaverPlaceObservations,naverPlaceSourceUrl} from './clinic-hours.mjs';
import {DENTAL_TYPES} from './common.mjs';

export const KINDS={website:'홈페이지',naverMap:'네이버지도',naverBlog:'네이버 블로그',blog:'기타 블로그',youtube:'유튜브',instagram:'인스타그램',facebook:'페이스북',kakaoChannel:'카카오 채널',kakaoMap:'카카오맵',googleMap:'구글지도',booking:'예약',linkHub:'링크 모음',other:'기타 채널'};
export const OWNERSHIP={official:'본문·기관 대조',linked:'기관 페이지에서 연결',registered:'원자료 등록 URL',candidate:'귀속 확인 필요',third_party:'제3자 언급'};
export const BODY={read:'본문 읽음',blocked:'본문 접근 실패',not_read:'대상 본문 미확인'};
export function institutionType(code){return Object.hasOwn(DENTAL_TYPES,code)?DENTAL_TYPES[code]:'종별 미확인';}
export function assetUrl(raw){
  const url=safeWebsite(raw);if(!url)return null;
  const u=new URL(url);if(/\s|[%\\]/.test(u.hostname)||u.hostname.endsWith('.local')||u.hostname==='localhost'||/^(?:127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(u.hostname)||/^172\.(?:1[6-9]|2\d|3[01])\./.test(u.hostname))return null;
  u.hash='';return u.href;
}
export function naverBookingSourceUrl(raw){
  if(typeof raw!=='string'||!/^https?:\/\//i.test(raw))return null;
  const url=assetUrl(raw);if(!url)return null;
  const parsed=new URL(url);
  return ['booking.naver.com','m.booking.naver.com'].includes(parsed.hostname)&&!parsed.port&&/^\/booking\/\d+\/bizes\/[1-9]\d*(?:\/|$)/.test(parsed.pathname)?url:null;
}
const bookingId=raw=>{const url=naverBookingSourceUrl(raw);return url?new URL(url).pathname.match(/\/bizes\/([1-9]\d*)(?:\/|$)/)?.[1]:null;};
const dated=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const instant=value=>{const t=typeof value==='string'?Date.parse(value):NaN;return Number.isFinite(t)?t:-Infinity;};
export function bookingContentScope(content){
  const url=naverBookingSourceUrl(content?.sourceUrl);if(!url)return null;
  const item=new URL(url).pathname.match(/\/items\/([1-9]\d*)(?:\/|$)/)?.[1]??'';
  const kind=content.contentKind??(item?'service_detail':'home');
  if(!['home','service_detail','service_notice'].includes(kind)||kind==='home'&&item||kind!=='home'&&!item)return null;
  return `${bookingId(url)}:${item}:${kind}`;
}
export function bookingBodyChecks(asset){
  if(asset?.kind!=='booking'||!['official','linked'].includes(asset.ownership)||!bookingId(asset.url))return [];
  return (asset.bodyChecks??[]).filter(check=>naverBookingSourceUrl(check.sourceUrl)&&bookingId(check.sourceUrl)===bookingId(asset.url)&&dated(check.checkedAt)&&['read','blocked','not_read'].includes(check.bodyStatus)).toSorted((a,b)=>Date.parse(a.checkedAt)-Date.parse(b.checkedAt));
}
function validBookingPublisherContent(asset,content){
  if(asset?.kind!=='booking'||!['official','linked'].includes(asset.ownership)||!content||typeof content.text!=='string'||!content.text.trim()||!dated(content.checkedAt))return null;
  const sourceUrl=naverBookingSourceUrl(content.sourceUrl);
  if(!sourceUrl||!bookingContentScope(content)||!bookingId(asset.url)||bookingId(sourceUrl)!==bookingId(asset.url))return null;
  const read=asset.bodyStatus==='read'||bookingBodyChecks(asset).some(c=>c.bodyStatus==='read'&&bookingContentScope(c)===bookingContentScope(content)&&c.sourceUrl===sourceUrl&&Date.parse(c.checkedAt)===Date.parse(content.checkedAt));
  return read?{...content,sourceUrl,title:typeof content.title==='string'?content.title:'공개 예약 목록·안내'}:null;
}
export function bookingPublisherContents(asset){
  const byScope=new Map();
  for(const raw of [...(asset?.publisherContents??[]),...(asset?.publisherContent?[asset.publisherContent]:[])]){
    const content=validBookingPublisherContent(asset,raw);if(!content)continue;
    const scope=bookingContentScope(content),previous=byScope.get(scope);
    if(!previous||Date.parse(content.checkedAt)>Date.parse(previous.checkedAt))byScope.set(scope,content);
  }
  return [...byScope.values()].sort((a,b)=>bookingContentScope(a).localeCompare(bookingContentScope(b),'ko'));
}
// Compatibility: consumers needing one document receive the latest successful one.
export function bookingPublisherContent(asset){return bookingPublisherContents(asset).toSorted((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt))[0]??null;}
export function detectKind(url){
  const u=new URL(url),h=u.hostname.replace(/^www\./,''),p=u.pathname;
  if(/^(m\.)?blog\.naver\.com$/.test(h))return 'naverBlog';
  if(['map.naver.com','m.place.naver.com','pcmap.place.naver.com'].includes(h))return 'naverMap';
  if(h==='instagram.com')return 'instagram';
  if(['youtube.com','m.youtube.com','youtu.be'].includes(h))return 'youtube';
  if(['facebook.com','m.facebook.com'].includes(h))return 'facebook';
  if(h==='pf.kakao.com')return 'kakaoChannel';
  if(['map.kakao.com','place.map.kakao.com','kko.to'].includes(h))return 'kakaoMap';
  if(['booking.naver.com','m.booking.naver.com'].includes(h))return 'booking';
  if(h.endsWith('.tistory.com')||h.endsWith('.wordpress.com')||h==='brunch.co.kr')return 'blog';
  if(['linktr.ee','litt.ly','instabio.cc'].includes(h))return 'linkHub';
  return 'website';
}
function key(asset){const u=new URL(asset.url);if(asset.kind==='naverMap'){const m=u.pathname.match(/\/(?:place|hospital)\/(\d+)/);if(m)return 'naverMap:'+m[1];}if(asset.kind==='booking'){const b=u.pathname.match(/\/bizes\/(\d+)/);if(b)return 'booking:'+b[1];}return asset.kind+':'+u.hostname.replace(/^www\./,'')+u.pathname.replace(/\/$/,'')+u.search;}
const rank={third_party:0,registered:1,candidate:2,linked:3,official:4};
const digits=value=>String(value??'').replace(/\D/g,'');
const roadKey=value=>String(value??'').match(/([가-힣A-Za-z0-9·]+(?:대로|로|길))\s*(\d+(?:-\d+)?)/)?.slice(1).join(' ');
const jurisdiction=value=>{const parts=String(value??'').trim().split(/\s+/);const aliases={'서울특별시':'서울','부산광역시':'부산','대구광역시':'대구','인천광역시':'인천','광주광역시':'광주','대전광역시':'대전','울산광역시':'울산','경기도':'경기','강원특별자치도':'강원','강원도':'강원','충청북도':'충북','충청남도':'충남','전북특별자치도':'전북','전라북도':'전북','전라남도':'전남','전남광주통합특별시':'전남광주','경상북도':'경북','경상남도':'경남','제주특별자치도':'제주','세종특별자치시':'세종'};const province=aliases[parts[0]]??parts[0];return province==='세종'?province:parts.length>=2?province+' '+parts[1]:null;};
// Identity fields an asset may cite. 'legacy_record' is the pre-inventory research log: it only
// satisfies the official gate when the asset itself comes from legacy_research provenance, and it
// is never presented as a phone or address comparison.
const IDENTITY_FIELDS=['name','phone','address','officialLink','legacy_record'];
function normalizeAsset(a,checkedAt){
  const url=assetUrl(a.url);if(!url)return null;
  const evidenceUrls=[...new Set((a.evidenceUrls??[]).map(assetUrl).filter(Boolean))];
  const legacy=(a.provenance??[]).some(p=>p?.type==='legacy_research');
  const identityEvidence=Array.isArray(a.identityEvidence)?a.identityEvidence.filter(x=>x&&IDENTITY_FIELDS.includes(x.field)&&(x.field!=='legacy_record'||legacy)&&assetUrl(x.sourceUrl)).map(x=>({...x,sourceUrl:assetUrl(x.sourceUrl)})):[];
  let ownership=Object.hasOwn(OWNERSHIP,a.ownership)?a.ownership:'candidate';
  const bodyStatus=Object.hasOwn(BODY,a.bodyStatus)?a.bodyStatus:'not_read';
  if(ownership==='official'&&(bodyStatus!=='read'||!evidenceUrls.length||!identityEvidence.some(x=>['phone','address'].includes(x.field)||x.field==='legacy_record'&&legacy)))ownership='candidate';
  if(ownership==='linked'&&(!evidenceUrls.length||!identityEvidence.some(x=>x.field==='officialLink')))ownership='candidate';
  // A malformed observation time is not kept as a fake date: fall back to the batch time, else null.
  return {...a,url,kind:Object.hasOwn(KINDS,a.kind)?a.kind:detectKind(url),ownership,bodyStatus,evidenceUrls,identityEvidence,checkedAt:dated(a.checkedAt)?a.checkedAt:dated(checkedAt)?checkedAt:null};
}
const naverPlaceId=value=>{const url=naverPlaceSourceUrl(value);return url?new URL(url).pathname.match(/\/(?:place|hospital)\/([1-9]\d*)(?:\/|$)/)?.[1]:null;};
const fieldPresent=value=>typeof value==='string'?value.trim().length>0:Array.isArray(value)?value.length>0:value!=null&&typeof value==='object'?Object.keys(value).length>0:value!=null;
export function naverObservationTab(sourceUrl){
  const url=naverPlaceSourceUrl(sourceUrl);if(!url)return null;
  const parsed=new URL(url),tab=parsed.pathname.match(/\/(?:place|hospital)\/[1-9]\d*\/(home|information|booking)(?:\/|$)/)?.[1]
    ??parsed.searchParams.get('placePath')?.match(/^\/(home|information|booking)(?:\/|\?|$)/)?.[1];
  return tab??null;
}
const fieldSourceScope=entry=>naverObservationTab(entry.sourceUrl)??new URL(entry.sourceUrl).origin+new URL(entry.sourceUrl).pathname;

// A display entry retains the time and URL of this field, never the newest file's time.
export function naverObservationFields(observation){
  if(observation?.bodyStatus!=='read')return [];
  const fields=observation.fields??{},statuses=observation.fieldStatus??{},partial=observation.incompleteFields??{};
  const keys=new Set([...Object.keys(fields),...Object.keys(statuses),...Object.keys(partial)]);
  return [...keys].flatMap(key=>{
    const status=statuses[key]??(fieldPresent(fields[key])?'read':fieldPresent(partial[key])?'incomplete':null);
    if(!['read','not_displayed','incomplete'].includes(status)||status==='read'&&!fieldPresent(fields[key]))return [];
    const sourceUrl=naverPlaceSourceUrl(observation.fieldSources?.[key]??observation.sourceUrl);
    const checkedAt=observation.fieldCheckedAt?.[key]??observation.checkedAt;
    if(!sourceUrl||naverPlaceId(sourceUrl)!==naverPlaceId(observation.sourceUrl)||!dated(checkedAt))return [];
    const note=observation.captureNotes?.[key];
    return [{key,status,value:status==='read'?fields[key]:null,partialValue:status==='incomplete'?partial[key]??null:null,sourceUrl,checkedAt,...(typeof note==='string'&&note.trim()?{note}:{})}];
  });
}

// This is a view only: source observations stay separate and are never backfilled.
export function buildNaverFieldView(record){
  if(!record?.naverPlaceObservations?.length)return null;
  const current=currentNaverPlaceObservations(record).filter(o=>dated(o.checkedAt)).toSorted((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
  const latest=current[0];if(!latest)return null;
  const placeId=naverPlaceId(latest.sourceUrl),samePlace=current.filter(o=>naverPlaceId(o.sourceUrl)===placeId);
  const byField=new Map();
  for(const observation of samePlace)for(const entry of naverObservationFields(observation)){
    if(!byField.has(entry.key))byField.set(entry.key,[]);
    byField.get(entry.key).push(entry);
  }
  const fields=[...byField.values()].map(entries=>{
    const sorted=entries.toSorted((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
    const scopes=new Map();
    for(const entry of sorted){const scope=fieldSourceScope(entry);if(!scopes.has(scope))scopes.set(scope,[]);scopes.get(scope).push(entry);}
    // Not displayed describes its tab, not the removal of a value read on another tab.
    const currentByScope=[...scopes.values()].map(items=>items.find(entry=>entry.status!=='incomplete')??items[0]);
    const selected=currentByScope.filter(entry=>entry.status==='read').toSorted((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt))[0]
      ??currentByScope.filter(entry=>entry.status==='not_displayed').toSorted((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt))[0]??sorted[0];
    return {...selected,...(['incomplete','not_displayed'].includes(sorted[0].status)&&Date.parse(sorted[0].checkedAt)>Date.parse(selected.checkedAt)?{latestAttempt:{...sorted[0]}}:{})};
  });
  const reviewed=samePlace.find(o=>o.bodyStatus==='read'&&Array.isArray(o.captureScope)&&o.captureScope.length>0);
  let review=null;
  if(reviewed){
    const entries=new Map(naverObservationFields(reviewed).map(entry=>[entry.key,entry]));
    const scope=[...new Set(reviewed.captureScope)];
    review={scope,checkedAt:reviewed.checkedAt,sourceUrl:reviewed.sourceUrl,complete:reviewed.declaredScopeComplete===true&&scope.every(key=>['read','not_displayed'].includes(entries.get(key)?.status))};
  }
  return {latest,placeId,fields,review};
}

// ---------- inventory phases ----------
// Every phase receives the same context: byId (output records), maps (per-clinic asset winners keyed by
// canonical URL), bookingCaptures (deferred body captures) and the raw inputs. Phases run in a fixed order
// because later ones (references, displayed links, booking captures, body checks) read earlier winners.
function createInventoryContext(clinics,{snapshotDate,observedAt,batches=[],legacy=[],crawl=null}){
  const byId=new Map(clinics.map(c=>[c.id,{clinicId:c.id,name:c.name,typeCode:c.typeCode,type:institutionType(c.typeCode),sido:c.sido,city:c.city,address:c.address,phone:c.phone,registeredWebsite:c.website??null,assets:[],searches:[],researchSummaries:[],naverPlaceObservations:[],homepageChecks:[],checkedAt:null,researched:false}]));
  const maps=new Map(clinics.map(c=>[c.id,new Map()]));
  const context={clinics,snapshotDate,observedAt,batches,legacy,crawl,byId,maps,bookingCaptures:[]};
  context.add=(id,raw,checkedAt,priority=0)=>addAsset(context,id,raw,checkedAt,priority);
  return context;
}
function addAsset({maps},id,raw,checkedAt,priority){const a=normalizeAsset(raw,checkedAt);if(!a)return;a.sourcePriority=priority;const m=maps.get(id),k=key(a),previous=m.get(k);if(!previous)m.set(k,a);else{
  const aBody=['read','blocked'].includes(a.bodyStatus),previousBody=['read','blocked'].includes(previous.bodyStatus);
  // A newer listing link is not a newer visit to its destination, regardless of batch order.
  const preferBody=a.ownership==='linked'&&previous.ownership==='linked'&&aBody!==previousBody;
  // Batches mix 'Z' and '+09:00' offsets, so compare instants, never the raw strings. Unparseable → oldest.
  const aTime=instant(a.checkedAt),previousTime=instant(previous.checkedAt);
  const newer=aTime>previousTime||aTime===previousTime&&rank[a.ownership]>=rank[previous.ownership];
  const winner=a.sourcePriority>previous.sourcePriority||a.sourcePriority===previous.sourcePriority&&(preferBody?aBody:newer)?a:previous;
  // Only the winning observation's identity proof stays attached; an overruled claim must not keep
  // presenting its phone/address comparison as current. The loser is preserved in provenance for audit.
  const loser=winner===a?previous:a;m.set(k,{...winner,evidenceUrls:[...new Set([...winner.evidenceUrls,...loser.evidenceUrls])],identityEvidence:winner.identityEvidence,provenance:[...(previous.provenance??[]),...(a.provenance??[]),{type:'superseded_observation',ownership:loser.ownership,bodyStatus:loser.bodyStatus,checkedAt:loser.checkedAt??null,identityEvidence:loser.identityEvidence}]});
}}
function addRegisteredWebsites({clinics,snapshotDate,observedAt,add}){
  for(const c of clinics){const url=assetUrl(c.website);if(url)add(c.id,{url,kind:detectKind(url),ownership:'registered',bodyStatus:'not_read',label:'공공데이터 신고 주소',evidenceUrls:[SOURCE_URL],identityEvidence:[],notes:'원자료에 등록된 주소입니다. 현재 운영·기관 귀속은 별도 확인이 필요합니다.',provenance:[{type:'hira_registration',snapshotDate,sourceUrl:SOURCE_URL}]},observedAt);}
}
// Legacy research retains strict source verification; blocked targets stay unverified.
function addLegacyResearch({legacy,byId,add}){
  for(const batch of legacy)for(const r of batch.records??[]){
    const record=byId.get(r.clinicId);if(!record||record.name!==r.name)throw new Error('Legacy asset institution mismatch: '+r.clinicId);
    record.researched=true;record.checkedAt=r.checkedAt??batch.checkedAt;
    // One summary covers the whole legacy investigation; it is not a per-query outcome.
    record.searches.push(...(r.searchQueries??[]).map(query=>({query})));
    if(typeof r.searchSummary==='string'&&r.searchSummary.trim())record.researchSummaries.push({summary:r.searchSummary,status:null,checkedAt:record.checkedAt??null});
    for(const [kind,ch]of Object.entries(r.channels??{})){
      if(!ch.url)continue;
      const verified=ch.status==='verified'&&ch.bodyVerified===true&&ch.identityVerified===true;
      const identity=verified?(r.facts??[]).filter(f=>['phone','address'].includes(f.field)).map(f=>({field:f.field,value:f.value,sourceUrl:f.sourceUrl??f.evidenceUrls?.[0]??ch.url})):[];
      // Recorded legacy verification sometimes supplies identity in prose only. That log is cited as what it
      // is (a research record), not dressed up as an address comparison.
      if(verified&&!identity.length)identity.push({field:'legacy_record',value:'기존 조사에서 기관명·주소/전화 대조 기록: '+(ch.notes??''),sourceUrl:ch.evidenceUrls?.[0]??ch.url});
      add(r.clinicId,{kind:({naverPlace:'naverMap',naverBooking:'booking'})[kind]??kind,url:ch.url,ownership:verified?'official':'candidate',bodyStatus:ch.bodyVerified===true?'read':ch.status==='blocked'?'blocked':'not_read',evidenceUrls:ch.evidenceUrls??[],identityEvidence:identity,notes:ch.notes??'',provenance:[{type:'legacy_research',checkedAt:ch.checkedAt??record.checkedAt}]},ch.checkedAt??record.checkedAt,2);
    }
  }
}
// Candidate homepages (found by automated web research) are promoted by code, never by the model: the crawler must have
// read the body and found this institution's phone number AND road address, on a page that lists at most two registered
// phone numbers (a directory or group page lists many). Anything else stays an unlinked candidate.
// Every collector output the inventory reads, with the sourceType assumed for rows that do not state one. The seed
// preparers and the status script derive their "already attempted" file lists from this map; the Python collector's
// RESULT_FILES mirrors it (test/crawl-result-files.test.mjs keeps them equal).
export const CRAWL_RESULT_FILES=Object.freeze({'national-homepages.json':'registered_homepage','discovered-homepages.json':'discovered_homepage','continuous-homepages.json':'discovered_homepage','candidate-homepages.json':'candidate_homepage'});
export const CANDIDATE_HOMEPAGE_MAX_DATASET_PHONES=2;
// Code-verified observations (homepage body matched, channels it links) outrank model-reported research assets, which
// enter at priority 3: with equal priority the newer checkedAt wins, so a later research run would otherwise demote a
// verified official/linked asset back to candidate. Only another code verification (same priority, newer) replaces one.
export const CODE_VERIFIED_PRIORITY=4;
export function candidateHomepageVerified(check,match){
  // Same shape as the Naver map rule: the institution name plus its phone number or its road address, read from
  // the page by code. Many clinic sites print the address only in an image or a map widget, so phone alone
  // may stand in for it; the dataset-phone count keeps directory and group pages out.
  return check?.sourceType==='candidate_homepage'&&check.status==='read'&&match?.name===true&&(match?.phone===true||match?.address===true)
    &&Number.isFinite(check.datasetPhoneCount)&&check.datasetPhoneCount<=CANDIDATE_HOMEPAGE_MAX_DATASET_PHONES;
}
// Crawler output is validated like every other asset source before it is stored or parsed; a malformed URL is skipped, never thrown.
// ---- Channels a verified homepage links to -------------------------------------------------------------------------
// The clinic's own homepage (body matched by candidateHomepageVerified) is the one place that can vouch for which
// blog, Instagram, YouTube, Kakao channel, booking or map page is the clinic's. We still never fetch the platform:
// the href is read from the verified HTML, reduced to the profile/channel/place it names, and surfaced as
// ownership 'linked' ("기관 페이지에서 연결"). Posts, videos, share dialogs and search links are not channels and stay
// candidates. A channel that several clinics' verified homepages all link is a brand or group channel, not a single
// clinic's, so it also stays a candidate.
export const LINKED_CHANNEL_MAX_CLINICS=2;
const SEGMENT=/^[A-Za-z0-9._-]+$/;
const NAVER_BLOG_RESERVED=new Set(['postview.naver','postlist.naver','prologue','guestbook','memo','rabbit','common','post','blogid']);
const FACEBOOK_RESERVED=new Set(['profile.php','sharer.php','share.php','sharer','share','dialog','people','pages','pg','groups','events','login','plugins','hashtag','watch','photo','photo.php','photos','video.php','videos','story.php','permalink.php','l.php','home.php','search','posts','notes','reel','reels','stories','marketplace','gaming','help','settings','messages','business','ads','privacy','policies','terms','about','legal','media','tr','public']);
const INSTAGRAM_RESERVED=new Set(['p','reel','reels','tv','explore','accounts','stories','direct','about','developer','legal']);
export function channelFromHref(raw){
  const url=assetUrl(raw);if(!url)return null;
  const u=new URL(url),h=u.hostname.replace(/^www\./,'').toLowerCase(),segs=u.pathname.split('/').filter(Boolean),kind=detectKind(url);
  const one=(host,reserved)=>segs.length>=1&&SEGMENT.test(segs[0])&&!reserved.has(segs[0].toLowerCase())?`https://${host}/${segs[0]}`:null;
  switch(kind){
    case 'naverBlog':{
      if(!/^(m\.)?blog\.naver\.com$/.test(h))return null;
      // PostView.naver?blogId=x&logNo=y → the blog x; blog.naver.com/x or /x/<post> → the blog x.
      const id=segs[0]?.toLowerCase()==='postview.naver'||segs[0]?.toLowerCase()==='postlist.naver'?u.searchParams.get('blogId'):segs[0];
      return id&&SEGMENT.test(id)&&!NAVER_BLOG_RESERVED.has(id.toLowerCase())?{kind,url:`https://blog.naver.com/${id}`}:null;
    }
    case 'instagram':{const c=h==='instagram.com'?one('www.instagram.com',INSTAGRAM_RESERVED):null;return c?{kind,url:c}:null;}
    case 'facebook':{const c=['facebook.com','m.facebook.com'].includes(h)?one('www.facebook.com',FACEBOOK_RESERVED):null;return c?{kind,url:c}:null;}
    case 'youtube':{
      if(!['youtube.com','m.youtube.com'].includes(h)||!segs.length)return null; // youtu.be and /watch are videos
      if(/^@[A-Za-z0-9._-]+$/.test(segs[0]))return {kind,url:`https://www.youtube.com/${segs[0]}`};
      if(['channel','c','user'].includes(segs[0])&&segs[1]&&SEGMENT.test(segs[1]))return {kind,url:`https://www.youtube.com/${segs[0]}/${segs[1]}`};
      return null;
    }
    case 'kakaoChannel':{const c=h==='pf.kakao.com'&&segs[0]&&/^_[A-Za-z0-9]+$/.test(segs[0])?`https://pf.kakao.com/${segs[0]}`:null;return c?{kind,url:c}:null;}
    case 'booking':{const id=bookingId(url);return id?{kind,url:`https://booking.naver.com/booking/13/bizes/${id}`}:null;}
    case 'naverMap':{const id=naverPlaceId(url);return id?{kind,url:`https://map.naver.com/p/entry/place/${id}`}:null;}
    case 'kakaoMap':{const id=h==='place.map.kakao.com'&&segs.length===1&&/^[1-9]\d*$/.test(segs[0])?segs[0]:h==='map.kakao.com'&&segs[0]==='link'&&segs[1]==='map'&&/^[1-9]\d*$/.test(segs[2]??'')?segs[2]:null;return id?{kind,url:`https://place.map.kakao.com/${id}`}:null;}
    default:return null; // website, blog, googleMap, linkHub, other: no channel identity to vouch for
  }
}
// Which channels every verified homepage links, counted by distinct institution, so a shared one can be held back.
function linkedChannelClinicCounts(results){
  const clinicsByChannel=new Map();
  for(const check of results??[]){
    if(check.status!=='read')continue;
    for(const id of check.clinicIds??[]){
      if(!candidateHomepageVerified(check,check.matches?.[id]))continue;
      for(const a of check.links??[]){const c=channelFromHref(a?.url);if(!c)continue;if(!clinicsByChannel.has(c.url))clinicsByChannel.set(c.url,new Set());clinicsByChannel.get(c.url).add(id);}
    }
  }
  return new Map([...clinicsByChannel].map(([url,ids])=>[url,ids.size]));
}
function addHomepageScans({crawl,byId,add}){
  const channelClinics=linkedChannelClinicCounts(crawl?.results);
  for(const check of crawl?.results??[]){
    for(const id of check.clinicIds??[])if(!byId.has(id))throw new Error('Unknown crawler clinic '+id);
    const checkUrl=assetUrl(check.url);if(!checkUrl)continue;const finalUrl=assetUrl(check.finalUrl)??checkUrl;
    for(const id of check.clinicIds??[]){
      const r=byId.get(id);const match=check.matches?.[id]??{},sourceType=check.sourceType??'registered_homepage';
      r.homepageChecks.push({url:checkUrl,finalUrl,status:check.status,httpStatus:check.httpStatus??null,checkedAt:check.checkedAt,bodySha256:check.bodySha256??null,sourceType,matches:{...match}});
      if(check.status!=='read')continue;
      const verified=candidateHomepageVerified(check,match)&&detectKind(checkUrl)==='website',matched=match.name&&match.phone,proof=[];
      if(match.name)proof.push({field:'name',value:r.name,sourceUrl:finalUrl});if(match.phone)proof.push({field:'phone',value:r.phone,sourceUrl:finalUrl});
      if(verified&&match.address)proof.push({field:'address',value:r.address,sourceUrl:finalUrl});
      if(verified)add(id,{url:checkUrl,kind:'website',ownership:'official',bodyStatus:'read',evidenceUrls:[finalUrl],identityEvidence:proof,notes:'자동 발굴 후보 홈페이지의 본문에서 기관명과 '+(match.phone&&match.address?'전화번호·도로명 주소':match.phone?'전화번호':'도로명 주소')+'를 공공 원자료와 코드로 대조했습니다. 페이지에 나타난 다른 등록기관 전화는 '+CANDIDATE_HOMEPAGE_MAX_DATASET_PHONES+'개 이하입니다. 모델 판단이 아닌 문자열 대조이며 현재 운영 상태를 확정하지 않습니다.',provenance:[{type:'candidate_homepage_verification',sourceType,bodySha256:check.bodySha256??null,matches:{...match},datasetPhoneCount:check.datasetPhoneCount,hostClinicCount:check.hostClinicCount??null,checkedAt:check.checkedAt}]},check.checkedAt,CODE_VERIFIED_PRIORITY);
      else add(id,{url:checkUrl,kind:detectKind(checkUrl),ownership:'candidate',bodyStatus:'read',evidenceUrls:[finalUrl],identityEvidence:proof,notes:matched?'본문에서 이름·전화 문자열을 자동 대조했습니다. 수동 귀속 검토 전입니다.':'홈페이지 HTML은 수신했으나 기관 귀속은 미확인입니다.',provenance:[{type:'homepage_scan',sourceType,bodySha256:check.bodySha256}]},check.checkedAt,1);
      // A parked, unrelated or directory page must not donate its social accounts to the clinic. Candidate homepages
      // donate hrefs only once the page itself passed the verification above.
      const donateLinks=sourceType==='candidate_homepage'?verified:(match.name||match.phone);
      if(donateLinks)for(const a of check.links??[]){
        const channel=verified?channelFromHref(a?.url):null,shared=channel?(channelClinics.get(channel.url)??0)>LINKED_CHANNEL_MAX_CLINICS:false;
        if(channel&&!shared){
          // The verified homepage names this profile/channel/place as its own. The platform page itself is not read.
          add(id,{url:channel.url,kind:channel.kind,ownership:'linked',bodyStatus:'not_read',evidenceUrls:[finalUrl],identityEvidence:[...proof,{field:'officialLink',value:'기관명과 전화·주소가 대조된 홈페이지 HTML이 연결한 채널. 원래 href: '+a.url,sourceUrl:finalUrl}],notes:'본문·기관 대조를 통과한 홈페이지가 직접 연결한 채널입니다. 채널 페이지 본문은 읽지 않았으며 현재 운영 여부는 확인하지 않습니다.',provenance:[{type:'verified_homepage_channel',sourceType,href:a.url,bodySha256:check.bodySha256??null,linkedByClinics:channelClinics.get(channel.url)??1,checkedAt:check.checkedAt}]},check.checkedAt,CODE_VERIFIED_PRIORITY);
          continue;
        }
        add(id,{...a,ownership:'candidate',bodyStatus:'not_read',evidenceUrls:[finalUrl],identityEvidence:[...proof,{field:'officialLink',value:verified?'전화·주소가 대조된 홈페이지 HTML의 href. 운영 주체 수동 확인 전.':'기관명 또는 전화 문자열이 있는 홈페이지 HTML의 href. 운영 주체 수동 확인 전.',sourceUrl:finalUrl}],notes:shared?'홈페이지의 실제 외부 링크이지만 '+(channelClinics.get(channel.url))+'개 기관의 검증된 홈페이지가 같은 채널을 연결해 특정 기관의 채널로 보지 않습니다(브랜드·그룹 채널 가능). 수동 확인 전입니다.':'홈페이지의 실제 외부 링크입니다. 자동 수집 후보이며 기관 귀속과 대상 본문은 수동 확인 전입니다.',provenance:[{type:'homepage_href',sourceType,bodySha256:check.bodySha256,...(shared?{sharedByClinics:channelClinics.get(channel.url)}:{})}]},check.checkedAt,1);
      }
    }
  }
}
function addResearchBatches({batches,byId,bookingCaptures,add,maps}){
  for(const batch of batches)for(const r of batch.records??[]){
    const record=byId.get(r.clinicId);if(!record||record.name!==r.name)throw new Error('Asset institution mismatch: '+r.clinicId);
    record.researched=record.researched||r.researched!==false;
    const checkedAt=r.checkedAt??batch.checkedAt??null;
    if(checkedAt&&(!record.checkedAt||Date.parse(checkedAt)>Date.parse(record.checkedAt)))record.checkedAt=checkedAt;
    record.searches.push(...(r.searches??[]));
    if(typeof r.researchSummary==='string'&&r.researchSummary.trim())record.researchSummaries.push({summary:r.researchSummary,status:r.researchStatus??null,checkedAt});
    // Directory discovery provides candidates, never a replacement for a body check.
    for(const a of r.assets??[]){if(batch.sourceType==='naver_booking_browser_capture')bookingCaptures.push({clinicId:r.clinicId,asset:a,checkedAt});else add(r.clinicId,a,checkedAt,r.researched===false?1:3);}
    for(const o of r.naverPlaceObservations??[]){const url=assetUrl(o.sourceUrl);if(!url||!['map.naver.com','m.place.naver.com','pcmap.place.naver.com'].includes(new URL(url).hostname))throw new Error('Naver observation must use actual Naver Place URL');if(o.bodyStatus!=='read'&&Object.keys(o.fields??{}).length)throw new Error('Unread Naver page cannot supply observed fields');record.naverPlaceObservations.push({...o,...(batch.sourceType?{sourceType:batch.sourceType}:{}),sourceUrl:url,fields:o.fields??{}});
      if(o.bodyStatus!=='read')continue;
      const f=o.fields??{},nameMatch=String(f.name??'').replace(/\s/g,'')===record.name.replace(/\s/g,''),sameJurisdiction=Boolean(jurisdiction(f.address)&&jurisdiction(f.address)===jurisdiction(record.address)),phoneMatch=Boolean(digits(f.phone)&&digits(f.phone)===digits(record.phone)),addressMatch=Boolean(sameJurisdiction&&roadKey(f.address)&&roadKey(f.address)===roadKey(record.address));
      const nameVariantReviewed=o.identityReview?.confirmed===true&&typeof o.identityReview.reason==='string'&&o.identityReview.reason.trim().length>0;
      const matched=(nameMatch&&((phoneMatch&&(!f.address||sameJurisdiction))||addressMatch))||(nameVariantReviewed&&sameJurisdiction&&(phoneMatch||addressMatch)),proof=[];
      const stored=record.naverPlaceObservations.at(-1);stored.identityMatch=matched;stored.identityComparison={nameMatch,nameVariantReviewed,phoneMatch,addressMatch,sameJurisdiction};
      if(nameMatch||nameVariantReviewed)proof.push({field:'name',value:f.name,sourceUrl:url});if(phoneMatch)proof.push({field:'phone',value:f.phone,sourceUrl:url});if(addressMatch)proof.push({field:'address',value:f.address,sourceUrl:url});
      // A matched Place body can refresh the same map URL previously verified only as a homepage link.
      const linkedMap=maps.get(r.clinicId).get(key({kind:'naverMap',url}));
      const verifiedLink=linkedMap?.sourcePriority===CODE_VERIFIED_PRIORITY&&linkedMap.provenance?.some(p=>p.type==='verified_homepage_channel');
      add(r.clinicId,{kind:'naverMap',url,ownership:matched?'official':'candidate',bodyStatus:'read',evidenceUrls:[url],identityEvidence:proof,notes:matched?'네이버지도 공개 본문의 기관명과 전화 또는 같은 지역의 도로명·건물번호를 공공 원자료와 대조했습니다.'+(nameVariantReviewed?' 명칭 표기 차이 검토: '+o.identityReview.reason:''):'네이버지도 본문 관찰. 기관명·주소/전화 자동 일치 조건은 충족하지 않아 귀속 후보를 유지합니다.'},o.checkedAt??record.checkedAt,matched?(verifiedLink?CODE_VERIFIED_PRIORITY:3):2);

    }
  }
}
// Owner-only captures may explicitly refer to an already identified observation.
// A reference links the same Place; it does not claim that its old facts were read again.
function resolveIdentityReferences({byId,maps}){
  for(const record of byId.values()){
    const active=currentNaverPlaceObservations({...record,assets:[...maps.get(record.clinicId).values()]});
    const observations=record.naverPlaceObservations.filter(o=>active.some(a=>a.sourceUrl===o.sourceUrl&&a.checkedAt===o.checkedAt)).toSorted((a,b)=>Date.parse(a.checkedAt)-Date.parse(b.checkedAt));
    for(const observation of observations){
      const reference=observation.identityReference;if(observation.bodyStatus!=='read'||observation.identityMatch===true||!reference||!dated(observation.checkedAt)||!dated(reference.checkedAt))continue;
      if(naverPlaceId(observation.sourceUrl)!==naverPlaceId(reference.sourceUrl)||Date.parse(reference.checkedAt)>=Date.parse(observation.checkedAt))continue;
      const fields=observation.fields??{},comparison=observation.identityComparison??{};
      if(fieldPresent(fields.name)&&!comparison.nameMatch&&!comparison.nameVariantReviewed||fieldPresent(fields.address)&&!comparison.addressMatch||fieldPresent(fields.phone)&&!comparison.phoneMatch)continue;
      const proof=observations.find(o=>o!==observation&&o.bodyStatus==='read'&&o.identityMatch===true&&o.sourceUrl===naverPlaceSourceUrl(reference.sourceUrl)&&Date.parse(o.checkedAt)===Date.parse(reference.checkedAt));
      if(!proof)continue;
      observation.identityMatch=true;observation.identityComparison={...comparison,referenceMatch:true};
    }
  }
}
// Materialize displayed links after explicit same-Place references are resolved.
function materializeDisplayedLinks({byId,maps,add}){
  for(const record of byId.values())for(const observation of record.naverPlaceObservations){
    if(observation.bodyStatus!=='read')continue;
    const fields=observation.fields??{},comparison=observation.identityComparison??{},proof=[];
    if(comparison.nameMatch||comparison.nameVariantReviewed)proof.push({field:'name',value:fields.name,sourceUrl:observation.sourceUrl});
    if(comparison.phoneMatch)proof.push({field:'phone',value:fields.phone,sourceUrl:observation.sourceUrl});
    if(comparison.addressMatch)proof.push({field:'address',value:fields.address,sourceUrl:observation.sourceUrl});
    const displayed=[...(observation.observedChannelLinks??[]),...['website','naverBlog','blog','youtube','instagram','facebook','booking','kakaoChannel'].map(field=>({kind:field,url:fields[field],sourceUrl:observation.fieldSources?.[field]??observation.sourceUrl,checkedAt:observation.fieldCheckedAt?.[field]??observation.checkedAt}))],seen=new Set();
    for(const link of displayed){
      if(typeof link.url!=='string'||!/^https?:\/\//i.test(link.url))continue;
      const url=assetUrl(link.url),sourceUrl=naverPlaceSourceUrl(link.sourceUrl??observation.sourceUrl),checkedAt=link.checkedAt??observation.checkedAt;
      if(!url||!sourceUrl||!dated(checkedAt)||naverPlaceId(sourceUrl)!==naverPlaceId(observation.sourceUrl))continue;
      const kind=link.kind==='website'||!Object.hasOwn(KINDS,link.kind)?detectKind(url):link.kind;
      if(kind==='naverMap'&&naverPlaceId(url)!==naverPlaceId(observation.sourceUrl))continue;
      const assetKey=key({kind,url});if(seen.has(assetKey))continue;seen.add(assetKey);
      const previous=maps.get(record.clinicId).get(assetKey);
      const priority=previous&&(['official','third_party'].includes(previous.ownership)||previous.ownership==='linked'&&(['read','blocked'].includes(previous.bodyStatus)||observation.identityMatch!==true))?1:3;
      add(record.clinicId,{kind,url,label:link.label,ownership:observation.identityMatch===true?'linked':'candidate',bodyStatus:'not_read',evidenceUrls:[sourceUrl],identityEvidence:[...proof,{field:'officialLink',value:'네이버지도 공개 화면에 실제 표시된 URL',sourceUrl}],notes:'네이버지도 표시 URL을 수록했습니다. 대상 사이트 본문 확인은 별도 상태로 기록합니다.',provenance:[{type:'naver_displayed_link',sourceUrl,checkedAt}]},checkedAt,priority);
    }
  }
}
// Booking body captures supplement a current verified link, never its ownership.
function applyBookingCaptures({bookingCaptures,maps}){
  for(const {clinicId,asset:raw,checkedAt} of bookingCaptures){
    const url=naverBookingSourceUrl(raw.url),reference=raw.ownershipReference;
    if(raw.kind!=='booking'||!url||!reference||!['official','linked'].includes(reference.ownership)||!dated(reference.checkedAt)||bookingId(reference.url)!==bookingId(url))continue;
    const map=maps.get(clinicId),assetKey=key({kind:'booking',url}),current=map.get(assetKey);
    if(!current||!['official','linked'].includes(current.ownership)||bookingId(current.url)!==bookingId(url))continue;
    const captureTime=raw.checkedAt??checkedAt;
    if(!dated(captureTime)||Date.parse(reference.checkedAt)>Date.parse(captureTime))continue;
    const content=raw.bodyStatus==='read'&&(!raw.publisherContentStatus||raw.publisherContentStatus==='read')?bookingPublisherContent({...raw,ownership:current.ownership}):null;
    const checks=(raw.bodyChecks??[{sourceUrl:raw.publisherContent?.sourceUrl??url,checkedAt:captureTime,bodyStatus:raw.bodyStatus}]).flatMap(check=>{
      const sourceUrl=naverBookingSourceUrl(check.sourceUrl);
      if(!sourceUrl||bookingId(sourceUrl)!==bookingId(url)||!dated(check.checkedAt)||!['read','blocked','not_read'].includes(check.bodyStatus)||Date.parse(check.checkedAt)<Date.parse(reference.checkedAt)||Date.parse(check.checkedAt)>Date.parse(captureTime))return [];
      const publisherContentStatus=check.publisherContentStatus??raw.publisherContentStatus??(content?'read':'incomplete');
      const contentKind=check.contentKind??raw.contentKind??content?.contentKind;
      if(!bookingContentScope({sourceUrl,contentKind}))return [];
      if(!['read','not_displayed','incomplete'].includes(publisherContentStatus))return [];
      if(check.bodyStatus==='read'&&publisherContentStatus==='read'&&(!content||bookingContentScope({sourceUrl,contentKind})!==bookingContentScope(content)||content.sourceUrl!==sourceUrl||Date.parse(content.checkedAt)!==Date.parse(check.checkedAt)))return [];
      if(check.bodyStatus==='read'&&raw.bodyStatus!=='read')return [];
      if(check.bodyStatus!=='read'&&publisherContentStatus!=='incomplete')return [];
      return [{...check,...(contentKind?{contentKind}:{}),...(raw.captureMetadata?{captureMetadata:raw.captureMetadata}:{}),publisherContentStatus,sourceUrl,sourceType:'naver_booking_browser_capture'}];
    });
    if(!checks.length)continue;
    // The same check written with 'Z' and '+09:00' is one check: dedupe on the instant, not the string.
    const bodyChecks=[...new Map([...bookingBodyChecks(current),...checks].map(check=>[JSON.stringify([bookingContentScope(check),check.sourceUrl,Date.parse(check.checkedAt),check.bodyStatus]),check])).values()].sort((a,b)=>Date.parse(a.checkedAt)-Date.parse(b.checkedAt));
    const publisherContents=bookingPublisherContents({...current,bodyStatus:'read',publisherContent:null,publisherContents:[...bookingPublisherContents(current),...(content&&checks.some(check=>check.bodyStatus==='read')?[content]:[])]});
    const publisherContent=publisherContents.toSorted((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt))[0]??null;
    const newest=bodyChecks.at(-1),readDates=[...(current.bodyStatus==='read'&&dated(current.checkedAt)?[current.checkedAt]:[]),...bodyChecks.filter(check=>check.bodyStatus==='read').map(check=>check.checkedAt)].sort((a,b)=>Date.parse(a)-Date.parse(b));
    const updateFailure=current.bodyStatus==='not_read'||!dated(current.checkedAt)||Date.parse(newest.checkedAt)>=Date.parse(current.checkedAt);
    const bodyStatus=readDates.length?'read':updateFailure?newest.bodyStatus:current.bodyStatus,bodyCheckedAt=readDates.at(-1)??(updateFailure?newest.checkedAt:current.checkedAt);
    map.set(assetKey,{...current,bodyStatus,checkedAt:bodyCheckedAt,bodyChecks,publisherContents,publisherContentStatus:newest.publisherContentStatus,ownershipReference:{...reference},ownershipEvidenceAt:current.ownershipEvidenceAt??reference.checkedAt,...(publisherContent?{publisherContent}:{}),provenance:[...(current.provenance??[]),{type:'booking_browser_body_capture',sourceUrl:checks.at(-1).sourceUrl,checkedAt:captureTime}]});
  }
}
// Apply body-read evidence only after all curated ownership decisions have won.
// Newest successful checks go first so file order cannot choose an older body.
function applyHomepageBodyChecks({crawl,maps}){
  const bodyChecks=(crawl?.results??[]).filter(c=>c.status==='read'&&Number.isFinite(Date.parse(c.checkedAt))).toSorted((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
  for(const check of bodyChecks){
    const url=assetUrl(check.url),finalUrl=assetUrl(check.finalUrl??check.url);
    if(!url||!finalUrl||detectKind(url)!=='website')continue;
    for(const id of check.clinicIds??[]){
      const match=check.matches?.[id]??{};if(match.name!==true&&match.phone!==true)continue;
      const assets=maps.get(id),assetKey=key({kind:'website',url}),asset=assets?.get(assetKey);
      if(!asset||asset.ownership!=='linked'||asset.bodyStatus==='read')continue;
      const previousTime=Date.parse(asset.checkedAt);
      if(Number.isFinite(previousTime)&&Date.parse(check.checkedAt)<=previousTime)continue;
      assets.set(assetKey,{...asset,bodyStatus:'read',checkedAt:check.checkedAt,provenance:[...(asset.provenance??[]),{type:'homepage_body_check',sourceType:check.sourceType??'registered_homepage',sourceUrl:finalUrl,checkedAt:check.checkedAt,bodySha256:check.bodySha256??null,matches:{...match}}]});
    }
  }
}
// The inventory is a pure function of its inputs: identical inputs must give identical bytes, so the
// generation time is the newest checkedAt found anywhere in the inputs (else observedAt), not the wall clock.
// Link policy, decided once per asset: an unreviewed candidate gets no outbound link anywhere on the site.
// Directory-matched Naver map candidates were matched by code against a public listing (name + same-jurisdiction road),
// not produced by a model, so they stay linkable; anything also touched by automated web research does not.
export const directoryMapCandidate=a=>a.kind==='naverMap'&&(a.provenance??[]).some(p=>p?.type==='third_party_directory_discovery')&&!(a.provenance??[]).some(p=>p?.type==='automated_web_research');
export const linkableAsset=a=>!(a.ownership==='candidate'&&!directoryMapCandidate(a));
function latestInputInstant(inputs){
  let latest=-Infinity;
  const visit=value=>{
    if(Array.isArray(value)){for(const item of value)visit(item);return;}
    if(!value||typeof value!=='object')return;
    for(const [k,v] of Object.entries(value)){if(k==='checkedAt'){const t=instant(v);if(t>latest)latest=t;}else visit(v);}
  };
  visit(inputs);
  return latest;
}
function finalizeInventory({clinics,snapshotDate,observedAt,batches,legacy,crawl,byId,maps}){
  const records=[...byId.values()];for(const r of records){r.assets=[...maps.get(r.clinicId).values()].sort((a,b)=>Object.keys(KINDS).indexOf(a.kind)-Object.keys(KINDS).indexOf(b.kind)||({official:0,linked:1,registered:2,candidate:3,third_party:4}[a.ownership]-{official:0,linked:1,registered:2,candidate:3,third_party:4}[b.ownership])||a.url.localeCompare(b.url,'ko'));for(const a of r.assets)a.linkable=linkableAsset(a);r.assetCount=r.assets.filter(a=>a.ownership!=='third_party').length;r.confirmedCount=r.assets.filter(a=>['official','linked'].includes(a.ownership)).length;}
  const assets=records.flatMap(r=>r.assets),naverViews=new Map(records.map(r=>[r.clinicId,buildNaverFieldView(r)]));
  const summary={total:records.length,byType:Object.fromEntries(['41','51'].map(t=>[institutionType(t),records.filter(r=>r.typeCode===t).length])),registeredWebsiteFields:records.filter(r=>r.registeredWebsite).length,validRegisteredUrls:clinics.filter(c=>assetUrl(c.website)).length,withAssets:records.filter(r=>r.assetCount>0).length,withoutAssets:records.filter(r=>!r.assetCount).length,manuallyResearched:records.filter(r=>r.researched).length,assetCount:assets.length,byKind:Object.fromEntries(Object.keys(KINDS).map(k=>[k,assets.filter(a=>a.kind===k).length])),byOwnership:Object.fromEntries(Object.keys(OWNERSHIP).map(k=>[k,assets.filter(a=>a.ownership===k).length])),naverInspected:records.filter(r=>r.naverPlaceObservations.length).length,naverRead:records.filter(r=>r.naverPlaceObservations.some(o=>o.bodyStatus==='read')).length,naverMatched:records.filter(r=>r.naverPlaceObservations.some(o=>o.identityMatch===true)).length,naverWithFields:records.filter(r=>r.naverPlaceObservations.some(o=>o.bodyStatus==='read'&&Object.keys(o.fields).length)).length,naverFieldCoverage:Object.fromEntries(['address','phone','hours','website','amenities','parking','description','representativeKeywords','directions'].map(field=>[field,records.filter(r=>naverViews.get(r.clinicId)?.fields.some(entry=>entry.key===field&&entry.status==='read')).length])),homepageUrlsChecked:crawl?.results?.length??0,homepageHtmlRead:crawl?.results?.filter(r=>r.status==='read').length??0};
  const latest=latestInputInstant({batches,legacy,crawl});
  const generatedAt=Number.isFinite(latest)?new Date(latest).toISOString():dated(observedAt)?new Date(Date.parse(observedAt)).toISOString():null;
  return {schemaVersion:1,snapshotDate,observedAt,generatedAt,summary,records};
}
const INVENTORY_PHASES=[addRegisteredWebsites,addLegacyResearch,addHomepageScans,addResearchBatches,resolveIdentityReferences,materializeDisplayedLinks,applyBookingCaptures,applyHomepageBodyChecks];
export function buildAssetInventory(clinics,options={}){
  const context=createInventoryContext(clinics,options);
  for(const phase of INVENTORY_PHASES)phase(context);
  return finalizeInventory(context);
}
// Public channel pages read by scripts/collect-channel-observations.py. One fetchable page per channel root, or null
// for URLs that are not a channel root the collector reads (posts, videos, search pages, other hosts).
export const CHANNEL_OBSERVATION_FILE='channel-observations.json';
export function channelPage(kind,raw){
  let u;try{u=new URL(raw);}catch{return null;}
  const host=u.hostname.replace(/^(www|m)\./,'').toLowerCase(),parts=u.pathname.split('/').filter(Boolean);
  if(kind==='naverBlog'){
    if(host!=='blog.naver.com')return null;
    const id=u.searchParams.get('blogId')||(parts[0]&&!/\.(naver|nhn)$/i.test(parts[0])?parts[0]:null);
    return id&&/^[A-Za-z0-9_-]{2,40}$/.test(id)?{key:'naverBlog:'+id.toLowerCase(),fetchUrl:'https://m.blog.naver.com/'+id}:null;
  }
  if(kind==='youtube'){
    if(host!=='youtube.com')return null;
    let base=null;
    if(parts[0]?.startsWith('@'))base='/'+parts[0];
    else if(['channel','c','user'].includes(parts[0])&&parts[1])base='/'+parts[0]+'/'+parts[1];
    return base?{key:'youtube:'+decodeURIComponent(base).toLowerCase(),fetchUrl:'https://www.youtube.com'+base+'/videos'}:null;
  }
  if(kind==='kakaoChannel'){
    if(host!=='pf.kakao.com'||!/^_[A-Za-z0-9]+$/.test(parts[0]??''))return null;
    return {key:'kakaoChannel:'+parts[0],fetchUrl:'https://pf.kakao.com/'+parts[0]};
  }
  return null;
}
// Only these counts leave the collector's file. Channel names and nicknames are kept there for identity review and
// are never attached: they often carry a dentist's personal name. Kakao keeps only whether the page still exists.
export const CHANNEL_PUBLIC_FIELDS=Object.freeze({naverBlog:['postCount','neighborCount','totalVisitorCount'],youtube:['subscriberText','subscriberCount','videoText','videoCount','latestUploadAge'],kakaoChannel:[]});
// 'empty' (a Kakao page with a blank name) is left out: it does not tell a closed channel from an unnamed one.
const CHANNEL_SHOWN_STATUS=new Set(['read','not_found','no_posts']);
const CHANNEL_CONFIRMED=new Set(['official','linked','registered']);
export function attachChannelObservations(inventory,observations){
  const byKey=new Map();
  for(const o of observations?.results??[]){
    if(!CHANNEL_SHOWN_STATUS.has(o?.status)||!Number.isFinite(Date.parse(o.checkedAt))||!Object.hasOwn(CHANNEL_PUBLIC_FIELDS,o.kind))continue;
    const previous=byKey.get(o.key);if(previous&&Date.parse(previous.checkedAt)>=Date.parse(o.checkedAt))continue;
    byKey.set(o.key,o);
  }
  let attached=0;
  for(const record of inventory.records)for(const asset of record.assets){
    if(!CHANNEL_CONFIRMED.has(asset.ownership))continue;
    const page=channelPage(asset.kind,asset.url),o=page&&byKey.get(page.key);if(!o)continue;
    const fields=Object.fromEntries(CHANNEL_PUBLIC_FIELDS[o.kind].filter(k=>o.fields?.[k]!=null).map(k=>[k,o.fields[k]]));
    asset.channelObservation={status:o.status,checkedAt:o.checkedAt,sourceUrl:o.fetchUrl,...(o.status==='read'?{fields}:{})};
    attached++;
  }
  const seen=[...byKey.values()],count=s=>seen.filter(o=>o.status===s).length;
  inventory.summary.channelObservations={attached,read:count('read'),notFound:count('not_found'),noPosts:count('no_posts'),checkedAt:seen.map(o=>o.checkedAt).sort().at(-1)??null};
  return inventory;
}
export function loadAssetInventory(root,data){
  const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
  const dir=path.join(root,'data/assets');const batches=fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>/^yangju-\d+\.json$/.test(f)||/^uijeongbu-web-[a-z]+\d*\.json$/.test(f)||/^national-web-[a-z]+\d*\.json$/.test(f)||/^naver-national-(?:\d+|discovery|owner-\d+)\.json$/.test(f)||/^naver-yangju-(?:owner|booking)-\d+\.json$/.test(f)||f==='naver-browser.json').sort().map(f=>read('data/assets/'+f)):[];
  const researchDir=path.join(root,'data/research');const legacy=fs.existsSync(researchDir)?fs.readdirSync(researchDir).filter(f=>/^yangju-\d+\.json$/.test(f)).sort().map(f=>read('data/research/'+f)):[];
  const defaultSourceType=CRAWL_RESULT_FILES;
  const results=Object.entries(defaultSourceType).flatMap(([file,sourceType])=>fs.existsSync(path.join(dir,file))?(read('data/assets/'+file).results??[]).map(check=>({...check,sourceType:check.sourceType??sourceType})):[]);
  const inventory=buildAssetInventory(data.clinics,{...data,batches,legacy,crawl:{results}});
  const channelFile=path.join(dir,CHANNEL_OBSERVATION_FILE);
  return fs.existsSync(channelFile)?attachChannelObservations(inventory,read('data/assets/'+CHANNEL_OBSERVATION_FILE)):inventory;
}
