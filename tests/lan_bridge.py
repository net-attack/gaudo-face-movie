"""Security and forwarding checks for the opt-in LAN bridge, without NAS access."""
import hashlib
import base64
import http.client
import importlib.util
import io
from pathlib import Path
import threading
import unittest
from unittest.mock import patch
from http.server import ThreadingHTTPServer

spec = importlib.util.spec_from_file_location('gaudo_lan', Path(__file__).parents[1] / 'packaging/lan.py')
lan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lan)
REAL_CONNECTION = http.client.HTTPConnection


class Upstream:
    last = None

    def __init__(self, *args, **kwargs):
        Upstream.last = self
        self.headers = {}
        self.body = b''

    def putrequest(self, method, path, **kwargs):
        self.method, self.path = method, path

    def putheader(self, key, value):
        self.headers[key.lower()] = value

    def endheaders(self):
        pass

    def send(self, block):
        self.body += block

    def getresponse(self):
        response = io.BytesIO(b'original-photo')
        response.status = 200
        response.getheaders = lambda: [('Content-Type', 'image/jpeg'), ('Content-Length', '14')]
        return response

    def close(self):
        pass


class BridgeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.authority = '192.168.1.2:8766'
        cls.origin = 'https://' + cls.authority
        cls.token = 'private-test-token'
        cls.cookie = '__Host-gaudo=' + hashlib.sha256(cls.token.encode()).hexdigest()
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), lan.build_handler(cls.authority, cls.token))
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def request(self, method='GET', path='/', body=None, **extra):
        connection = REAL_CONNECTION('127.0.0.1', self.server.server_port, timeout=5)
        headers = {'Host': self.authority, **extra}
        connection.request(method, path, body=body, headers=headers)
        result = connection.getresponse()
        status, response_headers, data = result.status, dict(result.getheaders()), result.read()
        connection.close()
        return status, response_headers, data

    def test_requires_pairing_and_exact_host(self):
        self.assertEqual(self.request()[0], 401)
        self.assertEqual(self.request(Host='attacker.test')[0], 403)
        self.assertEqual(self.request(path='/?pair=wrong')[0], 401)

    def test_pairing_landing_removes_secret(self):
        status, headers, body = self.request(path='/?pair=' + self.token)
        self.assertEqual(status, 200)
        self.assertIn(b'location.replace("/")', body)
        self.assertNotIn(self.token.encode(), body)
        self.assertIn('Secure; HttpOnly; SameSite=Strict', headers['Set-Cookie'])
        self.assertEqual(headers['Cache-Control'], 'no-store')

    def test_cross_origin_and_originless_post_rejected(self):
        self.assertEqual(self.request('POST', '/api/connection', Cookie=self.cookie)[0], 403)
        self.assertEqual(self.request('POST', '/api/connection', Cookie=self.cookie, Origin='https://evil.test')[0], 403)
        self.assertEqual(self.request(Cookie=self.cookie, **{'Sec-Fetch-Site': 'cross-site'})[0], 403)

    def test_pairing_link_can_be_opened_from_another_site(self):
        self.assertEqual(self.request(path='/?pair=' + self.token, **{'Sec-Fetch-Site': 'cross-site'})[0], 200)

    def test_paired_upload_forwarded_to_loopback_only(self):
        with patch.object(lan.http.client, 'HTTPConnection', Upstream):
            status, _, data = self.request('POST', '/api/synology', b'{"operation":{}}', Cookie=self.cookie, Origin=self.origin)
        self.assertEqual(status, 200)
        self.assertEqual(data, b'original-photo')
        self.assertEqual(Upstream.last.headers['origin'], 'http://127.0.0.1:8766')
        self.assertEqual(Upstream.last.headers['host'], '127.0.0.1:8766')
        self.assertNotIn('cookie', Upstream.last.headers)
        self.assertEqual(Upstream.last.body, b'{"operation":{}}')

    def test_stale_pairing_cookie_rejected(self):
        self.assertEqual(self.request(Cookie='__Host-gaudo=old')[0], 401)

    def test_cookie_free_browser_login(self):
        credentials = base64.b64encode(('gaudo:' + hashlib.sha256(self.token.encode()).hexdigest()[:20]).encode()).decode()
        with patch.object(lan.http.client, 'HTTPConnection', Upstream):
            self.assertEqual(self.request(Authorization='Basic ' + credentials)[0], 200)
        self.assertNotIn('authorization', Upstream.last.headers)

    def test_invalid_credentials_challenge_browser(self):
        status, headers, _ = self.request(Authorization='Basic invalid!')
        self.assertEqual(status, 401)
        self.assertTrue(headers['WWW-Authenticate'].startswith('Basic '))


if __name__ == '__main__':
    unittest.main()
