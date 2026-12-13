"""Opt-in local speech/image matching. Only public model weights are downloaded."""
import hashlib
import io
import json
import os
import platform
import re
import time
import urllib.request
import urllib.parse
import urllib.error
from difflib import SequenceMatcher
from pathlib import Path
import sqlite3
import sys
import tempfile

os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY','1')
CLIP_REV = '6b7c523703ae26e39be4b03774966f8571c7f523'
WHISPER_REV = 'ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66'
TEXT_REV = '58edf8cada9e398793dca955574a48cbb7f18be2'
VERSION = 'gaudo-semantic-3'
LABELS = ['portrait', 'family', 'friends', 'baby', 'child', 'beach', 'ocean', 'mountains', 'forest', 'snow', 'sunset', 'flowers', 'garden', 'birthday party', 'wedding', 'celebration', 'travel', 'city', 'home', 'school', 'sports', 'swimming', 'jumping', 'running', 'dancing', 'laughing', 'a funny face', 'a funny costume', 'a costume party', 'playing', 'a dog', 'a cat', 'animals', 'food', 'a car', 'a bicycle', 'a boat', 'music', 'a concert', 'a hug', 'a kiss', 'a rainy day', 'a winter holiday', 'a summer holiday']

def root():
    if os.environ.get('GAUDO_SEMANTIC_CACHE'):
        return Path(os.environ['GAUDO_SEMANTIC_CACHE'])
    local = Path.cwd()/'.local-semantic'
    if not getattr(sys, 'frozen', False) and local.exists():
        return local
    if sys.platform == 'win32':
        return Path(os.environ.get('LOCALAPPDATA', str(Path.home())))/'Gaudo'/'semantic'
    if sys.platform == 'darwin':
        return Path.home()/'Library'/'Caches'/'Gaudo'/'semantic'
    return Path(os.environ.get('XDG_CACHE_HOME', str(Path.home()/'.cache')))/'gaudo'/'semantic'

def database():
    folder = root();folder.mkdir(mode=0o700,parents=True, exist_ok=True)
    db = sqlite3.connect(folder/'analysis.sqlite3')
    try:(folder/'analysis.sqlite3').chmod(0o600)
    except OSError:pass
    db.execute('CREATE TABLE IF NOT EXISTS images (key TEXT PRIMARY KEY, person TEXT, vector BLOB, labels TEXT)')
    db.execute('CREATE TABLE IF NOT EXISTS speech (key TEXT PRIMARY KEY, result TEXT)')
    return db

def emit(**values):
    print(json.dumps(values, allow_nan=False), flush=True)

def model_file(repo, name, revision, folder):
    os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
    os.environ.setdefault('HF_HUB_DISABLE_PROGRESS_BARS', '1')
    os.environ.setdefault('HF_HUB_DISABLE_XET', '1')
    target=folder/name
    cached=folder/'.cache/huggingface/download'/(name+'.metadata')
    if target.is_file() and cached.is_file() and cached.read_text().splitlines()[:1]==[revision]:return str(target)
    from huggingface_hub import hf_hub_download
    return hf_hub_download(repo,name,revision=revision,local_dir=folder)

def text_model_name():
    return 'onnx/model_qint8_arm64.onnx' if platform.machine().lower() in ('arm64','aarch64') else 'onnx/model_quint8_avx2.onnx'

def ensure_models():
    folder=root()/'models'
    files=[('Xenova/clip-vit-base-patch32',name,CLIP_REV,folder/'clip') for name in ['config.json','preprocessor_config.json','onnx/vision_model_quantized.onnx']]
    files += [('sentence-transformers/clip-ViT-B-32-multilingual-v1',name,TEXT_REV,folder/'multilingual') for name in ['config.json','tokenizer.json','2_Dense/config.json','2_Dense/model.safetensors',text_model_name()]]
    for index,(repo,name,revision,directory) in enumerate(files):
        emit(phase=('Preparing local photo understanding' if repo.startswith('Xenova/') else 'Preparing multilingual text matching')+' · '+str(index+1)+' / '+str(len(files)),done=index,total=len(files))
        model_file(repo,name,revision,directory)
    return folder

