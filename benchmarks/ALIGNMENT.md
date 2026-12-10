# Face alignment fitness and optimization

## What is measured

The benchmark reads an existing local debug package and its catalog-geometry-snapshot.json. It neither uploads photos nor stores them in Git. The supplied 250-photo package had usable catalog regions for 240 images. The remaining ten are reported as missing coverage; the benchmark does not guess their identity.

The metrics have distinct purposes:

1. Independent eye annotations measure the actual reprojection of manually located eyes through the estimated similarity transform. Eye error is an RMS distance in units of the estimated inter-eye distance. Midpoint translation, logarithmic scale error and roll are also available. A perfect fit to the detector's own points is not evidence of accuracy.
2. Metamorphic tests resize a photo to 75% and compare normalized eyes and additional facial features with the original measurement. This measures sensitivity to resolution, not correctness.
3. Camera tests use known geometry with scale changes from 0.2× to 50×, rotations and translations. Incoming photos must inherit the outgoing camera exactly. A later camera move may then reveal the full photo. With camera motion disabled, every photo uses the same camera.
4. Negative controls contain blank and striped images. A separate local test also used the table texture that had previously been mistaken for a face. These are limited negative controls, not a population-wide false-positive rate.
5. Cold detection runtime, total detection runtime, cache reuse and cache invalidation measure computational cost. Decode, network transfer and most UI work are excluded from the detector timings.

Eye corners and the nose bridge receive weights 1.0 and 0.8 in multi-feature overlap diagnostics. Nose-tip, mouth-corner and jaw weights are 0.5, 0.2 and 0.1. Residuals are clipped before aggregation to reduce sensitivity to one occluded landmark. Facial expressions and out-of-plane head rotations can produce genuine residuals even with correct alignment. These diagnostics do not infer emotional state.

Candidate selection should first reject broken camera continuity, negative-control failures and invalid geometry. Compare independent label loss, coverage and runtime afterwards. The reported label loss assigns a cost of 1 to an unrecognized labeled face and otherwise uses clipped eye reprojection error. This discourages artificially improving accuracy by rejecting every difficult example.

## Algorithm decisions

The existing Tiny Face Detector and 68-point landmark network are retained. The known person region is expanded by 55% on each side before detection. A 416-pixel detector input is tried first; the previous 608-pixel input is retried only when no unambiguous, geometrically plausible candidate is accepted. Detection confidence must reach 0.4. The overlap and ambiguity gates still verify correspondence with the requested region.

Landmark geometry is checked in eye-normalized coordinates so tilted heads do not fail a simple image-axis check. The nose and mouth must lie in plausible ranges relative to the eyes. Pose-sensitive features remain diagnostics. Optional morphing requires higher confidence and conservative pose limits.

Existing landmark inference already produces 68 points. Extracting eye corners, nose bridge, nose tip, mouth corners and jaw adds arithmetic without another inference pass. The face recognition network is loaded only for operations that actually need identity descriptors.

Accepted region measurements are cached in IndexedDB. Keys include the algorithm version, image dimensions, region and SHA-256 of pixels in the expanded region used for inference. A changed ROI invalidates the cached result. Cache access failure falls back to measurement. Benchmark runs disable the cache when comparing detectors.

## Pilot results on the supplied package

| Metric | Previous implementation | Selected implementation |
|---|---:|---:|
| Images with catalog ROI | 240 | 240 |
| Accepted region measurements | 111 | 126 |
| Total measured detector time | 107.33 s | 114.06 s |
| Median call time | 430.6 ms | 577.8 ms |
| Manually labeled pilot images | 12 | 12 |
| Labeled faces accepted | 7 | 7 |
| Median eye reprojection error | 0.0552 | 0.0443 |

The extra fallback passes increase median call latency. Total measured time increased about 6.3%, while accepted measurements increased about 13.5%. The selected implementation added 35 and rejected 20 of the former measurements, for a net gain of 15. The added face crops were visually inspected and contained faces; their eye positions were not all manually annotated. More accepted measurements are not automatically accurate alignments.

The 12 eye annotations were placed by visual inspection on enlarged crops, with approximately five crop pixels of uncertainty. They are development labels, not a held-out evaluation. The observed median error difference is within their annotation uncertainty. This pilot supports the performance/coverage trade-off and a deterministic camera fix; it does not establish a general landmark-accuracy improvement.

On five accepted rescaled pairs, median eye drift was 0.00813 inter-eye units and mean weighted multi-feature drift was 0.01396. Three synthetic negative controls produced zero accepts. The inspected table crop was rejected. In a separate cache test, an unchanged ROI returned identical geometry without another detector call in 2.7 ms. Altering a pixel in the expanded ROI triggered remeasurement. The first call of that isolated process took 2976 ms including model startup; it is not comparable to the warm cache lookup as a steady-state inference benchmark.

A stronger upscaling-only candidate was rejected because it lost previously detectable faces. A low-confidence 416-only candidate was also rejected as the final configuration because several extra detections had large manual-label errors.

## Reproduction

Install Playwright in the test environment and start Gaudo locally. Use an existing package and geometry snapshot:

    node benchmarks/alignment.cjs --root /path/to/gaudo-test-package \
      --output /tmp/gaudo-alignment-baseline.json --variant baseline

    node benchmarks/alignment.cjs --root /path/to/gaudo-test-package \
      --output /tmp/gaudo-alignment-adaptive.json --variant adaptive --stress

Optional --playwright specifies an installed module path; --browser specifies the executable. --labels accepts a local JSON array containing image and points, with the two manually marked eyes in preview pixel coordinates. Variants fast and large isolate the 416 and 608 detector settings. Each output gets a resumable .partial checkpoint keyed by source/configuration. Per-photo outputs remain local.

Run node --test tests/*.test.mjs for camera and fitness regressions. Real alignment review should use independently annotated frontal, tilted, profile, glasses, occluded and very small faces. A blind review of rendered transitions is still required before claiming that all faces overlap perceptually.
