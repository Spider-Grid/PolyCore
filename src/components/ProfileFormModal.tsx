import { useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import type {
  BrowserEngine,
  BrowserProfile,
  OsPlatform,
  ProxyConfig,
  ProxyProtocol,
  WebRtcPolicy,
} from '../types/polycore.ts';
import {
  CHROMIUM_VERSIONS,
  FIREFOX_VERSIONS,
  buildConsistentFingerprint,
} from '../utils/fingerprintEngine.ts';

interface ProfileFormModalProps {
  initialProfile?: BrowserProfile | null;
  proxies: ProxyConfig[];
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    group: string;
    notes: string;
    proxyId: string | null;
    newInlineProxy?: {
      name: string;
      protocol: ProxyProtocol;
      host: string;
      port: number;
      username?: string;
      password?: string;
    };
    startupUrl: string;
    autoLoginEnabled: boolean;
    initialCredential?: {
      label: string;
      siteUrl: string;
      username: string;
      password: string;
      autoSubmit: boolean;
    };
    fingerprint: BrowserProfile['fingerprint'];
  }) => Promise<void>;
}

const TIMEZONE_OPTIONS = [
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
  'UTC',
];

const LOCALE_OPTIONS = ['en-US', 'en-GB', 'de-DE', 'fr-FR', 'en-SG', 'ja-JP'];

