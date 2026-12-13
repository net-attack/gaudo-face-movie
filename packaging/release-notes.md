Gaudo alpha.7 improves Face Movie pacing and live Face Mosaic optimization.

- Add review keyboard shortcuts (1–9, Enter/N, S and Left Arrow) and move the face-review actions above the photo.
- Offer automatic, steady, accent-driven and half-beat cutting pace. Dense rhythmic tracks use additional musical accents without changing the detected BPM.
- Follow detected beats with an automatic minimum shot duration instead of a fixed half-second floor. Music-aware highlights select enough photos for the rhythm; short selections trim the music unless holding photos is explicitly requested.
- Avoid placing the same photo next to itself by default, checking edges, corners and mixed-size collage neighbors. Keep every selected source and report conflicts when alternatives are insufficient.
- Build a target portrait entirely from a Synology person's photos, using a regular grid or mixed-size collage. No target overlay is added.
- Plot live similarity improvements by refinement pass, including the requested quality goal and total gain; keep the curve after stopping.
- Adaptively refine poorly matched mosaic regions using cropped spatial color features and luminance edges. Watch live previews and stop at any point to keep the best result. Refinement has no configured tile or pass limit, grows resolution automatically within the 80 megapixel canvas budget and clearly reports unmet quality goals.
- Export mosaics from NAS originals as HEIC or JPEG, with a configurable file-size limit that defaults to 30 MB. The imaging runtime is bundled.
- Choose an adaptive highlight recommendation (Compact, Balanced or Detailed), a custom photo count, or all photos. Remove the old fixed shortlist and short-film duration limits.
- Set minimum original dimensions or reject face upscaling for video exports.
- Use direct Synology photo links, fullscreen preview, original-resolution manual face alignment and a stronger optional face scan with a remembered automatic-retry setting.
- Reuse cached catalogs immediately; check recent changes before rebuilding, preserve cache ordering and show progress in one activity banner.
- Prepare mosaic source analysis automatically when selecting a person or changing the date range; reuse cached analysis.
- Pick mosaic targets from a date-sortable photo grid or a target-only upload; zoom and pan in fullscreen with visible-area detail loading.
- Show concurrent jobs as separate progress rows and distinguish cached mosaic analysis from new work.
- Accept Synology originals wrapped in single-photo ZIP downloads without re-encoding them.
- Exclude camera RAW files before project selection and original download.
- Add Light, Dark and Auto appearance modes, with a saved preference and live system-theme switching.
- Show face-refinement progress in a photo overlay and notifications as animated bubbles.
- Keep selected music visible before photos are loaded and fall back to CPU analysis when CUDA is unavailable.
- Refresh the Gaudo artwork, action icons and running-mouse loading animation.

Portable downloads include the native application, face models, music/video tools and the imaging runtime. No separate Python or FFmpeg installation is required. HEIC viewing depends on the viewer installed on your device. Mosaic canvases are limited to 80 megapixels. This remains an alpha.

Downloads are provided for Windows x64, Linux x86_64 and macOS Apple Silicon ARM64. The Mac build is an experimental alpha without automated runtime tests, Apple Developer signing or notarization.
