export type BrowserEngine = 'chromium' | 'firefox';

export type OsPlatform =
  | 'Windows 11'
  | 'macOS Sonoma'
  | 'Linux x86_64'
  | 'Android 14 Mobile'
  | 'iOS 18 iPhone';

export type ProxyProtocol = 'direct' | 'socks5' | 'http' | 'https';

export type WebRtcPolicy = 'disabled' | 'disable_non_proxied_udp' | 'spoof_public_ip';

export type ProxyStatus = 'unverified' | 'verified' | 'unreachable';

export interface ProxyConfig {
  id: string;
  name: string;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string;
  detectedIp?: string;
  country?: string;
  countryCode?: string;
  city?: string;
  timezone?: string;
  isp?: string;
  latitude?: number;
  longitude?: number;
  latencyMs?: number;
  status: ProxyStatus;
  lastCheckedAt?: string;
  lastError?: string;
}

export interface CredentialEntry {
  id: string;
  label: string;
  siteUrl: string;
  username: string;
  password: string;
  totpHint?: string;
  autoSubmit: boolean;
  updatedAt: string;
}

export interface FingerprintSpec {
  engine: BrowserEngine;
  engineVersion: string;
  os: OsPlatform;
  userAgent: string;
  hardwareConcurrency: number;
  deviceMemory: number;
  screenWidth: number;
  screenHeight: number;
  colorDepth: number;
  pixelRatio: number;
  webglVendor: string;
  webglRenderer: string;
  canvasNoiseSeed: string;
  audioNoiseSeed: string;
  timezone: string;
  locale: string;
  languages: string[];
  webrtcPolicy: WebRtcPolicy;
  fontsHash: string;
}

export interface BrowserProfile {
  id: string;
  name: string;
  group: string;
  notes: string;
  accentColor: string;
  storageDir: string;
  proxyId: string | null;
  fingerprint: FingerprintSpec;
  credentials: CredentialEntry[];
  startupUrl: string;
  autoLoginEnabled: boolean;
  sessionStatus: 'idle' | 'running';
  lastLaunchedAt: string | null;
  createdAt: string;
}

export interface AuditIssue {
  profileId: string;
  profileName: string;
  severity: 'critical' | 'warning';
  code: string;
  message: string;
  autoFixable: boolean;
}

export interface SupervisorAuditResult {
  auditedAt: string;
  totalProfiles: number;
  isolatedProfiles: number;
  issues: AuditIssue[];
  uniqueIps: number;
  uniqueCanvasSeeds: number;
  uniqueStorageDirs: number;
}
