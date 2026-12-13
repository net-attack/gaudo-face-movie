# Contributing to Gaudo

Thank you for helping people turn their Synology Photos libraries into face movies and photo mosaics. Documentation, accessibility feedback, translations, bug reports and code are welcome. You do not need a NAS to run the deterministic tests.

## Before starting

- Search [issues](https://github.com/net-attack/gaudo-face-movie/issues) for existing reports. Use [Discussions](https://github.com/net-attack/gaudo-face-movie/discussions) for questions and early ideas.
- For a substantial feature, describe the use case before implementing it. Small focused fixes can go straight to a pull request.
- Look for `good first issue` and `help wanted` labels. They indicate suitable tasks when maintainers have identified them; they are not a promise of immediate review.
- Never submit real family photos, face embeddings, NAS addresses, passwords, session identifiers or copyrighted song files. Use synthetic fixtures and redact logs/screenshots.

## Local setup

Install Git, stable Rust with Cargo/rustup, Node.js 22+ and Python 3.11. Fork and clone the repository, then create a topic branch:

```sh
git switch -c fix/describe-the-change
rustup target add wasm32-unknown-unknown
cargo build --locked --release --target wasm32-unknown-unknown
cargo run --manifest-path server/Cargo.toml -- --no-browser
```

Open `http://127.0.0.1:8766`. The service embeds frontend files at compile time: restart/rebuild it after changing JavaScript, CSS or HTML. The browser cache and your saved NAS connection are separate. Use `GAUDO_CONFIG_DIR` with a disposable directory and a separate browser profile when testing authentication changes.

For native music, imaging and optional AI development, create `.venv-build` and install [the pinned requirements](packaging/requirements.txt). FFmpeg must be available for development. Optional AI weights download only when explicitly requested. See [README](README.md#build-and-develop) and [the release workflow](.github/workflows/release.yml) for complete portable builds, including all three Python helpers.

## Checks

Fast, offline checks (no NAS, model weights or Python packages required):

```sh
node --test tests/*.test.mjs
python3 tests/semantic_analysis.py
python3 tests/lan_bridge.py
cargo test --locked --manifest-path server/Cargo.toml
```

For changes to native connections or exports, also build the service and run the relevant integration checks:

```sh
cargo build --locked --manifest-path server/Cargo.toml
python3 tests/connection.py server/target/debug/gaudo
python3 tests/mosaic_export.py server/target/debug/gaudo
python3 tests/title_export.py server/target/debug/gaudo
```

Connection ZIP-download tests and imaging integration need Pillow and pillow-heif from the pinned Python dependencies. Browser checks use Playwright/Chromium and synthetic NAS/recognition fixtures. Install tools into `.ui-test-tools`, then run:

```sh
npm install --prefix .ui-test-tools playwright@1.66.0 --no-audit --no-fund
node .ui-test-tools/node_modules/playwright/cli.js install chromium
node tests/studio-ui.cjs --playwright "$PWD/.ui-test-tools/node_modules/playwright" --server server/target/debug/gaudo
```

The browser harness starts/stops a test service on port 8766: close your normal Gaudo service first. Linux may also need Playwright's system dependencies. macOS portable builds remain experimental and currently skip runtime CI tests.

## Architecture and review expectations

- `server/src/`: Rust loopback service, persistent NAS session, export and native helper boundaries.
- `movie.js`, `synology.js`, `workflow.js`: browser studio and person-library flow.
- `*.mjs`: independently testable planning, matching, timeline and cache logic.
- `server/src/*.py`: isolated music, image and experimental semantic workers.
- `packaging/`: platform bundles, dependency pins, third-party notices and smoke checks.
- [docs/WORKFLOW.md](docs/WORKFLOW.md): cache/state boundaries; [MUSIC.md](MUSIC.md) and [STORYTELLING.md](STORYTELLING.md): music and story design.

Keep NAS access read-only, RAW sources excluded and offline processing usable without CUDA. Preserve manual photo choices and avoid reloading catalogs for unrelated edits. Update documentation when behavior changes. Add meaningful regression coverage for bugs, use synthetic fixtures and explain any test gaps. Do not commit generated bundles, model caches or local configuration.

Pull requests should describe the problem, resulting behavior and validation. Include synthetic screenshots for visual changes. Maintainers review changes; opening a PR does not guarantee acceptance. Contributions to Gaudo's own code use GPL-3.0-only, with existing third-party licenses preserved. No contributor license agreement is required.
