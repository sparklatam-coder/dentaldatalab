# 검색 노출 기술 정책

## 빌드 선택

기본 빌드는 전체 `noindex,nofollow` 검토본이다. 공공정보 검색 노출은 아래 환경변수로 별도 활성화한다.

```sh
DDL_SEO_PUBLIC=1 SITE_ORIGIN=https://dentaldatalab.com npm run build:cloudflare
```

`DDL_SEO_PUBLIC`은 전면 서비스 출시 완료를 뜻하지 않는다. `DDL_PRODUCTION=1`의 기존 `DDL_LAUNCH_REVIEWED=YES` 검사는 그대로 유지한다. 운영자·정정 채널의 준비 상태와 수집 한계도 계속 표시한다. 질문 100개는 의료진 검토 전 초안으로 남는다.

## 공개 범위

홈, 치과 상세, 지역 목록, 공공데이터 리포트, 출처·데이터, 처리 기준, 정보 읽기 가이드, 서비스 소개, 에셋 목록과 검색 출처 설명에 `index,follow`를 적용한다.

치료 질문 초안, 검색 도구, 비교함, 정정 메모, 내부 검증 현황, 개인정보 안내와 오류 문서는 `noindex,follow`로 유지하고 공개 sitemap에서 제외한다. 기관별 JSON, HTML 묶음과 다운로드 근거 자료에는 HTTP `X-Robots-Tag: noindex, nofollow`도 적용한다. 서버에서 원래 HTML을 응답하므로 검색 로봇이 상세 내용을 읽기 위해 JavaScript를 실행할 필요가 없다.

공개 모드 robots.txt는 HTML 수집을 허용한다. `noindex` 문서를 robots.txt로 함께 차단하면 검색 로봇이 해당 지시를 읽지 못하므로, 의료 초안 등을 robots.txt에서 차단하지 않는다. 내부 HTML 묶음 경로만 수집 제외한다.

## 대표 주소와 구조화 데이터

`SITE_ORIGIN`은 경로·인증정보·query·fragment 없는 HTTPS origin만 받는다. canonical, Open Graph URL, sitemap과 구조화 데이터가 같은 origin을 사용한다. 별도 호스트(pages.dev, www 등)의 실제 대표 도메인 이동은 호스팅에서 설정하고 HTTP 응답으로 검증해야 한다.

`DDL_SEO_PUBLIC=1`인 compact 빌드는 primary `dentaldatalab.pages.dev`의 동적 상세 URL을 대표 도메인으로 301 이동한다. 경로와 query를 유지하며, preview hash/branch 호스트는 이동시키지 않는다. 프로젝트명이 다르면 `DDL_PAGES_HOST`를 primary `project.pages.dev`로 지정한다. 정적 파일은 Pages `_headers`의 호스트별 규칙으로 primary 및 preview `pages.dev` 모두 noindex 처리한다. 동적 preview HTML도 HTTP noindex를 유지한다.

사이트 전체 primary `pages.dev` 301은 계정의 Bulk Redirects로 별도 설정한다. Pages `_redirects`의 source에는 도메인 수준 조건이 지원되지 않아 full URL source 규칙을 넣지 않는다. 전체 요청을 Worker로 보내지 않으므로 정적 페이지가 Functions 요청 한도를 사용하지 않는다. Bulk Redirects를 아직 연결하지 않은 정적 primary URL은 noindex와 대표 도메인 canonical로 중복 색인을 억제한다.

각 HTML은 WebSite 및 WebPage JSON-LD를 제공한다. 치과 상세는 WebPage의 `mainEntity`로 Dentist 등록정보를 가리킨다. Dentist의 `mainEntityOfPage`는 정보 페이지이며, 이 디렉터리 주소를 해당 치과의 공식 홈페이지 URL로 표시하지 않는다. 진료 성과, 후기 평점, 확인되지 않은 가격이나 영업시간을 구조화 데이터로 만들지 않는다.

