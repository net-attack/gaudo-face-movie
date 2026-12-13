# Studio workflow and cache design

## Primary use cases

1. Connect once to a Synology Photos library, using Personal or Shared space.
2. Reopen Gaudo and reuse the saved NAS session without reentering a password.
3. Choose a known person and explore a date range without restarting a NAS import.
4. Review suggested highlights, keep every photo chronologically, or reduce static repetitions while preserving changing action sequences.
5. Add or replace music after choosing photos, retaining prepared assets and changing only the film plan when possible.
6. See photo clips and audio on one timeline, preview a moment and export the same frame plan.
7. Inspect local cache usage and remove one person’s cached data without modifying the NAS.

Gaudo creates face movies and photo mosaics from an existing Synology Photos people library. Source photo uploads, initial person identification and NAS library maintenance are outside this workflow. A local image may be uploaded only as the mosaic target. Face movies support optional per-image alignment corrections from the original photo.

## Independent state boundaries

```mermaid
flowchart LR
    A[Saved NAS connection] --> B[People list]
    B --> C[Person metadata catalog]
    C --> D[Local date and selection filters]
    D --> E[Cached previews and face measurements]
    E --> F[Film photo selection]
    M[Optional music analysis] --> F
    M --> G[24 fps cut and motion plan]
    F --> G
    G --> H[Shared photo and audio timeline]
    G --> I[MP4 export]
    D --> J[Cached mosaic photo features]
    K[NAS or uploaded target portrait] --> L[Photo-only mosaic plan]
    J --> L
    L --> N[NAS original tile rendering]
    N --> O[Size-limited HEIC or JPEG]
```

The native connection store owns the Synology session. Browser code receives public connection metadata and an opaque connection generation, not the NAS session token. Requests from an old connection generation cannot silently operate against a newly connected NAS. Removing a connection also prevents an in-flight connection refresh from recreating it.

`PersonLibrary` owns one person’s metadata request, cancellation signal and optional preview warmup. Choosing a different person aborts its work. The film preparation controller separately cancels stale range/style requests before they can replace the visible film. Cache writes carry a per-person epoch, so work started before a cache deletion cannot repopulate deleted assets afterward.

## Cold and warm paths

On person selection, Gaudo checks the local metadata snapshot. A matching complete snapshot is usable immediately. A cold selection reads metadata pages of 100 items and prefetches at most six small previews. Face refinement is deferred until the user prepares a film.

A fresh matching catalog does not issue new NAS metadata requests. A changed person count triggers a background snapshot update while the complete cached snapshot remains immediately usable. For an unchanged count, snapshots older than 15 minutes first check the newest 100 entries; unchanged results update only the check timestamp. Explicit Refresh catalog performs a full reconciliation. Failed refreshes preserve the last complete snapshot; incomplete scans never replace it. This is periodic snapshot validation, not a claim of real-time NAS synchronization.

Automatic highlight counts adapt to collection size, capture-day count and month coverage, with Compact, Balanced and Detailed settings or a custom count. Cold thumbnail analysis uses at least 600 samples for large selections and increases its budget for larger recommendations. Only the resulting face-refinement shortlist needs larger previews. All-photos and similarity-reduction modes deliberately inspect the selected range more fully and can cost more on their first run.

When a date or music change requires only already-prepared photos, the existing decoded pool is reused. If it needs new photos, cached blobs and measurements are checked first. Newly required assets can still produce requests; the entire library is not downloaded again. The same music analysis and frame plan feed the timeline and renderer.

## Cache identity and storage

The IndexedDB library cache is scoped by NAS source, account, photo space and person. Catalog records, preview blobs, scene features and face measurements have separate stores/keys. Preview and measurement keys include the photo identifier and Synology thumbnail revision; measurement keys also include the face-refinement recipe, image dimensions and face region.

The Connection page shows estimated application data bytes per person and in total. The preview target is a soft storage budget: older preview/measurement bundles are evicted first, while metadata is retained. Browser quota failures do not make film creation fail, but uncached data may need to be fetched again. The cache belongs to the browser profile, not to the portable executable’s folder.

Per-person deletion aborts current work for that person, advances its cache epoch and removes its catalog/assets. Global deletion applies to all registered people. Neither operation deletes NAS files. Clearing the currently selected person also resets its prepared project and decoded image detail; other people’s cache entries remain available.

The analysis cache used by the native music analyzer is separate from the photo-library cache. Its location and recipe validation are documented in [MUSIC.md](../MUSIC.md).

## Review and validation

The photo gallery is grouped by capture period and related scenes, uses vertical scrolling, and renders additional cards on demand. A size slider changes the grid density. Checkboxes pin inclusion/exclusion; each overridden photo can return to the automatic suggestion.

The timeline represents actual frame intervals. Seeking and zooming the timeline do not change face alignment or cut timing. Face placement is automatic, with an optional original-resolution per-photo review and manual landmark correction for exceptions. Advanced manual cut markers remain available separately.

Tests cover session persistence across native process restarts, token redaction, expired sessions, offline connection removal, selection heuristics, cached range/music changes, warm browser reloads, gallery/timeline navigation and mobile overflow. Browser tests use synthetic images and fixture face measurements. Live NAS certificates, QuickConnect routing and detector accuracy require separate real-device validation.

## Global activity and manual updates

All operational progress is shown in one fixed bottom banner, including startup, catalog building, preview caching, music analysis, face refinement and export. Each operation owns its task entry. Foreground tasks appear first, with other tasks stacked below in a stable order. Each has its own progress bar; finishing one does not hide unrelated jobs. Errors remain visible alongside active tasks. Unknown totals use indeterminate progress. Completion and error messages use the same location.

The native update endpoint checks public GitHub releases with semantic version comparison and a short in-memory cache. Alpha installations can see newer alphas and stable releases; stable installations skip prereleases. The UI offers the matching platform archive and release notes. It never replaces files or installs anything automatically, and a failed check does not block the studio.


## Mosaic target selection and detail viewing

The target picker reads the complete cached person catalog, independently of the source date range. It searches filenames and dates locally, sorts by date/name/resolution, renders at most 48 cards initially, and requests thumbnails only as cards enter the scroll viewport. A local target file is kept separate from NAS sources. Original target data is used for planning, including local decoding of supported HEIC/TIFF originals.

Mosaic features are cached per source photo and revision, with separate reused/new analysis counts. The fullscreen viewer starts from the small overall preview. Zoom and pan identify only intersecting source tiles, then request appropriately sized previews or originals for that area. Requests are delayed briefly during active gestures, stale off-screen requests are canceled where possible, and decoded detail uses a bounded memory cache. This does not rebuild the mosaic or alter the export geometry.

RAW formats are excluded from project candidates, source preview warmups and target selection. The NAS proxy also checks attachment headers before reading an original body, so a declared camera RAW file is rejected without downloading its large payload.
