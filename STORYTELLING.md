# Incremental storytelling implementation

## Baseline and responsibilities

The baseline uses 16 × 12 color samples, exposure clipping and horizontal contrast, two-minute scene grouping, temporal buckets and a fourfold candidate reserve for NAS imports. Its source is preserved in benchmarks/baseline.mjs. Audio analysis, scheduling, face alignment, Canvas rendering and FFmpeg remain separate components.

The event selector in highlights.mjs partitions chronological input into periods, contiguous events, scenes and short progression units. Temporal thresholds adapt to the median local gap with explicit bounds. GPS and album boundaries are used when supplied. Missing timestamps have an explicit Undated period. Quality remains a cheap thumbnail proxy. It does not measure personal significance.

Weighted fair greedy allocation balances unrepresented periods, diminishing event returns, thumbnail quality, favorites, diversity and a seeded tie score. Required images enter first and excluded images never enter. Burst units preserve member order and use expected musical energy at the same relative chronological position. This positional estimate is approximate. Fine-grained monotonic alignment across all alternative subsets is still pending.

The timeline planner penalizes fast cuts without a coherent visual progression. Ordered action can receive shorter holds. Audio shortage can shorten at a nearby downbeat or section boundary, or extend holds. Inspector entries expose frames, events, reasons, scores, sections and visual activity compatibility. Local JSON plans preserve exact frame decisions and require the matching loaded photos and audio segment.

## Transitions and rendering

Hard cuts remain the default. Adaptive dissolves overlap the outgoing stack during the beginning of the incoming shot. Blends finish before the camera cue and consume no additional timeline frames. Optional landmark morphing reuses the repository's triangulation and affine triangle renderer. Missing measured landmarks fall back to a dissolve. Extreme profile, occlusion and triangle distortion still need annotated visual validation. Full HD and 4K use the same timeline; frame payload sizes are validated per export session.

## Cache and performance

IndexedDB stores versioned thumbnail features by NAS source, space, photo identifier and thumbnail cache key. It contains compact image features, with no passwords or session credentials. A source change invalidates its feature record. Browser storage eviction causes recomputation. Local-file caching and persistent face landmark caching remain future work.

The selector avoids a dense all-pairs matrix. Event candidates are ranked once. Selection compares a bounded chosen set with remaining candidates. Visible-layer rendering can still consume substantial memory with many overlapping images.

## Research decisions

R01 audeosynth inspires musical salience and visual activity matching. Its video-motion objective and MCMC optimizer are not reproduced. R02 Ellis informs the existing librosa fallback; Beat This! remains the installed rhythm backend. R03 supports optional local functional annotations from All-In-One.

R04 supports combining relevance and quality. R05 motivates explicit diversity. R06's publisher abstract and highlights were accessible; its full manuscript download failed during this implementation. Its temporal hierarchy is a design reference; sentiment inference is omitted. R12 motivates hierarchical photo selection; narrative text generation is outside this increment.

R07 and R08 motivate complementary objectives and diminishing returns. No approximation guarantee is claimed for the constrained selector. R09 DPP was reviewed but deferred because the current thumbnail representation and annotated evaluation do not justify adding its kernel and optimization complexity. R10 DINOv2 and R11 NIMA were reviewed as optional representations and ranking methods. Their weights and dependencies are not installed. Semantic scene recognition and learned aesthetics remain unvalidated.

Available manuscripts inspected were the Oregon State audeosynth copy, LabROSA Ellis manuscript, arXiv All-In-One, Obrador manuscript, Hacettepe diverse album manuscript, CVPR Gygli paper, ACL Lin/Bilmes and Yu papers, and arXiv DPP, DINOv2 and NIMA papers. Research ideas are adaptations, not evidence that GAUDO's implementation improves subjective storytelling.

## Reproduction and observed results

Run:

    node --test tests/*.test.mjs
    node benchmarks/selection.mjs
    cargo build --manifest-path server/Cargo.toml

One development run on synthetic compact features selected 80 of 200 images in 7.35 ms with the baseline and 7.90 ms with events. For 10,000 images it measured 18.23 ms and 28.82 ms respectively. Period coverage was 20 versus 21 years in that artificial fixture. These measurements exclude decoding, network requests and face inference. They do not establish perceptual improvement. Runtime varies by machine.

The test suite covers duplicate suppression, ordered action, frame boundaries, music caps, manual edits and timeline restoration. Browser testing exercised local import and frame controls. Real NAS throughput, manually annotated bursts, blind preference evaluation, facility location/DPP comparisons and robust cancellation across all analysis phases remain pending.