치과병원(종별코드 41) 상세의 Dentist에만 `hospitalSchemaExtras`(`scripts/hospital-profile.mjs`)가 속성을 더한다. `additionalProperty`로 종별·치과전문의 등록 수·콘빔CT 등록 수·자료 기준일을 싣되 미확인 수는 0으로 쓰지 않고 항목을 빼며, `medicalSpecialty`는 `https://schema.org/Dentistry`다. `url`은 본문·기관 대조(`official`)를 통과한 활성 홈페이지가 정확히 1개일 때만 넣고, `sameAs`에는 `official`·`linked` 채널 중 기관을 식별하는 페이지(홈페이지·지도·블로그·SNS·카카오 채널)만 넣으며 예약·채팅·링크 모음과 여러 기관에 귀속된 주소는 뺀다. `openingHours`·`foundingDate`·`priceRange`·`aggregateRating`·`review`와 병원이 직접 확인한 정보(`data/content/hospital-confirmed.json`)는 구조화 데이터로 만들지 않는다. 속성의 유효성은 2026-11-26에 schema.org 문서로 확인했다.

sitemap에는 색인 대상의 대표 URL만 넣는다. 공식 자료 기준일이나 매 빌드 시각을 모든 문서의 수정일로 오인하지 않도록 `lastmod`는 생략한다. 실제 내용별 변경 이력을 관리하게 되면 그 날짜를 사용할 수 있다.

## 기존 목록·상세 콘텐츠 개선

기존 지역 경로와 기관 경로를 유지하면서 시도·시군구 첫 목록에 같은 분기 자료의 치과의원·치과병원 수, 치과전문의 1명 이상 등록 수, 유효한 시작·종료 시간쌍 수를 직접 집계한다. 전문의 미확인은 0명 등록과 구분하고, 자료 기준일·수록 범위·현재 운영 미확인을 함께 표시한다. 시간 유효성은 공공데이터 리포트의 `hasValidHours`와 같은 함수를 사용한다. 새로운 치료·동네 키워드용 대량 페이지는 만들지 않는다. 단, 아래 ‘조건별 지역 페이지’는 2026-11-26 사용자 결정으로 품질 기준을 두고 예외로 둔다.

기관 제목은 기관명을 먼저 쓰고 원자료의 지역·읍면동으로 구분한다. 설명은 실제 주소, 형식이 확인되는 신고 전화, 전문의 등록 수 및 기준일을 사용한다. 전화 형식 확인은 현재 연결 여부의 검증을 뜻하지 않으며, 홈페이지·진료시간의 출처 구분을 유지한다. 확인되지 않은 평가·가격·시술 전문성·후기를 설명에 추가하지 않는다.

시군구 페이지의 설명은 해당 페이지에서 실제 표시하는 가나다순 범위와 첫·마지막 기관명으로 구분한다. 2페이지 이상은 시군구 첫 목록으로 연결하는 breadcrumb와 통계 링크를 제공한다. 페이지 이동은 실제 `href`가 있는 이전·다음·번호 링크로 만들고, 현재 페이지와 이동 목적을 접근성 이름으로 표시한다. 상세 페이지에도 해당 시군구·시도 및 원래 정보 섹션으로 향하는 내부 링크를 제공한다.

