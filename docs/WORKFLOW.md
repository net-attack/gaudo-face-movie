# Studio workflow and cache design

## Primary use cases

1. Connect once to a Synology Photos library, using Personal or Shared space.
2. Reopen Gaudo and reuse the saved NAS session without reentering a password.
3. Choose a known person and explore a date range without restarting a NAS import.
4. Review suggested highlights, keep every photo chronologically, or reduce static repetitions while preserving changing action sequences.
5. Add or replace music after choosing photos, retaining prepared assets and changing only the film plan when possible.
6. See photo clips and audio on one timeline, preview a moment and export the same frame plan.
7. Inspect local cache usage and remove one person’s cached data without modifying the NAS.

Gaudo is a film maker for an existing Synology Photos people library. Local file upload, initial person identification, manual face positioning and photo-library maintenance are outside this workflow.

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
```

The native connection store owns the Synology session. Browser code receives public connection metadata and an opaque connection generation, not the NAS session token. Requests from an old connection generation cannot silently operate against a newly connected NAS. Removing a connection also prevents an in-flight connection refresh from recreating it.

`PersonLibrary` owns one person’s metadata request, cancellation signal and optional preview warmup. Choosing a different person aborts its work. The film preparation controller separately cancels stale range/style requests before they can replace the visible film. Cache writes carry a per-person epoch, so work started before a cache deletion cannot repopulate deleted assets afterward.

## Cold and warm paths

On person selection, Gaudo checks the local metadata snapshot. A matching complete snapshot is usable immediately. A cold selection reads metadata pages of 100 items and prefetches at most six small previews. Face refinement is deferred until the user prepares a film.

A fresh matching catalog does not issue new NAS metadata requests. A changed person count causes a new metadata snapshot to be built. An unchanged snapshot older than 15 minutes remains usable while a metadata refresh runs in the background. Failed refreshes preserve the last complete snapshot; incomplete scans never replace it. This is periodic snapshot validation, not a claim of real-time NAS synchronization.

Automatic highlights bound cold thumbnail analysis to 600 samples in short neighborhoods across the selected chronology. Only the resulting face-refinement shortlist needs larger previews. All-photos and similarity-reduction modes deliberately inspect the selected range more fully and can cost more on their first run.

When a date or music change requires only already-prepared photos, the existing decoded pool is reused. If it needs new photos, cached blobs and measurements are checked first. Newly required assets can still produce requests; the entire library is not downloaded again. The same music analysis and frame plan feed the timeline and renderer.

## Cache identity and storage

The IndexedDB library cache is scoped by NAS source, account, photo space and person. Catalog records, preview blobs, scene features and face measurements have separate stores/keys. Preview and measurement keys include the photo identifier and Synology thumbnail revision; measurement keys also include the face-refinement recipe, image dimensions and face region.

The Connection page shows estimated application data bytes per person and in total. The preview target is a soft storage budget: older preview/measurement bundles are evicted first, while metadata is retained. Browser quota failures do not make film creation fail, but uncached data may need to be fetched again. The cache belongs to the browser profile, not to the portable executable’s folder.

Per-person deletion aborts current work for that person, advances its cache epoch and removes its catalog/assets. Global deletion applies to all registered people. Neither operation deletes NAS files. A film already decoded in memory remains available until it is replaced or the application closes.

The analysis cache used by the native music analyzer is separate from the photo-library cache. Its location and recipe validation are documented in [MUSIC.md](../MUSIC.md).

## Review and validation

The photo gallery is grouped by capture period and related scenes, uses vertical scrolling, and renders additional cards on demand. A size slider changes the grid density. Checkboxes pin inclusion/exclusion; each overridden photo can return to the automatic suggestion.

The timeline represents actual frame intervals. Seeking and zooming the timeline do not change face alignment or cut timing. Face placement is automatic. Advanced manual cut markers remain available separately.

Tests cover session persistence across native process restarts, token redaction, expired sessions, offline connection removal, selection heuristics, cached range/music changes, warm browser reloads, gallery/timeline navigation and mobile overflow. Browser tests use synthetic images and fixture face measurements. Live NAS certificates, QuickConnect routing and detector accuracy require separate real-device validation.

## Global activity and manual updates

All operational progress is shown in one fixed bottom banner, including startup, catalog building, preview caching, music analysis, face refinement and export. Each operation owns its task entry. Foreground tasks have higher priority; finishing an unrelated task does not clear a running catalog job. Unknown totals use indeterminate progress. Completion and error messages use the same location.

The native update endpoint checks public GitHub releases with semantic version comparison and a short in-memory cache. Alpha installations can see newer alphas and stable releases; stable installations skip prereleases. The UI offers the matching platform archive and release notes. It never replaces files or installs anything automatically, and a failed check does not block the studio.
