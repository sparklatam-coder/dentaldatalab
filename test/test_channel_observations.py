"""Offline tests for the public channel page collector's parsers (no network)."""
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


collector = load('channel_collector', 'scripts/collect-channel-observations.py')


class KoreanCountTest(unittest.TestCase):
    def test_units(self):
        self.assertEqual(collector.korean_count('1.46', '만'), 14600)
        self.assertEqual(collector.korean_count('2.55', '천'), 2550)
        self.assertEqual(collector.korean_count('2,988', None), 2988)


class NaverTest(unittest.TestCase):
    BODY = ('{"blogName":"건강한 뿌리 \\"치과\\"","marketPostCount":0,"postCount":278,"subscriberCount":156,'
            '"totalVisitorCount":20395,"dayVisitorCount":1}')

    def test_reads_counts_not_market_count(self):
        status, fields = collector.parse_naver(self.BODY, 'https://m.blog.naver.com/x')
        self.assertEqual(status, 'read')
        self.assertEqual(fields['postCount'], 278)
        self.assertEqual(fields['neighborCount'], 156)
        self.assertEqual(fields['totalVisitorCount'], 20395)

    def test_exception_view_is_not_found(self):
        status, fields = collector.parse_naver('', 'https://m.blog.naver.com/MobileExceptionView.naver?errorType=blog')
        self.assertEqual((status, fields), ('not_found', {}))

    def test_no_post_view(self):
        url = 'https://m.blog.naver.com/MobileErrorView.naver?errorType=noPost&pushNavigation=false'
        self.assertEqual(collector.parse_naver('', url), ('no_posts', {'postCount': 0}))
        self.assertEqual(collector.parse_naver('', 'https://m.blog.naver.com/MobileErrorView.naver?errorType=x')[0], 'unparsed')

    def test_unknown_page_is_unparsed(self):
        self.assertEqual(collector.parse_naver('<html></html>', 'https://m.blog.naver.com/x')[0], 'unparsed')


class YouTubeTest(unittest.TestCase):
    HEAD = '"channelMetadataRenderer":{"title":"채널","externalId":"UCabcdefghijklmnopqrstuv"}'
    UI_STRINGS = '"VIDEO_COUNT":{"case1":"동영상 1개"},"AGO":"1일 전"'
    VIDEO = '"metadataParts":[{"text":{"content":"1.6천"}},{"text":{"content":"13일 전"},"accessibilityLabel":"13일 전"}]'

    def test_header_label_wins_over_ui_strings(self):
        body = self.UI_STRINGS + self.HEAD + '"accessibilityLabel":"구독자 1.46만명 및 동영상 449개"' + self.VIDEO
        status, fields = collector.parse_youtube(body, 'https://www.youtube.com/@x/videos')
        self.assertEqual(status, 'read')
        self.assertEqual(fields['subscriberCount'], 14600)
        self.assertEqual(fields['subscriberText'], '구독자 1.46만명')
        self.assertEqual(fields['videoCount'], 449)
        self.assertEqual(fields['latestUploadAge'], '13일 전')

    def test_hidden_subscribers_keep_video_count(self):
        body = self.UI_STRINGS + self.HEAD + '"accessibilityLabel":"동영상 81개"'
        status, fields = collector.parse_youtube(body, 'https://www.youtube.com/@x/videos')
        self.assertEqual(status, 'read')
        self.assertNotIn('subscriberCount', fields)
        self.assertEqual(fields['videoCount'], 81)
        self.assertNotIn('latestUploadAge', fields)

    def test_no_channel_metadata_is_unparsed(self):
        self.assertEqual(collector.parse_youtube(self.UI_STRINGS, 'https://www.youtube.com/@x/videos')[0], 'unparsed')


class KakaoTest(unittest.TestCase):
    def test_title(self):
        body = '<meta property="og:title" content="큰뿌리치과의원">'
        self.assertEqual(collector.parse_kakao(body, ''), ('read', {'name': '큰뿌리치과의원'}))

    def test_blank_title_is_empty(self):
        self.assertEqual(collector.parse_kakao('<meta property="og:title" content="">', '')[0], 'empty')

    def test_no_title_is_unparsed(self):
        self.assertEqual(collector.parse_kakao('<title>카카오톡채널</title>', '')[0], 'unparsed')


if __name__ == '__main__':
    unittest.main()
