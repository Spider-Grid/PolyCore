import type { BrowserEngine, BrowserProfile, FingerprintSpec, OsPlatform, ProxyConfig } from '../types/polycore.ts';

export const CHROMIUM_VERSIONS = [
  '134.0.6998.88',
  '132.0.6834.110',
  '130.0.6723.116',
  '128.0.6613.137',
];

export const FIREFOX_VERSIONS = ['136.0', '134.0', '132.0', '128.8.0esr'];

export const OS_PROFILES: Record<
  OsPlatform,
  {
    webglPresets: Array<{ vendor: string; renderer: string }>;
    resolutions: Array<{ w: number; h: number; dpr: number }>;
    uaPlatform: (engine: BrowserEngine, version: string) => string;
  }
> = {
  'Windows 11': {
    webglPresets: [
      {
        vendor: 'Google Inc. (NVIDIA)',
        renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      },
      {
        vendor: 'Google Inc. (AMD)',
        renderer: 'ANGLE (AMD, AMD Radeon RX 7800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
      },
      {
        vendor: 'Google Inc. (Intel)',
        renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
      },
    ],
    resolutions: [
      { w: 1920, h: 1080, dpr: 1 },
      { w: 2560, h: 1440, dpr: 1.25 },
      { w: 1536, h: 864, dpr: 1.25 },
    ],
    uaPlatform: (engine, version) => {
      if (engine === 'firefox') {
        return `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${version}) Gecko/20100101 Firefox/${version}`;
      }
      const major = version.split('.')[0];
      return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    },
  },
  'macOS Sonoma': {
    webglPresets: [
      {
        vendor: 'Google Inc. (Apple)',
        renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)',
      },
      {
        vendor: 'Google Inc. (Apple)',
        renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Max, Unspecified Version)',
      },
    ],
    resolutions: [
      { w: 1728, h: 1117, dpr: 2 },
      { w: 1512, h: 982, dpr: 2 },
      { w: 2560, h: 1600, dpr: 2 },
    ],
    uaPlatform: (engine, version) => {
      if (engine === 'firefox') {
        return `Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:${version}) Gecko/20100101 Firefox/${version}`;
      }
      const major = version.split('.')[0];
      return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    },
  },
  'Linux x86_64': {
    webglPresets: [
      {
        vendor: 'Google Inc. (Mesa)',
        renderer: 'ANGLE (AMD, AMD Radeon Graphics (radeonsi, navi21, LLVM 17.0.6), OpenGL 4.6)',
      },
      {
        vendor: 'Google Inc. (Intel)',
        renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 770 (ADL-S GT1), OpenGL 4.6)',
      },
    ],
    resolutions: [
      { w: 1920, h: 1080, dpr: 1 },
      { w: 2560, h: 1440, dpr: 1 },
    ],
    uaPlatform: (engine, version) => {
      if (engine === 'firefox') {
        return `Mozilla/5.0 (X11; Linux x86_64; rv:${version}) Gecko/20100101 Firefox/${version}`;
      }
      const major = version.split('.')[0];
      return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    },
  },
  'Android 14 Mobile': {
    webglPresets: [
      {
        vendor: 'Qualcomm',
        renderer: 'Adreno (TM) 750',
      },
      {
        vendor: 'ARM',
        renderer: 'Mali-G720-Immortalis MC12',
      },
    ],
    resolutions: [
      { w: 412, h: 915, dpr: 2.625 },
      { w: 393, h: 873, dpr: 2.75 },
    ],
    uaPlatform: (engine, version) => {
      if (engine === 'firefox') {
        return `Mozilla/5.0 (Android 14; Mobile; rv:${version}) Gecko/${version} Firefox/${version}`;
      }
      const major = version.split('.')[0];
      return `Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`;
    },
  },
  'iOS 18 iPhone': {
    webglPresets: [
      {
        vendor: 'Apple Inc.',
        renderer: 'Apple GPU',
      },
    ],
    resolutions: [
      { w: 393, h: 852, dpr: 3 },
      { w: 430, h: 932, dpr: 3 },
    ],
    uaPlatform: (_engine, version) => {
      const major = version.split('.')[0];
      return `Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/${major}.0.0.0 Mobile/15E148 Safari/604.1`;
    },
  },
};

