import { useState } from 'react';
import { Globe, Plus, RefreshCw, Smartphone, Trash2, Wifi } from 'lucide-react';
import type { BrowserProfile, ProxyConfig, ProxyProtocol } from '../types/polycore.ts';

interface ProxyLabViewProps {
  proxies: ProxyConfig[];
  profiles: BrowserProfile[];
  onSaveProxy: (proxy: Partial<ProxyConfig>) => Promise<void>;
  onDeleteProxy: (id: string) => Promise<void>;
  onCheckProxy: (proxyId: string) => Promise<ProxyConfig | null | void>;
  onSyncProfileTimezone: (proxy: ProxyConfig) => Promise<void>;
}

export function ProxyLabView({
  proxies,
  profiles,
  onSaveProxy,
  onDeleteProxy,
  onCheckProxy,
  onSyncProfileTimezone,
}: ProxyLabViewProps) {
  const [name, setName] = useState('');
  const [protocol, setProtocol] = useState<ProxyProtocol>('socks5');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('1080');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [detectingDevice, setDetectingDevice] = useState(false);
  const [deviceInfo, setDeviceInfo] = useState<{
    ip: string;
    country: string;
    countryCode: string;
    city: string;
    isp: string;
    timezone: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleAddProxy = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!host.trim()) {
      setFormError('Enter a valid proxy hostname or public IP.');
      return;
    }
    const parsedPort = parseInt(port, 10);
    if (Number.isNaN(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setFormError('Port must be an integer between 1 and 65535.');
      return;
    }

    setSaving(true);
    try {
      await onSaveProxy({
        name: name.trim() || `${protocol.toUpperCase()} ${host.trim()}`,
        protocol,
        host: host.trim(),
        port: parsedPort,
        username: username.trim() || undefined,
        password: password || undefined,
      });
      setName('');
      setHost('');
      setPort(protocol === 'socks5' ? '1080' : '8080');
      setUsername('');
      setPassword('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save proxy');
    } finally {
      setSaving(false);
    }
  };

  const handleDetectMyDeviceIp = async () => {
    setDetectingDevice(true);
    setFormError(null);
    try {
      const res = await fetch('https://ipwho.is/');
      const data = (await res.json()) as Record<string, unknown>;
      const tz = data.timezone as Record<string, unknown> | undefined;
      const conn = data.connection as Record<string, unknown> | undefined;
      const detected = {
        ip: String(data.ip || 'Unknown'),
        country: String(data.country || 'Unknown'),
        countryCode: String(data.country_code || ''),
        city: String(data.city || ''),
        isp: String(conn?.isp || conn?.org || 'Mobile / Local ISP'),
        timezone: String(tz?.id || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),
      };
      setDeviceInfo(detected);
      await onSaveProxy({
        id: 'px_direct_host',
        name: 'My Phone / Device Network',
        protocol: 'direct',
        host: 'direct',
        port: 0,
        detectedIp: detected.ip,
        country: detected.country,
        countryCode: detected.countryCode,
        city: detected.city,
        isp: detected.isp,
        timezone: detected.timezone,
        status: 'verified',
        lastCheckedAt: new Date().toISOString(),
      });
    } catch {
      setFormError('Could not query your browser network IP. Check your internet connection.');
    } finally {
      setDetectingDevice(false);
    }
  };

  const handleRunCheck = async (id: string) => {
    setCheckingId(id);
    try {
      await onCheckProxy(id);
    } finally {
      setCheckingId(null);
    }
  };

  const directNode = proxies.find((p) => p.id === 'px_direct_host');

  return (
    <div className="space-y-6">
      {/* Live Phone / Device IP + Country Detection */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Smartphone className="w-4 h-4 text-blue-400" />
            Phone / Mobile Hotspot & Direct IP Detection
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            Using your phone network (4G/5G hotspot) or local Wi-Fi? Detect your real device IP and country directly from your browser, or connect any Android/iOS mobile proxy (EveryProxy, Termux SOCKS5, iProxy) below.
          </p>
          {(deviceInfo || directNode?.detectedIp) && (
            <div className="pt-1 text-xs font-mono text-slate-300">
              Device IP:{' '}
              <span className="text-white font-semibold">
                {deviceInfo?.ip || directNode?.detectedIp}
              </span>
              {' · '}
              Country:{' '}
              <span className="text-emerald-400 font-semibold">
                {deviceInfo?.country || directNode?.country || 'Unknown'}
                {(deviceInfo?.countryCode || directNode?.countryCode)
                  ? ` (${deviceInfo?.countryCode || directNode?.countryCode})`
                  : ''}
              </span>
              {' · '}
              {deviceInfo?.city || directNode?.city || 'Local'}
              {' · '}
              {deviceInfo?.isp || directNode?.isp || 'Detected ISP'}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={detectingDevice}
            onClick={handleDetectMyDeviceIp}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-semibold text-white flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Smartphone className={`w-3.5 h-3.5 ${detectingDevice ? 'animate-spin' : ''}`} />
            {detectingDevice ? 'Detecting Phone/Device IP...' : 'Detect My Phone / Device IP'}
          </button>
          <button
            type="button"
            disabled={checkingId === 'px_direct_host'}
            onClick={() => handleRunCheck('px_direct_host')}
            className="px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Globe className={`w-3.5 h-3.5 ${checkingId === 'px_direct_host' ? 'animate-spin' : ''}`} />
            Probe Server IP
          </button>
        </div>
      </div>

      {/* Add New Proxy Form */}
      <form
        onSubmit={handleAddProxy}
        className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Add Separate IP / Phone Proxy Node</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Enter your SOCKS5, HTTP, or mobile proxy endpoint to route profiles through a separate country & IP.
            </p>
          </div>
          <span className="text-xs text-slate-400 font-mono">SOCKS5 · HTTP · HTTPS</span>
        </div>

        {formError && (
          <div className="px-3 py-2 rounded-lg border border-red-900/60 bg-red-950/50 text-xs text-red-300">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Label (e.g. UK 4G Phone Proxy)"
            className="md:col-span-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
          />
          <select
            value={protocol}
            onChange={(e) => setProtocol(e.target.value as ProxyProtocol)}
            className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
          >
            <option value="socks5">SOCKS5</option>
            <option value="http">HTTP</option>
            <option value="https">HTTPS</option>
          </select>
          <input
            type="text"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="Host / IP"
            className="md:col-span-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
          />
          <input
            type="number"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            placeholder="Port"
            className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Proxy Username (optional)"
            className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Proxy Password (optional)"
            className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-white text-slate-950 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Add Proxy Node'}
          </button>
        </div>
      </form>

      {/* Proxy Inventory Table */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Configured Proxy & IP Pool</h3>
          <span className="text-xs text-slate-400 font-mono tabular-nums">{proxies.length} nodes</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400 font-medium">
                <th className="py-3 px-4">Node</th>
                <th className="py-3 px-4">Endpoint</th>
                <th className="py-3 px-4">Country & Exit IP</th>
                <th className="py-3 px-4">Assigned Profiles</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-sm">
              {proxies.map((proxy) => {
                const linkedCount = profiles.filter((p) => p.proxyId === proxy.id).length;
                const isChecking = checkingId === proxy.id;
                return (
                  <tr key={proxy.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-100">{proxy.name}</div>
                      <div className="text-xs text-slate-400 font-mono">
                        {proxy.protocol.toUpperCase()}
                        {proxy.isp ? ` · ${proxy.isp}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-300">
                      {proxy.protocol === 'direct' ? 'Device / Host Interface' : `${proxy.host}:${proxy.port}`}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono text-xs text-slate-200 tabular-nums">
                        {proxy.country ? `${proxy.country}${proxy.countryCode ? ` (${proxy.countryCode})` : ''}` : 'Unknown Country'}
                        {' · '}
                        {proxy.detectedIp || 'Not probed yet'}
                      </div>
                      <div className="text-xs text-slate-400">
                        {proxy.city ? `${proxy.city} · ` : ''}
                        {proxy.timezone || 'UTC'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums">
                      {linkedCount} {linkedCount === 1 ? 'profile' : 'profiles'}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {proxy.status === 'verified' ? (
                        <span className="text-emerald-400 font-medium">
                          Verified {proxy.latencyMs ? `(${proxy.latencyMs}ms)` : ''}
                        </span>
                      ) : proxy.status === 'unreachable' ? (
                        <span className="text-amber-400 font-medium" title={proxy.lastError}>
                          Unreachable
                        </span>
                      ) : (
                        <span className="text-slate-400">Unverified</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isChecking}
                          onClick={() => handleRunCheck(proxy.id)}
                          className="px-2.5 py-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Wifi className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
                          {isChecking ? 'Probing...' : 'Probe IP'}
                        </button>
                        {proxy.timezone && linkedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => onSyncProfileTimezone(proxy)}
                            className="px-2.5 py-1.5 rounded-md border border-blue-800/70 bg-blue-950/50 hover:bg-blue-900/60 text-xs font-medium text-blue-300 transition-colors whitespace-nowrap"
                          >
                            Sync TZ
                          </button>
                        )}
                        {proxy.id !== 'px_direct_host' && (
                          <button
                            type="button"
                            onClick={() => onDeleteProxy(proxy.id)}
                            aria-label={`Delete ${proxy.name}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
