# PolyCore

**PolyCore** is an open-source isolated multi-profile browser workspace built with React, TypeScript, Three.js, Express, and Vite PWA.

## Privacy & GitHub Safety

- All runtime profile stores, credentials, proxy configurations, and cookies live exclusively under `data/` (excluded via `.gitignore`).
- On Windows desktop `.exe` / portable runs, user vaults save safely inside `%APPDATA%\PolyCore\data`.
- No personal credentials, telemetry keys, or private proxy lists are stored in source control.
- Outbound proxy checks, site browsing, and login bridges enforce URL scheme validation and private/loopback IP blocking.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser or install it directly as an Android/Desktop PWA.

## Unzip & Run on Windows Desktop (`.exe`)

1. Download **Desktop Kit (.zip)** directly from **EXE & Android** inside PolyCore and unzip the folder onto your Windows Desktop.
2. Double-click **`2_Build_PolyCore_EXE.bat`** to compile a standalone portable `PolyCore.exe` + unzip-ready `release\win-unpacked` desktop folder (or double-click **`1_Run_PolyCore_Desktop.bat`** to launch immediately).
3. Or push a release tag (`v1.0.0`) to GitHub: `.github/workflows/release-exe.yml` builds downloadable `PolyCore.exe` and `PolyCore-win-x64.zip` artifacts automatically with zero user data included.

## License

MIT — see [LICENSE](./LICENSE).
