"""Exercise session persistence against a fake DSM, with an isolated user profile.
Usage: python tests/connection.py /absolute/path/to/gaudo
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import io
import zipfile
from PIL import Image
import os
import stat
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

TOKEN = 'test-session-not-for-the-browser'
PASSWORD = 'password-must-not-be-persisted'
origin = 'http://127.0.0.1:8766'
state = {'expired': False, 'logins': 0, 'teams': []}
class DSM(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_GET(self):
        assert self.headers.get('Cookie') == 'id='+TOKEN
        self.send_response(200)
        if state.get('archive'):
            data=io.BytesIO()
            with zipfile.ZipFile(data,'w',zipfile.ZIP_DEFLATED) as archive:
                for name,body in state['archive']:archive.writestr(name,body)
            payload=data.getvalue()
            self.send_header('Content-Type','application/zip, application/octet-stream')
            self.send_header('Content-Length',str(len(payload)))
            self.end_headers();self.wfile.write(payload);return
        self.send_header('Content-Type','application/force-download')
        self.send_header('Content-Disposition','attachment; filename="DSCF4716.RAF"')
        self.send_header('Content-Length','87452160')
        self.end_headers()
        # No body is sent: the proxy must reject the RAW attachment from its headers.

    def do_POST(self):
        params = urllib.parse.parse_qs(self.rfile.read(int(self.headers['content-length'])).decode())
        api, method = params.get('api', [''])[0], params.get('method', [''])[0]
        if method == 'login':
            assert params['passwd'] == [PASSWORD]
            state['logins'] += 1
            result = {'success': True, 'data': {'sid': TOKEN}}
        elif state['expired']:
            result = {'success': False, 'error': {'code': 119}}
        elif params.get('_sid') != [TOKEN]:
            result = {'success': False, 'error': {'code': 106}}
        elif method == 'list_face':
            assert api == 'SYNO.FotoTeam.Browse.Item' and params['id_item'] == ['42']
            assert params['version'] == ['7']
            result = {'success': True, 'data': {'list': [{'person_id': 7, 'face_id': 3}]}}
        else:
            state['teams'].append(api.startswith('SYNO.FotoTeam'))
            result = {'success': True, 'data': {'list': [{'id': 42, 'name': 'Testperson', 'item_count': 4}]}}
        data = json.dumps(result).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

def call(path, payload=None, with_origin=True):
    headers = {'Content-Type': 'application/json'}
    if with_origin:
        headers['Origin'] = origin
    request = urllib.request.Request(origin+path, data=json.dumps(payload or {}).encode(), headers=headers)
    with urllib.request.urlopen(request, timeout=15) as response:
        raw = response.read().decode()
        assert TOKEN not in raw and PASSWORD not in raw, 'Session secret exposed to browser'
        return json.loads(raw)

binary = str(Path(sys.argv[1]).resolve())
with tempfile.TemporaryDirectory(prefix='gaudo-connection-test-') as folder:
    env = dict(os.environ, GAUDO_CONFIG_DIR=folder)
    dsm = ThreadingHTTPServer(('127.0.0.1', 0), DSM)
    threading.Thread(target=dsm.serve_forever, daemon=True).start()
    nas = f'http://127.0.0.1:{dsm.server_port}'
    process = None
    def start():
        global process
        process = subprocess.Popen([binary, '--no-browser'], env=env, stdout=subprocess.DEVNULL)
        for attempt in range(100):
            if process.poll() is not None:
                raise RuntimeError('Gaudo exited at startup; is port 8766 already in use?')
            try:
                return call('/api/connection')
            except OSError:
                time.sleep(.1)
        raise RuntimeError('Gaudo did not start')
    def stop():
        if process and process.poll() is None:
            process.terminate()
            process.wait(timeout=15)
    try:
        assert start() == {'connected': False}
        try:
            call('/api/connection', with_origin=False)
            raise AssertionError('Cross-origin connection access was accepted')
        except urllib.error.HTTPError as error:
            assert error.code == 403
        result = call('/api/synology', {'nas': nas, 'team': True, 'operation': {'kind': 'login', 'account': 'tester', 'password': PASSWORD, 'otp': ''}})
        assert result['connected'] and result['team'] and result['connection_id']
        try:
            call('/api/synology', {'connection_id': 'stale-connection', 'operation': {'kind': 'people', 'offset': 0}})
            raise AssertionError('Stale connection generation was accepted')
        except urllib.error.HTTPError as error:
            assert error.code == 409
        file = Path(folder)/'connection.json'
        assert TOKEN in file.read_text() and PASSWORD not in file.read_text()
        if os.name != 'nt':
            assert stat.S_IMODE(file.stat().st_mode) == 0o600
            assert stat.S_IMODE(Path(folder).stat().st_mode) == 0o700
        # No browser token, address or space is required for subsequent API calls.
        assert call('/api/synology', {'operation': {'kind': 'people', 'offset': 0}})['list'][0]['id'] == 42
        assert call('/api/synology', {'operation': {'kind': 'faces', 'id': 42}})['list'][0]['person_id'] == 7
        try:
            call('/api/synology', {'operation': {'kind': 'original', 'id': 42}})
            raise AssertionError('RAW original was accepted')
        except urllib.error.HTTPError as error:
            assert error.code == 415, 'RAW download was not stopped before reading its body'

        photo=io.BytesIO();Image.new('RGB',(16,12),'orange').save(photo,format='JPEG')
        original=photo.getvalue()
        for entries,valid in [([('photos/Original.JPG',original),('metadata.json',b'{}')],True),([('DSCF4716.RAF',b'RAW')],False),([('one.jpg',original),('two.jpg',original)],False)]:
            state['archive']=entries
            request=urllib.request.Request(origin+'/api/synology',data=json.dumps({'operation':{'kind':'original','id':42}}).encode(),headers={'Origin':origin,'Content-Type':'application/json'})
            try:
                with urllib.request.urlopen(request,timeout=30) as response:assert valid and response.read()==original,'ZIP original must retain identical bytes'
            except urllib.error.HTTPError as error:assert not valid and error.code==400
        state.pop('archive')

        stop()
        assert start()['connected']
        assert state['logins'] == 1, 'Restart required a new password login'
        assert call('/api/synology', {'nas': 'https://wrong-host.invalid', 'team': False, 'sid': 'forged', 'operation': {'kind': 'people', 'offset': 0}})['list']
        assert all(state['teams']), 'Browser was able to switch the saved photo space'
        state['expired'] = True
        try:
            call('/api/synology', {'operation': {'kind': 'people', 'offset': 0}})
            raise AssertionError('Expired session accepted')
        except urllib.error.HTTPError as error:
            assert error.code == 401
        assert not file.exists() and not call('/api/connection')['connected']
        state['expired'] = False
        call('/api/synology', {'nas': nas, 'operation': {'kind': 'login', 'account': 'tester', 'password': PASSWORD, 'otp': ''}})
        # Removing the local connection works even if the NAS is unreachable.
        dsm.shutdown()
        assert call('/api/synology', {'operation': {'kind': 'logout'}}) == {'connected': False}
        assert not file.exists()
        stop()
        assert start() == {'connected': False}
        print('Connection tests passed: persistence, no browser token, private permissions, expiry, offline removal.')
    finally:
        stop()
        dsm.server_close()
