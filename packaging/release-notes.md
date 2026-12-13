A new alpha with direct Synology photo links and fullscreen preview.

## What changed

- **Show in Synology Photos** on gallery photos opens the exact photo in a new browser tab, respecting Personal or Shared space.
- Face/person corrections remain in Synology’s own interface. Gaudo does not change or remove person tags. Links never include the saved NAS API session token; the browser may require its own DSM sign-in.
- **Fullscreen preview** with play/pause, an exit button and Escape support. A window-filling fallback is available when browser fullscreen is unavailable.

## Download and start

- **Windows x64:** Extract the complete ZIP and run `gaudo.exe`.
- **Linux x86_64:** Extract the tar.gz and run `./gaudo`. Requires glibc 2.35+, such as Ubuntu 22.04+ or Debian 12+.

Close Gaudo before replacing the portable application folder. Keep the `runtime` folder beside the executable. Your saved connection and browser library cache remain on your device.

Version alpha.5 and newer can discover this release through **Connection → About & updates**. Updates remain manual.