def ensure_speech_model():
    folder=root()/'models'/'whisper'
    if all((folder/name).is_file() and (folder/'.cache/huggingface/download'/(name+'.metadata')).is_file() and (folder/'.cache/huggingface/download'/(name+'.metadata')).read_text().splitlines()[:1]==[WHISPER_REV] for name in ['config.json','model.bin','tokenizer.json']):return folder
    emit(phase='Preparing local speech model · downloaded only when transcription is needed',done=0,total=None)
    from huggingface_hub import snapshot_download
    snapshot_download('Systran/faster-whisper-base',revision=WHISPER_REV,local_dir=folder,allow_patterns=['model.bin','config.json','tokenizer.json','preprocessor_config.json','vocabulary.*'])
    return folder

class Matcher:
    def __init__(self, models):
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer
        from safetensors.numpy import load_file
        self.np = np
        ort.disable_telemetry_events()
        settings = ort.SessionOptions();settings.intra_op_num_threads = min(4, os.cpu_count() or 1)
        self.text = ort.InferenceSession(str(models/'multilingual'/text_model_name()), sess_options=settings, providers=['CPUExecutionProvider'])
        self.vision = ort.InferenceSession(str(models/'clip/onnx/vision_model_quantized.onnx'), sess_options=settings, providers=['CPUExecutionProvider'])
        self.tokenizer = Tokenizer.from_file(str(models/'multilingual/tokenizer.json'))
        self.tokenizer.enable_truncation(max_length=128)
        self.tokenizer.enable_padding(length=128, pad_id=0, pad_token='[PAD]')
        self.projection = load_file(str(models/'multilingual/2_Dense/model.safetensors'))['linear.weight']
        self.config = json.loads((models/'clip/preprocessor_config.json').read_text())
        self.label_vectors = self.encode_text(['a photograph of '+label for label in LABELS])
    def normalized(self, array):
        return array/self.np.maximum(self.np.linalg.norm(array, axis=-1, keepdims=True), 1e-8)
    def encode_text(self, prompts):
        if not prompts:return self.np.empty((0,512),dtype='float32')
        batches=[]
        for offset in range(0,len(prompts),16):
            encoded=self.tokenizer.encode_batch(prompts[offset:offset+16])
            tokens=self.np.asarray([value.ids for value in encoded],dtype='int64')
            attention=self.np.asarray([value.attention_mask for value in encoded],dtype='int64')
            outputs=self.text.run(None,{'input_ids':tokens,'attention_mask':attention})[0]
            mask=attention[:,:,None].astype('float32')
            pooled=(outputs*mask).sum(axis=1)/self.np.maximum(mask.sum(axis=1),1)
            batches.append(self.normalized(pooled@self.projection.T))
        return self.np.concatenate(batches,axis=0)
    def encode_image(self, path):
        from PIL import Image, ImageOps
        with Image.open(path) as source:
            image = ImageOps.fit(ImageOps.exif_transpose(source).convert('RGB'), (224,224), method=Image.Resampling.BICUBIC)
        array = self.np.asarray(image,dtype='float32')/255
        array = (array-self.np.asarray(self.config['image_mean'],dtype='float32'))/self.np.asarray(self.config['image_std'],dtype='float32')
        tensor = self.np.transpose(array,(2,0,1))[None,...].copy()
        return self.normalized(self.vision.run(['image_embeds'],{'pixel_values':tensor})[0])[0]
    def labels(self, vector):
        scores = self.label_vectors@vector
        return [{'label':LABELS[int(i)], 'score':round(float(scores[i]),4), 'source':'local model'} for i in self.np.argsort(scores)[-3:][::-1] if scores[i]>=.20]

