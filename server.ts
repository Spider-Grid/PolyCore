import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import type {
  AuditIssue,
  BrowserEngine,
  BrowserProfile,
  CredentialEntry,
  OsPlatform,
  ProxyConfig,
  ProxyProtocol,
  SupervisorAuditResult,
} from './src/types/polycore.ts';

const PORT = 3000;
const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = fs.existsSync(path.resolve(CURRENT_DIR, 'package.json'))
  ? CURRENT_DIR
  : fs.existsSync(path.resolve(CURRENT_DIR, '..', 'package.json'))
    ? path.resolve(CURRENT_DIR, '..')
    : process.cwd();
const DATA_DIR = process.env.POLYCORE_DATA_DIR
  ? path.resolve(process.env.POLYCORE_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
const VAULT_FILE = path.resolve(DATA_DIR, 'polycore-vault.json');

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipArchive(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const uncompressed = entry.data;
    const compressed = zlib.deflateRawSync(uncompressed);
    const useDeflate = compressed.length < uncompressed.length;
    const payload = useDeflate ? compressed : uncompressed;
    const method = useDeflate ? 8 : 0;
    const sum = crc32(uncompressed);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(sum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(sum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirSize = centralParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function collectSafeDesktopFiles(
  dir: string,
  rootDir: string,
  out: Array<{ name: string; data: Buffer }>
) {
  const skipDirs = new Set([
    'node_modules',
    'data',
    '.git',
    'dist-exe',
    'release',
    'coverage',
    '.aistudio',
  ]);
  const items = fs.readdirSync(dir, { withFileTypes: true });
  for (const item of items) {
    if (skipDirs.has(item.name)) continue;
    if (
      item.name.startsWith('.env') &&
      item.name !== '.env.example'
    ) {
      continue;
    }
    if (
      item.name.endsWith('.vault.json') ||
      item.name === 'polycore-vault.json' ||
      item.name.endsWith('.exe') ||
      item.name.endsWith('.log') ||
      item.name.endsWith('.sqlite') ||
      item.name.endsWith('.db')
    ) {
      continue;
    }
    const full = path.join(dir, item.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (item.isDirectory()) {
      collectSafeDesktopFiles(full, rootDir, out);
    } else if (item.isFile()) {
      out.push({
        name: `PolyCore-Desktop/${rel}`,
        data: fs.readFileSync(full),
      });
    }
  }
}

interface WorkspaceStore {
  profiles: BrowserProfile[];
  proxies: ProxyConfig[];
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized === '::1' || normalized === '::' || normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }
  const v4 = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;
  if (!net.isIPv4(v4)) {
    return net.isIPv6(normalized) ? false : true;
  }
  const parts = v4.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isBlockedHostname(host: string): boolean {
  const clean = host.trim().toLowerCase();
  if (!clean) return true;
  if (clean === 'localhost' || clean.endsWith('.local') || clean.endsWith('.internal') || clean.endsWith('.localhost')) {
    return true;
  }
  return net.isIP(clean) ? isPrivateOrBlockedIp(clean) : false;
}

async function assertSafeExternalHost(host: string): Promise<void> {
  const clean = host.trim().toLowerCase();
  if (!clean || clean.length > 253) {
    throw new Error('Invalid proxy host');
  }
  if (clean === 'localhost' || clean.endsWith('.local') || clean.endsWith('.internal') || clean.endsWith('.localhost')) {
    throw new Error('Local and internal hostnames are blocked');
  }
  if (net.isIP(clean)) {
    if (isPrivateOrBlockedIp(clean)) {
      throw new Error('Private, loopback, and link-local IP ranges are blocked');
    }
    return;
  }
  const resolved = await dns.lookup(clean, { all: true });
  if (!resolved.length) {
    throw new Error('Hostname could not be resolved');
  }
  for (const record of resolved) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error('Resolved proxy address points to a restricted private network');
    }
  }
}

function sanitizeUrl(urlStr: string): string {
  const trimmed = (urlStr || '').trim();
  if (!trimmed) return 'https://example.com';
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'https://example.com';
    }
    return parsed.toString();
  } catch {
    return 'https://example.com';
  }
}

function makeSeed(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(7).toString('hex')}`;
}

function buildServerFingerprint(
  os: OsPlatform,
  engine: BrowserEngine,
  engineVersion: string,
  timezone = 'America/New_York',
  locale = 'en-US'
) {
  const major = engineVersion.split('.')[0];
  let userAgent = '';
  let webglVendor = '';
  let webglRenderer = '';
  let screenWidth = 1920;
  let screenHeight = 1080;
  let pixelRatio = 1;

  if (os === 'Windows 11') {
    userAgent =
      engine === 'firefox'
        ? `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${engineVersion}) Gecko/20100101 Firefox/${engineVersion}`
        : `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    webglVendor = 'Google Inc. (NVIDIA)';
    webglRenderer = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)';
  } else if (os === 'macOS Sonoma') {
    userAgent =
      engine === 'firefox'
        ? `Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:${engineVersion}) Gecko/20100101 Firefox/${engineVersion}`
        : `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    webglVendor = 'Google Inc. (Apple)';
    webglRenderer = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)';
    screenWidth = 1728;
    screenHeight = 1117;
    pixelRatio = 2;
  } else if (os === 'Android 14 Mobile') {
    userAgent =
      engine === 'firefox'
        ? `Mozilla/5.0 (Android 14; Mobile; rv:${engineVersion}) Gecko/${engineVersion} Firefox/${engineVersion}`
        : `Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`;
    webglVendor = 'Qualcomm';
    webglRenderer = 'Adreno (TM) 750';
    screenWidth = 412;
    screenHeight = 915;
    pixelRatio = 2.625;
  } else if (os === 'iOS 18 iPhone') {
    userAgent = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/${major}.0.0.0 Mobile/15E148 Safari/604.1`;
    webglVendor = 'Apple Inc.';
    webglRenderer = 'Apple GPU';
    screenWidth = 393;
    screenHeight = 852;
    pixelRatio = 3;
  } else {
    userAgent =
      engine === 'firefox'
        ? `Mozilla/5.0 (X11; Linux x86_64; rv:${engineVersion}) Gecko/20100101 Firefox/${engineVersion}`
        : `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    webglVendor = 'Google Inc. (Mesa)';
    webglRenderer = 'ANGLE (AMD, AMD Radeon Graphics (radeonsi, navi21, LLVM 17.0.6), OpenGL 4.6)';
  }

  return {
    engine,
    engineVersion,
    os,
    userAgent,
    hardwareConcurrency: 8,
    deviceMemory: 16,
    screenWidth,
    screenHeight,
    colorDepth: 24,
    pixelRatio,
    webglVendor,
    webglRenderer,
    canvasNoiseSeed: makeSeed('cvs'),
    audioNoiseSeed: makeSeed('aud'),
    timezone,
    locale,
    languages: [locale, locale.split('-')[0] || 'en'],
    webrtcPolicy: 'disable_non_proxied_udp' as const,
    fontsHash: makeSeed('fnt').slice(0, 14),
  };
}

function createInitialStore(): WorkspaceStore {
  const now = new Date().toISOString();
  const proxies: ProxyConfig[] = [
    {
      id: 'px_direct_host',
      name: 'My Phone / Device Network (Direct)',
      protocol: 'direct',
      host: 'direct',
      port: 0,
      status: 'unverified',
    },
  ];

  const profiles: BrowserProfile[] = [
    {
      id: 'prf_alpha_us',
      name: 'US Commerce Operations',
      group: 'Operations',
      notes: 'Isolated Windows 11 Chromium 134 workstation.',
      accentColor: '#2563EB',
      storageDir: '~/.polycore/profiles/prf_alpha_us',
      proxyId: 'px_direct_host',
      fingerprint: buildServerFingerprint('Windows 11', 'chromium', '134.0.6998.88', 'America/New_York', 'en-US'),
      credentials: [],
      startupUrl: 'https://ipwho.is/',
      autoLoginEnabled: true,
      sessionStatus: 'idle',
      lastLaunchedAt: now,
      createdAt: now,
    },
    {
      id: 'prf_beta_eu',
      name: 'EU Checkout QA Studio',
      group: 'QA & Staging',
      notes: 'macOS Sonoma M3 Pro fingerprint for European payment QA.',
      accentColor: '#059669',
      storageDir: '~/.polycore/profiles/prf_beta_eu',
      proxyId: 'px_direct_host',
      fingerprint: buildServerFingerprint('macOS Sonoma', 'chromium', '132.0.6834.110', 'Europe/Berlin', 'de-DE'),
      credentials: [],
      startupUrl: 'https://httpbin.org/headers',
      autoLoginEnabled: true,
      sessionStatus: 'idle',
      lastLaunchedAt: null,
      createdAt: now,
    },
    {
      id: 'prf_gamma_mobile',
      name: 'Android 14 Mobile Node',
      group: 'Mobile Network',
      notes: 'Android 14 Pixel fingerprint tailored for 4G/5G phone proxy or hotspot routing.',
      accentColor: '#0284C7',
      storageDir: '~/.polycore/profiles/prf_gamma_mobile',
      proxyId: 'px_direct_host',
      fingerprint: buildServerFingerprint('Android 14 Mobile', 'chromium', '134.0.6998.88', 'Asia/Singapore', 'en-SG'),
      credentials: [],
      startupUrl: 'https://ipwho.is/',
      autoLoginEnabled: true,
      sessionStatus: 'idle',
      lastLaunchedAt: null,
      createdAt: now,
    },
    {
      id: 'prf_delta_firefox',
      name: 'Firefox 136 Research',
      group: 'Research',
      notes: 'Isolated Firefox 136 Gecko profile for cross-engine verification.',
      accentColor: '#D97706',
      storageDir: '~/.polycore/profiles/prf_delta_firefox',
      proxyId: 'px_direct_host',
      fingerprint: buildServerFingerprint('Linux x86_64', 'firefox', '136.0', 'UTC', 'en-US'),
      credentials: [],
      startupUrl: 'https://example.com',
      autoLoginEnabled: false,
      sessionStatus: 'idle',
      lastLaunchedAt: null,
      createdAt: now,
    },
  ];

  return { profiles, proxies };
}

function loadStore(): WorkspaceStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(VAULT_FILE)) {
    const initial = createInitialStore();
    fs.writeFileSync(VAULT_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(VAULT_FILE, 'utf8');
    const parsed = JSON.parse(raw) as WorkspaceStore;
    if (Array.isArray(parsed.profiles) && Array.isArray(parsed.proxies)) {
      return parsed;
    }
  } catch {
    // Re-seed if corrupted
  }
  const fallback = createInitialStore();
  fs.writeFileSync(VAULT_FILE, JSON.stringify(fallback, null, 2), 'utf8');
  return fallback;
}

function saveStore(store: WorkspaceStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(VAULT_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function fetchJsonViaAgent(
  targetUrl: string,
  agent?: SocksProxyAgent | HttpsProxyAgent<string>
): Promise<{ statusCode: number; body: Record<string, unknown>; latencyMs: number }> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const req = https.get(
      targetUrl,
      {
        agent,
        timeout: 6500,
        headers: {
          'User-Agent': 'PolyCore-ProxyInspector/1.0',
          Accept: 'application/json',
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          if (raw.length < 65536) raw += chunk;
        });
        res.on('end', () => {
          const latencyMs = Date.now() - started;
          try {
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            resolve({ statusCode: res.statusCode || 200, body: parsed, latencyMs });
          } catch {
            reject(new Error('Invalid JSON response from IP detection service'));
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Proxy connection timed out after 6.5s'));
    });
    req.on('error', (err) => {
      reject(err);
    });
  });
}

function runSupervisorAudit(store: WorkspaceStore): SupervisorAuditResult {
  const issues: AuditIssue[] = [];
  const storageSet = new Map<string, string[]>();
  const canvasSet = new Map<string, string[]>();
  const ipSet = new Map<string, string[]>();

  for (const p of store.profiles) {
    storageSet.set(p.storageDir, [...(storageSet.get(p.storageDir) || []), p.id]);
    canvasSet.set(p.fingerprint.canvasNoiseSeed, [...(canvasSet.get(p.fingerprint.canvasNoiseSeed) || []), p.id]);

    const proxy = store.proxies.find((px) => px.id === p.proxyId);
    const ipKey = proxy?.detectedIp || (proxy?.protocol === 'direct' ? 'direct-host' : proxy ? `${proxy.host}:${proxy.port}` : 'unassigned');
    ipSet.set(ipKey, [...(ipSet.get(ipKey) || []), p.id]);

    // Check OS / WebGL coherence
    const osLower = p.fingerprint.os.toLowerCase();
    const rendererLower = p.fingerprint.webglRenderer.toLowerCase();
    const uaLower = p.fingerprint.userAgent.toLowerCase();

    if (osLower.includes('windows') && rendererLower.includes('apple')) {
      issues.push({
        profileId: p.id,
        profileName: p.name,
        severity: 'critical',
        code: 'OS_GPU_MISMATCH',
        message: 'Windows OS paired with Apple Metal GPU renderer — detectable cross-layer mismatch.',
        autoFixable: true,
      });
    } else if (osLower.includes('macos') && rendererLower.includes('direct3d')) {
      issues.push({
        profileId: p.id,
        profileName: p.name,
        severity: 'critical',
        code: 'OS_GPU_MISMATCH',
        message: 'macOS paired with Direct3D11 GPU renderer — detectable cross-layer mismatch.',
        autoFixable: true,
      });
    }

    if (osLower.includes('windows') && !uaLower.includes('windows')) {
      issues.push({
        profileId: p.id,
        profileName: p.name,
        severity: 'critical',
        code: 'OS_UA_MISMATCH',
        message: 'User-Agent platform string does not match configured Windows OS.',
        autoFixable: true,
      });
    }

    if (proxy?.timezone && proxy.timezone !== p.fingerprint.timezone) {
      issues.push({
        profileId: p.id,
        profileName: p.name,
        severity: 'warning',
        code: 'TIMEZONE_DRIFT',
        message: `Profile timezone (${p.fingerprint.timezone}) differs from proxy IP timezone (${proxy.timezone}).`,
        autoFixable: true,
      });
    }

    if (!proxy || proxy.protocol === 'direct') {
      issues.push({
        profileId: p.id,
        profileName: p.name,
        severity: 'warning',
        code: 'DIRECT_EGRESS',
        message: 'Using direct host IP rather than an isolated SOCKS5/HTTP proxy.',
        autoFixable: false,
      });
    }
  }

  for (const [dir, ids] of storageSet.entries()) {
    if (ids.length > 1) {
      for (const id of ids) {
        const prof = store.profiles.find((p) => p.id === id);
        if (prof) {
          issues.push({
            profileId: prof.id,
            profileName: prof.name,
            severity: 'critical',
            code: 'SHARED_STORAGE_DIR',
            message: `Storage directory ${dir} is shared across ${ids.length} profiles.`,
            autoFixable: true,
          });
        }
      }
    }
  }

  for (const [seed, ids] of canvasSet.entries()) {
    if (ids.length > 1) {
      for (const id of ids) {
        const prof = store.profiles.find((p) => p.id === id);
        if (prof) {
          issues.push({
            profileId: prof.id,
            profileName: prof.name,
            severity: 'critical',
            code: 'COLLIDING_CANVAS_SEED',
            message: `Canvas seed ${seed} is duplicated across multiple profiles.`,
            autoFixable: true,
          });
        }
      }
    }
  }

  for (const [ipKey, ids] of ipSet.entries()) {
    if (ids.length > 1 && ipKey !== 'unassigned') {
      for (const id of ids) {
        const prof = store.profiles.find((p) => p.id === id);
        if (prof) {
          issues.push({
            profileId: prof.id,
            profileName: prof.name,
            severity: 'warning',
            code: 'SHARED_EXIT_IP',
            message: `Exit node (${ipKey}) is shared by ${ids.length} profiles — assign unique proxies for strict separation.`,
            autoFixable: false,
          });
        }
      }
    }
  }

  const profilesWithCritical = new Set(issues.filter((i) => i.severity === 'critical').map((i) => i.profileId));
  return {
    auditedAt: new Date().toISOString(),
    totalProfiles: store.profiles.length,
    isolatedProfiles: Math.max(0, store.profiles.length - profilesWithCritical.size),
    issues,
    uniqueIps: ipSet.size,
    uniqueCanvasSeeds: canvasSet.size,
    uniqueStorageDirs: storageSet.size,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'polycore-api', timestamp: new Date().toISOString() });
  });

  app.get('/api/workspace', (_req, res) => {
    const store = loadStore();
    res.json(store);
  });

  app.post('/api/profiles', (req, res) => {
    const store = loadStore();
    const body = req.body as Partial<BrowserProfile> & {
      os?: OsPlatform;
      engine?: BrowserEngine;
      engineVersion?: string;
      timezone?: string;
      locale?: string;
    };

    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 64) : `Profile ${store.profiles.length + 1}`;
    const os: OsPlatform =
      body.os === 'macOS Sonoma' ||
      body.os === 'Linux x86_64' ||
      body.os === 'Windows 11' ||
      body.os === 'Android 14 Mobile' ||
      body.os === 'iOS 18 iPhone'
        ? body.os
        : body.fingerprint?.os || 'Windows 11';
    const engine: BrowserEngine =
      body.engine === 'firefox' || body.engine === 'chromium'
        ? body.engine
        : body.fingerprint?.engine || 'chromium';
    const engineVersion =
      typeof body.engineVersion === 'string' && body.engineVersion.trim()
        ? body.engineVersion.trim()
        : body.fingerprint?.engineVersion || (engine === 'firefox' ? '136.0' : '134.0.6998.88');

    const id = `prf_${crypto.randomBytes(4).toString('hex')}`;
    const palette = ['#3B82F6', '#10B981', '#F59E0B', '#6366F1', '#06B6D4', '#EC4899'];
    const accentColor = typeof body.accentColor === 'string' ? body.accentColor : palette[store.profiles.length % palette.length];

    const fp = body.fingerprint
      ? {
          ...buildServerFingerprint(os, engine, engineVersion, body.fingerprint.timezone || 'America/New_York', body.fingerprint.locale || 'en-US'),
          ...body.fingerprint,
          canvasNoiseSeed: body.fingerprint.canvasNoiseSeed || makeSeed('cvs'),
          audioNoiseSeed: body.fingerprint.audioNoiseSeed || makeSeed('aud'),
        }
      : buildServerFingerprint(os, engine, engineVersion, body.timezone || 'America/New_York', body.locale || 'en-US');

    const newProfile: BrowserProfile = {
      id,
      name,
      group: typeof body.group === 'string' && body.group.trim() ? body.group.trim().slice(0, 32) : 'General',
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 280) : '',
      accentColor,
      storageDir: `~/.polycore/profiles/${id}`,
      proxyId: typeof body.proxyId === 'string' ? body.proxyId : store.proxies[0]?.id || null,
      fingerprint: fp,
      credentials: Array.isArray(body.credentials) ? body.credentials : [],
      startupUrl: sanitizeUrl(typeof body.startupUrl === 'string' ? body.startupUrl : 'https://example.com'),
      autoLoginEnabled: Boolean(body.autoLoginEnabled ?? true),
      sessionStatus: 'idle',
      lastLaunchedAt: null,
      createdAt: new Date().toISOString(),
    };

    store.profiles.unshift(newProfile);
    saveStore(store);
    res.status(201).json(newProfile);
  });

  app.patch('/api/profiles/:id', (req, res) => {
    const store = loadStore();
    const idx = store.profiles.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }

    const existing = store.profiles[idx];
    const patch = req.body as Partial<BrowserProfile>;
    const updated: BrowserProfile = {
      ...existing,
      name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim().slice(0, 64) : existing.name,
      group: typeof patch.group === 'string' ? patch.group.trim().slice(0, 32) : existing.group,
      notes: typeof patch.notes === 'string' ? patch.notes.slice(0, 280) : existing.notes,
      accentColor: typeof patch.accentColor === 'string' ? patch.accentColor : existing.accentColor,
      proxyId: patch.proxyId !== undefined ? patch.proxyId : existing.proxyId,
      startupUrl: typeof patch.startupUrl === 'string' ? sanitizeUrl(patch.startupUrl) : existing.startupUrl,
      autoLoginEnabled: typeof patch.autoLoginEnabled === 'boolean' ? patch.autoLoginEnabled : existing.autoLoginEnabled,
      sessionStatus: patch.sessionStatus === 'running' || patch.sessionStatus === 'idle' ? patch.sessionStatus : existing.sessionStatus,
      lastLaunchedAt: patch.lastLaunchedAt !== undefined ? patch.lastLaunchedAt : existing.lastLaunchedAt,
      fingerprint: patch.fingerprint ? { ...existing.fingerprint, ...patch.fingerprint } : existing.fingerprint,
      credentials: Array.isArray(patch.credentials) ? patch.credentials : existing.credentials,
    };

    store.profiles[idx] = updated;
    saveStore(store);
    res.json(updated);
  });

  app.delete('/api/profiles/:id', (req, res) => {
    const store = loadStore();
    const next = store.profiles.filter((p) => p.id !== req.params.id);
    if (next.length === store.profiles.length) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    store.profiles = next;
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/profiles/:id/rotate', (req, res) => {
    const store = loadStore();
    const idx = store.profiles.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    const existing = store.profiles[idx];
    const fresh = buildServerFingerprint(
      existing.fingerprint.os,
      existing.fingerprint.engine,
      existing.fingerprint.engineVersion,
      existing.fingerprint.timezone,
      existing.fingerprint.locale
    );
    const updated: BrowserProfile = {
      ...existing,
      storageDir: `~/.polycore/profiles/${existing.id}_${crypto.randomBytes(2).toString('hex')}`,
      fingerprint: {
        ...existing.fingerprint,
        canvasNoiseSeed: fresh.canvasNoiseSeed,
        audioNoiseSeed: fresh.audioNoiseSeed,
        fontsHash: fresh.fontsHash,
        webglVendor: fresh.webglVendor,
        webglRenderer: fresh.webglRenderer,
      },
    };
    store.profiles[idx] = updated;
    saveStore(store);
    res.json(updated);
  });

  app.post('/api/profiles/:id/credentials', (req, res) => {
    const store = loadStore();
    const idx = store.profiles.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    const body = req.body as Partial<CredentialEntry>;
    if (!body.username || !body.password) {
      res.status(400).json({ error: 'Username and password are required' });
      return;
    }

    const entry: CredentialEntry = {
      id: body.id || `crd_${crypto.randomBytes(4).toString('hex')}`,
      label: (body.label || 'Account Login').trim().slice(0, 48),
      siteUrl: sanitizeUrl(body.siteUrl || store.profiles[idx].startupUrl),
      username: String(body.username).slice(0, 128),
      password: String(body.password).slice(0, 128),
      totpHint: typeof body.totpHint === 'string' ? body.totpHint.slice(0, 64) : undefined,
      autoSubmit: Boolean(body.autoSubmit ?? true),
      updatedAt: new Date().toISOString(),
    };

    const existingList = store.profiles[idx].credentials;
    const credIdx = existingList.findIndex((c) => c.id === entry.id);
    if (credIdx >= 0) {
      existingList[credIdx] = entry;
    } else {
      existingList.push(entry);
    }

    saveStore(store);
    res.json(store.profiles[idx]);
  });

  app.delete('/api/profiles/:id/credentials/:credId', (req, res) => {
    const store = loadStore();
    const idx = store.profiles.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    store.profiles[idx].credentials = store.profiles[idx].credentials.filter((c) => c.id !== req.params.credId);
    saveStore(store);
    res.json(store.profiles[idx]);
  });

  app.post('/api/proxies', (req, res) => {
    const store = loadStore();
    const body = req.body as Partial<ProxyConfig>;
    const protocol: ProxyProtocol =
      body.protocol === 'socks5' || body.protocol === 'http' || body.protocol === 'https' || body.protocol === 'direct'
        ? body.protocol
        : 'socks5';
    const port = Number(body.port || (protocol === 'socks5' ? 1080 : 8080));
    if (protocol !== 'direct' && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      res.status(400).json({ error: 'Proxy port must be between 1 and 65535' });
      return;
    }
    if (protocol !== 'direct' && (!body.host || typeof body.host !== 'string' || !body.host.trim())) {
      res.status(400).json({ error: 'Proxy host is required' });
      return;
    }

    const id = body.id || `px_${crypto.randomBytes(4).toString('hex')}`;
    const nextProxy: ProxyConfig = {
      id,
      name: (body.name || `${protocol.toUpperCase()} ${body.host}`).trim().slice(0, 48),
      protocol,
      host: protocol === 'direct' ? 'direct' : String(body.host).trim(),
      port: protocol === 'direct' ? 0 : port,
      username: typeof body.username === 'string' && body.username.trim() ? body.username.trim() : undefined,
      password: typeof body.password === 'string' && body.password ? body.password : undefined,
      detectedIp: body.detectedIp,
      country: body.country,
      countryCode: body.countryCode,
      city: body.city,
      timezone: body.timezone,
      isp: body.isp,
      latitude: body.latitude,
      longitude: body.longitude,
      latencyMs: body.latencyMs,
      status: body.status || 'unverified',
      lastCheckedAt: body.lastCheckedAt,
    };

    const existingIdx = store.proxies.findIndex((p) => p.id === id);
    if (existingIdx >= 0) {
      store.proxies[existingIdx] = nextProxy;
    } else {
      store.proxies.push(nextProxy);
    }
    saveStore(store);
    res.status(201).json(nextProxy);
  });

  app.delete('/api/proxies/:id', (req, res) => {
    const store = loadStore();
    if (req.params.id === 'px_direct_host') {
      res.status(400).json({ error: 'Baseline Direct Host node cannot be deleted' });
      return;
    }
    store.proxies = store.proxies.filter((p) => p.id !== req.params.id);
    for (const prof of store.profiles) {
      if (prof.proxyId === req.params.id) {
        prof.proxyId = 'px_direct_host';
      }
    }
    saveStore(store);
    res.json({ ok: true });
  });

  /**
   * Real Exit IP Detection & Proxy Tunnel Probe
   * Supports direct host lookup or real SOCKS5/HTTP/HTTPS tunnel probing with SSRF protection.
   */
  app.post('/api/proxy/check', async (req, res) => {
    const store = loadStore();
    const { proxyId, protocol, host, port, username, password } = req.body as {
      proxyId?: string;
      protocol?: ProxyProtocol;
      host?: string;
      port?: number;
      username?: string;
      password?: string;
    };

    const stored = proxyId ? store.proxies.find((p) => p.id === proxyId) : undefined;
    const targetProtocol: ProxyProtocol = protocol || stored?.protocol || 'direct';
    const targetHost = (host || stored?.host || 'direct').trim();
    const targetPort = Number(port ?? stored?.port ?? 0);
    const targetUser = username ?? stored?.username;
    const targetPass = password ?? stored?.password;

    try {
      let agent: SocksProxyAgent | HttpsProxyAgent<string> | undefined;

      if (targetProtocol !== 'direct') {
        if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
          res.status(400).json({ error: 'Invalid proxy port' });
          return;
        }
        await assertSafeExternalHost(targetHost);

        const authPrefix =
          targetUser && targetPass
            ? `${encodeURIComponent(targetUser)}:${encodeURIComponent(targetPass)}@`
            : targetUser
              ? `${encodeURIComponent(targetUser)}@`
              : '';

        if (targetProtocol === 'socks5') {
          agent = new SocksProxyAgent(`socks5h://${authPrefix}${targetHost}:${targetPort}`);
        } else {
          const scheme = targetProtocol === 'https' ? 'https' : 'http';
          agent = new HttpsProxyAgent(`${scheme}://${authPrefix}${targetHost}:${targetPort}`);
        }
      }

      let geoData: Record<string, unknown> = {};
      let latencyMs = 0;

      try {
        const primary = await fetchJsonViaAgent('https://ipwho.is/', agent);
        geoData = primary.body;
        latencyMs = primary.latencyMs;
      } catch (primaryErr) {
        if (targetProtocol === 'direct') {
          const fallback = await fetchJsonViaAgent('https://api.ipify.org?format=json', agent);
          geoData = { ip: fallback.body.ip, success: true };
          latencyMs = fallback.latencyMs;
        } else {
          throw primaryErr;
        }
      }

      const tzObj = geoData.timezone as Record<string, unknown> | string | undefined;
      const tzId = typeof tzObj === 'object' && tzObj !== null ? String(tzObj.id || 'UTC') : typeof tzObj === 'string' ? tzObj : 'UTC';
      const connObj = geoData.connection as Record<string, unknown> | undefined;

      const result = {
        status: 'verified' as const,
        detectedIp: String(geoData.ip || 'Unknown'),
        country: String(geoData.country || 'Unknown'),
        countryCode: String(geoData.country_code || ''),
        city: String(geoData.city || ''),
        timezone: tzId,
        isp: String(connObj?.isp || connObj?.org || 'Detected Network'),
        latitude: typeof geoData.latitude === 'number' ? geoData.latitude : undefined,
        longitude: typeof geoData.longitude === 'number' ? geoData.longitude : undefined,
        latencyMs,
        lastCheckedAt: new Date().toISOString(),
        lastError: undefined,
      };

      if (stored) {
        Object.assign(stored, result);
        saveStore(store);
      }

      res.json({ ok: true, proxy: stored || null, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Proxy check failed';
      if (stored) {
        stored.status = 'unreachable';
        stored.lastCheckedAt = new Date().toISOString();
        stored.lastError = message;
        saveStore(store);
      }
      res.status(200).json({
        ok: false,
        status: 'unreachable',
        error: message,
        proxy: stored || null,
      });
    }
  });

  const profileCookieJar = new Map<string, Map<string, string>>();

  function getRootDomain(hostname: string): string {
    const parts = hostname.toLowerCase().split('.').filter(Boolean);
    if (parts.length <= 2) return parts.join('.');
    return parts.slice(-2).join('.');
  }

  function storeCookiesForProfile(profileId: string, hostname: string, setCookieHeaders?: string[]) {
    if (!setCookieHeaders || setCookieHeaders.length === 0) return;
    const key = `${profileId}:${getRootDomain(hostname)}`;
    let jar = profileCookieJar.get(key);
    if (!jar) {
      jar = new Map<string, string>();
      profileCookieJar.set(key, jar);
    }
    for (const raw of setCookieHeaders) {
      const firstPart = raw.split(';')[0];
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx > 0) {
        const name = firstPart.slice(0, eqIdx).trim();
        const value = firstPart.slice(eqIdx + 1).trim();
        if (name) {
          jar.set(name, value);
        }
      }
    }
  }

  function getCookieHeaderForProfile(profileId: string, hostname: string): string {
    const key = `${profileId}:${getRootDomain(hostname)}`;
    const jar = profileCookieJar.get(key);
    if (!jar || jar.size === 0) return '';
    return Array.from(jar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  async function createProxyAgentForNode(
    proxy?: ProxyConfig
  ): Promise<SocksProxyAgent | HttpsProxyAgent<string> | undefined> {
    if (!proxy || proxy.protocol === 'direct') return undefined;
    await assertSafeExternalHost(proxy.host);
    const authPrefix =
      proxy.username && proxy.password
        ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password)}@`
        : proxy.username
          ? `${encodeURIComponent(proxy.username)}@`
          : '';
    if (proxy.protocol === 'socks5') {
      return new SocksProxyAgent(`socks5h://${authPrefix}${proxy.host}:${proxy.port}`);
    }
    const scheme = proxy.protocol === 'https' ? 'https' : 'http';
    return new HttpsProxyAgent(`${scheme}://${authPrefix}${proxy.host}:${proxy.port}`);
  }

  function extractSiteSignals(body: string, contentType: string, baseUrl: string) {
    let pageDetectedIp: string | undefined;
    if (contentType.includes('application/json') || body.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        if (typeof parsed.ip === 'string' && net.isIP(parsed.ip.trim())) {
          pageDetectedIp = parsed.ip.trim();
        }
      } catch {
        // ignore invalid json
      }
    }

    if (!pageDetectedIp) {
      const ipMatch = body.match(
        /Your\s+IP\s*(?:Address)?\s*(?:is|:)\s*(?:<[^>]+>\s*)*([0-9]{1,3}(?:\.[0-9]{1,3}){3}|[a-f0-9:]{4,39})/i
      );
      if (ipMatch?.[1] && net.isIP(ipMatch[1].trim())) {
        pageDetectedIp = ipMatch[1].trim();
      }
    }

    const endpointSet = new Set<string>();
    const endpointRegex = /\b((?:[0-9]{1,3}\.){3}[0-9]{1,3}):([0-9]{2,5})\b/g;
    let m: RegExpExecArray | null;
    while ((m = endpointRegex.exec(body)) !== null && endpointSet.size < 12) {
      const ip = m[1];
      const portNum = Number(m[2]);
      if (net.isIPv4(ip) && !isPrivateOrBlockedIp(ip) && portNum >= 1 && portNum <= 65535) {
        endpointSet.add(`${ip}:${portNum}`);
      }
    }

    const pageLinks: Array<{ label: string; url: string }> = [];
    const seenUrls = new Set<string>();
    if (contentType.includes('text/html')) {
      const anchorRegex = /<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let am: RegExpExecArray | null;
      while ((am = anchorRegex.exec(body)) !== null && pageLinks.length < 8) {
        const rawHref = am[1].trim();
        const label = am[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (
          !label ||
          label.length < 2 ||
          label.length > 28 ||
          /^(javascript:|mailto:|tel:)/i.test(rawHref)
        ) {
          continue;
        }
        try {
          const resolved = new URL(rawHref, baseUrl);
          if (
            (resolved.protocol === 'https:' || resolved.protocol === 'http:') &&
            !seenUrls.has(resolved.toString())
          ) {
            seenUrls.add(resolved.toString());
            pageLinks.push({ label, url: resolved.toString() });
          }
        } catch {
          // skip malformed href
        }
      }
    }

    const hasLoginPopup =
      /data-target=["']#exampleModal["']|id=["']logwin["']|function\s+login\s*\(/i.test(body) ||
      /<input[^>]+type=["']password["']/i.test(body);

    return {
      pageDetectedIp,
      extractedEndpoints: Array.from(endpointSet),
      pageLinks,
      hasLoginPopup,
    };
  }

  function rewriteCssAssetUrls(cssText: string, cssBaseUrl: string): string {
    return cssText
      .replace(/<\/style/gi, '<\\/style')
      .replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (_full, quote: string, assetPath: string) => {
        const clean = assetPath.trim();
        if (!clean || clean.startsWith('data:') || clean.startsWith('#') || clean.startsWith('http://') || clean.startsWith('https://')) {
          return `url(${quote}${clean}${quote})`;
        }
        try {
          const resolved = new URL(clean, cssBaseUrl).toString();
          return `url(${quote}${resolved}${quote})`;
        } catch {
          return `url(${quote}${clean}${quote})`;
        }
      });
  }

  function fetchStylesheetSafe(
    cssUrl: URL,
    profile: BrowserProfile,
    agent?: SocksProxyAgent | HttpsProxyAgent<string>
  ): Promise<string> {
    return new Promise((resolve) => {
      const client = cssUrl.protocol === 'https:' ? https : http;
      const req = client.get(
        cssUrl.toString(),
        {
          agent,
          timeout: 4500,
          headers: {
            'User-Agent': profile.fingerprint.userAgent,
            Accept: 'text/css,*/*;q=0.1',
          },
        },
        (res) => {
          if ((res.statusCode || 500) >= 400) {
            res.resume();
            resolve('');
            return;
          }
          let css = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            if (css.length < 700000) css += chunk;
          });
          res.on('end', () => resolve(rewriteCssAssetUrls(css, cssUrl.toString())));
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve('');
      });
      req.on('error', () => resolve(''));
    });
  }

  async function prepareFullQualityBrowserHtml(
    profile: BrowserProfile,
    body: string,
    contentType: string,
    finalUrl: string,
    agent?: SocksProxyAgent | HttpsProxyAgent<string>
  ): Promise<string> {
    if (!contentType.includes('text/html')) return body;

    const finalParsed = new URL(finalUrl);
    // Strip scripts, nested frames/objects, script preloads, and meta-refresh/CSP tags so sites like Facebook stay inside the sandboxed viewer
    let html = body
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
      .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, '')
      .replace(/<embed\b[^>]*>/gi, '')
      .replace(/<meta\b[^>]*http-equiv=["']?(?:refresh|content-security-policy|x-frame-options)["']?[^>]*>/gi, '')
      .replace(/<link\b[^>]*as=["']?script["']?[^>]*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

    // Collect external stylesheet links (up to 6) and inline them so sandbox renders full visual styling
    const linkMatches: Array<{ tag: string; href: string }> = [];
    const linkRegex = /<link\b[^>]*>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = linkRegex.exec(html)) !== null && linkMatches.length < 6) {
      const tag = lm[0];
      if (!/rel=["'][^"']*stylesheet/i.test(tag)) continue;
      const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
      if (href) {
        linkMatches.push({ tag, href: href.trim() });
      }
    }

    const inlinedStyles = await Promise.all(
      linkMatches.map(async ({ tag, href }) => {
        try {
          const cssUrl = new URL(href, finalUrl);
          if (cssUrl.protocol !== 'http:' && cssUrl.protocol !== 'https:') return { tag, css: '' };
          await assertSafeExternalHost(cssUrl.hostname);
          const css = await fetchStylesheetSafe(cssUrl, profile, agent);
          return { tag, css };
        } catch {
          return { tag, css: '' };
        }
      })
    );

    for (const item of inlinedStyles) {
      if (item.css) {
        html = html.replace(item.tag, `<style data-polycore-css="1">${item.css}</style>`);
      }
    }

    // Rewrite relative asset/navigation URLs cleanly and strip unsafe or loopback targets
    html = html.replace(
      /\b(src|poster|action|href)=["']([^"']+)["']/gi,
      (full, attr: string, val: string) => {
        const clean = val.trim();
        const lower = clean.toLowerCase();
        if (!clean || clean.startsWith('#')) {
          return full;
        }
        if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text/html')) {
          return `${attr}="#"`;
        }
        if (lower.startsWith('data:') || lower.startsWith('mailto:') || lower.startsWith('tel:')) {
          return full;
        }
        try {
          const resolved = new URL(clean, finalUrl);
          if (
            (resolved.protocol === 'http:' || resolved.protocol === 'https:') &&
            isBlockedHostname(resolved.hostname)
          ) {
            return `${attr}="#"`;
          }
          return `${attr}="${resolved.toString().replace(/"/g, '&quot;')}"`;
        } catch {
          return full;
        }
      }
    );

    const withoutComments = html.replace(/<!--[\s\S]*?-->/g, '');
    const hasActiveBase = /<base\s+[^>]*href=/i.test(withoutComments);
    const safeOrigin = finalParsed.origin.replace(/"/g, '&quot;');
    const baseTag = hasActiveBase ? '' : `<base href="${safeOrigin}/">`;
    const cspMeta = `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; frame-src 'none';">`;
    const fallbackCss = `<style data-polycore-render="1">.fade:not(.modal),.fadeInDown,.wow{opacity:1!important;visibility:visible!important;}.ashwood__slider .slide-1,.carousel-item:first-child{display:block!important;opacity:1!important;}.modal:not(.show){display:none!important;}@media (min-width:768px){.navbar-collapse.collapse{display:flex!important;}}</style>`;

    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}${cspMeta}${baseTag}${fallbackCss}`);
    } else {
      html = `<!doctype html><html><head>${cspMeta}${baseTag}${fallbackCss}</head><body>${html}</body></html>`;
    }
    return html;
  }

  async function requestSiteWithCookies(options: {
    profile: BrowserProfile;
    url: URL;
    method?: 'GET' | 'POST';
    bodyData?: string;
    extraHeaders?: Record<string, string>;
    agent?: SocksProxyAgent | HttpsProxyAgent<string>;
    hopsLeft?: number;
  }): Promise<{
    finalUrl: string;
    statusCode: number;
    contentType: string;
    body: string;
    latencyMs: number;
  }> {
    const {
      profile,
      url,
      method = 'GET',
      bodyData,
      extraHeaders = {},
      agent,
      hopsLeft = 5,
    } = options;
    const started = Date.now();
    const client = url.protocol === 'https:' ? https : http;
    const cookieHeader = getCookieHeaderForProfile(profile.id, url.hostname);

    const fp = profile.fingerprint;
    const major = (fp.engineVersion || '134').split('.')[0] || '134';
    const platformHint = fp.os.includes('Windows')
      ? '"Windows"'
      : fp.os.includes('macOS')
        ? '"macOS"'
        : fp.os.includes('Android')
          ? '"Android"'
          : fp.os.includes('iOS')
            ? '"iOS"'
            : '"Linux"';
    const mobileHint = fp.os.includes('Android') || fp.os.includes('iOS') ? '?1' : '?0';
    const primaryLang = fp.locale || fp.languages[0] || 'en-US';

    const headers: Record<string, string> = {
      'User-Agent': fp.userAgent,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': `${primaryLang},en;q=0.9`,
      ...(fp.engine === 'chromium'
        ? {
            'Sec-Ch-Ua': `"Chromium";v="${major}", "Not:A-Brand";v="24", "Google Chrome";v="${major}"`,
            'Sec-Ch-Ua-Mobile': mobileHint,
            'Sec-Ch-Ua-Platform': platformHint,
          }
        : {}),
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': extraHeaders.Referer ? 'same-origin' : 'none',
      'Sec-Fetch-User': '?1',
      'Upgrade-Insecure-Requests': '1',
      ...extraHeaders,
    };
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
    if (bodyData !== undefined) {
      headers['Content-Length'] = String(Buffer.byteLength(bodyData, 'utf8'));
    }

    const step = await new Promise<{
      statusCode: number;
      location?: string;
      contentType: string;
      body: string;
    }>((resolve, reject) => {
      const request = client.request(
        url.toString(),
        {
          method,
          agent,
          timeout: 10000,
          headers,
        },
        (response) => {
          const setCookies = response.headers['set-cookie'];
          if (Array.isArray(setCookies)) {
            storeCookiesForProfile(profile.id, url.hostname, setCookies);
          }

          const statusCode = response.statusCode || 200;
          const location = response.headers.location;
          if (statusCode >= 300 && statusCode < 400 && location && hopsLeft > 0) {
            response.resume();
            resolve({
              statusCode,
              location,
              contentType: '',
              body: '',
            });
            return;
          }

          let data = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            if (data.length < 1500000) data += chunk;
          });
          response.on('end', () => {
            resolve({
              statusCode,
              contentType: String(response.headers['content-type'] || 'text/html'),
              body: data,
            });
          });
        }
      );
      request.on('timeout', () => request.destroy(new Error('Target site timed out')));
      request.on('error', reject);
      if (bodyData !== undefined) {
        request.write(bodyData);
      }
      request.end();
    });

    if (step.location && hopsLeft > 0) {
      const nextUrl = new URL(step.location, url.toString());
      if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
        throw new Error('Redirect target uses an unsupported protocol');
      }
      await assertSafeExternalHost(nextUrl.hostname);
      return requestSiteWithCookies({
        profile,
        url: nextUrl,
        method: 'GET',
        agent,
        hopsLeft: hopsLeft - 1,
      });
    }

    return {
      finalUrl: url.toString(),
      statusCode: step.statusCode,
      contentType: step.contentType,
      body: step.body,
      latencyMs: Date.now() - started,
    };
  }

  app.post('/api/session/browse', async (req, res) => {
    const store = loadStore();
    const { profileId, url } = (req.body || {}) as { profileId?: string; url?: string };
    const profile = store.profiles.find((p) => p.id === profileId);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }

    const rawUrl = (url || profile.startupUrl || 'https://example.com').trim();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Only http and https URLs are supported' });
        return;
      }
      await assertSafeExternalHost(parsed.hostname);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid target URL' });
      return;
    }

    const proxy = store.proxies.find((px) => px.id === profile.proxyId);
    try {
      const agent = await createProxyAgentForNode(proxy);
      const pageRes = await requestSiteWithCookies({
        profile,
        url: parsed,
        method: 'GET',
        agent,
      });

      const finalParsed = new URL(pageRes.finalUrl);
      const bodyOut = await prepareFullQualityBrowserHtml(
        profile,
        pageRes.body,
        pageRes.contentType,
        pageRes.finalUrl,
        agent
      );

      const titleMatch = bodyOut.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
      const title = titleMatch ? titleMatch[1].trim() : finalParsed.hostname;
      const signals = extractSiteSignals(pageRes.body, pageRes.contentType, pageRes.finalUrl);

      res.json({
        ok: true,
        finalUrl: pageRes.finalUrl,
        statusCode: pageRes.statusCode,
        contentType: pageRes.contentType,
        title,
        latencyMs: pageRes.latencyMs,
        body: bodyOut,
        routedVia: proxy ? `${proxy.protocol.toUpperCase()} (${proxy.detectedIp || proxy.host})` : 'Direct',
        ...signals,
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        finalUrl: parsed.toString(),
        error: err instanceof Error ? err.message : 'Failed to fetch site via profile proxy',
      });
    }
  });

  app.post('/api/session/submit-form', async (req, res) => {
    const store = loadStore();
    const { profileId, actionUrl, method, refererUrl, fields } = (req.body || {}) as {
      profileId?: string;
      actionUrl?: string;
      method?: string;
      refererUrl?: string;
      fields?: Array<{ name: string; value: string }>;
    };
    const profile = store.profiles.find((p) => p.id === profileId);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }

    const rawAction = (actionUrl || '').trim();
    if (!rawAction) {
      res.status(400).json({ error: 'Form action URL is required' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawAction.startsWith('http') ? rawAction : `https://${rawAction}`);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Only http and https form actions are supported' });
        return;
      }
      await assertSafeExternalHost(parsed.hostname);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid form action URL' });
      return;
    }

    const proxy = store.proxies.find((px) => px.id === profile.proxyId);
    const params = new URLSearchParams();
    if (Array.isArray(fields)) {
      for (const entry of fields) {
        if (entry && typeof entry.name === 'string' && entry.name.trim()) {
          params.append(entry.name, String(entry.value ?? ''));
        }
      }
    }

    try {
      const agent = await createProxyAgentForNode(proxy);
      const httpMethod = String(method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
      let targetUrl = parsed;
      let bodyData: string | undefined;
      const extraHeaders: Record<string, string> = {};

      if (httpMethod === 'POST') {
        bodyData = params.toString();
        extraHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
        extraHeaders.Origin = parsed.origin;
        if (refererUrl && /^https?:\/\//i.test(refererUrl)) {
          extraHeaders.Referer = refererUrl;
        }
      } else {
        targetUrl = new URL(parsed.toString());
        params.forEach((v, k) => targetUrl.searchParams.set(k, v));
      }

      const pageRes = await requestSiteWithCookies({
        profile,
        url: targetUrl,
        method: httpMethod,
        bodyData,
        extraHeaders,
        agent,
      });

      const finalParsed = new URL(pageRes.finalUrl);
      const bodyOut = await prepareFullQualityBrowserHtml(
        profile,
        pageRes.body,
        pageRes.contentType,
        pageRes.finalUrl,
        agent
      );

      const titleMatch = bodyOut.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
      const title = titleMatch ? titleMatch[1].trim() : finalParsed.hostname;
      const signals = extractSiteSignals(pageRes.body, pageRes.contentType, pageRes.finalUrl);

      res.json({
        ok: true,
        finalUrl: pageRes.finalUrl,
        statusCode: pageRes.statusCode,
        contentType: pageRes.contentType,
        title,
        latencyMs: pageRes.latencyMs,
        body: bodyOut,
        routedVia: proxy ? `${proxy.protocol.toUpperCase()} (${proxy.detectedIp || proxy.host})` : 'Direct',
        ...signals,
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        finalUrl: parsed.toString(),
        error: err instanceof Error ? err.message : 'Failed to submit form via profile proxy',
      });
    }
  });

  app.post('/api/session/login-site', async (req, res) => {
    const store = loadStore();
    const { profileId, url, userId, password } = (req.body || {}) as {
      profileId?: string;
      url?: string;
      userId?: string;
      password?: string;
    };
    const profile = store.profiles.find((p) => p.id === profileId);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    if (!userId || !password) {
      res.status(400).json({ error: 'User ID and password are required' });
      return;
    }

    const rawUrl = (url || profile.startupUrl || 'https://dslroot.com/').trim();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Only http and https URLs are supported' });
        return;
      }
      await assertSafeExternalHost(parsed.hostname);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid target URL' });
      return;
    }

    const proxy = store.proxies.find((px) => px.id === profile.proxyId);
    try {
      const agent = await createProxyAgentForNode(proxy);
      const isDslRoot = parsed.hostname.toLowerCase().endsWith('dslroot.com');

      if (isDslRoot) {
        // Exact DSLRoot modal login request observed on dslroot.com
        const loginUrl = new URL(
          `https://dslroot.com/login?UserID=${encodeURIComponent(userId.trim())}&tplsTotal=1&tpl[1]=tpl_new_content_list2&new_site=1`
        );
        await assertSafeExternalHost(loginUrl.hostname);

        const loginRes = await requestSiteWithCookies({
          profile,
          url: loginUrl,
          method: 'POST',
          bodyData: `password=${encodeURIComponent(password)}`,
          extraHeaders: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            Origin: 'https://dslroot.com',
            Referer: 'https://dslroot.com/',
            'X-Requested-With': 'XMLHttpRequest',
          },
          agent,
        });

        const hasUserInfo = /user__info-id/i.test(loginRes.body);
        const invalidMsg = /Invalid login data/i.test(loginRes.body);
        if (!hasUserInfo && invalidMsg) {
          res.json({
            ok: true,
            loggedIn: false,
            finalUrl: parsed.toString(),
            error: 'Invalid login data returned by dslroot.com',
          });
          return;
        }

        // Load authenticated DSLRoot dashboard with profile session cookies
        let dashRes = loginRes;
        try {
          const dashHttps = new URL(
            `https://dashboard.dslroot.com/#UserID=${encodeURIComponent(userId.trim())}`
          );
          await assertSafeExternalHost(dashHttps.hostname);
          dashRes = await requestSiteWithCookies({
            profile,
            url: dashHttps,
            method: 'GET',
            extraHeaders: { Referer: 'https://dslroot.com/' },
            agent,
          });
        } catch {
          try {
            const dashHttp = new URL(
              `http://dashboard.dslroot.com/#UserID=${encodeURIComponent(userId.trim())}`
            );
            await assertSafeExternalHost(dashHttp.hostname);
            dashRes = await requestSiteWithCookies({
              profile,
              url: dashHttp,
              method: 'GET',
              extraHeaders: { Referer: 'https://dslroot.com/' },
              agent,
            });
          } catch {
            // Keep loginRes HTML if dashboard subdomain is unavailable
          }
        }

        const dashParsed = new URL(dashRes.finalUrl);
        const bodyOut = await prepareFullQualityBrowserHtml(
          profile,
          dashRes.body,
          dashRes.contentType,
          dashRes.finalUrl,
          agent
        );
        const titleMatch = bodyOut.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
        const signals = extractSiteSignals(dashRes.body, dashRes.contentType, dashRes.finalUrl);

        res.json({
          ok: true,
          loggedIn: hasUserInfo || !invalidMsg,
          finalUrl: dashRes.finalUrl,
          statusCode: dashRes.statusCode,
          contentType: dashRes.contentType,
          title: titleMatch ? titleMatch[1].trim() : dashParsed.hostname,
          latencyMs: dashRes.latencyMs,
          body: bodyOut,
          routedVia: proxy ? `${proxy.protocol.toUpperCase()} (${proxy.detectedIp || proxy.host})` : 'Direct',
          ...signals,
        });
        return;
      }

      // Generic site form login: inspect page form action & inputs, then POST via profile proxy
      const pageRes = await requestSiteWithCookies({ profile, url: parsed, method: 'GET', agent });
      const formMatch = pageRes.body.match(/<form\b([^>]*)>([\s\S]*?)<\/form>/i);
      let actionUrl = parsed;
      const formFields = new URLSearchParams();

      if (formMatch) {
        const attrs = formMatch[1] || '';
        const inner = formMatch[2] || '';
        const actionAttr = attrs.match(/action=["']([^"']*)["']/i)?.[1];
        if (actionAttr) {
          actionUrl = new URL(actionAttr, parsed.toString());
        }

        const inputRegex = /<input\b([^>]+)>/gi;
        let inp: RegExpExecArray | null;
        let userAssigned = false;
        let passAssigned = false;

        while ((inp = inputRegex.exec(inner)) !== null) {
          const iAttrs = inp[1];
          const name = iAttrs.match(/name=["']([^"']+)["']/i)?.[1];
          const type = (iAttrs.match(/type=["']([^"']+)["']/i)?.[1] || 'text').toLowerCase();
          const val = iAttrs.match(/value=["']([^"']*)["']/i)?.[1] || '';
          if (!name) continue;

          if (type === 'password' && !passAssigned) {
            formFields.set(name, password);
            passAssigned = true;
          } else if (
            !userAssigned &&
            (type === 'email' || type === 'text' || /user|email|login|id/i.test(name))
          ) {
            formFields.set(name, userId.trim());
            userAssigned = true;
          } else if (type === 'hidden') {
            formFields.set(name, val);
          }
        }
        if (!userAssigned) formFields.set('username', userId.trim());
        if (!passAssigned) formFields.set('password', password);
      } else {
        formFields.set('username', userId.trim());
        formFields.set('password', password);
      }

      if (actionUrl.protocol !== 'http:' && actionUrl.protocol !== 'https:') {
        throw new Error('Login form action uses an unsupported protocol');
      }
      await assertSafeExternalHost(actionUrl.hostname);

      const postRes = await requestSiteWithCookies({
        profile,
        url: actionUrl,
        method: 'POST',
        bodyData: formFields.toString(),
        extraHeaders: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: parsed.origin,
          Referer: parsed.toString(),
        },
        agent,
      });

      const finalParsed = new URL(postRes.finalUrl);
      const bodyOut = await prepareFullQualityBrowserHtml(
        profile,
        postRes.body,
        postRes.contentType,
        postRes.finalUrl,
        agent
      );
      const titleMatch = bodyOut.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
      const signals = extractSiteSignals(postRes.body, postRes.contentType, postRes.finalUrl);

      res.json({
        ok: true,
        loggedIn: postRes.statusCode < 400,
        finalUrl: postRes.finalUrl,
        statusCode: postRes.statusCode,
        contentType: postRes.contentType,
        title: titleMatch ? titleMatch[1].trim() : finalParsed.hostname,
        latencyMs: postRes.latencyMs,
        body: bodyOut,
        routedVia: proxy ? `${proxy.protocol.toUpperCase()} (${proxy.detectedIp || proxy.host})` : 'Direct',
        ...signals,
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        loggedIn: false,
        finalUrl: parsed.toString(),
        error: err instanceof Error ? err.message : 'Site login request failed',
      });
    }
  });

  app.get('/api/export/desktop-kit/:profileId', (req, res) => {
    const store = loadStore();
    const profile = store.profiles.find((p) => p.id === req.params.profileId);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    const proxy = store.proxies.find((px) => px.id === profile.proxyId);
    const safeId = profile.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const fp = profile.fingerprint;
    const proxyLine =
      proxy && proxy.protocol !== 'direct'
        ? `server: '${proxy.protocol}://${proxy.host}:${proxy.port}',`
        : '';

    const ps1 = `# PolyCore One-Click Windows .EXE Builder for "${profile.name}"
# Open-source MIT build script — compiles a clean desktop launcher .exe locally.
$ErrorActionPreference = "Stop"
$dir = "$env:USERPROFILE\\PolyCore_Build_${safeId}"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Set-Location $dir

@'
{
  "name": "polycore-${safeId}",
  "version": "1.0.0",
  "main": "launcher.cjs"
}
'@ | Set-Content -Encoding UTF8 package.json

@'
const { ${fp.engine} } = require('playwright');
const path = require('node:path');
const os = require('node:os');

(async () => {
  const userDataDir = path.join(os.homedir(), '.polycore', 'profiles', '${safeId}');
  const context = await ${fp.engine}.launchPersistentContext(userDataDir, {
    headless: false,
    userAgent: ${JSON.stringify(fp.userAgent)},
    locale: ${JSON.stringify(fp.locale)},
    timezoneId: ${JSON.stringify(fp.timezone)},
    viewport: { width: ${Math.min(fp.screenWidth, 1600)}, height: ${Math.min(fp.screenHeight, 960)} },
    deviceScaleFactor: ${fp.pixelRatio},
    ${proxyLine ? `proxy: { ${proxyLine} },` : ''}
    args: ['--disable-blink-features=AutomationControlled', '--force-webrtc-ip-handling-policy=${fp.webrtcPolicy}']
  });
  const page = context.pages()[0] || await context.newPage();
  await page.goto(${JSON.stringify(profile.startupUrl || 'https://ipwho.is/')});
  context.on('close', () => process.exit(0));
})();
'@ | Set-Content -Encoding UTF8 launcher.cjs

npm install playwright @yao-pkg/pkg
npx playwright install ${fp.engine}
npx pkg launcher.cjs --targets node20-win-x64 --output "PolyCore_${safeId}.exe"
Write-Host "Built: $dir\\PolyCore_${safeId}.exe"
Start-Process explorer.exe $dir
`;

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="PolyCore_Build_${safeId}.ps1"`
    );
    res.send(ps1);
  });

  app.get('/api/export/desktop-zip', (_req, res) => {
    try {
      const entries: Array<{ name: string; data: Buffer }> = [];
      collectSafeDesktopFiles(APP_ROOT, APP_ROOT, entries);

      const runBat = `@echo off\r\ntitle PolyCore Desktop Browser\r\ncd /d "%~dp0"\r\nwhere node >nul 2>nul || (\r\n  echo Node.js 20+ is required. Opening nodejs.org...\r\n  start "" "https://nodejs.org/"\r\n  pause\r\n  exit /b 1\r\n)\r\nif not exist "node_modules" (\r\n  echo Installing PolyCore desktop dependencies on first launch...\r\n  call npm install --omit=dev\r\n)\r\nif not exist "dist\\index.html" (\r\n  echo Building PolyCore desktop web interface...\r\n  call npm run build\r\n)\r\nif not exist "dist-server\\server.mjs" (\r\n  call npm run build:server\r\n)\r\nstart "" "http://127.0.0.1:3000"\r\nset NODE_ENV=production\r\nnode dist-server\\server.mjs\r\n`;

      const buildExeBat = `@echo off\r\ntitle PolyCore Windows EXE Builder\r\ncd /d "%~dp0"\r\nwhere node >nul 2>nul || (\r\n  echo Node.js 20+ is required to compile PolyCore.exe.\r\n  start "" "https://nodejs.org/"\r\n  pause\r\n  exit /b 1\r\n)\r\necho Installing dependencies and compiling PolyCore...\r\ncall npm install\r\ncall npm run build\r\ncall npm run build:server\r\ncall npm install --no-save electron electron-builder\r\ncall npx electron-builder --win portable zip --config.appId=com.polycore.browser --config.productName=PolyCore --config.directories.output=release --config.files="dist/**,dist-server/**,electron/main.cjs,package.json,node_modules/**" --config.extraMetadata.main="electron/main.cjs"\r\necho.\r\necho Done! Your standalone PolyCore.exe and Desktop ZIP are inside "%~dp0release\\"\r\nif exist "release" start "" explorer.exe "%~dp0release"\r\npause\r\n`;

      entries.push(
        { name: 'PolyCore-Desktop/1_Run_PolyCore_Desktop.bat', data: Buffer.from(runBat, 'utf8') },
        { name: 'PolyCore-Desktop/2_Build_PolyCore_EXE.bat', data: Buffer.from(buildExeBat, 'utf8') }
      );

      const zipBuf = buildZipArchive(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="PolyCore-Desktop.zip"');
      res.setHeader('Content-Length', String(zipBuf.length));
      res.send(zipBuf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to package desktop zip bundle',
      });
    }
  });

  app.post('/api/proxy/geolocate-ip', async (req, res) => {
    const store = loadStore();
    const { profileId, ip, port, protocol, label } = (req.body || {}) as {
      profileId?: string;
      ip?: string;
      port?: number;
      protocol?: ProxyProtocol;
      label?: string;
    };
    const cleanIp = (ip || '').trim();
    if (!net.isIP(cleanIp) || isPrivateOrBlockedIp(cleanIp)) {
      res.status(400).json({ error: 'Valid public IP address is required' });
      return;
    }

    try {
      const lookup = await fetchJsonViaAgent(`https://ipwho.is/${encodeURIComponent(cleanIp)}`);
      const geo = lookup.body;
      const tzObj = geo.timezone as Record<string, unknown> | string | undefined;
      const tzId =
        typeof tzObj === 'object' && tzObj !== null
          ? String(tzObj.id || 'UTC')
          : typeof tzObj === 'string'
            ? tzObj
            : 'UTC';
      const connObj = geo.connection as Record<string, unknown> | undefined;

      const hasPort = typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535;
      const nodeProtocol: ProxyProtocol = hasPort ? protocol || 'http' : 'direct';
      const nodeId = hasPort ? `px_site_${cleanIp.replace(/[^a-zA-Z0-9]/g, '_')}_${port}` : 'px_direct_host';

      let targetProxy = store.proxies.find((px) => px.id === nodeId);
      const updatedFields: Partial<ProxyConfig> = {
        name: label || (hasPort ? `DSLRoot / Site Node (${cleanIp}:${port})` : 'Active Site / Device Network'),
        protocol: nodeProtocol,
        host: hasPort ? cleanIp : 'direct',
        port: hasPort ? port : 0,
        detectedIp: cleanIp,
        country: String(geo.country || 'Detected Country'),
        countryCode: String(geo.country_code || ''),
        city: String(geo.city || ''),
        timezone: tzId,
        isp: String(connObj?.isp || connObj?.org || 'Site Reported IP'),
        latitude: typeof geo.latitude === 'number' ? geo.latitude : undefined,
        longitude: typeof geo.longitude === 'number' ? geo.longitude : undefined,
        latencyMs: lookup.latencyMs,
        status: 'verified',
        lastCheckedAt: new Date().toISOString(),
      };

      if (targetProxy) {
        Object.assign(targetProxy, updatedFields);
      } else {
        targetProxy = {
          id: nodeId,
          name: updatedFields.name!,
          protocol: nodeProtocol,
          host: updatedFields.host!,
          port: updatedFields.port!,
          detectedIp: cleanIp,
          country: updatedFields.country,
          countryCode: updatedFields.countryCode,
          city: updatedFields.city,
          timezone: updatedFields.timezone,
          isp: updatedFields.isp,
          latitude: updatedFields.latitude,
          longitude: updatedFields.longitude,
          latencyMs: updatedFields.latencyMs,
          status: 'verified',
          lastCheckedAt: updatedFields.lastCheckedAt,
        };
        store.proxies.push(targetProxy);
      }

      let updatedProfile: BrowserProfile | undefined;
      if (profileId) {
        updatedProfile = store.profiles.find((p) => p.id === profileId);
        if (updatedProfile) {
          updatedProfile.proxyId = targetProxy.id;
          if (targetProxy.timezone) {
            updatedProfile.fingerprint.timezone = targetProxy.timezone;
          }
        }
      }

      saveStore(store);
      res.json({ ok: true, proxy: targetProxy, profile: updatedProfile || null });
    } catch (err) {
      res.status(200).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to geolocate IP',
      });
    }
  });

  app.post('/api/proxy/rotate-pool', async (req, res) => {
    const store = loadStore();
    const { profileId, webhookUrl } = (req.body || {}) as {
      profileId?: string;
      webhookUrl?: string;
    };
    const profile = store.profiles.find((p) => p.id === profileId);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }

    // Optional external mobile-proxy rotation webhook (e.g., 4G modem IP reset link)
    if (webhookUrl && webhookUrl.trim()) {
      try {
        const hook = new URL(webhookUrl.trim());
        if (hook.protocol !== 'https:' && hook.protocol !== 'http:') {
          res.status(400).json({ error: 'Invalid rotation webhook protocol' });
          return;
        }
        await assertSafeExternalHost(hook.hostname);
        await fetchJsonViaAgent(hook.toString()).catch(() => undefined);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Blocked rotation URL' });
        return;
      }
    } else if (store.proxies.length > 1) {
      // Cycle to next available proxy node in the saved pool
      const currentIdx = store.proxies.findIndex((px) => px.id === profile.proxyId);
      const nextIdx = (currentIdx + 1) % store.proxies.length;
      profile.proxyId = store.proxies[nextIdx].id;
    }

    const activeProxy = store.proxies.find((px) => px.id === profile.proxyId);
    if (activeProxy?.timezone) {
      profile.fingerprint.timezone = activeProxy.timezone;
    }
    saveStore(store);

    res.json({
      ok: true,
      profile,
      proxy: activeProxy || null,
    });
  });

  app.post('/api/supervisor/audit', (req, res) => {
    const store = loadStore();
    const { autoFix } = (req.body || {}) as { autoFix?: boolean };

    if (autoFix) {
      const seenDirs = new Set<string>();
      const seenSeeds = new Set<string>();
      for (const p of store.profiles) {
        if (seenDirs.has(p.storageDir)) {
          p.storageDir = `~/.polycore/profiles/${p.id}_${crypto.randomBytes(2).toString('hex')}`;
        }
        seenDirs.add(p.storageDir);

        if (seenSeeds.has(p.fingerprint.canvasNoiseSeed)) {
          p.fingerprint.canvasNoiseSeed = makeSeed('cvs');
          p.fingerprint.audioNoiseSeed = makeSeed('aud');
        }
        seenSeeds.add(p.fingerprint.canvasNoiseSeed);

        // Align WebGL + UA to OS
        const aligned = buildServerFingerprint(
          p.fingerprint.os,
          p.fingerprint.engine,
          p.fingerprint.engineVersion,
          p.fingerprint.timezone,
          p.fingerprint.locale
        );
        p.fingerprint.userAgent = aligned.userAgent;
        p.fingerprint.webglVendor = aligned.webglVendor;
        p.fingerprint.webglRenderer = aligned.webglRenderer;

        // Sync timezone to verified proxy if available
        const proxy = store.proxies.find((px) => px.id === p.proxyId);
        if (proxy?.timezone) {
          p.fingerprint.timezone = proxy.timezone;
        }
      }
      saveStore(store);
    }

    const audit = runSupervisorAudit(store);
    res.json({ audit, workspace: store });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = fs.existsSync(path.resolve(APP_ROOT, 'dist', 'index.html'))
      ? path.resolve(APP_ROOT, 'dist')
      : path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PolyCore server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PolyCore server:', err);
  process.exit(1);
});
