"""scripts/collect-homepage-nonpay.py: link choice, same-site rule and page form. No network."""
import importlib.util
import tempfile
import unittest
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / 'scripts/collect-homepage-nonpay.py'
spec = importlib.util.spec_from_file_location('homepage_nonpay', PATH)
collector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)

TABLE = ('<html><head><title>비급여 진료비 안내</title></head><body><table>'
         + ''.join(f'<tr><td>항목{i}</td><td>{i},000원</td></tr>' for i in range(1, 7)) + '</table></body></html>')
IMAGES = '<html><body><h2>비급여 수가</h2><img src="/img/price1.jpg"><img src="/img/price2.jpg"></body></html>'


class LinkTest(unittest.TestCase):
    def test_nonpay_text_outranks_fee_words(self):
        strong = collector.score({'text': '비급여 안내'}, 'https://a.kr/sub/page.php')
        weak = collector.score({'text': '진료비'}, 'https://a.kr/sub/page.php')
        self.assertGreater(strong, weak)
        self.assertEqual(collector.score({'text': '오시는 길'}, 'https://a.kr/map'), 0)

    def test_korean_paths_are_percent_encoded(self):
        url = collector.target('https://a.kr/', {'href': '/커뮤니티/비급여수가/', 'onclick': ''})
        self.assertTrue(url.isascii())
        self.assertIn('%EB%B9%84%EA%B8%89%EC%97%AC', url.upper())

    def test_javascript_links_follow_location(self):
        url = collector.target('https://a.kr/', {'href': 'javascript:void(0)', 'onclick': "location.href='/sub/nonpay.html'"})
        self.assertEqual(url, 'https://a.kr/sub/nonpay.html')
        self.assertEqual(collector.target('https://a.kr/', {'href': 'tel:0212345678', 'onclick': ''}), '')

    def test_same_site_only(self):
        self.assertTrue(collector.same_site('https://www.a.co.kr/x', 'http://a.co.kr/'))
        self.assertTrue(collector.same_site('https://m.a.co.kr/x', 'https://a.co.kr/'))
        self.assertFalse(collector.same_site('https://blog.naver.com/a', 'https://a.co.kr/'))


class FormTest(unittest.TestCase):
    def test_table_with_amounts(self):
        form = collector.classify(TABLE)
        self.assertEqual((form['format'], form['amounts'], form['mentionsNonpay']), ('html_table', 6, True))

    def test_images(self):
        form = collector.classify(IMAGES)
        self.assertEqual((form['format'], form['images'], form['mentionsNonpay']), ('image', 2, True))



class ListedTest(unittest.TestCase):
    def found(self, via, form='image', mentions=True):
        return {'status': 'found', 'via': via, 'format': form, 'mentionsNonpay': mentions}

    def test_menu_labels_for_the_notice_are_listed(self):
        for via in ('비급여 수가 안내', '비보험진료비 안내', '■ 비급여 진료비 수가표', '비급여'):
            self.assertTrue(collector.listed(self.found(via)), via)

    def test_posts_items_and_other_pages_are_not(self):
        for via in ('비급여-임플란트-시술시-추가-비용-없이-수면치료-가능', '항생제 치료: 비급여 10,000원 (치아당)',
                    '비급여 사후관리제도', '수가표', '비급여 할인 이벤트 안내'):
            self.assertFalse(collector.listed(self.found(via)), via)

    def test_text_pages_must_say_nonpay_and_hold_something(self):
        self.assertFalse(collector.listed(self.found('비급여 진료비 안내', 'html_table', False)))
        self.assertFalse(collector.listed(self.found('비급여 진료비 안내', 'no_amounts', True)))
        self.assertTrue(collector.listed(self.found('비급여 진료비 안내', 'pdf', None)))
        self.assertFalse(collector.listed(dict(self.found('비급여 안내'), status='page_404')))

    def test_korean_addresses_become_ascii(self):
        url = collector.ascii_url('http://한글치과.kr/비급여?q=가')
        self.assertTrue(url.isascii())
        self.assertTrue(url.startswith('http://xn--'))


class PublishTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.saved = collector.ROOT, collector.WORK, collector.OUT
        collector.ROOT, collector.WORK, collector.OUT = root, root / 'work.json', root / 'out.json'

    def tearDown(self):
        collector.ROOT, collector.WORK, collector.OUT = self.saved
        self.tmp.cleanup()

    def test_only_a_finished_pass_reaches_the_site_file(self):
        urls = {'https://a.kr/': ['c-1'], 'https://b.kr/': ['c-2']}
        collector.write({'state': 'partial', 'results': [{'url': 'https://a.kr/', 'status': 'found'}]})
        self.assertEqual(collector.publish(urls), 1)
        self.assertFalse(collector.OUT.exists())
        collector.write({'state': 'complete', 'results': [{'url': u, 'status': 'no_link'} for u in urls]})
        self.assertEqual(collector.publish(urls), 0)
        self.assertTrue(collector.OUT.exists() and not collector.WORK.exists())


if __name__ == '__main__':
    unittest.main()
