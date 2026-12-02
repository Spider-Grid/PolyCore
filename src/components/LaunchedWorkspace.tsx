import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Globe,
  Home,
  KeyRound,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BrowserProfile,
  CredentialEntry,
  ProxyConfig,
  ProxyProtocol,
} from '../types/polycore.ts';
import {
  generateLauncherScript,
  renderSeededCanvasSignature,
} from '../utils/fingerprintEngine.ts';
import { AndroidPublishView } from './AndroidPublishView.tsx';

interface IpHistoryItem {
  ip: string;
  country: string;
  countryCode: string;
  timestamp: string;
}

interface BrowseResult {
  ok: boolean;
  finalUrl: string;
  statusCode?: number;
  contentType?: string;
  title?: string;
  latencyMs?: number;
  body?: string;
  routedVia?: string;
  pageDetectedIp?: string;
  extractedEndpoints?: string[];
  pageLinks?: Array<{ label: string; url: string }>;
  hasLoginPopup?: boolean;
  loggedIn?: boolean;
  error?: string;
}

interface BrowserTab {
  id: string;
  title: string;
  url: string;
  history: string[];
  historyIndex: number;
  result: BrowseResult | null;
}

type JobStepType = 'verify_ip' | 'visit_url' | 'auto_login' | 'rotate_ip';

interface JobStep {
  id: string;
  type: JobStepType;
  label: string;
  targetUrl?: string;
  credentialId?: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  output?: string;
}

interface LaunchedWorkspaceProps {
  profile: BrowserProfile;
  proxy: ProxyConfig | null;
  proxies: ProxyConfig[];
  onExit: () => void;
  onRotateSeeds: (profileId: string) => Promise<void>;
  onAddCredential: (
    profileId: string,
    cred: Omit<CredentialEntry, 'id' | 'updatedAt'>
  ) => Promise<void>;
  onDeleteCredential: (profileId: string, credId: string) => Promise<void>;
  onToggleSession: (profileId: string, status: 'idle' | 'running') => Promise<void>;
  onAssignProxy: (profileId: string, proxyId: string) => Promise<void>;
  onRotatePoolIp: (profileId: string, webhookUrl?: string) => Promise<ProxyConfig | null>;
  onCheckProxy: (proxyId: string) => Promise<ProxyConfig | null>;
  onSaveDirectDeviceIp: (detected: {
    ip: string;
    country: string;
    countryCode: string;
    city: string;
    isp: string;
    timezone: string;
  }) => Promise<void>;
  onBindSiteIp: (payload: {
    profileId: string;
    ip: string;
    port?: number;
    protocol?: ProxyProtocol;
    label?: string;
  }) => Promise<ProxyConfig | null>;
}

