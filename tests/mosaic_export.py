"""Exercise native mosaic export from originals, file limits, HEIC and source-only rendering."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from PIL import Image
import pillow_heif
pillow_heif.register_heif_opener()
origin='http://127.0.0.1:8766'
def call(path,data,kind='application/json',auth=True):
    body=json.dumps(data).encode() if kind=='application/json' else data
    headers={'Content-Type':kind}
    if auth:headers['Origin']=origin
    with urllib.request.urlopen(urllib.request.Request(origin+path,data=body,headers=headers),timeout=120) as response:
        return response.read(),response.headers
with tempfile.TemporaryDirectory(prefix='gaudo-mosaic-test-') as folder:
    process=subprocess.Popen([str(Path(sys.argv[1]).resolve()),'--no-browser'],env=dict(os.environ,GAUDO_CONFIG_DIR=folder),stdout=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:urllib.request.urlopen(origin,timeout=1);break
            except OSError:time.sleep(.1)
        plan={'width':128,'height':64,'format':'heic','max_bytes':1_000_000,'tiles':[{'x':0,'y':0,'w':64,'h':64,'source':1},{'x':64,'y':0,'w':64,'h':64,'source':2}]}
        try:call('/api/mosaic/start',plan,auth=False);raise AssertionError('Cross-origin mosaic accepted')
        except urllib.error.HTTPError as error:assert error.code==403
        for fmt in ['heic','jpeg']:
            plan['format']=fmt
            job=json.loads(call('/api/mosaic/start',plan)[0])['job']
            try:call('/api/mosaic/finish/'+job,{});raise AssertionError('Incomplete mosaic exported')
            except urllib.error.HTTPError as error:assert error.code==400
            for source,color in [(1,(0,0,255)),(2,(255,0,0))]:
                original=Image.new('RGB',(800,600),color);data=io.BytesIO();original.save(data,format='PNG')
                call('/api/mosaic/tile/'+job+'/'+str(source),data.getvalue(),'application/octet-stream')
            encoded,headers=call('/api/mosaic/finish/'+job,{})
            assert len(encoded)<=plan['max_bytes']
            result=Image.open(io.BytesIO(encoded)).convert('RGB')
            assert result.size==(128,64)
            assert result.getpixel((20,30))[2]>240 and result.getpixel((20,30))[0]<10,'Source-only blue tile was modified'
            assert result.getpixel((100,30))[0]>240 and result.getpixel((100,30))[2]<10
            assert headers['Content-Type']==('image/heic' if fmt=='heic' else 'image/jpeg')
            if fmt=='heic':
                decoded,headers=call('/api/imaging/decode',encoded,'application/octet-stream')
                assert Image.open(io.BytesIO(decoded)).size==(128,64),'Original HEIC dimensions were changed'
        job=json.loads(call('/api/mosaic/start',plan)[0])['job']
        call('/api/mosaic/cancel/'+job,{})
        # Enforce the size limit on a difficult image, without silently resizing it.
        import importlib.util
        spec=importlib.util.spec_from_file_location('imaging',Path(__file__).parents[1]/'server/src/imaging.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        noisy=Image.frombytes('RGB',(1200,900),os.urandom(1200*900*3))
        metadata=module.encode_limited(noisy,Path(folder)/'limited.jpg','jpeg',1_000_000)
        assert metadata['bytes']<=1_000_000 and metadata['quality']<95
        assert Image.open(Path(folder)/'limited.jpg').size==(1200,900)
        print('Mosaic export passed: HEIC/JPEG originals, exact dimensions, no overlay, byte limit, cancellation and origin protection.')
    finally:
        process.terminate();process.wait(timeout=15)
