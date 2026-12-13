A new alpha of Gaudo’s local face-movie studio for Synology Photos.

## What changed

- A guided sidebar workflow: **Connection → Choose photos → Shape your film → Export**.
- Saved Synology sessions across application restarts, with no saved password or browser-held NAS token. Personal and Shared photo spaces are supported.
- QuickConnect ID/portal resolution with verified HTTPS endpoints and a relay fallback, alongside direct LAN/DSM connections.
- Searchable person cards, background catalog preparation and a per-person local cache for metadata, previews and refined face measurements.
- Local date filtering and cached asset reuse when adding music. Cache usage and per-person/global deletion controls are available in Connection settings.
- A chronological gallery with related image groups, thumbnail sizing and selected/excluded filters. Choose highlights, all photos, or reduced static repetitions while preserving action sequences.
- A shared timeline with photo thumbnails above the audio waveform, beat/downbeat markers, seeking and adjustable zoom.
- A branded start screen and loading states featuring the Gaudo mascot.
- English interface, documentation and release notes, including thanks to [Synopticon](https://github.com/fdebijl/synopticon).

Local photo uploads have been removed: Gaudo uses the people already identified by Synology Photos and refines their imported face alignment locally.

## Download and start

- **Windows x64:** Extract the complete ZIP and run `gaudo.exe`.
- **Linux x86_64:** Extract the tar.gz and run `./gaudo`. Requires glibc 2.35+, such as Ubuntu 22.04+ or Debian 12+.

Keep the `runtime` folder beside the executable and the console window open while working. The studio opens in your browser. FFmpeg, face models and CPU music analysis are included. No separate Rust, Python or FFmpeg installation is needed. Checksums and third-party notices are included.

## Alpha notes

Cache data belongs to the browser profile that opens Gaudo. A complete library snapshot and all-photo processing can take time on the first run; subsequent runs reuse cached assets. The native connection and browser cache are separate from a saved film project.

Synology may expire sessions, and QuickConnect availability depends on your NAS configuration. Automated authentication and UI checks use a fake DSM and synthetic photos; live NAS/QuickConnect behavior and real-photo detector accuracy require separate real-device validation.
