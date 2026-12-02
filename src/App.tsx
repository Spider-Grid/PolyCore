/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  AndroidPublishView,
  OfflineIndicator,
  PWAInstallButton,
} from './components/AndroidPublishView.tsx';
import { LaunchedWorkspace } from './components/LaunchedWorkspace.tsx';
import { PolyCore3DViewport } from './components/PolyCore3DViewport.tsx';
import { ProfileFormModal } from './components/ProfileFormModal.tsx';
import { ProfilesView } from './components/ProfilesView.tsx';
import { ProxyLabView } from './components/ProxyLabView.tsx';
import { SupervisorView } from './components/SupervisorView.tsx';
import type {
  BrowserProfile,
  CredentialEntry,
  ProxyConfig,
  ProxyProtocol,
  SupervisorAuditResult,
} from './types/polycore.ts';

type WorkspaceSection = 'core3d' | 'profiles' | 'proxies' | 'supervisor' | 'publish';

export default function App() {
  const [section, setSection] = useState<WorkspaceSection>('core3d');
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [proxies, setProxies] = useState<ProxyConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [launchedProfileId, setLaunchedProfileId] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState<BrowserProfile | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const [audit, setAudit] = useState<SupervisorAuditResult | null>(null);
  const [auditing, setAuditing] = useState(false);

  const fetchWorkspace = useCallback(async () => {
    try {
      setLoadError(null);
      const res = await fetch('/api/workspace');
      if (!res.ok) throw new Error('Failed to load PolyCore workspace');
      const data = (await res.json()) as {
        profiles: BrowserProfile[];
        proxies: ProxyConfig[];
      };
      setProfiles(data.profiles);
      setProxies(data.proxies);
      setSelectedProfileId((prev) => prev || data.profiles[0]?.id || null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  const runAudit = useCallback(async (autoFix = false) => {
    setAuditing(true);
    try {
      const res = await fetch('/api/supervisor/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoFix }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          audit: SupervisorAuditResult;
          workspace: { profiles: BrowserProfile[]; proxies: ProxyConfig[] };
        };
        setAudit(data.audit);
        if (autoFix && data.workspace) {
          setProfiles(data.workspace.profiles);
          setProxies(data.workspace.proxies);
        }
      }
    } finally {
      setAuditing(false);
    }
  }, []);

  useEffect(() => {
    void fetchWorkspace();
  }, [fetchWorkspace]);

  useEffect(() => {
    if (section === 'supervisor' && !audit) {
      void runAudit(false);
    }
  }, [section, audit, runAudit]);

  const handleSaveProfile = async (payload: {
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
  }) => {
    let assignedProxyId = payload.proxyId;

    if (payload.newInlineProxy) {
      const pxRes = await fetch('/api/proxies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload.newInlineProxy),
      });
      if (!pxRes.ok) {
        const errBody = (await pxRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Could not save inline proxy');
      }
      const savedProxy = (await pxRes.json()) as ProxyConfig;
      assignedProxyId = savedProxy.id;
      setProxies((prev) => [...prev, savedProxy]);
    }

    if (payload.id) {
      const res = await fetch(`/api/profiles/${payload.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: payload.name,
          group: payload.group,
          notes: payload.notes,
          proxyId: assignedProxyId,
          startupUrl: payload.startupUrl,
          autoLoginEnabled: payload.autoLoginEnabled,
          fingerprint: payload.fingerprint,
        }),
      });
      if (!res.ok) throw new Error('Failed to update profile');
      const updated = (await res.json()) as BrowserProfile;
      setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } else {
      const res = await fetch('/api/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: payload.name,
          group: payload.group,
          notes: payload.notes,
          proxyId: assignedProxyId,
          startupUrl: payload.startupUrl,
          autoLoginEnabled: payload.autoLoginEnabled,
          fingerprint: payload.fingerprint,
          credentials: payload.initialCredential
            ? [
                {
                  id: `crd_${Date.now().toString(36)}`,
                  ...payload.initialCredential,
                  updatedAt: new Date().toISOString(),
                },
              ]
            : [],
        }),
      });
      if (!res.ok) throw new Error('Failed to create profile');
      const created = (await res.json()) as BrowserProfile;
      setProfiles((prev) => [created, ...prev]);
      setSelectedProfileId(created.id);
    }
    setAudit(null);
  };

  const handleDeleteProfile = async (id: string) => {
    const res = await fetch(`/api/profiles/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      if (launchedProfileId === id) setLaunchedProfileId(null);
      if (selectedProfileId === id) setSelectedProfileId(null);
      setAudit(null);
    }
  };

  const handleRotateSeeds = async (id: string) => {
    const res = await fetch(`/api/profiles/${id}/rotate`, { method: 'POST' });
    if (res.ok) {
      const updated = (await res.json()) as BrowserProfile;
      setProfiles((prev) => prev.map((p) => (p.id === id ? updated : p)));
      setAudit(null);
    }
  };

  const handleAddCredential = async (
    profileId: string,
    cred: Omit<CredentialEntry, 'id' | 'updatedAt'>
  ) => {
    const res = await fetch(`/api/profiles/${profileId}/credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cred),
    });
    if (res.ok) {
      const updated = (await res.json()) as BrowserProfile;
      setProfiles((prev) => prev.map((p) => (p.id === profileId ? updated : p)));
    }
  };

  const handleDeleteCredential = async (profileId: string, credId: string) => {
    const res = await fetch(`/api/profiles/${profileId}/credentials/${credId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const updated = (await res.json()) as BrowserProfile;
      setProfiles((prev) => prev.map((p) => (p.id === profileId ? updated : p)));
    }
  };

  const handleToggleSession = async (profileId: string, sessionStatus: 'idle' | 'running') => {
    const res = await fetch(`/api/profiles/${profileId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionStatus,
        lastLaunchedAt: sessionStatus === 'running' ? new Date().toISOString() : undefined,
      }),
    });
    if (res.ok) {
      const updated = (await res.json()) as BrowserProfile;
      setProfiles((prev) => prev.map((p) => (p.id === profileId ? updated : p)));
    }
  };

  const handleSaveProxy = async (proxyPayload: Partial<ProxyConfig>) => {
    const res = await fetch('/api/proxies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proxyPayload),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Could not save proxy');
    }
    const saved = (await res.json()) as ProxyConfig;
    setProxies((prev) => {
      const exists = prev.some((p) => p.id === saved.id);
      return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [...prev, saved];
    });
  };

  const handleDeleteProxy = async (id: string) => {
    const res = await fetch(`/api/proxies/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setProxies((prev) => prev.filter((p) => p.id !== id));
      setProfiles((prev) =>
        prev.map((prof) => (prof.proxyId === id ? { ...prof, proxyId: 'px_direct_host' } : prof))
      );
    }
  };

  const handleCheckProxy = async (proxyId: string): Promise<ProxyConfig | null> => {
    const res = await fetch('/api/proxy/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proxyId }),
    });
    const data = (await res.json()) as { proxy?: ProxyConfig | null };
    if (data.proxy) {
      setProxies((prev) => prev.map((p) => (p.id === data.proxy!.id ? data.proxy! : p)));
      return data.proxy;
    }
    return null;
  };

  const handleAssignProxy = async (profileId: string, proxyId: string) => {
    const px = proxies.find((p) => p.id === proxyId);
    const prof = profiles.find((p) => p.id === profileId);
    if (!prof) return;
    const res = await fetch(`/api/profiles/${profileId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        proxyId,
        fingerprint: px?.timezone ? { ...prof.fingerprint, timezone: px.timezone } : prof.fingerprint,
      }),
    });
    if (res.ok) {
      const updated = (await res.json()) as BrowserProfile;
      setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setAudit(null);
    }
  };

  const handleRotatePoolIp = async (
    profileId: string,
    webhookUrl?: string
  ): Promise<ProxyConfig | null> => {
    const res = await fetch('/api/proxy/rotate-pool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId, webhookUrl }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      profile?: BrowserProfile;
      proxy?: ProxyConfig | null;
    };
    if (data.profile) {
      setProfiles((prev) => prev.map((p) => (p.id === data.profile!.id ? data.profile! : p)));
    }
    return data.proxy || null;
  };

  const handleSaveDirectDeviceIp = async (detected: {
    ip: string;
    country: string;
    countryCode: string;
    city: string;
    isp: string;
    timezone: string;
  }) => {
    await handleSaveProxy({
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
  };

  const handleBindSiteIp = async (payload: {
    profileId: string;
    ip: string;
    port?: number;
    protocol?: ProxyProtocol;
    label?: string;
  }): Promise<ProxyConfig | null> => {
    const res = await fetch('/api/proxy/geolocate-ip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      proxy?: ProxyConfig | null;
      profile?: BrowserProfile | null;
    };
    if (data.proxy) {
      setProxies((prev) => {
        const exists = prev.some((px) => px.id === data.proxy!.id);
        return exists
          ? prev.map((px) => (px.id === data.proxy!.id ? data.proxy! : px))
          : [...prev, data.proxy!];
      });
    }
    if (data.profile) {
      setProfiles((prev) => prev.map((p) => (p.id === data.profile!.id ? data.profile! : p)));
    }
    return data.proxy || null;
  };

  const handleSyncProfileTimezone = async (proxy: ProxyConfig) => {
    if (!proxy.timezone) return;
    const affected = profiles.filter((p) => p.proxyId === proxy.id);
    for (const prof of affected) {
      const res = await fetch(`/api/profiles/${prof.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fingerprint: { ...prof.fingerprint, timezone: proxy.timezone },
        }),
      });
      if (res.ok) {
        const updated = (await res.json()) as BrowserProfile;
        setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      }
    }
    setAudit(null);
  };

  const handleLaunchProfile = (id: string) => {
    setSelectedProfileId(id);
    setLaunchedProfileId(id);
    void handleToggleSession(id, 'running');
  };

  const launchedProfile = profiles.find((p) => p.id === launchedProfileId) || null;
  const launchedProxy = launchedProfile
    ? proxies.find((px) => px.id === launchedProfile.proxyId) || null
    : null;

  // Completely switch interface when a user launches a browser profile
  if (launchedProfile) {
    return (
      <>
        <LaunchedWorkspace
          profile={launchedProfile}
          proxy={launchedProxy}
          proxies={proxies}
          onExit={() => setLaunchedProfileId(null)}
          onRotateSeeds={handleRotateSeeds}
          onAddCredential={handleAddCredential}
          onDeleteCredential={handleDeleteCredential}
          onToggleSession={handleToggleSession}
          onAssignProxy={handleAssignProxy}
          onRotatePoolIp={handleRotatePoolIp}
          onCheckProxy={handleCheckProxy}
          onSaveDirectDeviceIp={handleSaveDirectDeviceIp}
          onBindSiteIp={handleBindSiteIp}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-800/80 bg-[#0B0F17] px-6 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setSection('core3d');
          }}
          className="text-xl font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          PolyCore
        </a>

        <nav className="flex items-center gap-6 overflow-x-auto">
          {(
            [
              { id: 'core3d', label: '3D Core' },
              { id: 'profiles', label: 'Profiles' },
              { id: 'proxies', label: 'Proxies' },
              { id: 'supervisor', label: 'Supervisor' },
              { id: 'publish', label: 'Publish App' },
            ] as Array<{ id: WorkspaceSection; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`text-sm font-medium py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                section === item.id
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={() => setCreateModalOpen(true)}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Profile
        </button>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 py-6 space-y-4">
        {/* Native Install Action Strip (renders only when installable/iOS, hides once installed) */}
        <div className="flex justify-end empty:hidden">
          <PWAInstallButton />
        </div>

        {loading ? (
          <div className="h-[520px] rounded-xl border border-slate-800 bg-[#111827] animate-pulse" />
        ) : loadError ? (
          <div className="rounded-xl border border-red-900/60 bg-red-950/30 p-6 text-sm text-red-300 flex items-center justify-between">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void fetchWorkspace()}
              className="px-3 py-1.5 rounded bg-red-900/50 hover:bg-red-900 text-xs font-medium text-white"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {section === 'core3d' && (
              <PolyCore3DViewport
                profiles={profiles}
                proxies={proxies}
                selectedProfileId={selectedProfileId}
                onSelectProfile={(id) => setSelectedProfileId(id)}
                onLaunchProfile={handleLaunchProfile}
              />
            )}

            {section === 'profiles' && (
              <ProfilesView
                profiles={profiles}
                proxies={proxies}
                onLaunch={handleLaunchProfile}
                onEdit={(prof) => setEditingProfile(prof)}
                onDelete={handleDeleteProfile}
                onRotate={handleRotateSeeds}
                onCreateNew={() => setCreateModalOpen(true)}
              />
            )}

            {section === 'proxies' && (
              <ProxyLabView
                proxies={proxies}
                profiles={profiles}
                onSaveProxy={handleSaveProxy}
                onDeleteProxy={handleDeleteProxy}
                onCheckProxy={handleCheckProxy}
                onSyncProfileTimezone={handleSyncProfileTimezone}
              />
            )}

            {section === 'supervisor' && (
              <SupervisorView
                profiles={profiles}
                proxies={proxies}
                audit={audit}
                auditing={auditing}
                onRunAudit={runAudit}
                onOpenProfile={handleLaunchProfile}
              />
            )}

            {section === 'publish' && <AndroidPublishView />}
          </>
        )}
      </main>

      {(createModalOpen || editingProfile) && (
        <ProfileFormModal
          initialProfile={editingProfile}
          proxies={proxies}
          onClose={() => {
            setCreateModalOpen(false);
            setEditingProfile(null);
          }}
          onSave={handleSaveProfile}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
