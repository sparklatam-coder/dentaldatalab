"""scripts/collect-nonpay-prices.py: response parsing and the errors that stop a run. No network."""
import importlib.util
import unittest
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / 'scripts/collect-nonpay-prices.py'
spec = importlib.util.spec_from_file_location('nonpay_prices', PATH)
collector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)

OK = '''<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>00</resultCode><resultMsg>NORMAL SERVICE.</resultMsg></header>
<body><items><item><ykiho>K1</ykiho><sno>240</sno><npayCd>HE1180000</npayCd><npayKorNm>MRI진단료/근골격계 /고관절</npayKorNm>
<yadmNpayCdNm>Hip MRI</yadmNpayCdNm><adtFrDd>20180402</adtFrDd><adtEndDd>99991231</adtEndDd><curAmt>739000</curAmt></item></items>
<numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>1</totalCount></body></response>'''.encode()
GATEWAY = '''<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg>
<returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>'''.encode()
OTHER = '<response><header><resultCode>99</resultCode><resultMsg>UNKNOWN</resultMsg></header></response>'.encode()


class ParseTest(unittest.TestCase):
    def setUp(self):
        collector.STOP.clear()

    def test_items_and_total(self):
        items, total = collector.parse(OK)
        self.assertEqual(total, 1)
        self.assertEqual(collector.text(items[0], 'curAmt'), '739000')

    def test_unregistered_key_stops_the_run(self):
        with self.assertRaises(collector.Fatal):
            collector.parse(GATEWAY)
        self.assertTrue(collector.STOP.is_set())

    def test_other_result_code_is_one_institutions_error(self):
        with self.assertRaisesRegex(ValueError, 'result 99'):
            collector.parse(OTHER)
        self.assertFalse(collector.STOP.is_set())

    def test_not_xml(self):
        with self.assertRaisesRegex(ValueError, 'not XML'):
            collector.parse(b'Unauthorized')

    def test_institution_rows_keep_no_identifiers(self):
        calls = []

        def fake_call(operation, params, key, throttle):
            calls.append(params['pageNo'])
            return collector.parse(OK)
        real, collector.call = collector.call, fake_call
        try:
            result = collector.fetch_institution({'id': 'c-1', 'ykiho': 'K1'}, 'KEY', None)
        finally:
            collector.call = real
        self.assertEqual(result['status'], 'read')
        self.assertEqual(result['rows'], [{'sno': '240', 'code': 'HE1180000', 'name': 'MRI진단료/근골격계 /고관절', 'label': 'Hip MRI',
                                           'amount': 739000, 'from': '20180402', 'to': '99991231'}])
        self.assertEqual(calls, [1])

    def test_a_row_of_another_institution_is_an_error(self):
        real, collector.call = collector.call, lambda *a: collector.parse(OK)
        try:
            result = collector.fetch_institution({'id': 'c-2', 'ykiho': 'OTHER'}, 'KEY', None)
        finally:
            collector.call = real
        self.assertEqual(result['status'], 'error')
        self.assertIn('another institution', result['error'])


class RetryTest(unittest.TestCase):
    """call() retries HIRA's server-side codes (99 was half the calls on 2026-12-24) and gives up after ATTEMPTS."""

    def setUp(self):
        collector.STOP.clear()
        self.saved = collector.web.open_url, collector.web.read_limited, collector.time.sleep
        collector.time.sleep = lambda seconds: None
        collector.web.read_limited = lambda response, limit, deadline=None: (response.body, False)

    def tearDown(self):
        collector.web.open_url, collector.web.read_limited, collector.time.sleep = self.saved

    def serve(self, *bodies):
        queue = list(bodies)

        class Response:
            def __init__(self, body):
                self.body = body

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        collector.web.open_url = lambda url, **kw: Response(queue.pop(0))
        return queue

    def test_a_transient_code_is_tried_again(self):
        left = self.serve(OTHER, OTHER, OK)
        items, total = collector.call('op', {'ykiho': 'K1'}, 'KEY', collector.Throttle(1000))
        self.assertEqual((len(items), total, left), (1, 1, []))

    def test_it_gives_up_after_the_last_attempt(self):
        self.serve(*[OTHER] * collector.ATTEMPTS)
        with self.assertRaisesRegex(ValueError, 'result 99'):
            collector.call('op', {'ykiho': 'K1'}, 'KEY', collector.Throttle(1000))
        self.assertFalse(collector.STOP.is_set())

    def test_no_data_is_an_empty_answer(self):
        body = '<response><header><resultCode>03</resultCode><resultMsg>NODATA_ERROR</resultMsg></header></response>'.encode()
        self.assertEqual(collector.parse(body), ([], 0))


class PublishTest(unittest.TestCase):
    """Progress stays in WORK; only a collection where every seed has a result reaches OUT, the file the site reads."""

    def setUp(self):
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.saved = collector.ROOT, collector.WORK, collector.OUT
        collector.ROOT, collector.WORK, collector.OUT = root, root / 'work.json', root / 'out.json'
        self.seeds = [{'id': 'c-1'}, {'id': 'c-2'}]

    def tearDown(self):
        collector.ROOT, collector.WORK, collector.OUT = self.saved
        self.tmp.cleanup()

    def work(self, state, *statuses):
        collector.write({'state': state, 'results': [{'id': f'c-{i + 1}', 'status': s, 'rows': []} for i, s in enumerate(statuses)]})

    def test_progress_is_written_outside_the_site_file(self):
        self.work('running', 'read')
        self.assertTrue(collector.WORK.exists())
        self.assertFalse(collector.OUT.exists())

    def test_a_partial_collection_is_not_published(self):
        self.work('partial', 'read')
        self.assertEqual(collector.publish(self.seeds, False), 1)
        self.assertFalse(collector.OUT.exists())

    def test_errors_hold_it_back_unless_allowed(self):
        self.work('complete', 'read', 'error')
        self.assertEqual(collector.publish(self.seeds, False), 1)
        self.assertEqual(collector.publish(self.seeds, True), 0)
        self.assertTrue(collector.OUT.exists())

    def test_a_finished_collection_moves_to_the_site_file(self):
        self.work('complete', 'read', 'empty')
        self.assertEqual(collector.publish(self.seeds, False), 0)
        self.assertFalse(collector.WORK.exists())
        import json
        self.assertIn('publishedAt', json.loads(collector.OUT.read_text()))


if __name__ == '__main__':
    unittest.main()