export function hashString(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export function buildConsistentFingerprint(
  os: OsPlatform,
  engine: BrowserEngine,
  engineVersion: string,
  timezone = 'America/New_York',
  locale = 'en-US',
  seedSuffix?: string
): FingerprintSpec {
  const preset = OS_PROFILES[os];
  const seedKey = seedSuffix || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const hashNum = parseInt(hashString(seedKey).slice(0, 6), 16);
  const webgl = preset.webglPresets[hashNum % preset.webglPresets.length];
  const res = preset.resolutions[hashNum % preset.resolutions.length];
  const cores = [4, 8, 12, 16][hashNum % 4];
  const mem = [8, 16, 32][hashNum % 3];

  return {
    engine,
    engineVersion,
    os,
    userAgent: preset.uaPlatform(engine, engineVersion),
    hardwareConcurrency: cores,
    deviceMemory: mem,
    screenWidth: res.w,
    screenHeight: res.h,
    colorDepth: 24,
    pixelRatio: res.dpr,
    webglVendor: webgl.vendor,
    webglRenderer: webgl.renderer,
    canvasNoiseSeed: `cvs_${hashString('canvas:' + seedKey)}`,
    audioNoiseSeed: `aud_${hashString('audio:' + seedKey)}`,
    timezone,
    locale,
    languages: [locale, locale.split('-')[0] || 'en'],
    webrtcPolicy: 'disable_non_proxied_udp',
    fontsHash: `fnt_${hashString(os + ':' + seedKey).slice(0, 10)}`,
  };
}

/**
 * Generates deterministic Canvas pixel data on a real HTML5 Canvas using the profile's
 * noise seed so users can visually inspect and verify unique Canvas hashes per profile.
 */
export function renderSeededCanvasSignature(
  canvas: HTMLCanvasElement,
  profile: BrowserProfile
): { dataHash: string; previewDataUrl: string } {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataHash: 'unavailable', previewDataUrl: '' };

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Geometric test primitives (classic anti-detect Canvas probe pattern)
  ctx.fillStyle = '#3b82f6';
  ctx.fillRect(16, 14, 96, 42);

  ctx.font = '600 15px "Outfit", sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(`PolyCore:${profile.fingerprint.os.split(' ')[0]}`, 18, 40);

  ctx.beginPath();
  ctx.arc(165, 36, 18, 0, Math.PI * 2);
  ctx.fillStyle = profile.accentColor || '#10b981';
  ctx.fill();

  // Deterministic micro-noise perturbation driven by canvasNoiseSeed
  const img = ctx.getImageData(0, 0, w, h);
  const seedHex = profile.fingerprint.canvasNoiseSeed;
  let acc = parseInt(seedHex.replace(/[^0-9a-f]/gi, '').slice(0, 8) || '1a2b3c4d', 16);
  for (let i = 0; i < img.data.length; i += 29) {
    acc = (Math.imul(acc, 1664525) + 1013904223) >>> 0;
    const delta = (acc % 5) - 2; // subtle +-2 channel perturbation
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + delta));
  }
  ctx.putImageData(img, 0, 0);

  const previewDataUrl = canvas.toDataURL('image/png');
  const dataHash = hashString(previewDataUrl.slice(-240) + seedHex);
  return { dataHash, previewDataUrl };
}