def parse_lrc(text, duration):
    lines=[]
    for line in (text or '').splitlines():
        marks=re.findall(r'\[(\d+):(\d+(?:\.\d+)?)\]',line)
        phrase=re.sub(r'\[[^]]*\]|<\d+:\d+(?:\.\d+)?>','',line).strip()
        if not phrase:continue
        for minute,second in marks:
            start=int(minute)*60+float(second)
            if 0<=start<duration:lines.append((start,phrase[:2000]))
    lines=sorted(set(lines))
    return [{'start':start,'end':lines[index+1][0] if index+1<len(lines) else duration,'text':phrase,'reliable':True,'source':'LRCLIB synced lyrics'} for index,(start,phrase) in enumerate(lines) if (index+1==len(lines) or lines[index+1][0]>start)]

def mark_refrains(result):
    normalized=lambda text:' '.join(''.join(c.lower() if c.isalnum() else ' ' for c in text).split())
    for segment in result['segments']:
        phrase=normalized(segment['text']);tokens=phrase.split()
        phrases={' '.join(tokens[i:i+4]) for i in range(len(tokens)-3)}
        matches=[other for other in result['segments'] if other is not segment and other['reliable'] and abs(other['start']-segment['start'])>=12 and ((len(phrase)>=6 and phrase==normalized(other['text'])) or any(part in normalized(other['text']) for part in phrases))]
        if segment['reliable'] and matches:
            shared=sorted(part for part in phrases if any(part in normalized(other['text']) for other in matches))
            segment['refrain']=hashlib.sha256((shared[0] if shared else phrase).encode()).hexdigest()[:12]

def read_audio_metadata(path):
    import av
    with av.open(str(path)) as audio:
        metadata={key.lower():str(value) for key,value in audio.metadata.items()}
        duration=float(audio.duration/av.time_base) if audio.duration is not None else 0
    return metadata,duration

def lyric_request(endpoint, params):
    url='https://lrclib.net/api/'+endpoint+'?'+urllib.parse.urlencode(params)
    request=urllib.request.Request(url,headers={'User-Agent':'Gaudo/0.0.1-alpha.8 (https://github.com/net-attack/gaudo-face-movie)','Accept':'application/json'})
    try:
        with urllib.request.urlopen(request,timeout=10) as response:
            body=response.read(2*1024*1024+1)
            if len(body)>2*1024*1024:raise ValueError('Lyrics response too large')
            return json.loads(body)
    except urllib.error.HTTPError as error:
        if error.code==404:return None
        # Do not retry rate-limited requests; local transcription remains available.
        raise

