<p align="center"><img src="brand/banner.webp" alt="Gaudo — Synology Photos face movie and photo mosaic creator" width="900"></p>

# Gaudo — Face Movies and Photo Mosaics for Synology Photos

**Create Picasa-style face movies, face timeline videos and photo mosaics from your Synology Photos people albums.** Gaudo is a local, GPL-3.0 open-source app for Windows, Linux and experimental Apple Silicon macOS. Connect your Synology NAS through QuickConnect or your local network, select a person and turn their photos into a face-aligned MP4 or a portrait made from hundreds of smaller photos.

[Project website](https://net-attack.github.io/gaudo-face-movie/) · [Download alpha builds](https://github.com/net-attack/gaudo-face-movie/releases) · [Contribute](CONTRIBUTING.md) · [Ask a question](https://github.com/net-attack/gaudo-face-movie/discussions) · [Report a bug](https://github.com/net-attack/gaudo-face-movie/issues/new/choose)

Gaudo brings photos of one person together, refines their facial landmarks locally and aligns each new image with the previous one. Add music, see every cut on a shared photo/audio timeline and export an MP4 on your own computer.

Face Mosaic also rebuilds a chosen portrait entirely from the same person’s photos, with grid/collage layouts and size-limited HEIC or JPEG export.

Inspired by Picasa’s Face Movies, with the same wordplay: Picasso → Picasa, Gaudí → Gaudo.

## What can I make with my Synology Photos library?

- **A face movie or face timeline:** watch a child grow up, create a birthday video or follow one person through years of photos, with aligned eyes and faces.
- **A music photo slideshow:** cut to beats, fade the song when photos finish or reuse photos to fill the whole song. Optional experimental lyric/image matching stays local except for explicitly enabled song lookup.
- **A photo mosaic portrait:** rebuild a target portrait only from the person's photos, with varied tiles, progressive refinement, zoomable preview and HEIC/JPEG export.

Synology Photos must already have recognized people. Gaudo refines those assignments locally; it does not replace NAS face indexing or support arbitrary local source-photo libraries. Personal and Shared space are supported. This is an independent community project, not affiliated with or endorsed by Synology or Google.

## Download and run

Get a portable build from [GitHub Releases](https://github.com/net-attack/gaudo-face-movie/releases). Alpha releases are marked as prereleases.

- **Windows 10/11, x64:** Extract the entire `gaudo-windows-x64-portable.zip` and run `gaudo.exe`.
- **Linux, x86_64:** Extract `gaudo-linux-x86_64-portable.tar.gz` and run `./gaudo`. Requires glibc 2.35 or later, such as Ubuntu 22.04+ or Debian 12+.
- **macOS 15+, Apple Silicon (experimental alpha):** Extract `gaudo-macos-arm64-portable.tar.gz`, open Terminal in the extracted folder and run `./gaudo`. The Mac build has no automated runtime tests and is not signed with an Apple Developer certificate or notarized.

Keep the `runtime` folder beside the executable and the console window open while working. Gaudo opens its studio in your default browser. FFmpeg, face recognition models and CPU music analysis are included; no separate Rust, Python or FFmpeg installation is needed. A modern browser is required. Closing the console stops the local service.

From **v0.0.1-alpha.5**, Gaudo checks GitHub for newer releases in the background when it starts. Open **Connection → About & updates** to check manually. A new-version notice links to the matching portable download and release notes. Updates are never installed automatically: download the archive, close Gaudo and replace the portable application folder. Your saved connection and browser cache remain on this device. Earlier versions need this first upgrade to be downloaded manually.

A fixed activity banner at the bottom stacks concurrent operations with their own counts and progress. Foreground work appears first, while background indexing, photo detail loading and music analysis remain visible. Export cancellation is available in the same banner.

## Work in any order

1. **Connection.** Enter your QuickConnect ID or your NAS’s DSM address, sign in and choose **Personal space** or **Shared space**. Synology Photos must already have identified the people in your library. The connection is saved on this computer and checked when Gaudo starts again. You can remove it in Connection settings.
2. **Person & photos.** Click a person. Gaudo loads the catalog and prepares the selection automatically. Choose **Suggested highlights**, **All photos, in order**, or **Reduce similar photos** and change the date range whenever needed; there is no separate Prepare button. Rapid changes are debounced and stale work is canceled.
3. **Music and style.** Person/photo controls and the music picker are shared project inputs, available from Photos, Film settings and Export. Add music before or after selecting photos, switch people without losing the song or title settings, and refine the selection without following a wizard. The timeline shows photo thumbnails with their actual durations above the audio waveform. Click either track to preview that moment. Face placement remains automatic.
4. **Export.** Choose Full HD or 4K and save the film as an MP4. Export uses 24 frames per second, H.264 video and AAC audio when a soundtrack is present.

Under **Film settings → Opening title**, enter an optional title. The default card uses white text on black for three seconds; duration, colors and text size are configurable. Preview playback and MP4 export include the card before the photo sequence. The music starts after it, preserving the existing photo/beat alignment. The displayed export duration includes the title; the photo/audio timeline still shows the photo sequence itself.

Each prepared photo has a **Show in Synology Photos** link that opens the corresponding Personal or Shared space photo in a new tab. Corrections stay in Synology’s own interface; Gaudo does not change or remove person tags. Your browser may ask you to sign in to DSM separately; the saved API session token is never included in a link. Use **Refresh catalog from NAS** after changing assignments.

The preview has a **fullscreen** button, with play/pause and an exit control. Press Escape to return.

The photo gallery scrolls vertically, groups related photos chronologically and provides thumbnail sizing and selected/excluded filters. Include or exclude a photo directly; **Restore suggested selection** returns to the automatic proposal.

If the selected photos exceed the soundtrack's shot budget, Gaudo automatically uses a chronological subset spread across the selection, prioritizing explicitly kept photos. The budget follows the musical cutting pace and any shorter film duration. The remaining photos stay in the local library and gallery; an on-screen count explains the subset. Finishing a large face review prepares the preview in small batches with progress, and diagnostic logging is batched to avoid repeated browser layout work.

Local source-photo uploads are intentionally not supported; only a mosaic target portrait may be uploaded. Synology Photos supplies the person identity; local face detection refines the alignment of those imported photos. It is not a separate face-library management workflow.

## A library that gets faster as you use it

Gaudo separates the NAS catalog, cached photo assets and the film plan:

- Metadata is indexed once per person, account, NAS and photo space. Date changes filter that snapshot locally.
- Previews, scene features and refined face measurements are cached on the device. Preparing the same person again reuses them.
- Adding music recalculates the selection and cut timing. It does not reload the NAS catalog. Additional previews are fetched only if the new selection needs photos that have not been prepared yet.
- The default highlight count adapts to collection size, capture days and month coverage, with Compact, Balanced and Detailed choices. A custom photo count is also available in Choose photos. Large automatic selections compare at least 600 evenly distributed thumbnail samples, increasing that budget for larger requested counts, before loading a face-refinement shortlist. Without music or an explicit duration, film length grows with the selected photos. **All photos** and **Reduce similar photos** consider the selected date range without that automatic sampling shortcut and can take longer on a cold cache.
- **Reduce similar photos** chooses a representative of a static scene while retaining changing moments in short action sequences. Similar portraits from different days remain separate moments. This is a visual heuristic, not a guarantee of recognizing every event.

Open **Connection → Local library cache** to see estimated usage, set a preview storage target, clear one person or clear the whole library cache. Cached photos live in IndexedDB in the browser profile that opens Gaudo. Clearing browser site data also clears that cache. Complete cached catalogs open immediately, including when the reported photo count has changed. After 15 minutes, Gaudo checks the newest 100 entries in the background; unchanged catalogs need no full reload. Changed counts or recent entries trigger a background rebuild. Use **Refresh catalog from NAS** for a full reconciliation, including edits to older photos. Cache reads preserve the original catalog order. NAS originals are never changed. The in-memory film is not a persistent project and must be prepared again after reopening the app.

## Connection and authentication

### Optional tablet access on a private home network (development)

The native service stays bound to loopback. `packaging/lan.py` adds an opt-in HTTPS bridge with a private pairing link; it requires Python 3 and OpenSSL on the host. Start Gaudo first, then run:

```sh
python3 packaging/lan.py --address 192.168.1.20
```

Replace the example address with the PC's private LAN IPv4 address. The bridge listens on port 8767 and expects the tablet to use HTTPS on port 8766. When running under WSL, forward Windows port 8766 on that LAN address to the WSL address on port 8767. The helper below must run in an administrator PowerShell window; it adds a firewall rule restricted to the private network profile and local subnet:

```powershell
& .\packaging\enable-lan-wsl.ps1 -LanAddress 192.168.1.20 -WslAddress 172.24.72.80
```

Open the printed pairing link on the tablet. The self-signed certificate requires a browser exception or installation as a trusted certificate on the tablet. HTTPS is required for browser cryptography and related media functions. The pairing secret is removed from the address after opening and replaced with a secure HTTP-only cookie. Restarting the bridge revokes old pairings. No router port forwarding is needed.

If the tablet blocks the pairing cookie, open the plain HTTPS address in Safari or Chrome and use the printed cookie-free browser login (`gaudo` and the generated tablet password). These credentials authorize the bridge only and are never forwarded to the NAS or native service. `--keep-pairing` explicitly preserves previous bridge credentials across a restart; the default generates new ones.

The PC's saved NAS connection is shared with paired devices. Browser photo caches, selections, previews and film rendering belong to the device/browser that opens the studio; this is not remote desktop or synchronization of the PC's open editing session. Native analysis helpers continue to run on the PC. WSL's IP can change after restarting Windows; rerun the forwarding helper with the new IP in that case.

To remove the Windows network access, run as administrator (adjust the address):

```powershell
netsh interface portproxy delete v4tov4 listenaddress=192.168.1.20 listenport=8766
Remove-NetFirewallRule -Name Gaudo-Tablet-HTTPS
```

### NAS authentication

Direct DSM addresses support HTTP and HTTPS, including LAN addresses and custom ports. HTTPS certificates must be trusted by the operating system. HTTP is available for explicitly entered addresses and sends credentials unencrypted.

QuickConnect IDs and standard QuickConnect portal links are resolved through Synology discovery. Gaudo probes HTTPS candidates, verifies the NAS identity and tries an HTTPS relay when necessary. Enable DSM access and, when needed, relay service in your NAS QuickConnect settings. Certificate validation stays enabled; QuickConnect is not silently downgraded to HTTP. Availability depends on Synology’s service and your NAS configuration.

The native service saves the Synology session identifier in the current user’s configuration directory, with owner-only permissions on Unix. It does not store passwords or one-time codes, and does not send the session token back to browser code. Removing a connection deletes it locally even if the NAS is offline. Synology may expire or revoke a session, in which case Gaudo asks you to sign in again.

- **Linux:** `$XDG_CONFIG_HOME/gaudo/connection.json`, or `~/.config/gaudo/connection.json`.
- **Windows:** `%APPDATA%/Gaudo/connection.json`.
- Set `GAUDO_CONFIG_DIR` to use a different configuration directory.

## Thanks to Synopticon

A big thank-you to the maintainers and contributors of **[Synopticon](https://github.com/fdebijl/synopticon)**, an open-source companion to Synology Photos.

Synopticon offers enhanced face detection, face grouping, reassignment and review tools for improving an existing Synology Photos people library. If Synology misses faces or assigns photos to the wrong person, we recommend exploring Synopticon and reviewing its proposed corrections. A better-maintained people library gives Gaudo a stronger starting point for its films.

The projects complement each other: **Synopticon improves the photo and face library; Gaudo turns the selected person’s photos into a locally rendered film.** Synopticon is an optional, independent project and is not included in the portable downloads. See its documentation for installation, review and writeback behavior.

Development setups can additionally consult an existing local Synopticon catalog for capture dates and missing face boxes. That optional local integration is distinct from the main Synology Photos API workflow.

## Timing, music and rendering

Leave film length and zoom duration empty for automatic timing. Without music, automatic highlights use short running-time ceilings for each style. The selected music excerpt caps film duration; the soundtrack fades out over its final second. Set zoom duration to zero for fixed framing.

Photo and music tracks share the same 24 fps plan used for export. Light blue ticks mark beats; darker blue lines mark downbeats. The warm-colored playhead shows the current position. The width of each photo clip is its actual on-screen duration, not a separate schematic marker.

Face alignment uses a shared eye-normalized camera at each cut. The next photo inherits the previous camera position and scale; the following musical cue can start its zoom. Head tilt can rotate a photo and its frame. Earlier photos remain visible in the stack where later ones do not cover them. Synology supplies selection previews; export requests larger previews or originals only when a visible shot needs more detail.

See [Music-aware transitions](MUSIC.md), [Storytelling](STORYTELLING.md) and [Alignment fitness](benchmarks/ALIGNMENT.md) for algorithm details and validation limits. The portable analyzer uses librosa on the CPU. Optional Beat This! weights and a personal Synopticon database are not bundled. Browser Canvas/WebGL and the local Rust service provide the processing path; GPU use depends on the browser and detector backend, and is not a promise of GPU-accelerated video encoding.

## Build and develop

Install Rust, Cargo and rustup, then:

```sh
rustup target add wasm32-unknown-unknown
cargo build --locked --release --target wasm32-unknown-unknown
cargo run --manifest-path server/Cargo.toml -- --no-browser
```

Open [the local studio](http://127.0.0.1:8766). Synology import and export use the local Rust service. For development music analysis, install FFmpeg plus Python 3 with the packages listed in [packaging/requirements.txt](packaging/requirements.txt).

Build the portable analyzer and package on the target operating system:

```sh
python -m PyInstaller --noconfirm packaging/analyzer.spec
python -m PyInstaller --noconfirm packaging/imaging.spec
python -m PyInstaller --noconfirm packaging/semantic.spec
python packaging/build.py
python packaging/smoke.py
```

Build the Rust service in release mode first. On Windows, use an explicit `x86_64-pc-windows-msvc` target with `RUSTFLAGS="-C target-feature=+crt-static"` to include the CRT; the packaging script checks the resulting executable imports. The [release workflow](.github/workflows/release.yml) documents the full native build process. Run it manually for artifacts, optionally supplying a release tag, or push a `v*` tag. Prerelease tags are published as GitHub prereleases only after the builds and checks pass.

Useful checks:

```sh
node --test tests/*.test.mjs
cargo test --manifest-path server/Cargo.toml
python tests/connection.py server/target/debug/gaudo
node tests/studio-ui.cjs --server server/target/debug/gaudo
```

The browser test requires Playwright and its Chromium browser; `--playwright` and `--browser` can point to existing installations. Authentication tests use an isolated profile and a fake DSM. UI tests use synthetic photos and fixture recognition results; they do not measure detector accuracy or prove connectivity to every live QuickConnect setup. See [the workflow and cache design](docs/WORKFLOW.md) for state boundaries and invalidation rules.

Face recognition uses the bundled face-api.js 0.22.2 models; see [its license](models/LICENSE). Portable packages include third-party notices and SHA-256 checksums.

## Contributing and community

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, architecture, offline tests and pull-request expectations. Documentation, accessibility feedback, synthetic bug reproductions and code are welcome. Use [Discussions](https://github.com/net-attack/gaudo-face-movie/discussions) for support and ideas, and [issue templates](https://github.com/net-attack/gaudo-face-movie/issues/new/choose) for actionable reports. Please follow the [community conduct guidelines](CODE_OF_CONDUCT.md). Report vulnerabilities through [SECURITY.md](SECURITY.md), not public issues.

## License and third-party notices

Gaudo's own code is licensed under **[GNU GPL v3.0 only](LICENSE)**. Third-party dependencies and model weights retain their original licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for sources, attribution and the notices included in portable archives. Your photos, songs and exports are not automatically relicensed under Gaudo's software license.

Face alignment uses eye position and rotation plus robust distances between eye corners, nose, mouth and jaw landmarks. Stable features carry more weight; expression-sensitive features carry less. Scale corrections are limited to 15%. Camera zoom is optional and disabled by default to keep face size steady. Ear landmarks are not provided by the current detector.

The review dialog starts with a quick scan. If a face is missing, **Scan photo thoroughly** runs a stronger SSD detector and scans a detailed copy in overlapping tiles. These scan results and manual choices are cached locally. It uses the WebGL backend when available and falls back to CPU. Detected frames can be selected and confirmed for the local film; NAS assignments are never changed.

Face refinement tries the fast detector first and falls back to the stronger detector with full-image context when needed. A fallback match must still overlap the selected NAS face box unambiguously and pass landmark geometry checks. Successful measurements are cached; previously failed measurements are retried with the improved detector.

Choose photos also offers a minimum-quality setting tied to Full HD / 4K. You can require original dimensions at least as large as the video, or reject photos that would require face upscaling at the maximum zoom while visible. The latter uses original dimensions and measured eye spacing, so small faces inside large originals are also checked. Missing resolution metadata is excluded when a minimum is required. Quality filters, similar-scene reduction, face refinement and explicit music/duration constraints can reduce the requested count. **All photos, in order** removes the highlight budget.

The automatic recommendation is a metadata-based estimate with diminishing returns as photo and capture-day counts grow, plus month coverage. It is not a recognition or quality score; visual duplicate reduction and quality filtering determine the final eligible selection.

In face review, **Automatically scan thoroughly when refinement fails** retries a clicked face with the detailed detector and remembers the checkbox setting locally. Scanning tries browser-compatible NAS previews and falls back to the cached photo when a source cannot be decoded. Errors distinguish image decoding, model loading and computation; a failed scan is never reported as complete.


### Face Mosaic

Choose **Face Mosaic** in the project selector. Connect the same Synology Photos library, choose a person and date range, then prepare the mosaic sources. No local face landmark marking is needed for this mode. Exclude individual source photos or choose one as the target portrait.

Use a uniform photo grid or a collage with mixed tile sizes and optional gaps. Photo colors and spatial details are matched to the target. **Use every selected source photo** places each source at least once; this can trade target similarity for broader photo coverage. The target portrait is excluded from the tiles by default, and its pixels are never overlaid on the result.

Preview matching uses cached photo features. The target is analyzed from its NAS original, and every source used for export is downloaded as an original and resized only to its tile dimensions. HEIC is the default output, with JPEG also available. The file-size limit defaults to **30 MB** and is configurable from 1 to 500 MB. Encoding adjusts compression without silently reducing the requested canvas dimensions. If the limit cannot be met at supported quality, Gaudo asks for a larger limit or smaller canvas. Canvases are limited to 80 megapixels to bound memory use. HEIC viewing depends on the viewer installed on your device.

The portable imaging helper includes Pillow and pillow-heif/libheif. Neither Python nor a system HEIC codec needs to be installed separately. HEIC, TIFF, JPEG, PNG and WebP originals can also be decoded locally for face review. Manual alignment and thorough face scans use original NAS pixels, never a silent thumbnail fallback. Coordinates are mapped back to the lightweight video preview; original image data is not persisted in the browser catalog.


Mosaic target selection uses a lazy-loaded photo tile picker with filename/date search, date filters, and sorting by date, natural filename or original resolution. A local image can be uploaded **only as the target portrait**; it never becomes a NAS source photo. Source photo imports remain Synology-only. Mosaic feature analysis is reused from the per-photo browser cache, with separate cached/new counts in the activity display.

In mosaic fullscreen, use the mouse wheel, pinch gesture, +/− buttons, or keyboard +/− to zoom, drag to pan, and Fit or 0 to reset. Higher-resolution photos are loaded only for the visible area, progressing to NAS originals when needed. Image requests pause briefly during active navigation, and off-screen requests are canceled where possible. Parallel operations stay visible as individual progress rows in the shared activity footer.

Camera RAW photos (including RAF, NEF, CR2/CR3, ARW and DNG) are excluded from video, mosaic sources and target selection before preview/original requests. RAW targets cannot be uploaded. The NAS proxy also rejects declared RAW attachments before downloading their body. Cached RAW metadata can remain in the catalog but is never used as a project image.

Appearance can be set to **Light**, **Dark** or **Auto** in the studio header. Auto follows your operating system; your choice is saved on this device.

Mosaic matching uses spatial color and edge descriptors, then continuously subdivides poorly matched regions and grows the output resolution when needed (up to the 80 megapixel canvas budget). Live previews retain the best result; use **Stop & keep result** to stop and export it. Configure only the quality goal; no adaptive tile or pass limit is required. Similarity is an estimated color/structure score, not identity confidence; a restricted color palette may prevent reaching the target. Source analysis is cached independently of the portrait and layout.

In Face Mosaic mode, selecting a person starts source preparation automatically. Changing the date range reuses cached photo features; no separate Prepare action is needed.

Music synchronization derives the automatic minimum shot length and highlight budget from detected beat spacing. Fast, steady music can cut once per beat, including intervals below half a second. If there are too few photos, the default shortens the music; choose **Hold photos until the music ends** to retain the full excerpt. Explicit minimum shot length and film duration settings remain available.

Mosaics avoid adjacent reuse of the same photo by default, including corner contact and mixed-size collage tiles. Disable **Avoid the same photo touching itself** to favor unrestricted matching. Unresolved neighboring repeats are reported when no alternative is available.

In face confirmation, press **1–9** to use a numbered face immediately, **Enter/N** for the next eligible photo, **S** to skip and **Left Arrow** to go back. The actions stay above the photo. **Cutting pace** in automatic music synchronization offers steady beats, musical accents and half-beat subdivisions; this changes cut density without changing the song BPM.

## Whole-song photo stories

Under **Music for your story → Song coverage**, the default shows selected photos once and fades the music when they finish. **Whole song — reuse photos, keep cuts fast** fills the excerpt by reusing photos at the musical pace. **Whole song — repeat chorus picture motifs** also reuses picture sequences in recurring section candidates; recognized recurring lyric lines can refine these motifs. **Hold photos longer** remains available. The photo gallery stays unique, even when the timeline reuses a photo. Saved version-two film plans can preserve these repeated occurrences.

## Experimental song text and photo context

Open **Experimental · song stories & local photo labels** in the editing step. Analysis uses the selected person's date-filtered NAS catalog, including cached previews, available descriptions, tags and location names. Local Whisper provides speech recognition when timed lyrics are unavailable. A multilingual CLIP text encoder compares recognized lyrics and an optional theme with local image features. Category suggestions are cached locally and shown in the gallery; they do not change NAS metadata.

By default, matching applies only to recurring lyric lines or chorus candidates and keeps capture order within repeated blocks. For a freer or humorous montage, disable the capture-order option and choose **Playful** matching. Stronger settings reject weak associations. Unmatched lines retain the normal story; visual scores are model suggestions, not verified meaning or probabilities. Metaphors and unclear singing may not produce useful matches.

**Online song identification and timed lyrics** is optional and off by default. If enabled, Gaudo reads ID3 tags and can verify the song using a locally generated Shazam audio fingerprint. It then searches LRCLIB for timed lyrics with a compatible title, artist and duration. Timed text is preferred; missing or untimed text falls back to local speech recognition. The source and identification method are shown, with a timing offset for recordings that differ slightly. Shazam access uses an unofficial client and may become unavailable. No API key is required for the implemented lookup path.

Without online lookup, song analysis and image matching stay local. With online lookup enabled, song metadata and optionally the audio fingerprint are sent to the lookup services; photos are never sent. Public model weights are downloaded only on explicit first analysis, up to about 450 MB depending on which models are needed. Models are then reused offline. CPU inference requires no CUDA and the portable build needs no separate Python installation. Models support German, English and other model-supported languages; recognition quality varies.

The AI panel shows the local analysis cache size and model storage. Its clear action removes derived image/speech results and browser-side AI results while retaining models, photo previews and face alignment. Clearing a person through the general cache settings also removes that person's native image features. Model sources, pinned revisions and licenses are listed in [the AI model notice](packaging/AI-MODELS.txt).
