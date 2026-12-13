"""Synthetic title/audio timing integration. Pass a Gaudo binary, or --existing.
Requires Pillow and imageio-ffmpeg; never uses a NAS or private media.
"""
import io
import json
import math
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request
import wave
from PIL import Image, ImageDraw
import imageio_ffmpeg

origin='http://127.0.0.1:8766'
token=''
def call(action,body=b''):
    request=urllib.request.Request(origin+'/api/export/'+action,data=body,headers={'Origin':origin,'x-export':token})
    with urllib.request.urlopen(request,timeout=60) as response:return response.read()

def test():
    global token
    audio=io.BytesIO()
    with wave.open(audio,'wb') as wav:
        wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(22050)
        wav.writeframes(b''.join(struct.pack('<h',int(12000*math.sin(2*math.pi*440*i/22050))) for i in range(22050)))
    token=call('start?start=0&scale=2&duration=1.5&audio_length=1&audio_delay=0.5',audio.getvalue()).decode()
    try:
        title=Image.new('RGBA',(1920,1080),'black');ImageDraw.Draw(title).text((900,520),'Gaudo title',fill='white')
        call('frame?repeat=12',title.tobytes())
        call('frame?repeat=24',Image.new('RGBA',(1920,1080),'green').tobytes())
        video=call('finish');token=''
        with tempfile.TemporaryDirectory(prefix='gaudo-title-media-') as folder:
            path=Path(folder)/'title.mp4';path.write_bytes(video)
            ffmpeg=imageio_ffmpeg.get_ffmpeg_exe()
            def decode(*args):return subprocess.check_output([ffmpeg,'-v','error','-i',str(path),*args],stderr=subprocess.STDOUT)
            for at,expected in [('0.1',False),('0.8',True)]:
                pcm=decode('-ss',at,'-t','0.1','-vn','-ac','1','-ar','22050','-f','f32le','pipe:1')
                samples=struct.unpack('<'+'f'*(len(pcm)//4),pcm)
                rms=math.sqrt(sum(x*x for x in samples)/len(samples))
                assert (rms>.05)==expected,(at,rms)
            frame=decode('-ss','0.1','-frames:v','1','-vf','scale=16:9','-pix_fmt','rgb24','-f','rawvideo','pipe:1')
            assert max(frame[:3])<10,'Opening title background must be black'
            frame=decode('-ss','0.8','-frames:v','1','-vf','scale=16:9','-pix_fmt','rgb24','-f','rawvideo','pipe:1')
            assert frame[1]>80 and frame[0]<20,'Photo frames must start after the title'
            frames=decode('-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','pipe:1')
            assert len(frames)==36*3,'Title must add 12 frames without consuming photo frames'
        print('Title export passed: 0.5 s title, delayed soundtrack, 1 s photo film, 36 exact frames.')
    finally:
        if token:call('cancel')

if __name__=='__main__':
    if len(sys.argv)!=2:raise SystemExit(__doc__)
    if sys.argv[1]=='--existing':test()
    else:
        with tempfile.TemporaryDirectory(prefix='gaudo-title-config-') as folder:
            process=subprocess.Popen([str(Path(sys.argv[1]).resolve()),'--no-browser'],env={**os.environ,'GAUDO_CONFIG_DIR':folder},stdout=subprocess.DEVNULL)
            try:
                for _ in range(100):
                    try:urllib.request.urlopen(origin,timeout=1).close();break
                    except OSError:time.sleep(.1)
                if process.poll() is not None:raise RuntimeError('Test service could not start; close other Gaudo instances first.')
                test()
            finally:process.terminate();process.wait(timeout=10)