def lookup_song(path, metadata, duration, fingerprint=False):
    found={'title':metadata.get('title',''),'artist':metadata.get('artist',''),'identification':'File metadata (unverified)'}
    if fingerprint:
        emit(phase='Identifying the song online · audio fingerprint only',done=0,total=None)
        try:
            import asyncio
            from shazamio import Shazam
            async def recognize():
                async with Shazam() as client:return await asyncio.wait_for(client.recognize(str(path),max_skew=.01),timeout=25)
            result=asyncio.run(recognize());track=result.get('track',{})
            if track.get('title') and track.get('subtitle'):
                found.update(title=track['title'],artist=track['subtitle'],identification='Shazam audio fingerprint')
        except Exception as error:found['lookupNote']='Fingerprint identification unavailable: '+type(error).__name__
    if not found['title'] or not found['artist'] or duration<=0:return found
    emit(phase='Looking for timed song text · LRCLIB',done=0,total=None)
    canonical=lambda value:' '.join(re.findall(r'[^\W_]+',re.sub(r'\s*[\[(](?:feat\.?|ft\.?|featuring|with).*?[\])]\s*',' ',str(value),flags=re.I).lower()))
    def similarity(a,b):return SequenceMatcher(None,canonical(a),canonical(b)).ratio()
    def valid(record):
        return isinstance(record,dict) and abs(float(record.get('duration',0))-duration)<=2 and similarity(record.get('trackName',''),found['title'])>=.85 and similarity(record.get('artistName',''),found['artist'])>=.45
    try:
        record=lyric_request('get',{'track_name':found['title'],'artist_name':found['artist'],'album_name':metadata.get('album',''),'duration':round(duration)})
        if not valid(record):
            time.sleep(.25)
            choices=lyric_request('search',{'track_name':found['title'],'artist_name':found['artist']}) or []
            choices=[record for record in choices if valid(record)]
            if not choices:
                time.sleep(.25);choices=[record for record in (lyric_request('search',{'track_name':found['title']}) or []) if valid(record)]
            choices.sort(key=lambda record:(bool(record.get('syncedLyrics')),similarity(record.get('artistName',''),found['artist']),-abs(float(record.get('duration',0))-duration)),reverse=True)
            record=choices[0] if choices else None
        if record:
            found.update(title=record['trackName'],artist=record['artistName'],lyricsSource='LRCLIB',sourceUrl='https://lrclib.net/api/get/'+str(record['id']),referenceLyrics=record.get('plainLyrics') or '')
            segments=parse_lrc(record.get('syncedLyrics'),duration)
            if len(segments)>=2:found['segments']=segments
    except Exception as error:found['lookupNote']='Online lyrics unavailable: '+type(error).__name__
    return found

def transcribe(path, db, online=False, fingerprint=False):
    audio_hash = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    fingerprint=bool(online and fingerprint)
    key = VERSION+':'+WHISPER_REV+':'+str(online)+':'+str(fingerprint)+':'+audio_hash
    cached = db.execute('SELECT result FROM speech WHERE key=?',(key,)).fetchone()
    if cached:
        result=json.loads(cached[0]);result['cached']=True;return result
    from faster_whisper import WhisperModel
    metadata,duration=read_audio_metadata(path)
    online_result=lookup_song(path,metadata,duration,fingerprint) if online else {}
    if online_result.get('segments'):
        result={**online_result,'language':metadata.get('language','multilingual'),'cached':False,'device':'CPU','textSource':'LRCLIB timed lyrics'}
        mark_refrains(result);db.execute('INSERT OR REPLACE INTO speech VALUES (?,?)',(key,json.dumps(result)));db.commit();return result
    emit(phase='Recognizing song text locally · CPU', done=0, total=None)
    model = WhisperModel(str(ensure_speech_model()),device='cpu',compute_type='int8',cpu_threads=min(4,os.cpu_count() or 1))
    segments, info = model.transcribe(str(path),task='transcribe',beam_size=3,vad_filter=False,condition_on_previous_text=False,word_timestamps=False)
    result={**online_result,'segments':[], 'title':online_result.get('title',metadata.get('title','')), 'artist':online_result.get('artist',metadata.get('artist','')), 'language':info.language, 'cached':False, 'device':'CPU','textSource':'Local Whisper transcription'}
    for segment in segments:
        text=segment.text.strip()
        reliable=segment.avg_logprob>=-1.0 and segment.no_speech_prob<.6 and segment.compression_ratio<4.0 and len(text.split())>=3
        result['segments'].append({'start':round(segment.start,3),'end':round(segment.end,3),'text':text,'reliable':reliable,'logprob':round(segment.avg_logprob,3)})
        emit(phase='Recognizing song text locally · CPU',done=segment.end,total=info.duration)
    del model
    mark_refrains(result)
    db.execute('INSERT OR REPLACE INTO speech VALUES (?,?)',(key,json.dumps(result)));db.commit()
    return result