export function ProfileFormModal({
  initialProfile,
  proxies,
  onClose,
  onSave,
}: ProfileFormModalProps) {
  const isEditing = Boolean(initialProfile);

  const [name, setName] = useState(initialProfile?.name || '');
  const [group, setGroup] = useState(initialProfile?.group || 'Operations');
  const [notes, setNotes] = useState(initialProfile?.notes || '');
  const [os, setOs] = useState<OsPlatform>(initialProfile?.fingerprint.os || 'Windows 11');
  const [engine, setEngine] = useState<BrowserEngine>(
    initialProfile?.fingerprint.engine || 'chromium'
  );
  const [engineVersion, setEngineVersion] = useState(
    initialProfile?.fingerprint.engineVersion || CHROMIUM_VERSIONS[0]
  );
  const [proxyMode, setProxyMode] = useState<'existing' | 'inline'>('existing');
  const [proxyId, setProxyId] = useState<string>(
    initialProfile?.proxyId || proxies[0]?.id || 'px_direct_host'
  );
  const [inlineProtocol, setInlineProtocol] = useState<ProxyProtocol>('socks5');
  const [inlineHost, setInlineHost] = useState('');
  const [inlinePort, setInlinePort] = useState('1080');
  const [inlineUser, setInlineUser] = useState('');
  const [inlinePass, setInlinePass] = useState('');

  const [timezone, setTimezone] = useState(
    initialProfile?.fingerprint.timezone || 'America/New_York'
  );
  const [locale, setLocale] = useState(initialProfile?.fingerprint.locale || 'en-US');
  const [webrtcPolicy, setWebrtcPolicy] = useState<WebRtcPolicy>(
    initialProfile?.fingerprint.webrtcPolicy || 'disable_non_proxied_udp'
  );
  const [startupUrl, setStartupUrl] = useState(
    initialProfile?.startupUrl || 'https://example.com'
  );
  const [autoLoginEnabled, setAutoLoginEnabled] = useState(
    initialProfile?.autoLoginEnabled ?? true
  );

  // Quick-add credential during creation
  const [credSiteUrl, setCredSiteUrl] = useState('');
  const [credUsername, setCredUsername] = useState('');
  const [credPassword, setCredPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const versionChoices = engine === 'chromium' ? CHROMIUM_VERSIONS : FIREFOX_VERSIONS;

  const handleEngineChange = (nextEngine: BrowserEngine) => {
    setEngine(nextEngine);
    setEngineVersion(nextEngine === 'chromium' ? CHROMIUM_VERSIONS[0] : FIREFOX_VERSIONS[0]);
  };

  const handleProxySelect = (nextProxyId: string) => {
    setProxyId(nextProxyId);
    const px = proxies.find((item) => item.id === nextProxyId);
    if (px?.timezone) {
      setTimezone(px.timezone);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (proxyMode === 'inline' && inlineProtocol !== 'direct' && !inlineHost.trim()) {
      setError('Enter a proxy host or switch to an existing proxy node.');
      return;
    }

    setSubmitting(true);
    try {
      const baseFp = buildConsistentFingerprint(os, engine, engineVersion, timezone, locale);
      const fingerprint = initialProfile
        ? {
            ...initialProfile.fingerprint,
            ...baseFp,
            canvasNoiseSeed: initialProfile.fingerprint.canvasNoiseSeed,
            audioNoiseSeed: initialProfile.fingerprint.audioNoiseSeed,
            fontsHash: initialProfile.fingerprint.fontsHash,
            webrtcPolicy,
          }
        : { ...baseFp, webrtcPolicy };

      await onSave({
        id: initialProfile?.id,
        name: name.trim() || `${os.split(' ')[0]} ${engine === 'chromium' ? 'Chromium' : 'Firefox'} Node`,
        group: group.trim() || 'General',
        notes: notes.trim(),
        proxyId: proxyMode === 'existing' ? proxyId : null,
        newInlineProxy:
          proxyMode === 'inline' && inlineProtocol !== 'direct'
            ? {
                name: `${inlineProtocol.toUpperCase()} ${inlineHost.trim()}`,
                protocol: inlineProtocol,
                host: inlineHost.trim(),
                port: parseInt(inlinePort, 10) || 1080,
                username: inlineUser.trim() || undefined,
                password: inlinePass || undefined,
              }
            : undefined,
        startupUrl: startupUrl.trim() || 'https://example.com',
        autoLoginEnabled,
        initialCredential:
          !isEditing && credUsername.trim() && credPassword
            ? {
                label: 'Primary Login',
                siteUrl: credSiteUrl.trim() || startupUrl.trim() || 'https://example.com',
                username: credUsername.trim(),
                password: credPassword,
                autoSubmit: true,
              }
            : undefined,
        fingerprint,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-xl border border-slate-800 bg-[#111827] text-slate-100 shadow-2xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-semibold text-white">
              {isEditing ? `Edit Profile: ${initialProfile?.name}` : 'Create Isolated Browser Profile'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Each profile receives a separate storage directory, hardware seed, and proxy route.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-900/60 bg-red-950/50 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Profile Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. US Ad Manager 04"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Workspace Group
              </label>
              <input
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="Operations, QA, Research..."
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Engine, Version, OS */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Operating System
              </label>
              <select
                value={os}
                onChange={(e) => setOs(e.target.value as OsPlatform)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="Windows 11">Windows 11</option>
                <option value="macOS Sonoma">macOS Sonoma</option>
                <option value="Linux x86_64">Linux x86_64</option>
                <option value="Android 14 Mobile">Android 14 Mobile</option>
                <option value="iOS 18 iPhone">iOS 18 iPhone</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Browser Engine
              </label>
              <select
                value={engine}
                onChange={(e) => handleEngineChange(e.target.value as BrowserEngine)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="chromium">Chromium Core</option>
                <option value="firefox">Firefox Gecko</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Engine Version
              </label>
              <select
                value={engineVersion}
                onChange={(e) => setEngineVersion(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              >
                {versionChoices.map((ver) => (
                  <option key={ver} value={ver}>
                    {ver}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Network & Proxy Section */}
          <div className="pt-3 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                Network & Separate IP Routing
              </span>
              <div className="flex items-center gap-1 bg-[#0B0F17] p-0.5 rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => setProxyMode('existing')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    proxyMode === 'existing' ? 'bg-slate-800 text-white' : 'text-slate-400'
                  }`}
                >
                  Saved Proxy
                </button>
                <button
                  type="button"
                  onClick={() => setProxyMode('inline')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    proxyMode === 'inline' ? 'bg-slate-800 text-white' : 'text-slate-400'
                  }`}
                >
                  Custom SOCKS5 / HTTP
                </button>
              </div>
            </div>

            {proxyMode === 'existing' ? (
              <select
                value={proxyId}
                onChange={(e) => handleProxySelect(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                {proxies.map((px) => (
                  <option key={px.id} value={px.id}>
                    {px.name} — {px.protocol.toUpperCase()} {px.detectedIp ? `(${px.detectedIp})` : `(${px.host})`}
                  </option>
                ))}
              </select>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  value={inlineProtocol}
                  onChange={(e) => setInlineProtocol(e.target.value as ProxyProtocol)}
                  className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="socks5">SOCKS5</option>
                  <option value="http">HTTP</option>
                  <option value="https">HTTPS</option>
                </select>
                <input
                  type="text"
                  value={inlineHost}
                  onChange={(e) => setInlineHost(e.target.value)}
                  placeholder="Proxy Host / IP"
                  className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="number"
                  value={inlinePort}
                  onChange={(e) => setInlinePort(e.target.value)}
                  placeholder="Port"
                  className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="text"
                  value={inlineUser}
                  onChange={(e) => setInlineUser(e.target.value)}
                  placeholder="Proxy Username (optional)"
                  className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="password"
                  value={inlinePass}
                  onChange={(e) => setInlinePass(e.target.value)}
                  placeholder="Proxy Password (optional)"
                  className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            )}
          </div>

          {/* Locale, Timezone, WebRTC */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Timezone</label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Locale</label>
              <select
                value={locale}
                onChange={(e) => setLocale(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                {LOCALE_OPTIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                WebRTC Leak Policy
              </label>
              <select
                value={webrtcPolicy}
                onChange={(e) => setWebrtcPolicy(e.target.value as WebRtcPolicy)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              >
                <option value="disable_non_proxied_udp">Disable Non-Proxied UDP</option>
                <option value="spoof_public_ip">Match Proxy Public IP</option>
                <option value="disabled">Block WebRTC Completely</option>
              </select>
            </div>
          </div>

          {/* Startup & Quick Auto-Login Credential */}
          <div className="pt-3 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Startup URL
                </label>
                <input
                  type="text"
                  value={startupUrl}
                  onChange={(e) => setStartupUrl(e.target.value)}
                  placeholder="https://example.com/login"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <label className="flex items-center gap-2 pt-5 text-xs text-slate-300 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={autoLoginEnabled}
                  onChange={(e) => setAutoLoginEnabled(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
                />
                Auto-Login Enabled
              </label>
            </div>

            {!isEditing && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={credSiteUrl}
                  onChange={(e) => setCredSiteUrl(e.target.value)}
                  placeholder="Login URL (optional)"
                  className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="text"
                  value={credUsername}
                  onChange={(e) => setCredUsername(e.target.value)}
                  placeholder="Auto-fill Username / ID"
                  className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="password"
                  value={credPassword}
                  onChange={(e) => setCredPassword(e.target.value)}
                  placeholder="Auto-fill Password"
                  className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Notes (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Purpose or account slot description..."
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-800 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-semibold text-white flex items-center gap-2 transition-colors"
            >
              {submitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              {isEditing ? 'Save Changes' : 'Create Isolated Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
