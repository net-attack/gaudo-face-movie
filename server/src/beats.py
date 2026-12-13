"""Offline soundtrack analysis. Invoked by the local Rust service."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from dataclasses import dataclass, asdict

cache_root = Path(os.environ.get("GAUDO_MUSIC_CACHE", str(Path.home()/".cache"/"gaudo"/"music")))
cache_root.mkdir(mode=0o700,parents=True,exist_ok=True)
os.environ.setdefault("NUMBA_CACHE_DIR",str(cache_root/"numba"))

import librosa
import numpy as np
from scipy import signal
from scipy.ndimage import gaussian_filter1d

RATE = 22050
HOP = 512
VERSION = "gaudo-music-5"


@dataclass
class MusicAnalysisResult:
    duration: float
    bpm: float
    beats: list[float]
    downbeats: list[float]
    localTempo: list
    onsets: list
    sections: list[list]
    envelope: list
    backend: str


def normalized(values):
    return np.clip(values / max(1e-8, np.percentile(values, 98)), 0, 1)


class MusicEventDetector:
    def detect(self, samples, checkpoint):
        strength = librosa.onset.onset_strength(y=samples, sr=RATE, hop_length=HOP)
        peaks = librosa.onset.onset_detect(onset_envelope=strength, sr=RATE)
        attacks = normalized(strength)
        events = [[float(i*HOP/RATE), float(attacks[i])] for i in peaks]
        backend = "librosa"
        beats, bars = [], []
        if not len(peaks) and np.max(np.abs(samples)) < 1e-5:
            return [], [], [], "silence"
        # Isolated metronome clicks carry their own timing, including tempo changes.
        intervals = np.diff(peaks)*HOP/RATE
        if (len(intervals)>=6 and np.all((intervals>=.25)&(intervals<=1.2))
                and np.median(np.abs(np.diff(intervals)))<.035
                and np.mean(np.abs(samples)>.005*np.max(np.abs(samples)))<.09):
            starts = librosa.onset.onset_backtrack(peaks,strength)
            return (starts*HOP/RATE).tolist(), [], events, "Pulse onsets"
        if checkpoint:
            import torch
            from beat_this.inference import Audio2Beats
            torch.set_num_threads(min(4,torch.get_num_threads()))
            device = "cuda" if torch.cuda.is_available() else "cpu"
            try:
                beats, bars = Audio2Beats(checkpoint_path=str(checkpoint), device=device)(samples, RATE)
            except RuntimeError:
                if device == "cpu":
                    raise
                device = "cpu"
                beats, bars = Audio2Beats(checkpoint_path=str(checkpoint), device=device)(samples, RATE)
            beats, bars = list(map(float, beats)), list(map(float, bars))
            backend = "Beat This! " + device
        elif len(peaks) >= 3:
            if not hasattr(signal, "hann"):
                signal.hann = signal.windows.hann
            # Estimate tempo separately in overlapping windows; retain each core once.
            core = round(4*RATE/HOP)
            tracked = []
            for begin in range(0,len(strength),core):
                left = max(0,begin-core//2)
                right = min(len(strength),begin+core+core//2)
                _, local = librosa.beat.beat_track(onset_envelope=strength[left:right],
                                                    sr=RATE, trim=False)
                for frame in local+left:
                    if begin<=frame<begin+core and (not tracked or frame-tracked[-1]>RATE/HOP*.22):
                        tracked.append(frame)
            frames = np.asarray(tracked,dtype=int)
            beats = (frames*HOP/RATE).tolist()
            if len(frames) >= 12:
                accents = [np.mean(attacks[frames[k::4]]) for k in range(4)]
                order = np.argsort(accents)
                if accents[order[-1]] > accents[order[-2]] * 1.15:
                    bars = beats[int(order[-1])::4]
        return beats, bars, events, backend


def structural_events(samples, energy):
    """Segment changes in timbre; label repeated sections conservatively."""
    if len(samples) < RATE*16 or np.max(energy) < .02:
        return []
    hop = 2048
    features = librosa.feature.mfcc(y=samples, sr=RATE, hop_length=hop, n_mfcc=13)
    # Pool into roughly one-second observations before temporal clustering.
    stride = 10
    features = librosa.util.sync(features, np.arange(0,features.shape[1],stride))
    features = (features-features.mean(axis=1,keepdims=True))/(features.std(axis=1,keepdims=True)+1e-5)
    count = min(64,max(2,round(len(samples)/RATE/10)))
    cuts = librosa.segment.agglomerative(features,k=count).tolist() + [features.shape[1]]
    regions = []
    for left,right in zip(cuts,cuts[1:]):
        start = left*hop*stride/RATE
        end = min(len(samples)/RATE,right*hop*stride/RATE)
        power = energy[int(start*10):max(int(start*10)+1,int(end*10))]
        regions.append((start,end,features[:,left:right].mean(axis=1),float(np.mean(power))))
    labels = ["Section"]*len(regions)
    for i,(start,end,signature,power) in enumerate(regions):
        if end-start < 4:
            continue
        repeats = [j for j,other in enumerate(regions) if abs(j-i)>1
                   and np.mean((signature-other[2])**2)<.18 and abs(power-other[3])<.12]
        if repeats:
            labels[i] = "Chorus candidate" if power>np.median(energy)+.05 else "Verse candidate"
        elif i in (0,len(regions)-1) and power < np.median(energy)-.12:
            labels[i] = "Intro candidate" if i==0 else "Outro candidate"
    choruses = [i for i,label in enumerate(labels) if label=="Chorus candidate"]
    if len(choruses)>=2:
        for i in range(choruses[-2]+1,choruses[-1]):
            if labels[i]=="Section" and regions[i][1]-regions[i][0]>=4:
                labels[i]="Bridge candidate"
    return [[region[0],label] for region,label in zip(regions,labels)]


class AudioAnalyzer:
    def analyze(self, data, checkpoint):
        runtime = Path(sys.executable).parent
        bundled = runtime/("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
        ffmpeg = str(bundled) if getattr(sys, "frozen", False) else "ffmpeg"
        pcm = subprocess.run([ffmpeg,"-v","error","-i","pipe:0","-vn","-ac","1","-ar",str(RATE),
                              "-f","f32le","pipe:1"],input=data,stdout=subprocess.PIPE,check=True,
                             creationflags=0x08000000 if os.name == "nt" else 0).stdout
        samples = np.frombuffer(pcm,dtype="<f4")
        if not len(samples):
            raise ValueError("Empty soundtrack")
        beats, bars, events, backend = MusicEventDetector().detect(samples, checkpoint)
        step = RATE//10
        blocks = np.pad(samples,(0,(-len(samples))%step)).reshape(-1,step)
        rms = normalized(np.sqrt(np.mean(blocks**2,axis=1)))
        wave = np.max(np.abs(blocks),axis=1)
        percussion = np.zeros(len(blocks))
        for t, strength in events:
            i = min(len(blocks)-1,int(t*10))
            percussion[i] = max(percussion[i],strength)
        energy = gaussian_filter1d(rms,3)
        delta = np.diff(energy,prepend=energy[0])
        envelope = np.round(np.stack([wave,energy,delta,percussion],axis=1),4).tolist()
        novelty = np.abs(gaussian_filter1d(delta,6))
        boundaries = signal.find_peaks(novelty,distance=40,prominence=.012)[0]
        sections = [[float(i/10),"Energy rise" if delta[i]>0 else "Energy drop"] for i in boundaries]
        sections.extend(structural_events(samples, energy))
        smooth = gaussian_filter1d(energy,10)
        for peak in signal.find_peaks(smooth,distance=80,prominence=.22)[0]:
            if smooth[peak] > .75:
                sections.append([float(peak/10),"Climax candidate"])
                before = max(0,peak-40)
                if smooth[peak]-smooth[before]>.22:
                    sections.append([float(before/10),"Build-up candidate"])
        sections.sort()
        tempo = [[b,60/(b-a)] for a,b in zip(beats,beats[1:]) if b>a]
        return MusicAnalysisResult(len(samples)/RATE,float(np.median([v for _,v in tempo])) if tempo else 0,
                                   beats,bars,tempo,events,sections,envelope,backend)


def main():
    data = sys.stdin.buffer.read()
    force_cpu = os.environ.get("GAUDO_FORCE_CPU") == "1"
    checkpoint = None if force_cpu else os.environ.get("GAUDO_BEAT_CHECKPOINT")
    installation = Path(".local-music").resolve()
    if not force_cpu and importlib.util.find_spec("torch") is not None and not checkpoint and (installation/"small0.ckpt").is_file() and (installation/"packages/beat_this").is_dir():
        sys.path.insert(0,str(installation/"packages"))
        checkpoint = installation/"small0.ckpt"
    model = hashlib.sha256(Path(checkpoint).read_bytes()).hexdigest() if checkpoint else "cpu"
    fingerprint = hashlib.sha256(data).hexdigest()
    semantic = None
    if os.environ.get("GAUDO_STRUCTURE_DIR"):
        sidecar = Path(os.environ["GAUDO_STRUCTURE_DIR"])/(fingerprint+".json")
        if sidecar.exists():
            semantic = sidecar.read_bytes()
    key = hashlib.sha256(repr((fingerprint,VERSION,librosa.__version__,RATE,HOP,model)).encode()
                         + (semantic or b"")).hexdigest()
    directory = cache_root
    target = directory/(key+".json")
    if not target.exists():
        result = AudioAnalyzer().analyze(data, checkpoint)
        if semantic:
            segments = json.loads(semantic)["segments"]
            result.sections = [[float(segment["start"]),str(segment["label"])] for segment in segments
                               if 0 <= float(segment["start"]) < result.duration]
        with tempfile.NamedTemporaryFile(dir=directory,mode="w",delete=False) as out:
            json.dump(dict(asdict(result),fingerprint=fingerprint),out,allow_nan=False)
        os.replace(out.name,target)
    output = json.loads(target.read_text())
    output["device"] = "cuda" if "cuda" in output.get("backend", "").lower() else "cpu"
    print(json.dumps(output))


if __name__ == "__main__":
    main()
