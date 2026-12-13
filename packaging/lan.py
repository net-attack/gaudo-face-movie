"""Opt-in paired HTTPS bridge to the loopback-only Gaudo studio (stdlib only)."""
import argparse
import base64
import binascii
import hashlib
import hmac
import http.client
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import os
from pathlib import Path
import secrets
import ssl
import subprocess
from urllib.parse import parse_qs, urlsplit

HOP = {'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
       'te', 'trailer', 'transfer-encoding', 'upgrade'}


def build_handler(authority, token):
    origin = 'https://' + authority
    cookie_value = hashlib.sha256(token.encode()).hexdigest()
    password = cookie_value[:20]

    class Bridge(BaseHTTPRequestHandler):
        # Close-delimited streaming also supports large original photos and exports.
        protocol_version = 'HTTP/1.0'

        def log_message(self, *_):
            pass  # Pairing links and photo URLs must not appear in logs.

        def setup(self):
            super().setup()
            self.connection.settimeout(120)

        def do_GET(self):
            self.forward()

        def do_POST(self):
            self.forward()

        def do_HEAD(self):
            self.forward()

        def forward(self):
            if self.headers.get('Host') != authority:
                self.send_error(403, 'Use the tablet pairing address.')
                return
            supplied_origin = self.headers.get('Origin')
            if supplied_origin and supplied_origin != origin:
                self.send_error(403, 'Cross-site requests are not allowed.')
                return
            path = urlsplit(self.path)
            if path.scheme or path.netloc or not self.path.startswith('/'):
                self.send_error(400)
                return
            pairing = parse_qs(path.query).get('pair', [''])[0]
            if self.command == 'GET' and path.path == '/' and hmac.compare_digest(pairing, token):
                # Commit a first-party document before navigating: a redirect from
                # another site can withhold Strict cookies on the following request.
                landing = b'<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Gaudo paired</title><p>Tablet paired. <a href="/">Open Gaudo</a></p><script>location.replace("/")</script>'
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(landing)))
                self.send_header('Set-Cookie', '__Host-gaudo=' + cookie_value + '; Path=/; Secure; HttpOnly; SameSite=Strict')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Referrer-Policy', 'no-referrer')
                self.end_headers()
                self.wfile.write(landing)
                return
            if self.headers.get('Sec-Fetch-Site') == 'cross-site':
                self.send_error(403, 'Open the pairing link directly.')
                return
            cookie = SimpleCookie()
            try:
                cookie.load(self.headers.get('Cookie', ''))
                authenticated = hmac.compare_digest(cookie.get('__Host-gaudo').value, cookie_value)
            except (AttributeError, ValueError, CookieError):
                authenticated = False
            authorization = self.headers.get('Authorization', '')
            if authorization.startswith('Basic '):
                try:
                    credentials = base64.b64decode(authorization[6:], validate=True)
                    authenticated |= hmac.compare_digest(credentials, ('gaudo:' + password).encode())
                except (ValueError, binascii.Error):
                    pass
            if not authenticated:
                message = b'<!doctype html><meta charset="utf-8"><title>Gaudo sign in</title><h1>Gaudo</h1><p>Sign in with username gaudo and the tablet password shown on your PC. Open this address in Safari or Chrome.</p>'
                self.send_response(401)
                self.send_header('WWW-Authenticate', 'Basic realm="Gaudo tablet", charset="UTF-8"')
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(message)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(message)
                return
            if self.command == 'POST' and supplied_origin != origin:
                self.send_error(403, 'A same-origin browser request is required.')
                return
            if self.headers.get('Transfer-Encoding'):
                self.send_error(411, 'Content-Length is required.')
                return
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if length < 0 or length > 1024 * 1024 * 1024:
                    self.send_error(413)
                    return
            except ValueError:
                self.send_error(400)
                return
            upstream = http.client.HTTPConnection('127.0.0.1', 8766, timeout=600)
            started = False
            try:
                headers = {k: v for k, v in self.headers.items()
                           if k.lower() not in HOP | {'host', 'origin', 'cookie', 'authorization'}}
                headers['Host'] = '127.0.0.1:8766'
                if supplied_origin:
                    headers['Origin'] = 'http://127.0.0.1:8766'
                upstream.putrequest(self.command, self.path, skip_host=True, skip_accept_encoding=True)
                for key, value in headers.items():
                    upstream.putheader(key, value)
                upstream.endheaders()
                remaining = length
                while remaining:
                    block = self.rfile.read(min(65536, remaining))
                    if not block:
                        raise ConnectionError('Incomplete upload')
                    upstream.send(block)
                    remaining -= len(block)
                response = upstream.getresponse()
                self.send_response(response.status)
                for key, value in response.getheaders():
                    if key.lower() not in HOP | {'set-cookie', 'server', 'date'}:
                        self.send_header(key, value)
                self.send_header('Referrer-Policy', 'no-referrer')
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.end_headers()
                started = True
                if self.command != 'HEAD':
                    while block := response.read(65536):
                        self.wfile.write(block)
            except (OSError, http.client.HTTPException):
                if not started:
                    self.send_error(502, 'Start Gaudo on this PC first.')
            finally:
                upstream.close()

    return Bridge


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--address', required=True, help='Private LAN IPv4 address of the PC')
    parser.add_argument('--listen', default='0.0.0.0')
    parser.add_argument('--port', type=int, default=8767)
    parser.add_argument('--public-port', type=int, default=8766)
    parser.add_argument('--state', type=Path, default=Path.home() / '.cache/gaudo-lan')
    parser.add_argument('--keep-pairing', action='store_true', help='Keep this bridge\'s previous private pairing credentials')
    args = parser.parse_args()
    address = ipaddress.IPv4Address(args.address)
    if not address.is_private or address.is_loopback or address.is_link_local:
        parser.error('Choose the private LAN IPv4 address of your PC.')
    args.state.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(args.state, 0o700)
    key, cert = args.state / 'key.pem', args.state / 'certificate.pem'
    stamp = args.state / 'address'
    if not key.exists() or not cert.exists() or not stamp.exists() or stamp.read_text() != str(address):
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365',
                        '-keyout', str(key), '-out', str(cert), '-subj', '/CN=Gaudo Home Network',
                        '-addext', f'subjectAltName=IP:{address}'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.chmod(key, 0o600)
        stamp.write_text(str(address))
    token = secrets.token_urlsafe(32)
    authority = f'{address}:{args.public_port}'
    if args.keep_pairing and (args.state / 'pairing.json').exists():
        previous = urlsplit(json.loads((args.state / 'pairing.json').read_text())['url'])
        saved = parse_qs(previous.query).get('pair', [''])[0]
        if previous.netloc == authority and len(saved) >= 40:
            token = saved
    link = f'https://{authority}/?pair={token}'
    (args.state / 'pairing.json').write_text(json.dumps({'url': link, 'address': str(address)}))
    os.chmod(args.state / 'pairing.json', 0o600)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(cert, key)
    server = ThreadingHTTPServer((args.listen, args.port), build_handler(authority, token))
    server.socket = context.wrap_socket(server.socket, server_side=True)
    print('Gaudo tablet pairing link: ' + link, flush=True)
    print('Cookie-free tablet login: gaudo / ' + hashlib.sha256(token.encode()).hexdigest()[:20], flush=True)
    print('Keep Gaudo and this bridge running. Stopping this bridge revokes tablet access.', flush=True)
    server.serve_forever()


if __name__ == '__main__':
    main()