def worker():
    settings=json.loads(sys.stdin.buffer.readline())
    db=database()
    speech=transcribe(settings['audio'],db,bool(settings.get('online')),bool(settings.get('fingerprint')))
    models=ensure_models()
    emit(phase='Loading local image/text matcher · CPU',done=0,total=None)
    matcher=Matcher(models)
    reliable=[(i,segment) for i,segment in enumerate(speech['segments']) if segment['reliable']]
    prompts=['a photograph illustrating '+segment['text'] for _,segment in reliable]
    vectors=matcher.encode_text(prompts)
    context=str(settings.get('context','')).strip()[:1000]
    context_vector=matcher.encode_text(['a photograph of '+context])[0] if context else None
    emit(ready={**speech,'model':'Whisper base + multilingual CLIP (quantized)','reliableSegments':len(reliable),'labels':LABELS})
    for line in sys.stdin.buffer:
        operation=json.loads(line)
        if operation.get('finish'):break
        item=operation['image'];path=Path(item['path'])
        try:
            digest=hashlib.sha256(path.read_bytes()).hexdigest();key=VERSION+':'+CLIP_REV+':'+settings['group']+':'+digest
            cached=db.execute('SELECT vector, labels FROM images WHERE key=?',(key,)).fetchone()
            if cached:vector=matcher.np.frombuffer(cached[0],dtype='float32');labels=json.loads(cached[1])
            else:
                vector=matcher.encode_image(path);labels=matcher.labels(vector)
                db.execute('INSERT OR REPLACE INTO images VALUES (?,?,?,?)',(key,settings['group'],vector.astype('float32').tobytes(),json.dumps(labels)));db.commit()
            scores=matcher.np.zeros(len(speech['segments']),dtype='float32')
            if len(reliable):
                visual=vectors@vector
                metadata=str(item.get('metadata',''))[:1000].strip()
                if metadata:
                    hints=matcher.encode_text(['a photograph of '+metadata])[0]
                    visual=visual*.9+(vectors@hints)*.1
                for (index,_),score in zip(reliable,visual):scores[index]=score
            context_score=float(vector@context_vector) if context_vector is not None else None
            if context_score is not None:
                for index,_ in reliable:scores[index]=scores[index]*.9+context_score*.1
            emit(image={'id':item['id'],'scores':[round(float(score),5) for score in scores],'labels':labels,'contextScore':context_score,'cached':bool(cached)})
        except Exception as error:
            emit(image={'id':item['id'],'scores':[],'labels':[],'cached':False,'error':'This photo could not be analyzed: '+type(error).__name__})
        finally:
            path.unlink(missing_ok=True)
    db.close()

if __name__=='__main__':
    try:
        if len(sys.argv)>1 and sys.argv[1]=='--check-runtime':
            import onnxruntime, faster_whisper, tokenizers, shazamio, safetensors
            onnxruntime.disable_telemetry_events()
            emit(runtime=True,providers=onnxruntime.get_available_providers())
        elif len(sys.argv)>1 and sys.argv[1] in ('--status','--clear'):
            db=database()
            if sys.argv[1]=='--clear':
                options=json.loads(sys.stdin.read() or '{}')
                if options.get('group'):db.execute('DELETE FROM images WHERE person=?',(options['group'],))
                else:db.execute('DELETE FROM images');db.execute('DELETE FROM speech')
                db.commit();db.execute('VACUUM')
            model_bytes=sum(path.stat().st_size for path in (root()/'models').rglob('*') if path.is_file()) if (root()/'models').exists() else 0
            emit(analysisBytes=(root()/'analysis.sqlite3').stat().st_size,modelBytes=model_bytes,images=db.execute('SELECT COUNT(*) FROM images').fetchone()[0],songs=db.execute('SELECT COUNT(*) FROM speech').fetchone()[0],modelsReady=(root()/'models/clip/onnx/vision_model_quantized.onnx').exists() and (root()/'models/multilingual'/text_model_name()).exists(),speechModelReady=(root()/'models/whisper/model.bin').exists())
            db.close()
        else:worker()
    except Exception as error:
        emit(error=str(error));sys.exit(1)
