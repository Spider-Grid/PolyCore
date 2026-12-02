# PolyCore

**PolyCore** is an open-source isolated multi-profile browser workspace built with React, TypeScript, Three.js, Express, and Vite PWA.

## Privacy & GitHub Safety

- All runtime profile stores, credentials, proxy configurations, and cookies live exclusively under `data/` (excluded via `.gitignore`).
- No personal credentials, telemetry keys, or private proxy lists are stored in source control.
- Outbound proxy checks, site browsing, and login bridges enforce URL scheme validation and private/loopback IP blocking.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser or install it directly as an Android/Desktop PWA.

## Building a Windows `.exe`

1. Download any profile's `.mjs` + `.bat` Windows `.exe` packager directly from **EXE & Android App** inside PolyCore, **or**
2. Trigger the **Build PolyCore Windows EXE** workflow in GitHub Actions (`.github/workflows/release-exe.yml`) to generate a clean portable `PolyCore.exe` release artifact automatically.

## License

MIT — see [LICENSE](./LICENSE).
