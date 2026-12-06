import json
import subprocess
import sys
import numpy as np
import scipy.signal
import librosa

# Older librosa uses the scipy.signal alias removed in SciPy 1.13.
if not hasattr(scipy.signal, "hann"):
    scipy.signal.hann = scipy.signal.windows.hann
pcm = subprocess.run(["ffmpeg", "-v", "error", "-f", "mp3", "-i", "pipe:0", "-vn",
                      "-ac", "1", "-ar", "22050", "-f", "f32le", "pipe:1"],
                     input=sys.stdin.buffer.read(), stdout=subprocess.PIPE, check=True).stdout
samples = np.frombuffer(pcm, dtype="<f4")
onsets = librosa.onset.onset_strength(y=samples, sr=22050)
tempo, frames = librosa.beat.beat_track(onset_envelope=onsets, sr=22050, trim=False)
print(json.dumps(dict(duration=len(samples)/22050, bpm=float(np.asarray(tempo).item()),
                      beats=librosa.frames_to_time(frames, sr=22050).tolist())))
