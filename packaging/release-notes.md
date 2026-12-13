Gaudo alpha.8 adds whole-song photo stories and experimental lyric-aware matching.

- Keep the default: show selected photos once, then fade out the soundtrack.
- Fill the whole song with reused photos at the musical pace. Optionally repeat picture motifs in recurring chorus sections, including recurring timed lyrics when available.
- Reuse the bounded original-photo cache for repeated video shots, and defer AI-driven timeline changes until an active export finishes.
- Keep unique photos in the gallery while giving repeated timeline occurrences independent camera and transition state. Save and restore repeated film plans.
- Opt in to local Whisper speech recognition and multilingual CLIP image/text matching. Analyze the selected person's date-filtered NAS catalog, cache image features and local category suggestions, and prefer confident visual matches.
- Keep capture order within repeat blocks by default, or allow a freer music story. Apply matching only to recurring lyrics / chorus candidates or to the whole track. Conservative, balanced and playful matching strengths are available.
- Optionally identify the song from its audio fingerprint with Shazam and fetch timed lyrics from LRCLIB before transcription. This online option is off by default. Metadata/fingerprints leave the device only when enabled; photos remain local.
- Validate the matched track's duration, show the lyrics source and support a timing offset. Untimed or missing lyrics fall back to local speech recognition instead of fabricated timings.
- Reuse Synology descriptions, tags and location names as additional local matching hints. Generated labels remain local; no NAS metadata is changed.
- Show concurrent analysis progress, support cancellation, display recognized text for review and clear the AI analysis cache separately from downloaded models and prepared photos.

The local AI runtime is included. Model weights are downloaded only on explicit first use (up to about 450 MB, depending on the models needed). CPU inference works without CUDA. After model download, local transcription and image matching work offline. Recognition, timing and visual associations remain experimental; uncertain or unavailable matches use the normal photo story.

Portable downloads: Windows x64, Linux x86_64 and macOS Apple Silicon ARM64. The Mac build remains experimental, without automated runtime tests, Apple Developer signing or notarization. This is an alpha release.
