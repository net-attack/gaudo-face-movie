A new alpha with one global activity banner and manual update notifications.

## What changed

- **One fixed activity banner** at the bottom of the studio, visible across every workflow step. Catalog counts such as “Building local catalog · 1,300 / 7,323 photos”, face refinement, music analysis and export share the same progress display.
- Foreground work takes priority over background tasks. Finishing an unrelated job no longer hides another job’s progress. Export cancellation is available directly in the banner.
- **Update notifications:** Gaudo checks GitHub for a newer release when it starts. Use **Connection → About & updates → Check for updates** to check manually.
- New-version notices link to the matching Windows or Linux archive and release notes. Notifications can be dismissed. Updates are never installed automatically.

Earlier Gaudo versions need this first upgrade to be downloaded manually. After that, the app can notify you of subsequent releases.

## Download and start

- **Windows x64:** Extract the complete ZIP and run `gaudo.exe`.
- **Linux x86_64:** Extract the tar.gz and run `./gaudo`. Requires glibc 2.35+, such as Ubuntu 22.04+ or Debian 12+.

Keep the `runtime` folder beside the executable and the console window open while working. The studio opens in your browser. FFmpeg, face models and CPU music analysis are included. Checksums and third-party notices are included.

To update an existing portable installation, close Gaudo and replace its application folder with the newly extracted version. The saved Synology connection and browser library cache remain on your device.
