"""Exercise the shipped archive from an unrelated directory, with no Python/FFmpeg on PATH."""
from pathlib import Path
import io
import json
import math
import os
import struct
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
import wave
import zipfile

ROOT = Path(__file__).resolve().parents[1]
windows = sys.platform == 'win32'
ext = '.exe' if windows else ''
archive = next((ROOT/'dist').glob('*-portable.zip' if windows else '*-portable.tar.gz'))
with tempfile.TemporaryDirectory(prefix='gaudo portable test ') as folder:
    temp = Path(folder)
    if windows:
        with zipfile.ZipFile(archive) as z:
            z.extractall(temp)
    else:
        with tarfile.open(archive) as tar:
            tar.extractall(temp, filter='data')
    app = next(temp.glob('gaudo-*'))
    env = dict(os.environ, PATH=str(temp/'no-tools'), GAUDO_MUSIC_CACHE=str(temp/'cache'), GAUDO_CONFIG_DIR=str(temp/'config'))
    assert 'Gaudo' in subprocess.check_output([str(app/f'gaudo{ext}'), '--version'], env=env, text=True)
    env['GAUDO_SEMANTIC_CACHE']=str(temp/'semantic-cache')
    semantic=json.loads(subprocess.check_output([str(app/'runtime'/'semantic'/f'gaudo-semantic{ext}'),'--check-runtime'],env=env,cwd=temp,text=True))
    assert semantic['runtime'] and 'CPUExecutionProvider' in semantic['providers']
    process = subprocess.Popen([str(app/f'gaudo{ext}'), '--no-browser'], cwd=temp, env=env)
    origin = 'http://127.0.0.1:8766'
    def request(path, data=None, token=None, content_type=None):
        headers = {'Origin': origin}
        if content_type: headers['Content-Type'] = content_type
        if token:
            headers['X-Export'] = token
        req = urllib.request.Request(origin+path, data=data, headers=headers)
        with urllib.request.urlopen(req, timeout=240) as response:
            return response.read()
    try:
        for attempt in range(100):
            if process.poll() is not None:
                raise RuntimeError('Gaudo exited before startup')
            try:
                page = request('/')
                break
            except (OSError, urllib.error.URLError):
                time.sleep(.1)
        else:
            raise RuntimeError('Gaudo did not start')
        assert b'Gaudo' in page
        assert request('/target/wasm32-unknown-unknown/release/gaudo_face_movie.wasm')[:4] == b'\0asm'
        assert request('/models/face-api.min.js')
        soundtrack = io.BytesIO()
        with wave.open(soundtrack, 'wb') as wav:
            wav.setparams((1, 2, 22050, 0, 'NONE', 'not compressed'))
            wav.writeframes(b''.join(struct.pack('<h', int(10000*math.sin(2*math.pi*440*i/22050)) if i%11025<1500 else 0) for i in range(22050*12)))
        audio = soundtrack.getvalue()
        analysis = json.loads(request('/api/export/beats', audio))
        assert abs(analysis['duration']-12) < .1, analysis
        assert analysis['backend'] == 'librosa', analysis['backend']
        token = request('/api/export/start?duration=0.25&audio_length=0.25', audio).decode()
        request('/api/export/frame?repeat=6', bytes([32, 64, 128, 255])*(1920*1080), token)
        movie = request('/api/export/finish', b'', token)
        assert movie[4:8] == b'ftyp' and len(movie)>1000
        from PIL import Image
        import pillow_heif
        pillow_heif.register_heif_opener()
        plan = {'width':64,'height':64,'format':'heic','max_bytes':1_000_000,'tiles':[{'x':0,'y':0,'w':64,'h':64,'source':1}]}
        job = json.loads(request('/api/mosaic/start',json.dumps(plan).encode(),content_type='application/json'))['job']
        original = io.BytesIO(); Image.new('RGB',(800,600),(20,80,170)).save(original,format='PNG')
        request('/api/mosaic/tile/'+job+'/1',original.getvalue())
        mosaic = request('/api/mosaic/finish/'+job,b'')
        assert len(mosaic)<=1_000_000 and Image.open(io.BytesIO(mosaic)).size==(64,64)
        # Missing origin must still be rejected in packaged builds.
        try:
            urllib.request.urlopen(urllib.request.Request(origin+'/api/export/start', data=b''))
            raise AssertionError('Request without Origin was accepted')
        except urllib.error.HTTPError as error:
            assert error.code == 400
        print(f'Portable smoke test passed: {archive.name}; {len(movie)} bytes MP4')
    finally:
        process.terminate()
        process.wait(timeout=15)
