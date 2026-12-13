GAUDO — Portable desktop studio

Windows 10/11 (64-bit): Extract the entire ZIP, then double-click gaudo.exe.
Linux x86_64 (Ubuntu 22.04 or newer): Extract the archive and run ./gaudo.
Gaudo opens http://127.0.0.1:8766 in your default browser.
Keep the console window open while working. Close it or press Ctrl+C to stop.
The runtime folder must stay beside the executable. No Rust, Python or FFmpeg
installation is needed. A modern browser is required.

Connect to Synology Photos using your QuickConnect ID or DSM address.
The saved NAS session is reused after restarting Gaudo. No password is saved.
All processing runs locally. A NAS import needs a connection to your Synology.
Local photo uploads are not supported. Library cache controls are available
in Connection settings. The photo cache belongs to your browser profile.
The portable analyzer uses librosa on the CPU. Optional Beat This! weights and
the personal Synopticon database are not included.
Music analysis caches results in ~/.cache/gaudo/music (Windows: your user folder).
Video exports use the system temporary directory.

Advanced: gaudo --no-browser starts the service without opening a browser.
Source, documentation and updates:
https://github.com/net-attack/gaudo-face-movie
Third-party notices are in the licenses folder.