export function LaunchedWorkspace({
  profile,
  proxy,
  proxies,
  onExit,
  onRotateSeeds,
  onAddCredential,
  onDeleteCredential,
  onToggleSession,
  onAssignProxy,
  onRotatePoolIp,
  onCheckProxy,
  onSaveDirectDeviceIp,
  onBindSiteIp,
}: LaunchedWorkspaceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const autoProbedRef = useRef<string | null>(null);
  const [canvasHash, setCanvasHash] = useState<string>('');
  const [mode, setMode] = useState<'browser' | 'fingerprint' | 'vault' | 'publish'>('browser');

  const isPlaceholderExampleTld = /\.(example)(\/|$)/i.test(profile.startupUrl || '');
  const initialUrl =
    profile.startupUrl && !isPlaceholderExampleTld
      ? profile.startupUrl
      : 'https://ipwho.is/';

  // Multi-Tab Browser State
  const [tabs, setTabs] = useState<BrowserTab[]>([
    {
      id: 'tab_1',
      title: 'IP & Site Check',
      url: initialUrl,
      history: [initialUrl],
      historyIndex: 0,
      result: null,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab_1');
  const [addressInput, setAddressInput] = useState<string>(initialUrl);
  const [browsing, setBrowsing] = useState(false);
  const [browserExpanded, setBrowserExpanded] = useState(false);
  const [railTab, setRailTab] = useState<'jobs' | 'history'>('jobs');
  const [jsonDisplayMode, setJsonDisplayMode] = useState<'formatted' | 'raw'>('formatted');

  // Side IP & Frequent Rotation State
  const [autoRotateSec, setAutoRotateSec] = useState<number>(0);
  const [countdown, setCountdown] = useState<number>(0);
  const [rotatingIp, setRotatingIp] = useState(false);
  const [switchingDirect, setSwitchingDirect] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [detectingPhone, setDetectingPhone] = useState(false);
  const [ipHistory, setIpHistory] = useState<IpHistoryItem[]>(() =>
    proxy?.detectedIp
      ? [
          {
            ip: proxy.detectedIp,
            country: proxy.country || 'Verified Node',
            countryCode: proxy.countryCode || '',
            timestamp: new Date().toLocaleTimeString(),
          },
        ]
      : []
  );

  // Post-Connect Automation Jobs Queue
  const [jobs, setJobs] = useState<JobStep[]>(() => [
    {
      id: 'job_1',
      type: 'verify_ip',
      label: 'Check Active Exit IP & Country',
      targetUrl: 'https://ipwho.is/',
      status: 'pending',
    },
    ...(profile.credentials[0]
      ? [
          {
            id: 'job_2',
            type: 'auto_login' as const,
            label: `Auto-Login: ${profile.credentials[0].label}`,
            targetUrl: profile.credentials[0].siteUrl,
            credentialId: profile.credentials[0].id,
            status: 'pending' as const,
          },
        ]
      : []),
    {
      id: 'job_3',
      type: 'visit_url',
      label: 'Inspect Browser Headers',
      targetUrl: 'https://httpbin.org/headers',
      status: 'pending',
    },
  ]);
  const [newJobType, setNewJobType] = useState<JobStepType>('visit_url');
  const [newJobUrl, setNewJobUrl] = useState('https://example.com');
  const [runningJobs, setRunningJobs] = useState(false);

  // Auto-Login Injector Banner
  const [selectedCredId, setSelectedCredId] = useState<string>(
    profile.credentials[0]?.id || ''
  );
  const [simUser, setSimUser] = useState('');
  const [simPass, setSimPass] = useState('');
  const [simSubmitted, setSimSubmitted] = useState(false);

  // Credential Form
  const [newLabel, setNewLabel] = useState('');
  const [newUrl, setNewUrl] = useState(initialUrl);
  const [newUser, setNewUser] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newAutoSubmit, setNewAutoSubmit] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rotatingSeeds, setRotatingSeeds] = useState(false);

  // Extra Site Login Popup & Active IP Grabbing State (e.g. DSLRoot modal login)
  const [loginPopupOpen, setLoginPopupOpen] = useState(false);
  const [popupUserId, setPopupUserId] = useState(profile.credentials[0]?.username || '');
  const [popupPassword, setPopupPassword] = useState(profile.credentials[0]?.password || '');
  const [popupSaveToVault, setPopupSaveToVault] = useState(true);
  const [popupSubmitting, setPopupSubmitting] = useState(false);
  const [popupError, setPopupError] = useState<string | null>(null);
  const [popupNotice, setPopupNotice] = useState<string | null>(null);
  const [grabbingIp, setGrabbingIp] = useState<string | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  useEffect(() => {
    if (canvasRef.current) {
      const { dataHash } = renderSeededCanvasSignature(canvasRef.current, profile);
      setCanvasHash(dataHash);
    }
  }, [profile, mode]);

  useEffect(() => {
    if (activeTab) {
      setAddressInput(activeTab.url);
    }
  }, [activeTabId, activeTab]);

  const recordIpHistory = useCallback((px: ProxyConfig | null) => {
    if (!px) return;
    const ip = px.detectedIp || px.host;
    const country = px.country || 'Verified Node';
    const countryCode = px.countryCode || '';
    setIpHistory((prev) =>
      [
        {
          ip,
          country,
          countryCode,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...prev,
      ].slice(0, 8)
    );
  }, []);

  // Auto-probe active network node once on launch if unverified or missing detected IP
  useEffect(() => {
    const targetProxyId = proxy?.id || 'px_direct_host';
    if (
      autoProbedRef.current !== targetProxyId &&
      (!proxy || proxy.status === 'unverified' || !proxy.detectedIp)
    ) {
      autoProbedRef.current = targetProxyId;
      void onCheckProxy(targetProxyId).then((checked) => {
        if (checked) recordIpHistory(checked);
      });
    }
  }, [onCheckProxy, proxy, recordIpHistory]);

  const navigateTab = useCallback(
    async (
      targetUrl?: string,
      tabIdOverride?: string,
      historyAction: 'push' | 'replace' = 'push'
    ): Promise<BrowseResult | null> => {
      const urlToLoad = (targetUrl || addressInput).trim();
      const targetTabId = tabIdOverride || activeTabId;
      if (!urlToLoad) return null;

      setAddressInput(urlToLoad);
      setBrowsing(true);
      try {
        const res = await fetch('/api/session/browse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profileId: profile.id, url: urlToLoad }),
        });
        const data = (await res.json()) as BrowseResult;
        const resolvedUrl = data.ok && data.finalUrl ? data.finalUrl : urlToLoad;
        setAddressInput(resolvedUrl);
        setTabs((prev) =>
          prev.map((t) => {
            if (t.id !== targetTabId) return t;
            const currentUrl = t.history[t.historyIndex];
            let nextHistory = t.history;
            let nextIndex = t.historyIndex;
            if (historyAction === 'push' && currentUrl !== resolvedUrl) {
              nextHistory = [...t.history.slice(0, t.historyIndex + 1), resolvedUrl];
              nextIndex = nextHistory.length - 1;
            }
            return {
              ...t,
              url: resolvedUrl,
              title: data.title || resolvedUrl.replace(/^https?:\/\//, '').slice(0, 24),
              history: nextHistory,
              historyIndex: nextIndex,
              result: data,
            };
          })
        );
        return data;
      } catch (err) {
        const fail: BrowseResult = {
          ok: false,
          finalUrl: urlToLoad,
          error: err instanceof Error ? err.message : 'Request failed',
        };
        setTabs((prev) =>
          prev.map((t) => (t.id === targetTabId ? { ...t, url: urlToLoad, result: fail } : t))
        );
        return fail;
      } finally {
        setBrowsing(false);
      }
    },
    [activeTabId, addressInput, profile.id]
  );

  const submitSiteForm = useCallback(
    async (
      actionUrl: string,
      method: string,
      fields: Array<{ name: string; value: string }>
    ) => {
      const targetTabId = activeTabId;
      setBrowsing(true);
      try {
        const res = await fetch('/api/session/submit-form', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profile.id,
            actionUrl,
            method,
            refererUrl: activeTab?.result?.finalUrl || addressInput,
            fields,
          }),
        });
        const data = (await res.json()) as BrowseResult;
        const resolvedUrl = data.ok && data.finalUrl ? data.finalUrl : actionUrl;
        setAddressInput(resolvedUrl);
        setTabs((prev) =>
          prev.map((t) => {
            if (t.id !== targetTabId) return t;
            const nextHistory =
              t.history[t.historyIndex] !== resolvedUrl
                ? [...t.history.slice(0, t.historyIndex + 1), resolvedUrl]
                : t.history;
            return {
              ...t,
              url: resolvedUrl,
              title: data.title || resolvedUrl.replace(/^https?:\/\//, '').slice(0, 24),
              history: nextHistory,
              historyIndex: nextHistory.length - 1,
              result: data,
            };
          })
        );
      } catch (err) {
        const fail: BrowseResult = {
          ok: false,
          finalUrl: actionUrl,
          error: err instanceof Error ? err.message : 'Form submission failed',
        };
        setTabs((prev) =>
          prev.map((t) => (t.id === targetTabId ? { ...t, result: fail } : t))
        );
      } finally {
        setBrowsing(false);
      }
    },
    [activeTab?.result?.finalUrl, activeTabId, addressInput, profile.id]
  );

  const handleIframeLoad = useCallback(
    (ev: React.SyntheticEvent<HTMLIFrameElement>) => {
      try {
        const doc = ev.currentTarget.contentDocument;
        if (!doc) return;
        const baseUrl = activeTab?.result?.finalUrl || addressInput;

        doc.addEventListener(
          'click',
          (clickEvent) => {
            const target = clickEvent.target as HTMLElement | null;
            const anchor = target?.closest('a') as HTMLAnchorElement | null;
            if (anchor) {
              const rawHref = anchor.getAttribute('href')?.trim() || '';
              if (
                !rawHref ||
                rawHref.startsWith('#') ||
                /^(mailto:|tel:|javascript:)/i.test(rawHref)
              ) {
                return;
              }
              clickEvent.preventDefault();
              clickEvent.stopPropagation();
              try {
                const resolved = new URL(rawHref, baseUrl);
                if (
                  (resolved.protocol === 'http:' || resolved.protocol === 'https:') &&
                  resolved.hostname !== window.location.hostname &&
                  resolved.hostname !== 'localhost' &&
                  resolved.hostname !== '127.0.0.1'
                ) {
                  void navigateTab(resolved.toString());
                }
              } catch {
                // ignore malformed link
              }
              return;
            }

            const roleBtn = target?.closest('[role="button"]') as HTMLElement | null;
            const parentForm = roleBtn?.closest('form') as HTMLFormElement | null;
            if (roleBtn && parentForm) {
              const label = (roleBtn.textContent || roleBtn.getAttribute('aria-label') || '').trim();
              if (/log\s*in|sign\s*in|submit|continue/i.test(label)) {
                clickEvent.preventDefault();
                clickEvent.stopPropagation();
                try {
                  const rawAction = parentForm.getAttribute('action')?.trim() || baseUrl;
                  const resolvedAction = new URL(rawAction, baseUrl);
                  if (
                    (resolvedAction.protocol === 'http:' || resolvedAction.protocol === 'https:') &&
                    resolvedAction.hostname !== window.location.hostname &&
                    resolvedAction.hostname !== 'localhost' &&
                    resolvedAction.hostname !== '127.0.0.1'
                  ) {
                    const fd = new FormData(parentForm);
                    const fields: Array<{ name: string; value: string }> = [];
                    fd.forEach((value, key) => {
                      if (typeof value === 'string') {
                        fields.push({ name: key, value });
                      }
                    });
                    void submitSiteForm(
                      resolvedAction.toString(),
                      parentForm.getAttribute('method') || 'POST',
                      fields
                    );
                  }
                } catch {
                  // ignore malformed form action
                }
              }
            }
          },
          true
        );

        doc.addEventListener(
          'submit',
          (submitEvent) => {
            const form = (submitEvent.target as HTMLElement | null)?.closest(
              'form'
            ) as HTMLFormElement | null;
            if (!form) return;
            submitEvent.preventDefault();
            submitEvent.stopPropagation();

            try {
              const rawAction = form.getAttribute('action')?.trim() || baseUrl;
              const resolvedAction = new URL(rawAction, baseUrl);
              if (
                (resolvedAction.protocol !== 'http:' && resolvedAction.protocol !== 'https:') ||
                resolvedAction.hostname === window.location.hostname ||
                resolvedAction.hostname === 'localhost' ||
                resolvedAction.hostname === '127.0.0.1'
              ) {
                return;
              }
              const fd = new FormData(form);
              const submitter = (submitEvent as unknown as { submitter?: HTMLButtonElement | HTMLInputElement })
                .submitter;
              if (submitter?.name) {
                fd.append(submitter.name, submitter.value || '');
              }
              const fields: Array<{ name: string; value: string }> = [];
              fd.forEach((value, key) => {
                if (typeof value === 'string') {
                  fields.push({ name: key, value });
                }
              });
              void submitSiteForm(
                resolvedAction.toString(),
                form.getAttribute('method') || 'GET',
                fields
              );
            } catch {
              // ignore malformed form action
            }
          },
          true
        );
      } catch {
        // Cross-origin frame access ignored cleanly
      }
    },
    [activeTab?.result?.finalUrl, addressInput, navigateTab, submitSiteForm]
  );

  const handleHistoryStep = (delta: -1 | 1) => {
    if (!activeTab) return;
    const nextIdx = activeTab.historyIndex + delta;
    if (nextIdx < 0 || nextIdx >= activeTab.history.length) return;
    const targetUrl = activeTab.history[nextIdx];
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id ? { ...t, url: targetUrl, historyIndex: nextIdx } : t
      )
    );
    void navigateTab(targetUrl, activeTab.id, 'replace');
  };

  useEffect(() => {
    void navigateTab(initialUrl, 'tab_1');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id]);

  const handleOpenLoginPopup = () => {
    setPopupError(null);
    const matchingCred =
      profile.credentials.find((c) => {
        try {
          const credHost = new URL(c.siteUrl).hostname;
          const curHost = new URL(addressInput).hostname;
          return credHost === curHost || curHost.endsWith(credHost) || credHost.endsWith(curHost);
        } catch {
          return false;
        }
      }) || profile.credentials[0];
    if (matchingCred) {
      setPopupUserId(matchingCred.username);
      setPopupPassword(matchingCred.password);
    }
    setLoginPopupOpen(true);
  };

  const handleSubmitSiteLoginPopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!popupUserId.trim() || !popupPassword) {
      setPopupError('Enter both User ID and Password.');
      return;
    }
    setPopupSubmitting(true);
    setPopupError(null);
    setPopupNotice(null);

    try {
      const targetUrl = (activeTab?.result?.finalUrl || addressInput || 'https://dslroot.com/').trim();
      const res = await fetch('/api/session/login-site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: profile.id,
          url: targetUrl,
          userId: popupUserId.trim(),
          password: popupPassword,
        }),
      });
      const data = (await res.json()) as BrowseResult;
      if (!data.ok || data.loggedIn === false) {
        setPopupError(data.error || 'Site rejected login credentials.');
        return;
      }

      if (popupSaveToVault) {
        const exists = profile.credentials.some(
          (c) => c.username === popupUserId.trim() && c.siteUrl.includes(new URL(targetUrl).hostname)
        );
        if (!exists) {
          await onAddCredential(profile.id, {
            label: `${new URL(targetUrl).hostname} Account`,
            siteUrl: targetUrl,
            username: popupUserId.trim(),
            password: popupPassword,
            autoSubmit: true,
          });
        }
      }

      setSimUser(popupUserId.trim());
      setSimPass(popupPassword);
      setSimSubmitted(true);
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTabId
            ? {
                ...t,
                url: data.finalUrl || targetUrl,
                title: data.title || 'Authenticated Dashboard',
                result: data,
              }
            : t
        )
      );
      if (data.finalUrl) {
        setAddressInput(data.finalUrl);
      }
      setLoginPopupOpen(false);
      setPopupNotice(
        data.pageDetectedIp
          ? `Signed in · Active IP detected: ${data.pageDetectedIp}`
          : `Signed in to ${new URL(data.finalUrl || targetUrl).hostname}`
      );
    } catch (err) {
      setPopupError(err instanceof Error ? err.message : 'Login request failed');
    } finally {
      setPopupSubmitting(false);
    }
  };

  const handleGrabSiteIp = async (ipOrEndpoint: string) => {
    setGrabbingIp(ipOrEndpoint);
    setPopupNotice(null);
    try {
      const hasPort = ipOrEndpoint.includes(':') && !ipOrEndpoint.includes('::');
      const [ipPart, portPart] = hasPort ? ipOrEndpoint.split(':') : [ipOrEndpoint, undefined];
      const portNum = portPart ? Number(portPart) : undefined;
      const bound = await onBindSiteIp({
        profileId: profile.id,
        ip: ipPart,
        port: portNum,
        protocol: portNum ? 'socks5' : 'direct',
        label: portNum ? `Site Endpoint (${ipPart}:${portNum})` : `Site Active IP (${ipPart})`,
      });
      if (bound) {
        recordIpHistory(bound);
        setPopupNotice(
          `Bound Active IP ${bound.detectedIp || ipPart} · ${bound.country || 'Verified'}`
        );
      }
    } finally {
      setGrabbingIp(null);
    }
  };

  const handleFallbackToDirect = async () => {
    setSwitchingDirect(true);
    try {
      await onAssignProxy(profile.id, 'px_direct_host');
      const checked = await onCheckProxy('px_direct_host');
      if (checked) recordIpHistory(checked);
      await navigateTab(addressInput || initialUrl, activeTabId);
    } finally {
      setSwitchingDirect(false);
    }
  };

  const handleAddTab = () => {
    const id = `tab_${Date.now().toString(36)}`;
    const nextUrl = 'https://example.com';
    setTabs((prev) => [
      ...prev,
      {
        id,
        title: 'New Tab',
        url: nextUrl,
        history: [nextUrl],
        historyIndex: 0,
        result: null,
      },
    ]);
    setActiveTabId(id);
    setAddressInput(nextUrl);
    void navigateTab(nextUrl, id, 'replace');
  };

  const handleCloseTab = (id: string) => {
    if (tabs.length <= 1) return;
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      setActiveTabId(remaining[0].id);
    }
  };

  const handleRotateIpNow = useCallback(async (): Promise<ProxyConfig | null> => {
    setRotatingIp(true);
    try {
      const nextProxy = await onRotatePoolIp(profile.id, webhookUrl.trim() || undefined);
      if (nextProxy) {
        const probed = await onCheckProxy(nextProxy.id);
        const resolved = probed || nextProxy;
        recordIpHistory(resolved);
        return resolved;
      }
      return null;
    } finally {
      setRotatingIp(false);
    }
  }, [onCheckProxy, onRotatePoolIp, profile.id, recordIpHistory, webhookUrl]);

  useEffect(() => {
    if (autoRotateSec <= 0) {
      setCountdown(0);
      return;
    }
    setCountdown(autoRotateSec);
    const interval = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void handleRotateIpNow();
          return autoRotateSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [autoRotateSec, handleRotateIpNow]);

  const handleDetectPhoneIp = async () => {
    setDetectingPhone(true);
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
        isp: String(conn?.isp || conn?.org || 'Mobile / Local Network'),
        timezone: String(tz?.id || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),
      };
      await onSaveDirectDeviceIp(detected);
      await onAssignProxy(profile.id, 'px_direct_host');
      setIpHistory((prev) =>
        [
          {
            ip: detected.ip,
            country: detected.country,
            countryCode: detected.countryCode,
            timestamp: new Date().toLocaleTimeString(),
          },
          ...prev,
        ].slice(0, 8)
      );
    } finally {
      setDetectingPhone(false);
    }
  };

  const handleRunAutoLoginSim = (cred?: CredentialEntry) => {
    const target = cred || profile.credentials.find((c) => c.id === selectedCredId);
    if (!target) return;
    setSimUser(target.username);
    setSimPass(target.password);
    setSimSubmitted(target.autoSubmit);
    void navigateTab(target.siteUrl);
  };

  const handleAddJobStep = () => {
    const id = `job_${Date.now().toString(36)}`;
    let label = 'Visit Target URL';
    if (newJobType === 'verify_ip') label = 'Check Active Exit IP & Country';
    if (newJobType === 'rotate_ip') label = 'Rotate IP & Verify Country';
    if (newJobType === 'auto_login') {
      const cred = profile.credentials.find((c) => c.id === selectedCredId) || profile.credentials[0];
      label = cred ? `Auto-Login: ${cred.label}` : 'Auto-Login Account';
    }
    setJobs((prev) => [
      ...prev,
      {
        id,
        type: newJobType,
        label,
        targetUrl: newJobType === 'visit_url' ? newJobUrl.trim() || 'https://example.com' : undefined,
        credentialId: newJobType === 'auto_login' ? selectedCredId : undefined,
        status: 'pending',
      },
    ]);
  };

  const handleRunJobQueue = async () => {
    if (runningJobs || jobs.length === 0) return;
    setRunningJobs(true);
    setJobs((prev) => prev.map((j) => ({ ...j, status: 'pending', output: undefined })));

    for (const step of jobs) {
      setJobs((prev) => prev.map((j) => (j.id === step.id ? { ...j, status: 'running' } : j)));
      try {
        if (step.type === 'verify_ip') {
          const res = await navigateTab('https://ipwho.is/');
          let summary = res?.ok ? `HTTP ${res.statusCode}` : res?.error || 'Failed';
          if (res?.ok && res.body) {
            try {
              const parsed = JSON.parse(res.body) as Record<string, unknown>;
              summary = `${parsed.ip || ''} · ${parsed.country || 'Verified'}`;
            } catch {
              // keep summary
            }
          }
          setJobs((prev) =>
            prev.map((j) =>
              j.id === step.id
                ? { ...j, status: res?.ok ? 'done' : 'failed', output: summary }
                : j
            )
          );
        } else if (step.type === 'rotate_ip') {
          const nextPx = await handleRotateIpNow();
          setJobs((prev) =>
            prev.map((j) =>
              j.id === step.id
                ? {
                    ...j,
                    status: 'done',
                    output: nextPx
                      ? `${nextPx.country || nextPx.name} (${nextPx.detectedIp || nextPx.host})`
                      : 'Rotated node',
                  }
                : j
            )
          );
        } else if (step.type === 'auto_login') {
          const cred =
            profile.credentials.find((c) => c.id === step.credentialId) ||
            profile.credentials[0];
          if (!cred) {
            setJobs((prev) =>
              prev.map((j) =>
                j.id === step.id ? { ...j, status: 'failed', output: 'No credential saved' } : j
              )
            );
          } else {
            setSimUser(cred.username);
            setSimPass(cred.password);
            setSimSubmitted(cred.autoSubmit);
            const res = await navigateTab(cred.siteUrl);
            setJobs((prev) =>
              prev.map((j) =>
                j.id === step.id
                  ? {
                      ...j,
                      status: res?.ok ? 'done' : 'failed',
                      output: res?.ok ? `Injected ${cred.username}` : res?.error || 'Site unreachable',
                    }
                  : j
              )
            );
          }
        } else {
          const url = step.targetUrl || 'https://example.com';
          const res = await navigateTab(url);
          setJobs((prev) =>
            prev.map((j) =>
              j.id === step.id
                ? {
                    ...j,
                    status: res?.ok ? 'done' : 'failed',
                    output: res?.ok
                      ? `HTTP ${res.statusCode} · ${res.title || url}`
                      : res?.error || 'Failed',
                  }
                : j
            )
          );
        }
      } catch (err) {
        setJobs((prev) =>
          prev.map((j) =>
            j.id === step.id
              ? { ...j, status: 'failed', output: err instanceof Error ? err.message : 'Error' }
              : j
          )
        );
      }
    }
    setRunningJobs(false);
  };

  const handleDownloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCreateCred = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUser.trim() || !newPass) return;
    await onAddCredential(profile.id, {
      label: newLabel.trim() || 'Account Login',
      siteUrl: newUrl.trim() || initialUrl,
      username: newUser.trim(),
      password: newPass,
      autoSubmit: newAutoSubmit,
    });
    setNewLabel('');
    setNewUser('');
    setNewPass('');
  };

  const handleRotateSeedClick = async () => {
    setRotatingSeeds(true);
    try {
      await onRotateSeeds(profile.id);
    } finally {
      setRotatingSeeds(false);
    }
  };

  const { cliFlags, playwrightScript, exeBuildBat } = generateLauncherScript(profile, proxy);
  const fp = profile.fingerprint;
  const browseResult = activeTab?.result || null;

  const isJsonBody =
    browseResult?.contentType?.includes('application/json') ||
    (browseResult?.body?.trim().startsWith('{') ?? false);

  let formattedJson = '';
  let parsedJsonData: Record<string, unknown> | null = null;
  if (isJsonBody && browseResult?.body) {
    try {
      const parsed = JSON.parse(browseResult.body) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        parsedJsonData = parsed as Record<string, unknown>;
      }
      formattedJson = JSON.stringify(parsed, null, 2);
    } catch {
      formattedJson = browseResult.body;
    }
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-[#F4F6FA] text-slate-900 flex flex-col">
      {/* Slim Browser Shell Header */}
      <header className="border-b border-slate-200 bg-white px-3 md:px-4 h-12 shrink-0 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Exit
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: profile.accentColor }}
            />
            <span className="text-xs font-bold tracking-wide text-blue-700 shrink-0">
              PolyCore
            </span>
            <span className="text-slate-300 shrink-0" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-semibold text-slate-900 truncate">{profile.name}</span>
          </div>
        </div>

        {/* Workspace Mode Switcher */}
        <nav className="hidden lg:flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
          {(
            [
              { id: 'browser', label: 'Browser' },
              { id: 'fingerprint', label: 'Fingerprint' },
              { id: 'vault', label: `Vault (${profile.credentials.length})` },
              { id: 'publish', label: 'EXE & Android' },
            ] as Array<{ id: typeof mode; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === item.id
                  ? 'bg-white text-blue-700 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={rotatingSeeds}
            onClick={handleRotateSeedClick}
            className="hidden sm:flex px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rotatingSeeds ? 'animate-spin' : ''}`} />
            Rotate Seeds
          </button>
          <button
            type="button"
            onClick={() =>
              onToggleSession(
                profile.id,
                profile.sessionStatus === 'running' ? 'idle' : 'running'
              )
            }
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              profile.sessionStatus === 'running'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {profile.sessionStatus === 'running' ? 'Session Verified' : 'Start Session'}
          </button>
        </div>
      </header>

      {/* Mobile Mode Bar */}
      <div className="lg:hidden border-b border-slate-200 bg-white px-3 py-1.5 flex items-center gap-1 overflow-x-auto shrink-0">
        {(
          [
            { id: 'browser', label: 'Browser' },
            { id: 'fingerprint', label: 'Fingerprint' },
            { id: 'vault', label: `Vault (${profile.credentials.length})` },
            { id: 'publish', label: 'EXE & Android' },
          ] as Array<{ id: typeof mode; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setMode(item.id)}
            className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
              mode === item.id
                ? 'bg-blue-50 text-blue-700 font-semibold'
                : 'text-slate-600'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <main
        className={
          mode === 'browser'
            ? 'flex-1 min-h-0 flex flex-col'
            : 'flex-1 min-h-0 overflow-y-auto p-4 md:p-6'
        }
      >
        {mode === 'browser' && (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
            {/* MAIN FRAME: Edge-to-Edge Website Browser */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-white">
              {/* Browser Tabs Strip */}
              <div className="px-2.5 pt-1.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1 overflow-x-auto min-w-0">
                  {tabs.map((tab) => (
                    <div
                      key={tab.id}
                      onClick={() => setActiveTabId(tab.id)}
                      className={`group flex items-center gap-2 px-3 py-1.5 rounded-t-lg text-xs cursor-pointer border border-b-0 transition-colors max-w-[190px] shrink-0 ${
                        tab.id === activeTabId
                          ? 'bg-white border-slate-200 text-slate-900 font-semibold'
                          : 'bg-slate-200/60 border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                      }`}
                    >
                      <span className="truncate">{tab.title}</span>
                      {tabs.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCloseTab(tab.id);
                          }}
                          aria-label="Close tab"
                          className="text-slate-400 hover:text-slate-800"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleAddTab}
                    title="New isolated tab"
                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setBrowserExpanded((prev) => !prev)}
                  className="mb-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 flex items-center gap-1 shrink-0 whitespace-nowrap"
                >
                  {browserExpanded ? (
                    <>
                      <Minimize2 className="w-3 h-3" /> Show Route Rail
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3 h-3" /> Full Width
                    </>
                  )}
                </button>
              </div>

              {/* Compact Primary Navigation & Address Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void navigateTab();
                }}
                className="px-2.5 py-1.5 border-b border-slate-200 bg-white flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0"
              >
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!activeTab || activeTab.historyIndex <= 0 || browsing}
                    onClick={() => handleHistoryStep(-1)}
                    aria-label="Back"
                    className="p-1.5 rounded-md hover:bg-slate-100 disabled:opacity-35 text-slate-700"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={
                      !activeTab ||
                      activeTab.historyIndex >= activeTab.history.length - 1 ||
                      browsing
                    }
                    onClick={() => handleHistoryStep(1)}
                    aria-label="Forward"
                    className="p-1.5 rounded-md hover:bg-slate-100 disabled:opacity-35 text-slate-700"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={browsing}
                    onClick={() => void navigateTab(addressInput, activeTabId, 'replace')}
                    aria-label="Reload page"
                    className="p-1.5 rounded-md hover:bg-slate-100 disabled:opacity-35 text-slate-700"
                  >
                    <RotateCw className={`w-3.5 h-3.5 ${browsing ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    disabled={browsing}
                    onClick={() => void navigateTab(initialUrl)}
                    aria-label="Home"
                    className="p-1.5 rounded-md hover:bg-slate-100 disabled:opacity-35 text-slate-700"
                  >
                    <Home className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex-1 min-w-[180px] flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100/80 border border-slate-200 focus-within:border-blue-600 focus-within:bg-white">
                  <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <input
                    type="text"
                    value={addressInput}
                    onChange={(e) => setAddressInput(e.target.value)}
                    placeholder="https://dslroot.com/ or any website URL..."
                    className="w-full bg-transparent text-xs font-mono text-slate-900 focus:outline-none"
                  />
                  {browseResult && !browsing && (
                    <span
                      className={`hidden md:inline text-[11px] font-mono tabular-nums shrink-0 ${
                        browseResult.ok ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {browseResult.ok
                        ? `${browseResult.statusCode} · ${browseResult.latencyMs}ms`
                        : 'Error'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="submit"
                    disabled={browsing}
                    className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-xs font-semibold text-white flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    {browsing ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5" />
                    )}
                    {browsing ? 'Loading' : 'Go'}
                  </button>

                  {browseResult?.ok && isJsonBody && (
                    <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setJsonDisplayMode('formatted')}
                        className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                          jsonDisplayMode === 'formatted'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => setJsonDisplayMode('raw')}
                        className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                          jsonDisplayMode === 'raw'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        Raw
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleOpenLoginPopup}
                    className="px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <KeyRound className="w-3 h-3" />
                    Site Login
                  </button>

                  {profile.credentials.length > 0 && (
                    <>
                      <select
                        value={selectedCredId}
                        onChange={(e) => {
                          setSelectedCredId(e.target.value);
                          setSimSubmitted(false);
                        }}
                        className="px-2 py-1 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-800 max-w-[120px]"
                      >
                        {profile.credentials.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRunAutoLoginSim()}
                        className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold whitespace-nowrap"
                      >
                        Auto-Login
                      </button>
                    </>
                  )}
                </div>
              </form>

              {/* Single Unified Bookmarks, Active Site IP & Site Pages Strip */}
              <div className="px-2.5 py-1 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5 overflow-x-auto text-[11px] shrink-0">
                <button
                  type="button"
                  onClick={() => void navigateTab('https://ipwho.is/')}
                  className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium whitespace-nowrap shrink-0"
                >
                  Check IP
                </button>
                <button
                  type="button"
                  onClick={() => void navigateTab('https://dslroot.com/')}
                  className="px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 font-medium whitespace-nowrap shrink-0"
                >
                  DSLRoot.com
                </button>
                <button
                  type="button"
                  onClick={() => void navigateTab('https://httpbin.org/headers')}
                  className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium whitespace-nowrap shrink-0"
                >
                  Headers
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void navigateTab(
                      profile.startupUrl && !isPlaceholderExampleTld
                        ? profile.startupUrl
                        : 'https://example.com'
                    )
                  }
                  className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium whitespace-nowrap shrink-0"
                >
                  Startup URL
                </button>

                {browseResult?.ok &&
                  (browseResult.pageDetectedIp ||
                    (browseResult.extractedEndpoints?.length ?? 0) > 0 ||
                    browseResult.hasLoginPopup ||
                    popupNotice ||
                    (browseResult.pageLinks?.length ?? 0) > 0) && (
                    <span className="text-slate-300 px-0.5 shrink-0" aria-hidden="true">
                      |
                    </span>
                  )}

                {browseResult?.ok && browseResult.pageDetectedIp && (
                  <button
                    type="button"
                    disabled={grabbingIp === browseResult.pageDetectedIp}
                    onClick={() => void handleGrabSiteIp(browseResult.pageDetectedIp!)}
                    className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-mono font-semibold whitespace-nowrap shrink-0 transition-colors"
                  >
                    {grabbingIp === browseResult.pageDetectedIp
                      ? 'Binding IP...'
                      : `Grab IP ${browseResult.pageDetectedIp}`}
                  </button>
                )}

                {browseResult?.ok &&
                  browseResult.extractedEndpoints?.slice(0, 2).map((ep) => (
                    <button
                      key={ep}
                      type="button"
                      disabled={grabbingIp === ep}
                      onClick={() => void handleGrabSiteIp(ep)}
                      className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 font-mono text-emerald-700 font-medium whitespace-nowrap shrink-0"
                    >
                      {grabbingIp === ep ? 'Binding...' : `Bind ${ep}`}
                    </button>
                  ))}

                {browseResult?.ok && browseResult.hasLoginPopup && (
                  <button
                    type="button"
                    onClick={handleOpenLoginPopup}
                    className="px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 font-semibold whitespace-nowrap shrink-0"
                  >
                    Login Popup Detected
                  </button>
                )}

                {popupNotice && (
                  <span className="text-emerald-700 font-medium whitespace-nowrap shrink-0">
                    {popupNotice}
                  </span>
                )}

                {browseResult?.ok &&
                  browseResult.pageLinks?.map((link) => (
                    <button
                      key={link.url}
                      type="button"
                      onClick={() => void navigateTab(link.url)}
                      className="px-2 py-0.5 rounded bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-200 text-slate-600 hover:text-blue-700 font-medium whitespace-nowrap shrink-0 transition-colors"
                    >
                      {link.label}
                    </button>
                  ))}
              </div>

              {(simUser || simSubmitted) && (
                <div className="px-3 py-1.5 border-b border-emerald-200 bg-emerald-50 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-2 text-emerald-800 font-mono">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Auto-filled ID: {simUser}</span>
                    <span aria-hidden="true">·</span>
                    <span>Pass: {simPass ? '••••••••' : ''}</span>
                  </div>
                  <span className="text-emerald-700 font-medium">
                    {simSubmitted ? 'Form auto-submitted' : 'Ready'}
                  </span>
                </div>
              )}

              {/* Full-Height Site Render Viewport */}
              <div className="flex-1 min-h-[480px] flex flex-col bg-white overflow-hidden">
                {!browseResult ? (
                  <div className="flex-1 flex items-center justify-center text-xs text-slate-500 p-8 bg-white">
                    Loading site through isolated profile route...
                  </div>
                ) : !browseResult.ok ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-white">
                    <div className="max-w-md w-full rounded-xl border border-amber-200 bg-amber-50/70 p-5 space-y-3">
                      <div className="flex items-center justify-center gap-2 text-sm font-semibold text-amber-900">
                        <ShieldAlert className="w-4 h-4 text-amber-600" />
                        Proxy / Site Connection Failed
                      </div>
                      <p className="text-xs text-amber-800 font-mono break-words">
                        {browseResult.error}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        {profile.proxyId !== 'px_direct_host' && (
                          <button
                            type="button"
                            disabled={switchingDirect}
                            onClick={() => void handleFallbackToDirect()}
                            className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap transition-colors"
                          >
                            {switchingDirect
                              ? 'Switching Network...'
                              : 'Switch to Direct Network & Retry'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={browsing}
                          onClick={() => void navigateTab(addressInput, activeTabId)}
                          className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors"
                        >
                          Retry Request
                        </button>
                      </div>
                    </div>
                  </div>
                ) : isJsonBody && jsonDisplayMode === 'formatted' && parsedJsonData ? (
                  <div className="flex-1 bg-white overflow-auto p-6">
                    <div className="max-w-3xl mx-auto space-y-5">
                      {typeof parsedJsonData.ip === 'string' && (
                        <div className="rounded-xl border border-slate-200 bg-gradient-to-br from-blue-50/80 to-white p-5 flex flex-wrap items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="text-xs font-medium text-blue-700 uppercase tracking-wider">
                              Live Browser Network Identity
                            </div>
                            <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums">
                              {parsedJsonData.ip}
                            </div>
                            <div className="text-sm text-slate-700">
                              {[
                                parsedJsonData.city,
                                parsedJsonData.region,
                                parsedJsonData.country,
                              ]
                                .filter((v) => typeof v === 'string' && v.trim())
                                .join(', ') || 'Verified Public Exit Node'}
                              {typeof parsedJsonData.country_code === 'string'
                                ? ` [${parsedJsonData.country_code}]`
                                : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={grabbingIp === parsedJsonData.ip}
                            onClick={() => void handleGrabSiteIp(String(parsedJsonData!.ip))}
                            className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white whitespace-nowrap"
                          >
                            {grabbingIp === parsedJsonData.ip
                              ? 'Syncing IP...'
                              : 'Sync This IP to Profile'}
                          </button>
                        </div>
                      )}

                      {parsedJsonData.headers &&
                      typeof parsedJsonData.headers === 'object' &&
                      !Array.isArray(parsedJsonData.headers) ? (
                        <div className="rounded-xl border border-slate-200 overflow-hidden">
                          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
                            Outgoing Browser Request Headers Seen by Remote Site
                          </div>
                          <div className="divide-y divide-slate-100 text-xs">
                            {Object.entries(
                              parsedJsonData.headers as Record<string, unknown>
                            ).map(([k, v]) => (
                              <div
                                key={k}
                                className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2"
                              >
                                <span className="font-mono font-medium text-slate-600">{k}</span>
                                <span className="sm:col-span-2 font-mono text-slate-900 break-all">
                                  {String(v)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-slate-200 overflow-hidden">
                          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
                            Verified Endpoint Telemetry ({browseResult.finalUrl})
                          </div>
                          <div className="divide-y divide-slate-100 text-xs">
                            {Object.entries(parsedJsonData)
                              .filter(([, val]) => val !== null && val !== '')
                              .map(([k, v]) => (
                                <div
                                  key={k}
                                  className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2"
                                >
                                  <span className="font-mono font-medium text-slate-600">{k}</span>
                                  <span className="sm:col-span-2 font-mono text-slate-900 break-all">
                                    {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : isJsonBody ? (
                  <pre className="flex-1 p-4 text-xs font-mono text-slate-800 bg-white overflow-auto leading-relaxed">
                    {formattedJson}
                  </pre>
                ) : (
                  <iframe
                    title="PolyCore Isolated Site View"
                    sandbox="allow-same-origin"
                    onLoad={handleIframeLoad}
                    srcDoc={browseResult.body || ''}
                    className="w-full h-full flex-1 bg-white border-0"
                  />
                )}
              </div>
            </div>

            {/* SLIM RIGHT SIDE: Compact Route, Auto IP Change, Jobs & IP Log Rail */}
            {!browserExpanded && (
              <aside className="w-full lg:w-[296px] xl:w-[312px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col min-h-0">
                {/* 1. Active Route & Country */}
                <section className="p-3.5 border-b border-slate-200 space-y-2.5 shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      Route & Active IP
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {proxy?.protocol.toUpperCase() || 'DIRECT'}
                      {proxy?.latencyMs ? ` · ${proxy.latencyMs}ms` : ''}
                    </span>
                  </div>

                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {proxy?.country || 'Checking Country...'}
                      </span>
                      {proxy?.countryCode && (
                        <span className="text-[11px] font-mono font-semibold text-blue-700 shrink-0">
                          {proxy.countryCode}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono font-semibold text-emerald-700 tabular-nums truncate">
                      {proxy?.detectedIp || proxy?.host || 'Probing exit IP...'}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono truncate">
                      {[proxy?.city || 'Detecting', proxy?.isp || 'Network', proxy?.timezone || fp.timezone]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <select
                      aria-label="Active Proxy / Network Route"
                      value={profile.proxyId || 'px_direct_host'}
                      onChange={(e) => void onAssignProxy(profile.id, e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                    >
                      {proxies.map((px) => (
                        <option key={px.id} value={px.id}>
                          {px.name} {px.countryCode ? `[${px.countryCode}]` : ''} (
                          {px.detectedIp || px.host})
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={detectingPhone}
                      onClick={handleDetectPhoneIp}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Smartphone
                        className={`w-3.5 h-3.5 text-blue-600 ${detectingPhone ? 'animate-spin' : ''}`}
                      />
                      {detectingPhone ? 'Detecting Phone IP...' : 'Use Phone Network IP'}
                    </button>
                  </div>
                </section>

                {/* 2. Frequent Auto IP Rotation */}
                <section className="p-3.5 border-b border-slate-200 space-y-2 shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">Auto IP Rotation</span>
                    {autoRotateSec > 0 && (
                      <span className="text-[11px] font-mono font-semibold text-blue-700 tabular-nums">
                        {countdown}s
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-5 gap-1 p-0.5 rounded-lg bg-slate-100 border border-slate-200">
                    {[
                      { label: 'Off', sec: 0 },
                      { label: '10s', sec: 10 },
                      { label: '20s', sec: 20 },
                      { label: '30s', sec: 30 },
                      { label: '60s', sec: 60 },
                    ].map((opt) => (
                      <button
                        key={opt.sec}
                        type="button"
                        onClick={() => setAutoRotateSec(opt.sec)}
                        className={`py-1 rounded text-[11px] font-mono transition-colors ${
                          autoRotateSec === opt.sec
                            ? 'bg-blue-600 text-white font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="Mobile IP-reset webhook (optional)"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                  />

                  <button
                    type="button"
                    disabled={rotatingIp}
                    onClick={() => void handleRotateIpNow()}
                    className="w-full px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${rotatingIp ? 'animate-spin' : ''}`} />
                    {rotatingIp ? 'Rotating IP...' : 'Rotate IP Now'}
                  </button>
                </section>

                {/* 3. Compact Tabbed Utility Footer: Automation Jobs | IP Log */}
                <section className="flex-1 min-h-[220px] flex flex-col">
                  <div className="px-3 pt-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setRailTab('jobs')}
                        className={`px-2.5 py-1.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                          railTab === 'jobs'
                            ? 'border-blue-600 text-blue-700'
                            : 'border-transparent text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Jobs ({jobs.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRailTab('history')}
                        className={`px-2.5 py-1.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                          railTab === 'history'
                            ? 'border-blue-600 text-blue-700'
                            : 'border-transparent text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        IP Log ({ipHistory.length})
                      </button>
                    </div>

                    {railTab === 'jobs' && (
                      <div className="flex items-center gap-1 pb-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadFile(
                              `polycore_jobs_${profile.id}.json`,
                              JSON.stringify({ profile: profile.name, proxy, jobs }, null, 2)
                            )
                          }
                          title="Export job log"
                          className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                        >
                          <Download className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={runningJobs || jobs.length === 0}
                          onClick={() => void handleRunJobQueue()}
                          className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-[11px] font-semibold text-white flex items-center gap-1 whitespace-nowrap"
                        >
                          {runningJobs ? (
                            <RefreshCw className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          {runningJobs ? 'Running' : 'Run All'}
                        </button>
                      </div>
                    )}
                  </div>

                  {railTab === 'jobs' ? (
                    <div className="flex-1 min-h-0 flex flex-col">
                      <div className="p-2.5 border-b border-slate-100 space-y-1.5 shrink-0">
                        <div className="flex items-center gap-1">
                          <select
                            value={newJobType}
                            onChange={(e) => setNewJobType(e.target.value as JobStepType)}
                            className="flex-1 px-2 py-1 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-800 focus:outline-none focus:border-blue-600"
                          >
                            <option value="visit_url">Visit URL</option>
                            <option value="verify_ip">Verify IP</option>
                            <option value="auto_login">Auto-Login</option>
                            <option value="rotate_ip">Rotate IP</option>
                          </select>
                          <button
                            type="button"
                            onClick={handleAddJobStep}
                            aria-label="Add step"
                            className="px-2 py-1 rounded border border-slate-200 bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                            Add
                          </button>
                        </div>
                        {newJobType === 'visit_url' && (
                          <input
                            type="text"
                            value={newJobUrl}
                            onChange={(e) => setNewJobUrl(e.target.value)}
                            placeholder="https://site.com/dashboard"
                            className="w-full px-2 py-1 rounded bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                          />
                        )}
                      </div>

                      <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                        {jobs.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-500">
                            Add a job step above to automate tasks in this session.
                          </div>
                        ) : (
                          jobs.map((step, index) => (
                            <div
                              key={step.id}
                              className="px-3 py-2 flex items-start justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 truncate">
                                  <span className="font-mono text-slate-400 mr-1.5 tabular-nums">
                                    {String(index + 1).padStart(2, '0')}
                                  </span>
                                  {step.label}
                                </div>
                                {(step.output || step.targetUrl) && (
                                  <div className="font-mono text-[11px] text-slate-500 truncate mt-0.5">
                                    {step.output || step.targetUrl}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                                <span
                                  className={`text-[11px] font-semibold capitalize ${
                                    step.status === 'done'
                                      ? 'text-emerald-700'
                                      : step.status === 'failed'
                                        ? 'text-red-600'
                                        : step.status === 'running'
                                          ? 'text-blue-600'
                                          : 'text-slate-400'
                                  }`}
                                >
                                  {step.status === 'done' ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 inline" />
                                  ) : (
                                    step.status
                                  )}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setJobs((prev) => prev.filter((j) => j.id !== step.id))
                                  }
                                  aria-label="Remove job step"
                                  className="text-slate-400 hover:text-red-600"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 overflow-y-auto p-3">
                      {ipHistory.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Probe or rotate IP to log active country and exit addresses.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 text-[11px] font-mono">
                          {ipHistory.map((item, idx) => (
                            <div
                              key={`${item.ip}-${item.timestamp}-${idx}`}
                              className="flex items-center justify-between gap-2 py-1.5"
                            >
                              <span className="text-slate-800 truncate">
                                {item.countryCode ? `[${item.countryCode}] ` : ''}
                                {item.ip}
                              </span>
                              <span className="text-slate-500 shrink-0 tabular-nums">
                                {item.timestamp}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </aside>
            )}
          </div>
        )}

        {mode === 'fingerprint' && (
          <div className="space-y-5 max-w-4xl mx-auto">
            <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-5 grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Live Seeded Canvas Signature
                  </span>
                  <span className="text-xs font-mono font-semibold text-blue-700 tabular-nums">
                    {canvasHash ? `#${canvasHash.slice(0, 12)}` : '...'}
                  </span>
                </div>
                <canvas
                  ref={canvasRef}
                  width={260}
                  height={74}
                  className="w-full rounded-lg border border-slate-200 bg-slate-900"
                />
              </div>
              <div className="text-xs text-slate-600 space-y-1.5 font-mono">
                <div className="truncate">Canvas Seed: {fp.canvasNoiseSeed}</div>
                <div className="truncate">Audio Seed: {fp.audioNoiseSeed}</div>
                <div className="truncate">Storage Dir: {profile.storageDir}</div>
                <div className="truncate">Fonts Hash: {fp.fontsHash}</div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                Isolated Device Fingerprint Parameters
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="px-5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-500">User-Agent</span>
                  <span className="font-mono text-slate-900 text-right break-all">{fp.userAgent}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-500">WebGL Vendor / Renderer</span>
                  <span className="font-mono text-slate-900 text-right break-all">
                    {fp.webglVendor} — {fp.webglRenderer}
                  </span>
                </div>
                <div className="px-5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-500">CPU / RAM / Display</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {fp.hardwareConcurrency} cores · {fp.deviceMemory} GB · {fp.screenWidth}x
                    {fp.screenHeight} @{fp.pixelRatio}x
                  </span>
                </div>
                <div className="px-5 py-2.5 flex justify-between gap-4">
                  <span className="text-slate-500">Timezone / Locale / WebRTC</span>
                  <span className="font-mono text-slate-900">
                    {fp.timezone} · {fp.locale} · {fp.webrtcPolicy}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {mode === 'vault' && (
          <div className="space-y-5 max-w-4xl mx-auto">
            <form
              onSubmit={handleCreateCred}
              className="rounded-xl border border-slate-200 bg-white shadow-xs p-4 space-y-3"
            >
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                Add Auto-Login Credential to This Profile
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Account Label (e.g. Storefront Admin)"
                  className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                />
                <input
                  type="text"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://site.com/login"
                  className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                />
                <input
                  type="text"
                  value={newUser}
                  onChange={(e) => setNewUser(e.target.value)}
                  placeholder="Username / Email / ID"
                  className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                />
                <input
                  type="password"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  placeholder="Password"
                  className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newAutoSubmit}
                    onChange={(e) => setNewAutoSubmit(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Auto-submit login form on page load
                </label>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Save Credential
                </button>
              </div>
            </form>

            {profile.credentials.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-8 text-center text-xs text-slate-500">
                No credentials stored inside this profile yet.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-200">
                {profile.credentials.map((cred) => {
                  const isShown = Boolean(revealedIds[cred.id]);
                  return (
                    <div key={cred.id} className="p-4 flex items-center justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-semibold text-slate-900">
                          {cred.label}{' '}
                          <span className="text-xs font-normal text-slate-500">
                            · {cred.autoSubmit ? 'Auto-submit' : 'Fill only'}
                          </span>
                        </div>
                        <div className="text-xs font-mono text-slate-500 truncate">
                          {cred.siteUrl}
                        </div>
                        <div className="text-xs font-mono text-slate-700 flex items-center gap-3">
                          <span>ID: {cred.username}</span>
                          <span>Pass: {isShown ? cred.password : '••••••••••••'}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setMode('browser');
                            handleRunAutoLoginSim(cred);
                          }}
                          className="px-2.5 py-1.5 rounded-md bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-100 transition-colors whitespace-nowrap"
                        >
                          Launch & Fill
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((prev) => ({ ...prev, [cred.id]: !prev[cred.id] }))
                          }
                          aria-label="Toggle password visibility"
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                        >
                          {isShown ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCredential(profile.id, cred.id)}
                          aria-label={`Delete ${cred.label}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {mode === 'publish' && (
          <div className="space-y-6 max-w-5xl mx-auto">
            <AndroidPublishView tone="light" />

            <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900 flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5 text-blue-600" />
                  Windows Desktop .EXE Packager ({fp.engine} {fp.engineVersion})
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/api/export/desktop-zip"
                    download="PolyCore-Desktop.zip"
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Desktop Kit (.zip)
                  </a>
                  <a
                    href={`/api/export/desktop-kit/${profile.id}`}
                    download={`PolyCore_Build_${profile.id}.ps1`}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    1-Click .EXE Builder (.ps1)
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(`launch_${profile.id}.mjs`, playwrightScript)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .mjs
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(`build_${profile.id}.bat`, exeBuildBat)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-medium text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .bat
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy('cli', cliFlags)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    {copiedKey === 'cli' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy Flags
                  </button>
                </div>
              </div>
              <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto leading-relaxed">
                {exeBuildBat}
              </pre>
            </div>
          </div>
        )}
      </main>

      {/* Extra Site Login Popup Modal (Handles sites like DSLRoot modal login & grabs active IP) */}
      {loginPopupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSubmitSiteLoginPopup}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-600" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Site Login Popup & Active IP Bridge
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 truncate max-w-[280px]">
                    {activeTab?.result?.finalUrl || addressInput}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLoginPopupOpen(false)}
                aria-label="Close login popup"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {browseResult?.pageDetectedIp && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="text-emerald-800 font-medium">Page Active IP Detected</div>
                    <div className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {browseResult.pageDetectedIp}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={grabbingIp === browseResult.pageDetectedIp}
                    onClick={() => void handleGrabSiteIp(browseResult.pageDetectedIp!)}
                    className="px-2.5 py-1 rounded bg-white border border-emerald-200 text-emerald-700 font-semibold hover:bg-emerald-100 whitespace-nowrap"
                  >
                    {grabbingIp === browseResult.pageDetectedIp ? 'Binding...' : 'Bind IP'}
                  </button>
                </div>
              )}

              {profile.credentials.length > 0 && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Quick-Fill from Profile Vault
                  </label>
                  <select
                    onChange={(e) => {
                      const picked = profile.credentials.find((c) => c.id === e.target.value);
                      if (picked) {
                        setPopupUserId(picked.username);
                        setPopupPassword(picked.password);
                      }
                    }}
                    defaultValue=""
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
                  >
                    <option value="" disabled>
                      Choose a saved ID & password...
                    </option>
                    {profile.credentials.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} ({c.username})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  User ID / Email
                </label>
                <input
                  type="text"
                  value={popupUserId}
                  onChange={(e) => setPopupUserId(e.target.value)}
                  placeholder="Enter your User ID or email"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  value={popupPassword}
                  onChange={(e) => setPopupPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                  required
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={popupSaveToVault}
                  onChange={(e) => setPopupSaveToVault(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Save ID & password to this profile&apos;s Vault for future auto-login
              </label>

              {popupError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {popupError}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setLoginPopupOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={popupSubmitting}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                {popupSubmitting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                {popupSubmitting ? 'Signing In...' : 'Sign In & Load Dashboard'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
