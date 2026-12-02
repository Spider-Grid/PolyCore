import { AlertTriangle, CheckCircle2, RefreshCw, Shield, Sparkles } from 'lucide-react';
import type { BrowserProfile, ProxyConfig, SupervisorAuditResult } from '../types/polycore.ts';

interface SupervisorViewProps {
  profiles: BrowserProfile[];
  proxies: ProxyConfig[];
  audit: SupervisorAuditResult | null;
  auditing: boolean;
  onRunAudit: (autoFix: boolean) => Promise<void>;
  onOpenProfile: (id: string) => void;
}

export function SupervisorView({
  profiles,
  proxies,
  audit,
  auditing,
  onRunAudit,
  onOpenProfile,
}: SupervisorViewProps) {
  const autoFixableCount = audit?.issues.filter((i) => i.autoFixable).length || 0;

  return (
    <div className="space-y-6">
      {/* Supervisor Header Bar */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-400" />
            Supervisor Isolation Matrix
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Verifies that every browser container runs with an isolated storage path, unique Canvas & Audio seeds, OS-coherent WebGL stack, and non-colliding exit IP.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {autoFixableCount > 0 && (
            <button
              type="button"
              disabled={auditing}
              onClick={() => onRunAudit(true)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-semibold text-white flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Auto-Fix Coherence ({autoFixableCount})
            </button>
          )}
          <button
            type="button"
            disabled={auditing}
            onClick={() => onRunAudit(false)}
            className="px-4 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${auditing ? 'animate-spin' : ''}`} />
            Run Isolation Audit
          </button>
        </div>
      </div>

      {/* Deterministic Telemetry Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Active Containers</div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
            {audit?.totalProfiles ?? profiles.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Coherent Profiles</div>
          <div className="text-2xl font-semibold text-emerald-400 font-mono tabular-nums mt-1">
            {audit?.isolatedProfiles ?? profiles.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Unique Canvas Seeds</div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
            {audit?.uniqueCanvasSeeds ?? new Set(profiles.map((p) => p.fingerprint.canvasNoiseSeed)).size}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Distinct Exit Routes</div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
            {audit?.uniqueIps ?? new Set(profiles.map((p) => p.proxyId)).size}
          </div>
        </div>
      </div>

      {/* Audit Findings */}
      {audit && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Cross-Profile Diagnostics</h3>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {audit.issues.length} findings
            </span>
          </div>

          {audit.issues.length === 0 ? (
            <div className="p-6 flex items-center gap-3 text-sm text-emerald-400">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              All browser profiles are strictly isolated with zero cross-container collisions.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {audit.issues.map((issue, idx) => (
                <div
                  key={`${issue.profileId}-${issue.code}-${idx}`}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AlertTriangle
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        issue.severity === 'critical' ? 'text-red-400' : 'text-amber-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white">
                        {issue.profileName}{' '}
                        <span className="text-xs font-mono text-slate-400">
                          · {issue.code} · {issue.severity}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">{issue.message}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenProfile(issue.profileId)}
                    className="px-3 py-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
                  >
                    Inspect
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Full Isolation Matrix Table */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800">
          <h3 className="text-sm font-semibold text-white">Per-Device Isolation Ledger</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400 font-medium">
                <th className="py-3 px-4">Profile</th>
                <th className="py-3 px-4">Engine / OS</th>
                <th className="py-3 px-4">Storage Directory</th>
                <th className="py-3 px-4">Canvas & Audio Seed</th>
                <th className="py-3 px-4">Exit IP / Proxy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {profiles.map((p) => {
                const px = proxies.find((item) => item.id === p.proxyId);
                return (
                  <tr
                    key={p.id}
                    onClick={() => onOpenProfile(p.id)}
                    className="hover:bg-slate-800/30 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-medium text-slate-100">{p.name}</td>
                    <td className="py-3 px-4 font-mono text-slate-300">
                      {p.fingerprint.engine} {p.fingerprint.engineVersion} · {p.fingerprint.os}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400">{p.storageDir}</td>
                    <td className="py-3 px-4 font-mono text-slate-300">
                      {p.fingerprint.canvasNoiseSeed} / {p.fingerprint.audioNoiseSeed.slice(0, 10)}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-200">
                      {px ? `${px.protocol.toUpperCase()} · ${px.detectedIp || px.host}` : 'Unassigned'}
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
