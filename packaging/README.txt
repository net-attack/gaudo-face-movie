GAUDO — Portable desktop studio

Windows 10/11 (64-bit): Extract the entire ZIP, then double-click gaudo.exe.
Linux x86_64 (Ubuntu 22.04 or newer): Extract the archive and run ./gaudo.
macOS 15+ (Apple Silicon, experimental alpha): Extract the archive, open Terminal
in the extracted folder and run ./gaudo. This build has no automated runtime tests
and is not signed with an Apple Developer certificate or notarized.
Gaudo opens http://127.0.0.1:8766 in your default browser.
Keep the console window open while working. Close it or press Ctrl+C to stop.
The runtime folder must stay beside the executable. No Rust, Python or FFmpeg
installation is needed. A modern browser is required.

Connect to Synology Photos using your QuickConnect ID or DSM address.
The saved NAS session is reused after restarting Gaudo. No password is saved.
All processing runs locally. A NAS import needs a connection to your Synology.
Local source-photo uploads are not supported; a mosaic target portrait may be uploaded.
Library cache controls are available
in Connection settings. The photo cache belongs to your browser profile.
The portable analyzer uses librosa on the CPU. Optional Beat This! weights and
the personal Synopticon database are not included.
Music analysis caches results in ~/.cache/gaudo/music (Windows: your user folder).
Video exports use the system temporary directory.

Advanced: gaudo --no-browser starts the service without opening a browser.
Source, documentation and updates:
https://github.com/net-attack/gaudo-face-movie
Third-party notices are in the licenses folder.

Face Mosaic: choose Face Mosaic in the project selector. Render from Synology originals using a regular grid or variable-size collage. HEIC is the default output with a configurable 30 MB maximum; JPEG is also available. The imaging runtime is included in runtime/imaging. No separate Python or image codec installation is needed for export. HEIC viewing support depends on your installed viewer.

Song coverage: the default shows photos once and fades the music. Whole-song modes reuse photos at the musical pace, with optional recurring chorus motifs.
Experimental local song stories use Whisper and CLIP. The included runtime downloads up to about 450 MB of model weights only when you explicitly start local analysis. Audio, photos, transcripts and generated labels are processed and cached on this device. The result is a suggestion, not verified image metadata. Multilingual text matching supports German, English and other model-supported languages. Optional online lookup can identify songs using Shazam audio fingerprints and retrieve timed lyrics from LRCLIB; it is off by default. Metadata/fingerprints are sent only when enabled; photos remain local. Missing timed lyrics fall back to local speech recognition.
