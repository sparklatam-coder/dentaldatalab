import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAssetInventory, channelPage, attachChannelObservations } from '../scripts/clinic-assets.mjs';
import { assetItem, channelObservationNote } from '../scripts/clinic-assets-pages.mjs';
import { buildChannelSeeds } from '../scripts/prepare-channel-seeds.mjs';

const checkedAt = '2026-12-23T12:00:00.000+00:00';

test('channelPage maps channel roots to one readable page and rejects everything else', () => {
  const cases = [
    ['naverBlog', 'https://blog.naver.com/greatrdc', 'naverBlog:greatrdc', 'https://m.blog.naver.com/greatrdc'],
    ['naverBlog', 'https://blog.naver.com/PostList.naver?blogId=GreatRDC', 'naverBlog:greatrdc', 'https://m.blog.naver.com/GreatRDC'],
    ['naverBlog', 'https://blog.naver.com/PostList.naver', null, null],
    ['naverBlog', 'https://cafe.naver.com/x', null, null],
    ['youtube', 'https://www.youtube.com/@2Ddental', 'youtube:/@2ddental', 'https://www.youtube.com/@2Ddental/videos'],
    ['youtube', 'https://m.youtube.com/channel/UCYi1X-3LgJ1D1HtpJDh1vXg', 'youtube:/channel/ucyi1x-3lgj1d1htpjdh1vxg', 'https://www.youtube.com/channel/UCYi1X-3LgJ1D1HtpJDh1vXg/videos'],
    ['youtube', 'https://www.youtube.com/watch?v=abc', null, null],
    ['kakaoChannel', 'https://pf.kakao.com/_ZMcUd/chat', 'kakaoChannel:_ZMcUd', 'https://pf.kakao.com/_ZMcUd'],
    ['kakaoChannel', 'https://pf.kakao.com/', null, null],
    ['instagram', 'https://www.instagram.com/x', null, null],
  ];
  for (const [kind, url, key, fetchUrl] of cases) {
    const page = channelPage(kind, url);
    assert.deepEqual(page && [page.key, page.fetchUrl], key ? [key, fetchUrl] : null, url);
  }
});

const record = assets => ({ clinicId: 'c-000000000001', assets });
const asset = (kind, url, ownership = 'linked') => ({ kind, url, ownership, bodyStatus: 'not_read', checkedAt, evidenceUrls: [], identityEvidence: [], linkable: ownership !== 'candidate' });

test('seeds hold confirmed channels only, one per channel, with every clinic that links it', () => {
  const seeds = buildChannelSeeds([
    record([asset('naverBlog', 'https://blog.naver.com/shared'), asset('youtube', 'https://www.youtube.com/@cand', 'candidate'), asset('instagram', 'https://www.instagram.com/x')]),
    { ...record([asset('naverBlog', 'https://blog.naver.com/Shared')]), clinicId: 'c-000000000002' },
  ]);
  assert.deepEqual(seeds.map(s => [s.key, s.clinicIds]), [['naverBlog:shared', ['c-000000000001', 'c-000000000002']]]);
});

test('attachChannelObservations copies public counts only, never names, and skips candidates', () => {
  const inventory = { summary: {}, records: [record([
    asset('naverBlog', 'https://blog.naver.com/greatrdc'),
    asset('youtube', 'https://www.youtube.com/@gone'),
    asset('kakaoChannel', 'https://pf.kakao.com/_ZMcUd', 'candidate'),
  ])] };
  attachChannelObservations(inventory, { results: [
    { key: 'naverBlog:greatrdc', kind: 'naverBlog', status: 'read', checkedAt, fetchUrl: 'https://m.blog.naver.com/greatrdc', fields: { name: '김원장 블로그', postCount: 278, neighborCount: 156, totalVisitorCount: 20395, dayVisitorCount: 1 } },
    { key: 'youtube:/@gone', kind: 'youtube', status: 'not_found', checkedAt, fetchUrl: 'https://www.youtube.com/@gone/videos', fields: {} },
    { key: 'kakaoChannel:_ZMcUd', kind: 'kakaoChannel', status: 'read', checkedAt, fetchUrl: 'https://pf.kakao.com/_ZMcUd', fields: { name: '큰뿌리치과의원' } },
    { key: 'naverBlog:other', kind: 'naverBlog', status: 'blocked', checkedAt, fields: {} },
    { key: 'kakaoChannel:_blank', kind: 'kakaoChannel', status: 'empty', checkedAt, fields: {} },
  ] });
  const [blog, video, kakao] = inventory.records[0].assets;
  assert.deepEqual(blog.channelObservation.fields, { postCount: 278, neighborCount: 156, totalVisitorCount: 20395 });
  assert.equal(JSON.stringify(blog.channelObservation).includes('김원장'), false);
  assert.equal(video.channelObservation.status, 'not_found');
  assert.equal(kakao.channelObservation, undefined);
  assert.deepEqual(inventory.summary.channelObservations, { attached: 2, read: 2, notFound: 1, noPosts: 0, checkedAt });
});

test('channel notes state dated counts, a missing page, or nothing', () => {
  const note = (kind, channelObservation) => channelObservationNote({ kind, channelObservation });
  assert.match(note('naverBlog', { status: 'read', checkedAt, fields: { postCount: 1278, neighborCount: 156 } }), /글 1,278개 · 이웃 156명 · 2026-12-2[34] 확인/);
  assert.match(note('youtube', { status: 'read', checkedAt, fields: { subscriberText: '구독자 1.46만명', videoText: '동영상 449개', latestUploadAge: '13일 전' } }), /구독자 1\.46만명 · 동영상 449개 · 최근 영상 13일 전\(확인일 기준\)/);
  assert.match(note('kakaoChannel', { status: 'read', checkedAt, fields: {} }), /채널 페이지 있음/);
  assert.match(note('naverBlog', { status: 'not_found', checkedAt }), /채널 페이지가 없었습니다/);
  assert.match(note('naverBlog', { status: 'no_posts', checkedAt }), /공개된 글이 없었습니다/);
  assert.equal(note('kakaoChannel', { status: 'empty', checkedAt }), '');
  assert.equal(note('naverBlog', null), '');
  assert.equal(note('naverBlog', { status: 'read', checkedAt, fields: {} }), '');
});

test('a confirmed channel item carries its note; a pending candidate never does', () => {
  const channelObservation = { status: 'read', checkedAt, fields: { postCount: 5 } };
  assert.match(assetItem({ ...asset('naverBlog', 'https://blog.naver.com/a'), channelObservation }, 'c-000000000001'), /글 5개/);
  assert.doesNotMatch(assetItem({ ...asset('naverBlog', 'https://blog.naver.com/a', 'candidate'), channelObservation }, 'c-000000000001'), /글 5개/);
});

test('buildAssetInventory output is unchanged when no channel file is attached', () => {
  const inventory = buildAssetInventory([], { snapshotDate: '2026-09-30', observedAt: '2026-10-31T10:00:00Z' });
  assert.equal(inventory.summary.channelObservations, undefined);
});
