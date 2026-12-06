# Gaudo Face Movie

Gaudo turns photos of the same person into a movie inspired by Picasa’s Face Movies. It aligns both eyes, the nose, and the mouth during each morph. The renderer follows the displayed photo orientation and limits additional tilt correction to 15 degrees so the scene stays upright. Each photo joins the stack, so parts of earlier photos can remain visible around it. The name follows the same wordplay as Picasso → Picasa, this time with Gaudí → Gaudo.

## Start the studio

Install Rust with Cargo and rustup, then run these commands from the project directory:

```sh
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown
cargo run --manifest-path server/Cargo.toml
```

Open [the local studio](http://localhost:8766). To preview local files with a static server instead, run the WebAssembly build above, then run `python3 -m http.server 8000 --bind 127.0.0.1` and open [the local preview](http://localhost:8000). Synology import, soundtrack analysis, and MP4 export require the Rust service.

## Import photos

1. Choose how many photos to import. Gaudo defaults to the ten most recent photos of the person you select.
2. Click **Import from Synology**. Enter the DSM address and your credentials, add a one-time code if required, and choose your personal or shared space. An existing session takes you directly to the list of people.
3. Choose a person and click **Load photos**. Gaudo loads previews, checks available face positions from Synopticon and Synology Photos, and aligns the shots. Playback starts when at least two photos match.

For files on your computer, open **Import local photos** and choose at least two images. Gaudo uses the bundled face-api.js 0.22.2 models to locate facial landmarks and compare faces across photos. When two people appear equally often, open **Advanced photo selection** to choose the intended face. Unmatched photos are skipped. Rust calculates alignment, and Canvas draws the transitions. See the [face-api.js license](models/LICENSE).

During import, Gaudo checks the first DSM photo page against the local Synopticon SQLite catalog. A matching catalog supplies capture dates and preview identifiers for the rest of the selection. If the index is missing or the checks disagree, Gaudo continues paging through DSM. The activity log shows which source was used.

The local service handles DSM sign-in and read-only photo requests. Both HTTP and HTTPS are supported. HTTP sends credentials unencrypted. For HTTPS, the computer running the service must trust the NAS certificate. The browser remembers the DSM address and username and clears the password and one-time code after submission. The session ID is kept in the tab’s session storage so it can be reused after a reload. **Sign out** removes it. Synology Photos API behavior can vary by package version.

## Adjust the cut

Open **Advanced photo selection** to filter by capture date, spread a selection across a date range, or choose shots manually. Local files use the modification date when the EXIF capture date is missing. **Prefer visually different photos** is enabled by default for selections spread across a date range.

Use the filmstrip to include, exclude, or reorder photos. **Restore suggested selection** reapplies the current settings to the loaded photos. Import again to search a wider range.

## Add music and export in 4K

In **Film timing**, enter the total movie length and transition length in seconds. Use zero for straight cuts. Leave the fields empty for automatic timing. By default, each shot lasts two seconds without music. The timeline rounds to 24 fps and reserves at least one frame per photo. Short shots cap the transition length. A custom duration trims the selected soundtrack or continues in silence after it ends. To cut to music, open **Soundtrack** and choose an MP3. Gaudo times transitions to nearby beats and uses evenly spaced cuts when it cannot find a stable beat. **Advanced film settings** lets you trim the soundtrack and set the background color, which defaults to black.

For beat detection, install FFmpeg and Python 3 with NumPy, SciPy, and librosa. To export, put FFmpeg with libx265 support on your PATH. Exporting with music also requires AAC encoding support. Click **Export 4K MP4 · H.265** to render at 3840 × 2160 and 24 frames per second.

Synology supplies previews during selection. Export fetches a larger preview or the original only when a selected shot needs more detail. The renderer keeps up to two detail images alongside the accumulated stack, streams frames to FFmpeg, and uses temporary disk space for the movie and optional soundtrack.
