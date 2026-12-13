# Gaudo Face Movie

Gaudo turns photos of the same person into a movie inspired by Picasa’s Face Movies. It aligns photos by the eyes. Each new photo appears directly over the previous one; the following musical beat starts the optional zoom. Each incoming photo inherits the preceding camera in eye-normalized coordinates so eye position and scale match at the cut. When no musical camera cue fits, a short fallback move reveals the full new photo. NAS face landmarks are remeasured on an expanded region of the loaded preview before downscaling. The renderer uses the measured angle and spacing of the eyes for each photo. Strong head tilts can rotate the photo and its frame noticeably. Each photo joins the stack, so parts of earlier photos can remain visible around it. The name follows the same wordplay as Picasso → Picasa, this time with Gaudí → Gaudo.

## Download and run

Download the portable package for your system from [GitHub Releases](https://github.com/net-attack/gaudo-face-movie/releases):

- **Windows 10/11, x64:** Extract `gaudo-windows-x64-portable.zip` completely and double-click `gaudo.exe`.
- **Linux, x86_64:** Extract `gaudo-linux-x86_64-portable.tar.gz` and run `./gaudo`. Requires glibc 2.35 or later (Ubuntu 22.04+, Debian 12+).

Gaudo opens its local studio in your default browser. Keep the console window open while working; close it or press Ctrl+C to stop. Keep the `runtime` folder beside the executable. Rust, Python, FFmpeg and face recognition models are included or embedded; no separate installation is needed. A modern browser is required. The CPU music analyzer is included; optional Beat This! weights and your personal Synopticon database are not bundled. Downloads include SHA-256 checksums and third-party license notices.

For developers, the release workflow builds native Windows and Linux packages, then tests the extracted archives with no Python or FFmpeg on PATH, including music analysis and MP4 export. Run **Portable release** manually for build artifacts (optionally enter a release tag to publish them), or push a `v*` tag to publish a release after both builds pass. Tags containing a prerelease suffix (for example `v0.0.1-alpha.1`) are marked as GitHub prereleases. See [packaging/requirements.txt](packaging/requirements.txt) for the Python build environment. Build WebAssembly and the Rust service first (on Windows, use `RUSTFLAGS="-C target-feature=+crt-static" cargo build --locked --release --manifest-path server/Cargo.toml --target x86_64-pc-windows-msvc`), then run `python -m PyInstaller --noconfirm packaging/analyzer.spec`, `python packaging/build.py` and `python packaging/smoke.py` on each target system.

## Start the studio

Install Rust with Cargo and rustup, then run these commands from the project directory:

```sh
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown
cargo run --manifest-path server/Cargo.toml
```

Open [the local studio](http://localhost:8766). To preview local files with a static server instead, run the WebAssembly build above, then run `python3 -m http.server 8000 --bind 127.0.0.1` and open [the local preview](http://localhost:8000). Synology import, soundtrack analysis, and MP4 export require the Rust service.

## Import photos

1. Choose music if desired, then select a person. Automatic highlights considers every available photo in the date range. In larger NAS albums, it compares small thumbnails first and loads larger previews for a shortlist. Fixed counts remain available in Recent and Spread modes.
2. Click **Import from Synology**. Enter the DSM address and your credentials, add a one-time code if required, and choose your personal or shared space. An existing session takes you directly to the list of people.
3. Choose a person, then click **Load photos** to start the import. Gaudo loads previews, checks available face positions from Synopticon and Synology Photos, and aligns the shots. Playback starts when at least two photos match.

For files on your computer, open **Import local photos** and choose at least two images. Gaudo uses the bundled face-api.js 0.22.2 models to locate facial landmarks and compare faces across photos. When two people appear equally often, open **Advanced photo selection** to choose the intended face. Unmatched photos are skipped. Rust calculates alignment, and Canvas draws the transitions. See the [face-api.js license](models/LICENSE).

During import, Gaudo checks the first DSM photo page against the local Synopticon SQLite catalog. A matching catalog supplies capture dates and preview identifiers for the rest of the selection. If the index is missing or the checks disagree, Gaudo continues paging through DSM. The activity log shows which source was used.

The local service handles DSM sign-in and read-only photo requests. Both HTTP and HTTPS are supported. HTTP sends credentials unencrypted. For HTTPS, the computer running the service must trust the NAS certificate. The browser remembers the DSM address and username and clears the password and one-time code after submission. The session ID is kept in the tab’s session storage so it can be reused after a reload. **Sign out** removes it. Synology Photos API behavior can vary by package version.

## Adjust the cut

Open **Advanced photo selection** to filter by capture date, spread a selection across a date range, or choose shots manually. Local files use the modification date when the EXIF capture date is missing. **Prefer visually different photos** is enabled by default for selections spread across a date range.

Use the filmstrip to include or exclude photos. The film always plays from oldest to newest, with undated photos last. **Restore suggested selection** reapplies the current settings to the loaded photos. Import again to search a wider range.

## Add music and export in 1080p

In **Film timing**, enter the total movie length and transition length in seconds. Use zero for straight cuts. Leave the fields empty for automatic timing. Automatic timing allows at most two seconds per shot, including its transition, and shortens the film for shorter music. The soundtrack fades out over its final second. The timeline rounds to 24 fps and reserves at least one frame per photo. Short shots cap the transition length. The selected soundtrack end caps the film duration, including custom durations. The preview reports whether the photo count fits the soundtrack and shot limits. To cut to music, open **Soundtrack** and choose an audio file. Gaudo schedules transitions using the selected music synchronization mode. See [Music-aware transitions](MUSIC.md) for controls, supported backends and validation. **Advanced film settings** lets you trim the soundtrack and set the background color, which defaults to black.

For beat detection, install FFmpeg and Python 3 with NumPy, SciPy, and librosa. To export, put FFmpeg with libx264 support on your PATH. Exporting with music also requires AAC encoding support. Click **Film speichern** to render at 1920 × 1080 and 24 frames per second.

Synology supplies previews during selection. Export fetches a larger preview or the original only when a selected shot needs more detail. Sharp background rendering keeps detail images for visible layers and redraws them at the current camera scale. Disabling it in expert settings uses a flattened background and reduces memory use. The renderer sends uncompressed RGBA frames to FFmpeg for direct H.264 encoding, and uses temporary disk space for the movie and optional soundtrack.

Automatic highlights use coarse color layout, exposure and contrast to compare scenes. Brief bursts with localized change can supply multiple shots. Capture-time buckets spread the selection over the requested period. Balanced, Quiet and Action cuts target different pacing; without music their automatic running-time ceilings are 32, 24 and 36 seconds respectively. Changing music or style recomputes the proposal from loaded matches. For large NAS albums, import again to rebuild the shortlist for a longer track.

Face alignment uses a shared eye-normalized camera at each cut. See [Alignment fitness](benchmarks/ALIGNMENT.md) for detector comparisons, local benchmark commands, landmark caching and evaluation limits.
