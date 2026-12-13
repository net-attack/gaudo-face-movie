# Security policy

Gaudo is alpha software. Security fixes target the current `main` branch and newest alpha; older releases do not receive separate maintenance. Update before reproducing a suspected issue.

Report vulnerabilities privately through [GitHub's vulnerability reporting form](https://github.com/net-attack/gaudo-face-movie/security/advisories/new). Do not use a public issue for authentication bypasses, exposed session tokens, private-photo disclosure or malicious media that can execute code.

Include the affected version/platform, impact, minimal reproduction and redacted logs. Use synthetic photos and test accounts; never include real credentials, NAS session files or private libraries. There is no guaranteed response time or paid bounty.

The native service binds to loopback by default. Optional tablet access shares the PC's NAS session with explicitly authorized devices and must remain on a private home network. Do not forward the service through your internet router. Browser caches and AI feature caches can contain sensitive personal data. Song lookup is optional; when enabled it sends metadata and optionally an audio fingerprint to external services. Photos are processed locally.
