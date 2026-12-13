<p align="center"><img src="brand/banner.webp" alt="Gaudo Face Movie" width="900"></p>

# Gaudo Face Movie

Turn your Synology Photos people library into a face movie. Gaudo brings photos of one person together, refines their facial landmarks locally and aligns each new image with the previous one. Add music, see every cut on a shared photo/audio timeline and export an MP4 on your own computer.

Inspired by Picasa’s Face Movies, with the same wordplay: Picasso → Picasa, Gaudí → Gaudo.

## Download and run

Get a portable build from [GitHub Releases](https://github.com/net-attack/gaudo-face-movie/releases). Alpha releases are marked as prereleases.

- **Windows 10/11, x64:** Extract the entire `gaudo-windows-x64-portable.zip` and run `gaudo.exe`.
- **Linux, x86_64:** Extract `gaudo-linux-x86_64-portable.tar.gz` and run `./gaudo`. Requires glibc 2.35 or later, such as Ubuntu 22.04+ or Debian 12+.

Keep the `runtime` folder beside the executable and the console window open while working. Gaudo opens its studio in your default browser. FFmpeg, face recognition models and CPU music analysis are included; no separate Rust, Python or FFmpeg installation is needed. A modern browser is required. Closing the console stops the local service.

From **v0.0.1-alpha.5**, Gaudo checks GitHub for newer releases in the background when it starts. Open **Connection → About & updates** to check manually. A new-version notice links to the matching portable download and release notes. Updates are never installed automatically: download the archive, close Gaudo and replace the portable application folder. Your saved connection and browser cache remain on this device. Earlier versions need this first upgrade to be downloaded manually.

A single fixed activity banner at the bottom shows the current operation, counts and percentage across all four workflow steps. Foreground work takes priority over background indexing; export cancellation is available in the same banner.

## Make your first film

1. **Connection.** Enter your QuickConnect ID or your NAS’s DSM address, sign in and choose **Personal space** or **Shared space**. Synology Photos must already have identified the people in your library. The connection is saved on this computer and checked when Gaudo starts again. You can remove it in Connection settings.
2. **Choose photos.** Click a person. Gaudo starts building a local metadata catalog and warms a few previews in the background. Set a date range and choose **Suggested highlights**, **All photos, in order**, or **Reduce similar photos**. Click **Prepare this person’s film** to refine the face positions and review the selection.
3. **Shape your film.** Review the preview, choose a style and optionally add music. The timeline shows photo thumbnails with their actual durations above the audio waveform. Click either track to preview that moment. Face placement remains automatic.
4. **Export.** Choose Full HD or 4K and save the film as an MP4. Export uses 24 frames per second, H.264 video and AAC audio when a soundtrack is present.

Each prepared photo has a **Show in Synology Photos** link that opens the corresponding Personal or Shared space photo in a new tab. Corrections stay in Synology’s own interface; Gaudo does not change or remove person tags. Your browser may ask you to sign in to DSM separately; the saved API session token is never included in a link. Use **Refresh catalog from NAS** after changing assignments.

The preview has a **fullscreen** button, with play/pause and an exit control. Press Escape to return.

The photo gallery scrolls vertically, groups related photos chronologically and provides thumbnail sizing and selected/excluded filters. Include or exclude a photo directly; **Restore suggested selection** returns to the automatic proposal.

Local photo uploads are intentionally not supported. Synology Photos supplies the person identity; local face detection refines the alignment of those imported photos. It is not a separate face-library management workflow.

## A library that gets faster as you use it

Gaudo separates the NAS catalog, cached photo assets and the film plan:

- Metadata is indexed once per person, account, NAS and photo space. Date changes filter that snapshot locally.
- Previews, scene features and refined face measurements are cached on the device. Preparing the same person again reuses them.
- Adding music recalculates the selection and cut timing. It does not reload the NAS catalog. Additional previews are fetched only if the new selection needs photos that have not been prepared yet.
- Large automatic selections compare up to 600 evenly distributed thumbnail samples, including short neighboring sequences, before loading a face-refinement shortlist. **All photos** and **Reduce similar photos** consider the selected date range without that automatic sampling shortcut and can take longer on a cold cache.
- **Reduce similar photos** chooses a representative of a static scene while retaining changing moments in short action sequences. Similar portraits from different days remain separate moments. This is a visual heuristic, not a guarantee of recognizing every event.

Open **Connection → Local library cache** to see estimated usage, set a preview storage target, clear one person or clear the whole library cache. Cached photos live in IndexedDB in the browser profile that opens Gaudo. Clearing browser site data also clears that cache. Cached metadata is reused when the person’s photo count matches; older snapshots are refreshed in the background after 15 minutes. NAS originals are never changed. The in-memory film is not a persistent project and must be prepared again after reopening the app.

## Connection and authentication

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
