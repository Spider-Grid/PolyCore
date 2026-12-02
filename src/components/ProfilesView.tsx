import { useMemo, useState } from 'react';
import { Edit3, KeyRound, Play, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { BrowserProfile, ProxyConfig } from '../types/polycore.ts';

interface ProfilesViewProps {
  profiles: BrowserProfile[];
  proxies: ProxyConfig[];
  onLaunch: (id: string) => void;
  onEdit: (profile: BrowserProfile) => void;
  onDelete: (id: string) => Promise<void>;
  onRotate: (id: string) => Promise<void>;
  onCreateNew: () => void;
}

export function ProfilesView({
  profiles,
  proxies,
  onLaunch,
  onEdit,
  onDelete,
  onRotate,
  onCreateNew,
}: ProfilesViewProps) {
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('All');
  const [rotatingId, setRotatingId] = useState<string | null>(null);

  const groups = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const p of profiles) {
      if (p.group) set.add(p.group);
    }
    return Array.from(set);
  }, [profiles]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return profiles.filter((p) => {
      if (groupFilter !== 'All' && p.group !== groupFilter) return false;
      if (!q) return true;
      const proxy = proxies.find((px) => px.id === p.proxyId);
      return (
        p.name.toLowerCase().includes(q) ||
        p.fingerprint.os.toLowerCase().includes(q) ||
        p.fingerprint.engineVersion.toLowerCase().includes(q) ||
        (proxy?.detectedIp || proxy?.host || '').toLowerCase().includes(q)
      );
    });
  }, [profiles, proxies, query, groupFilter]);

  const handleRotate = async (id: string) => {
    setRotatingId(id);
    try {
      await onRotate(id);
    } finally {
      setRotatingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Workspace Filter & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111827] border border-slate-800 overflow-x-auto">
          {groups.map((grp) => (
            <button
              key={grp}
              type="button"
              onClick={() => setGroupFilter(grp)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                groupFilter === grp
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {grp}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name, OS, version, or IP..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-12 text-center space-y-3">
          <h3 className="text-base font-semibold text-white">No matching browser profiles</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Create an isolated browser profile with its own device fingerprint, SOCKS5/HTTP proxy route, and auto-login vault.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Create First Profile
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400 font-medium">
                  <th className="py-3 px-4">Browser Profile</th>
                  <th className="py-3 px-4">Engine & Hardware</th>
                  <th className="py-3 px-4">Separate IP / Proxy</th>
                  <th className="py-3 px-4">Auto-Login Vault</th>
                  <th className="py-3 px-4">State</th>
                  <th className="py-3 px-4 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-sm">
                {filtered.map((profile) => {
                  const proxy = proxies.find((px) => px.id === profile.proxyId);
                  const fp = profile.fingerprint;
                  return (
                    <tr
                      key={profile.id}
                      className="hover:bg-slate-800/30 transition-colors group"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-2 h-2 rounded-xs shrink-0"
                            style={{ backgroundColor: profile.accentColor }}
                          />
                          <div>
                            <div className="font-medium text-slate-100">{profile.name}</div>
                            <div className="text-xs text-slate-400">
                              {profile.group} · <span className="font-mono">{fp.timezone}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-xs font-mono text-slate-200">
                          {fp.engine === 'chromium' ? 'Chromium' : 'Firefox'} {fp.engineVersion}
                        </div>
                        <div className="text-xs text-slate-400">
                          {fp.os} · <span className="font-mono">{fp.canvasNoiseSeed.slice(0, 11)}</span>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-xs font-mono text-slate-200 tabular-nums">
                          {proxy?.detectedIp || proxy?.host || 'Direct Host'}
                        </div>
                        <div className="text-xs text-slate-400">
                          {proxy ? `${proxy.protocol.toUpperCase()} · ${proxy.country || proxy.name}` : 'Direct'}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-xs text-slate-200 flex items-center gap-1.5 font-mono tabular-nums">
                          <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                          {profile.credentials.length}{' '}
                          {profile.credentials.length === 1 ? 'ID' : 'IDs'}
                        </div>
                        <div className="text-xs text-slate-400 truncate max-w-[180px]">
                          {profile.credentials[0]?.username || 'No credentials yet'}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-xs">
                        {profile.sessionStatus === 'running' ? (
                          <span className="text-emerald-400 font-medium">Active Session</span>
                        ) : (
                          <span className="text-slate-400">Idle</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onLaunch(profile.id)}
                            className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <Play className="w-3 h-3" />
                            Launch
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRotate(profile.id)}
                            title="Rotate Canvas & Audio fingerprint seeds"
                            className="p-1.5 rounded-md border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white transition-colors"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${rotatingId === profile.id ? 'animate-spin' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(profile)}
                            title="Edit profile settings"
                            className="p-1.5 rounded-md border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(profile.id)}
                            title="Delete profile"
                            className="p-1.5 rounded-md border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