export function generateLauncherScript(
  profile: BrowserProfile,
  proxy?: ProxyConfig | null
): { cliFlags: string; playwrightScript: string; exeBuildBat: string } {
  const fp = profile.fingerprint;
  const proxyFlag =
    proxy && proxy.protocol !== 'direct'
      ? `--proxy-server="${proxy.protocol}://${proxy.host}:${proxy.port}"`
      : '# Direct network (no proxy configured)';

  const cliFlags = [
    fp.engine === 'chromium' ? 'chromium.exe' : 'firefox.exe',
    `--user-data-dir="${profile.storageDir}"`,
    proxyFlag,
    `--user-agent="${fp.userAgent}"`,
    `--lang=${fp.locale}`,
    `--window-size=${fp.screenWidth},${fp.screenHeight}`,
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--disable-blink-features=AutomationControlled',
    `--tz="${fp.timezone}"`,
    `"${profile.startupUrl || 'https://example.com'}"`,
  ].join(' \\\n  ');

  const firstCred = profile.credentials[0];
  const credSnippet = firstCred
    ? `
  // Auto-login credential injector for ${firstCred.label}
  await page.goto(${JSON.stringify(firstCred.siteUrl || profile.startupUrl)}, { waitUntil: 'domcontentloaded' });
  const userField = page.locator('input[type="email"], input[type="text"], input[name*="user"]').first();
  const passField = page.locator('input[type="password"]').first();
  if (await userField.count()) await userField.fill(${JSON.stringify(firstCred.username)});
  if (await passField.count()) await passField.fill(${JSON.stringify(firstCred.password)});
  ${firstCred.autoSubmit ? "await page.keyboard.press('Enter');" : '// Auto-submit disabled for review'}`
    : `  await page.goto(${JSON.stringify(profile.startupUrl || 'https://example.com')}, { waitUntil: 'domcontentloaded' });`;

  const proxyOption =
    proxy && proxy.protocol !== 'direct'
      ? `{
      server: '${proxy.protocol}://${proxy.host}:${proxy.port}',
      ${proxy.username ? `username: ${JSON.stringify(proxy.username)},` : ''}
      ${proxy.password ? `password: ${JSON.stringify(proxy.password)},` : ''}
    }`
      : 'undefined';

  const playwrightScript = `// PolyCore Isolated Launcher Bundle — ${profile.name}
// Engine: ${fp.engine} ${fp.engineVersion} | OS: ${fp.os}
import { ${fp.engine} } from 'playwright';
import path from 'node:path';
import os from 'node:os';

const userDataDir = path.join(os.homedir(), '.polycore', 'profiles', ${JSON.stringify(profile.id)});

const context = await ${fp.engine}.launchPersistentContext(userDataDir, {
  headless: false, // Opens visible desktop browser window
  userAgent: ${JSON.stringify(fp.userAgent)},
  locale: ${JSON.stringify(fp.locale)},
  timezoneId: ${JSON.stringify(fp.timezone)},
  viewport: { width: ${Math.min(fp.screenWidth, 1600)}, height: ${Math.min(fp.screenHeight, 960)} },
  deviceScaleFactor: ${fp.pixelRatio},
  proxy: ${proxyOption},
  args: [
    '--disable-blink-features=AutomationControlled',
    '--force-webrtc-ip-handling-policy=${fp.webrtcPolicy}'
  ]
});

await context.addInitScript(() => {
  Object.defineProperty(navigator, 'webdriver', { get: () => false });
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => ${fp.hardwareConcurrency} });
  Object.defineProperty(navigator, 'deviceMemory', { get: () => ${fp.deviceMemory} });
});

const page = context.pages()[0] || await context.newPage();
${credSnippet}

// Keep .exe process alive until the browser window is closed
context.on('close', () => process.exit(0));
`;

  const safeFolder = `polycore_${profile.id}`;
  const exeBuildBat = `@echo off
REM PolyCore Windows .EXE Packager for ${profile.name}
mkdir ${safeFolder}
cd ${safeFolder}

echo { "name": "polycore-${profile.id}", "version": "1.0.0", "main": "launcher.cjs" } > package.json
call npm install playwright @yao-pkg/pkg esbuild
call npx playwright install ${fp.engine}

REM Copy your downloaded launch_${profile.id}.mjs into this folder, then bundle & compile to .EXE:
call npx esbuild launch_${profile.id}.mjs --bundle --platform=node --format=cjs --outfile=launcher.cjs --external:playwright
call npx pkg launcher.cjs --targets node20-win-x64 --output PolyCore_${profile.id}.exe

echo.
echo Built PolyCore_${profile.id}.exe — double-click it to open the isolated browser window!
pause
`;

  return { cliFlags, playwrightScript, exeBuildBat };
}