관련 근거는 [Google 제목 링크](https://developers.google.com/search/docs/appearance/title-link), [Google 설명 문구](https://developers.google.com/search/docs/appearance/snippet), [Google 크롤링 가능한 링크](https://developers.google.com/search/docs/crawling-indexing/links-crawlable), [네이버 사이트 제작 가이드](https://searchadvisor.naver.com/guide/seo-basic-create)다. 구체적이고 해당 문서 내용에 맞는 제목·설명, 실제 링크와 대표 주소를 적용하며 검색엔진의 노출 문구나 순위를 보장하지 않는다.

## 치과의원 상세의 색인 단계 (2026-11-26)

기관 상세 19,681개는 같은 틀을 쓴다. 치과의원(종별코드 51) 가운데 상당수는 기관명·주소·전화·개설일과 0으로 등록된 행만 있어, 새 도메인에서 사이트 전체가 내용이 얇은 문서 묶음으로 평가될 위험이 있다. 그래서 치과의원 상세를 `full`과 `basic` 두 단계로 나눈다. 위 "공개 범위"의 치과 상세 `index,follow`는 아래 정책이 `noindex`인 동안 `full` 단계에만 해당한다. 치과병원(41) 248개는 자료와 무관하게 항상 `full`이다.

`scripts/seo.mjs`의 `clinicIndexTier(clinic, {assetRecord, naverStage})`는 치과의원에 아래 신호가 하나라도 있으면 `full`, 하나도 없으면 `basic`을 돌려준다. 기관의 우열이 아니라 이 페이지에 기본 등록정보 외에 보여줄 자료가 있는지를 본다.

| 신호 | 기준 | 해당 치과의원 |
|---|---|---:|
| 진료시간 | 심평원 유효 시간쌍(`quality.hoursAvailable`) 또는 네이버 시간 확보 단계(`hours_available`) | 4,795 |
| 전문의 | 치과전문의 등록 1명 이상. 0명과 자료 미확인은 신호가 아님 | 7,249 |
| 확인된 채널 | 에셋 목록에서 `official`(본문·기관 대조) 또는 `linked`(기관 페이지에서 연결)이고 링크가 활성인 주소 | 2,802 |
| 네이버 관찰 | 본문을 읽었고(`bodyStatus: read`) 이후의 수동 정정으로 제외되지 않은 네이버 장소 관찰이 1건 이상 | 91 |

한 기관이 여러 신호를 가질 수 있다. 현재 자료로 측정한 결과는 치과의원 19,433개 중 `full` 10,997개, `basic` 8,436개다. 등록 URL만 있는 경우, 귀속 미확인 후보, 제3자 언급, 본문을 읽지 않은 지도 후보는 신호로 세지 않는다. 본문을 읽지 못했거나 정정으로 제외된 네이버 관찰도 세지 않는다. 페이지에는 “본문 값을 확보하지 못했습니다” 한 줄만 나오기 때문이다(처음에는 저장된 관찰이 있기만 하면 세어 `basic`이 8,434개였고, 이 기준으로 바로잡으며 2개가 더 내려갔다). 수집이 늘어 신호가 생기면 다음 빌드에서 자동으로 `full`이 된다.

### 적용 중인 정책: `noindex`

`THIN_CLINIC_POLICY`가 `'noindex'`이면 `basic` 페이지는 `noindex,follow`로 출력하고 `sitemap.xml`에서 뺀다. 페이지는 그대로 생성하고 지역 목록·검색·비교에서 계속 연결하며 robots.txt로 막지 않는다. 검색 로봇이 지시를 읽고 링크를 따라갈 수 있어야 하기 때문이다. `'index'`이면 아무 페이지도 내리지 않는다.

| 공개 빌드 기준 | `'index'` | `'noindex'` (적용 중) |
|---|---:|---:|
| sitemap.xml URL | 20,699 | 12,265 |
| `index,follow` HTML | 20,699 | 12,265 |
| `noindex,follow` HTML | 8 | 8,442 |
| 치과병원 상세 중 noindex | 0 | 0 |

`'index'` 빌드는 이 정책이 없던 커밋의 빌드와 HTML 20,707개·sitemap·robots.txt가 바이트 단위로 같았다. `'noindex'` 빌드는 그 빌드와 비교해, 빌드 시각이 들어가는 파일을 빼면 8,434개 상세의 robots 메타 한 곳과 sitemap만 달랐다. 빌드는 정책·단계별 수·내린 경로 목록을 루트 `seo-indexing.json`에 남긴다. compact 빌드의 Worker로 기관 상세 19,681개를 모두 응답시켜 `index,follow` 11,247개, `noindex,follow` 8,434개와 `X-Robots-Tag` 없음을 확인했다.

### 되돌리는 방법

`scripts/seo.mjs`의 한 줄을 아래처럼 바꾸고 다시 배포한다.

```js
export const THIN_CLINIC_POLICY = 'index';
```

사이트 출력은 위 표의 `'index'` 열로 돌아간다. 다만 검색엔진이 이미 내린 URL은 다시 수집한 뒤에야 색인될 수 있으며 그 시점은 보장할 수 없다.

### 구현과 검증

- 색인 여부는 한 곳에서 정한다. 빌드가 `thinClinicPlan`의 목록을 `setNoindexRoutes`로 등록하면 `robotsMeta`, `sitemapXml`, `isIndexedRoute`가 같은 등록부를 읽는다. 등록부는 기관 상세 경로만 받는다.
- `scripts/qa.mjs`와 `scripts/indexnow.mjs`는 빌드 폴더의 `seo-indexing.json`으로 같은 등록부를 채운 뒤 검사한다. QA는 치과병원 경로가 목록·noindex에 없는지, `'noindex'`일 때 목록의 모든 경로가 sitemap에 없고 HTML이 `noindex,follow`인지, `'index'`일 때 목록이 비어 있고 sitemap이 정책 없는 선택과 같은지 확인한다.
- compact Worker는 `/clinics/*` HTML을 묶음에서 그대로 응답하고 공개 도메인에서는 `X-Robots-Tag`를 붙이지 않는다. HTML 안의 robots 메타가 유일한 제어이므로 헤더 설정은 바꾸지 않았다.
- `test/seo-index-tier.test.mjs`가 두 정책값, 단계 판정, 등록부, Worker 응답을 검증한다. 테스트는 정책을 인자로 넘기므로 상수 값에 의존하지 않는다.

## 검증 및 한계

`test/seo.test.mjs`는 검토본/공개본 정책, 의료초안 제외, sitemap 일치, origin 유효성, compact Worker의 실제 HTML·JSON·404 응답 헤더를 검증한다. 공개 배포 후에는 최종 도메인의 robots.txt, sitemap.xml, HTTP 헤더, canonical, 개별 치과 페이지의 HTML 본문을 다시 확인해야 한다.

검색 수집 허용과 sitemap 제공은 색인·순위를 보장하지 않는다. Google Search Console 및 네이버 서치어드바이저의 소유 확인, sitemap 제출, 색인 보고서 조회는 해당 계정의 실제 상태로 확인한다. `site:` 검색만으로 전체 색인 수를 확정하지 않는다.

## 공식 근거

- [Google: noindex로 검색 색인 차단](https://developers.google.com/search/docs/crawling-indexing/block-indexing) — meta/HTTP 헤더로 색인을 제어하며, 지시를 읽을 수 있게 크롤링을 허용해야 한다.
- [Google: sitemap 생성·제출](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) — 대표 URL과 실제 변경일 사용 기준.
- [네이버: 선호 URL 및 로봇 메타 태그](https://searchadvisor.naver.com/guide/markup-structure) — 절대 canonical URL과 noindex/nofollow의 의미.
- [네이버: robots.txt 설정](https://searchadvisor.naver.com/guide/seo-basic-robots) — 루트 robots.txt, 응답 형식, 수집 허용 및 sitemap 안내.
- [Cloudflare: Pages redirects](https://developers.cloudflare.com/pages/configuration/redirects/) — domain-level source redirect 제한.
- [Cloudflare: pages.dev를 대표 도메인으로 이동](https://developers.cloudflare.com/pages/how-to/redirect-to-custom-domain/) — 계정 Bulk Redirects 방식.
- [Cloudflare: Pages headers](https://developers.cloudflare.com/pages/configuration/headers/) — primary/preview `pages.dev`별 noindex 패턴과 동적 응답은 Worker에서 헤더를 설정해야 하는 조건.


## 실제 연결 결과 (2026-11-01)

- dentaldatalab.com: Hostinger 등록 유지, Cloudflare NS 활성화 및 Pages apex CNAME 연결 완료.
- Cloudflare production 변수 `DDL_SEO_PUBLIC=1`; c91f3f8 배포에서 실제 robots 허용 및 sitemap 20,669 URL 확인.
- Google Search Console: 도메인 DNS TXT 소유확인 완료, https://dentaldatalab.com/sitemap.xml 접수 성공. 성과·색인은 데이터 처리 중으로 표시됨.
- Cloudflare Bulk Redirects: dentaldatalab_canonical 목록 + DentalDataLab canonical host 규칙 활성화. www.dentaldatalab.com 및 dentaldatalab.pages.dev에서 apex HTTPS로301, 하위경로·쿼리 보존. preview 하위도메인은 포함하지 않음. 실제 HTTP301 Location 확인.
- 초기 DNS 전파 중 outbound proxy가 이전 파킹 서버를 캐시할 수 있어 직접 HTTPS 접속과 권한 네임서버도 병행 확인했다.

## 검색 식별·공유 이미지 및 추가 등록 (2026-11-01)

사이트명·대체 이름과 브랜드 발행자 `Organization`을 `WebSite`에 연결하고, 실제 브랜드 로고·1200×630 공유 이미지·PNG 파비콘을 제공한다. 법인명·주소·검토자·연락처는 확인 없이 생성하지 않는다. 공유 이미지는 검색 순위 상승을 보장하는 수단이 아니라 링크를 공유할 때 사이트를 식별하는 자료다. 정적 `/assets/*`는 1시간 캐시하며 HTML·기관 Worker의 정책은 유지한다.

네이버 HTML 태그 소유확인은 `NAVER_SITE_VERIFICATION` 환경변수 또는 `data/content/site-verification.json`의 `naver` 문자열로 설정한다. 실제 공개 확인 코드만 허용하며 빈 값은 태그를 출력하지 않는다. 등록 페이지의 meta 태그에서 content 값만 사용한다. 코드 배포 후 네이버 콘솔에서 소유확인을 완료하고 sitemap을 제출해야 하며, 코드 준비 자체가 등록 완료를 뜻하지 않는다. 현재 브라우저 제어 연결 오류로 네이버 콘솔 조작은 진행하지 못했으며 다른 PC에서 공개 확인 태그를 전달받는 단계다.

Google sitemap은 처리 성공·발견 URL 20,669개로 확인했다. 홈페이지 실시간 검사에서 색인 가능 응답과 색인 요청 접수를 확인했다. Bing은 소유확인·sitemap 접수 후 처리 대기다. IndexNow는 선별한 7개 URL을 한 번 제출해 HTTP 202를 받았으며 실제 색인 결과와 구분한다. 매시간 Mac LaunchAgent와 GitHub Actions에서 robots·sitemap·canonical·HTTP 응답을 감시하지만 계정별 검색 성과나 순위까지 자동 확인하는 것은 아니다.

공식 근거: [Google 사이트 이름](https://developers.google.com/search/docs/appearance/site-names), [Organization 구조화 데이터](https://developers.google.com/search/docs/appearance/structured-data/organization), [유용한 콘텐츠](https://developers.google.com/search/docs/fundamentals/creating-helpful-content). 기술 설정만으로 순위를 보장하지 않으며, 향후 실제 Search Console 성과에 따라 유용한 원자료 분석·정보 갱신과 페이지 품질을 개선한다.

### 9baa6a5 배포 확인

Cloudflare production 배포 성공 후 홈페이지·지역 목록·기관 표본의 HTML SHA-256이 검증용 clean build와 일치했다. robots 수집 허용과 sitemap 20,669 URL도 실제 도메인에서 재확인했다. 공유 이미지·PNG 로고는 HTTP 200이다. `/assets/*`에 1시간 캐시를 요청했지만 실서비스 PNG 응답은 Cloudflare 정책에 따라 `max-age=14400`(4시간)으로 관측되었다. 로고·공유 이미지의 내용은 고정 브랜드 자료다.

새 내용으로 변경된 대표 7개 URL은 배포본 일치 확인 후 IndexNow에 통지했고, 이번 응답은 **HTTP 200 received**였다. 초기 HTTP 202 요청과 구분하며 검색 결과 색인 완료를 뜻하지 않는다. 전체 JS 단위 테스트 134개와 SEO 모니터 Python 테스트 10개가 통과했고, 생성 HTML 20,676개에서 공유 메타가 1회씩 존재하며 전체 기관 JSON-LD가 파싱되는지 확인했다.

## 네이버 등록 완료 (2026-11-02)

네이버 서치어드바이저에서 `https://dentaldatalab.com`의 HTML 태그 소유확인을 완료하고 실제 사이트 관리 요약 화면 접근을 확인했다. 확인 코드는 `data/content/site-verification.json`으로 관리하며 7fb3c52 배포에서 홈페이지 `<head>`에 반영했다. 일반 사용자와 Yeti User-Agent 양쪽의 실제 HTTPS 응답에서 태그와 `index,follow`를 확인했다. 사용자가 로그인 및 보안문자 입력을 직접 완료했다.

- 사이트맵 `https://dentaldatalab.com/sitemap.xml`: 제출 목록에 **26.11.02 09:58:55** 등록 확인.
- robots.txt: 네이버에서 수집 요청 후 **2026.11.02 09:59:08** 수집본 확인. `User-agent: *`, `Allow: /`, 내부 shard 경로만 제외, 실제 사이트맵 주소를 정상 인식.
- robots 검증: 홈페이지에 대해 **“수집이 가능합니다.”** 확인.
- 홈페이지 최초 웹 페이지 수집 요청: 요청 내역에 `/`, **26.11.02 09:59:26** 등록 확인.

이는 소유확인·제출·수집 허용 확인이며 전체 페이지 수집이나 색인 완료를 의미하지 않는다. 최초 요약 화면의 콘텐츠 노출/클릭·진단·수집 리포트는 데이터 없음 상태였으며, 네이버의 후속 처리와 리포트 생성 결과는 별도로 확인한다. 동일 URL을 반복 제출하지 않는다. 소유확인 태그는 향후 재확인을 위해 유지한다.


## 조건별 지역 페이지 (2026-11-26)

사용자 결정으로 ‘강남구 토요일 치과’, ‘양주 야간 치과’처럼 실제로 많이 찾는 조건 검색어에 맞춘 페이지를 연다. `scripts/condition-pages.mjs`가 생성한다.

- 조건은 리포트와 같은 정의(`REPORT_DEFINITIONS`)만 쓴다: 평일 19시 이후 종료 등록(night), 토요일 시간 등록(saturday), 일요일 시간 등록(sunday), 치과전문의 1명 이상 등록(specialist). 숫자는 `/reports/national-data-coverage/`와 일치하며 단위 테스트로 대조한다.
- `/regions/<시도코드>/<시군구코드>/<조건>/`은 해당 조건의 치과가 **5곳 이상**(`MIN_DISTRICT_MATCHES`)인 시·군·구에만 만든다. 2026-09-30 자료 기준 480개(야간 130·토요일 158·일요일 5·전문의 187)다. 5곳 미만은 페이지 없이 전체 목록·조건 검색으로 안내한다.
- 각 페이지는 첫 문단에 분모가 있는 한 문장 답(“OO구 치과 N곳 중 M곳(%)에 …이 등록되어 있습니다”)과 자료가 없는 기관 수를 함께 쓰고, 목록은 가나다순 표로 해당 요일의 등록시간·신고 전화를 보여 준다. 추천·순위·광고 문구를 쓰지 않는다.
- `/conditions/`와 조건별 전국 허브 `/conditions/<조건>/`는 시도별 집계와 시·군·구 페이지 링크를 둔다. 해당 치과가 300곳 이하인 조건(일요일)은 전국 전체 목록도 싣는다.
- 기존 시·군·구 목록 첫 페이지와 치과 상세의 사이드에 같은 지역의 조건별 페이지 링크를 둔다.

## 공유 카드 (2026-11-26)

카카오톡·문자·SNS에 링크를 붙일 때 보이는 1200×630 이미지를 리포트·조건 페이지별로 둔다. 카드 문구와 숫자는 `scripts/share-cards.mjs`가 페이지와 같은 집계에서 만든다. PNG는 로컬 Chrome으로 `node scripts/render-share-cards.mjs`를 실행해 `src/assets/og/`에 저장하며, 빌드는 Chrome 없이 파일만 복사한다. 자료가 바뀌어 카드 문구가 달라지면 빌드가 경고하므로 다시 렌더링한다. 카드가 없는 페이지는 기존 브랜드 이미지(`/assets/og-share.png`)를 쓴다.

## RSS 피드 (2026-11-26)

`/feed.xml`(RSS 2.0)에 리포트·가이드·조건 허브를 최초 공개일 순으로 싣는다. 항목과 날짜는 `data/content/feed.json`에서 관리하며 날짜는 처음 배포한 커밋 날짜(KST)다. 빌드 시각을 수정일로 쓰지 않는다. 제목·설명은 실제로 빌드된 페이지의 메타 정보에서 가져오고, 빌드되지 않은 경로는 경고 후 제외한다. 모든 HTML `<head>`에 `rel="alternate"` 링크를 둔다.

배포 후 네이버 서치어드바이저 → 요청 → RSS 제출에 `https://dentaldatalab.com/feed.xml`을 한 번 등록한다(계정 로그인 필요). 새 리포트·가이드를 공개할 때는 `feed.json` 맨 위에 항목을 추가한다.
