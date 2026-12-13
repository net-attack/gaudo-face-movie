# Third-party software, models and services

Gaudo's own code is GPL-3.0-only; see [LICENSE](LICENSE). Third-party software and model weights retain their original licenses. This index does not relicense those materials. Portable releases include a `licenses/` directory with copied license files and build-specific dependency information.

## Browser dependencies and bundled face models

| Component | Use | License / source |
| --- | --- | --- |
| face-api.js 0.22.2 and supplied model weights | Face detection, landmarks and identity refinement | MIT; [retained license](models/LICENSE), [upstream](https://github.com/justadudewhohacks/face-api.js) |
| TensorFlow.js components embedded in face-api.js | Browser tensor inference | Apache-2.0; [upstream](https://github.com/tensorflow/tfjs), [retained license](models/tensorflowjs-LICENSE) |
| exifr | Photo metadata/orientation | MIT; [retained license](models/exifr-LICENSE), [upstream](https://github.com/MikeKovarik/exifr) |

## Native runtime and packaged dependencies

- **FFmpeg** runs as a separate executable. The portable binary distribution uses GPL components; see [the GPL v3 text](packaging/FFmpeg-GPL-3.txt). Each archive includes `licenses/FFmpeg.txt` with the actual binary's `-L` output and provider/source-build links. The binary comes through [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg); build provenance is described in [the packaging script](packaging/build.py).
- **Python helpers** use the versions in [packaging/requirements.txt](packaging/requirements.txt), including NumPy, SciPy, librosa, Pillow, pillow-heif, imageio-ffmpeg, PyAV, faster-whisper, CTranslate2, ONNX Runtime, tokenizers, huggingface-hub, safetensors, ShazamIO and their transitive dependencies. Portable builds copy license/copying/notice files exposed by their installed distributions into `licenses/python/`, with an inventory in `licenses/python-packages.txt`. PyInstaller's license includes its bundled-application exception; its own notices are retained.
- **Rust dependencies** are resolved by [server/Cargo.lock](server/Cargo.lock) and [Cargo.lock](Cargo.lock). Portable builds copy dependency license/copying/notice files found beside each crate manifest into `licenses/rust/`. Consult crate metadata and upstream sources for additional licensing details.

The package inventories describe the actual build, rather than promising that every possible optional installation has the same dependencies. Copying discoverable license files is not an exhaustive audit of every transitive binary; report missing attribution through an issue, without attaching private data.

## Optional downloaded AI models

The image/text/speech models, pinned revisions and their MIT or Apache-2.0 licenses are documented in [packaging/AI-MODELS.txt](packaging/AI-MODELS.txt). These include CLIP vision, multilingual CLIP text and multilingual Whisper. Weights download only when the user explicitly starts the experimental analysis. Cached model files are not part of this source repository.

Optional development music backends have their own code/weight terms and are documented in [MUSIC.md](MUSIC.md). They are not all included in portable releases. The ignored local AdaFace experiment is not a distributed Gaudo model; do not redistribute unreviewed local weights as part of a release.

## External services and acknowledgments

- [Synology Photos and QuickConnect](https://www.synology.com/): NAS APIs and connection discovery. Synology names are trademarks of their respective owners; Gaudo is an independent community project, not affiliated with or endorsed by Synology.
- [LRCLIB](https://lrclib.net/docs) and Shazam through [ShazamIO](https://github.com/shazamio/ShazamIO): optional song identification and timed-lyric lookup. Library licenses do not grant rights to songs, lyrics or third-party service content. Users remain responsible for rights to media they use and share.
- [Synopticon](https://github.com/fdebijl/synopticon): an independent open-source companion that can improve Synology Photos face assignments. Linking or using a local integration does not make its code part of Gaudo.
- Picasa's Face Movies inspired the workflow. Gaudo does not contain Picasa code and is not affiliated with Google.

For a missing or incorrect notice, open an issue identifying the component, version and upstream licensing evidence. Security concerns use [the private reporting channel](SECURITY.md).
