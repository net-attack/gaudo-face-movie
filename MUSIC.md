# Music-aware transitions

Choose an audio file in Music, then import photos or edit an existing cut. FFmpeg decodes locally installed formats including MP3, WAV, FLAC, AAC and Ogg. Browser audio playback depends on browser codec support. The local service accepts uploads up to 80 MiB.

## Editing

Cinematic Adaptive scores beats, downbeats, accents and section changes. High energy favors shorter shots. Beat Sync targets beats; Downbeat Sync gives bar starts extra weight and uses ordinary beats when bar evidence is weak. Off uses even timing. Manual exposes numbered cut completion frames, counted from the beginning of the film at 24 fps. Regenerate clears manual edits and reuses the loaded analysis. Preview position scrubs the film; Preview from here auditions a cut.

Sync intensity controls the musical reward relative to regular spacing. Accent sensitivity and section weight change the strength of the corresponding events in Cinematic Adaptive. Adaptive transition speed shortens the transition in energetic passages and lengthens it in quiet ones. Set the base transition duration under Duration and transitions. Photos cut into the aligned stack on musical accents. The next distinct beat inside the shot starts the camera move. If the shot has no later beat with room for movement, the camera holds. With no beat grid, the camera waits one third of the shot. A zero zoom duration holds the framing.

The minimum and maximum apply to the entire shot including its transition. The default maximum is two seconds. A feasible music selection fills the film. For longer tracks the automatic rhythmic modes reserve scheduling headroom below the maximum and trim the audio with the existing fade. The film ends by the last complete video frame in the selected soundtrack, even with an explicit duration. If the requested length cannot accommodate the shot limits, the scheduler relaxes them, reports this in the editor and retains at least one frame per photo. The existing photo selection owns chronological ordering; when the music has fewer frames than selected photos, only the earliest photos that fit are shown and the preview reports the limit.

## Analysis and rendering

The Python AudioAnalyzer decodes mono PCM at 22,050 Hz. MusicEventDetector uses librosa spectral onset strength, peak detection and beat tracking. Local tempo is estimated from successive beat intervals. The CPU bar estimate requires at least three four-beat groups and a distinct accent phase. It assumes four-beat meter; it may omit or misplace downbeats. Onset strength provides a proxy for percussive activity. Waveform peak, smoothed RMS energy, energy change and onset activity are stored at 10 Hz. MFCC temporal clustering proposes boundaries. Recurrent, similarly energetic sections can suggest verse or chorus; quieter bookends and dissimilar intervening sections can suggest other roles. Labels are hypotheses. Strong envelope changes and prominent sustained peaks suggest builds, drops and climaxes. Silence and tracks without clear pulse retain deterministic timing.

The JSON analysis cache uses a SHA-256 audio fingerprint, recipe version, sample rate, hop size, librosa version, optional checkpoint digest and optional semantic annotation contents. Entries are written atomically. Set GAUDO_MUSIC_CACHE to choose the directory. All analysis settings are service-local. Editing a timeline only runs the JavaScript scheduler.

TransitionScheduler uses dynamic programming over all ordered boundaries, with a two-second search band around each evenly spaced boundary to bound cost. Each edge represents one entire shot. Its cost combines local duration preference with musical salience at the image cut. This finds the best path within the band. Absolute integer frames avoid accumulated rounding drift. The final TransitionPlan supplies both shot boundaries and effect durations to preview and export. The waveform editor visualizes the same plan.

## Optional model input

The studio uses the local Beat This! small0 installation when .local-music contains small0.ckpt and packages/beat_this. The soundtrack summary identifies the active backend. Without that installation the fallback uses existing NumPy, SciPy and librosa dependencies. Beat This! supports PyTorch 2 or later. To use it, install a compatible beat-this and PyTorch environment for the service and set GAUDO_BEAT_CHECKPOINT to an existing local checkpoint. The analyzer selects CUDA when available and retries on CPU if CUDA inference fails. The application never requests weights. Upstream publishes code and weights under MIT. [Beat This!](https://github.com/CPJKU/beat_this)

All-In-One uses a separate PyTorch, NATTEN and Demucs stack. To reuse its functional annotations, set GAUDO_STRUCTURE_DIR to a directory of local All-In-One result files named after the SHA-256 digest of the original audio bytes with a .json suffix. The segments array supplies start times and labels. These replace the heuristic sections. No All-In-One inference process or automatic model installation is started by Gaudo. [All-In-One installation](https://github.com/mir-aidj/all-in-one) and [model license](https://huggingface.co/taejunkim/allinone)

## Validation

Run the following from the repository root:

    node --test tests/music.test.mjs
    python3 tests/music_analysis.py
    GAUDO_TEST_TRACK=/path/to/recording.ogg python3 tests/music_analysis.py

The recording test accepts a local file. Development validation used Kevin MacLeod's “Vibe Ace” from the librosa sample collection (CC BY 3.0). The recording is not distributed in this repository.
