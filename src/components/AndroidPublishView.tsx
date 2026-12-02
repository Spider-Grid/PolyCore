import { useState } from 'react';
import { Check, Copy, Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        Install Android / Desktop App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
        >
          Install on iPhone
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-3">
              <h3 className="text-base font-semibold text-white">Install PolyCore on iPhone / iPad</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari toolbar.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-700 bg-amber-950/95 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 text-amber-400" />
      Offline Mode — Cached workspace assets active
    </div>
  );
}

interface AndroidPublishViewProps {
  tone?: 'light' | 'dark';
}

export function AndroidPublishView({ tone = 'dark' }: AndroidPublishViewProps) {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [appId, setAppId] = useState('com.polycore.browser');
  const [appName, setAppName] = useState('PolyCore Browser');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isLight = tone === 'light';
  const cardCls = isLight
    ? 'rounded-xl border border-slate-200 bg-white shadow-xs'
    : 'rounded-xl border border-slate-800 bg-[#111827]';
  const titleCls = isLight ? 'text-slate-900' : 'text-white';
  const subCls = isLight ? 'text-slate-600' : 'text-slate-400';
  const labelCls = isLight ? 'text-slate-700' : 'text-slate-300';
  const inputCls = isLight
    ? 'w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white'
    : 'w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-white focus:outline-none focus:border-blue-500';
  const copyBtnCls = isLight
    ? 'px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1.5 shrink-0 transition-colors'
    : 'px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1.5 shrink-0';
  const preCls = isLight
    ? 'p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto leading-relaxed'
    : 'p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed';

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-polycore-url.run.app';

  const twaCommands = `# Publish PolyCore to Google Play Store (.aab / .apk) using Bubblewrap TWA
npm install -g @bubblewrap/cli
bubblewrap init --manifest="${origin}/manifest.webmanifest"
bubblewrap build
# Outputs app-release-bundle.aab (for Google Play Console) and app-release-signed.apk`;

  const capacitorConfig = JSON.stringify(
    {
      appId,
      appName,
      webDir: 'dist',
      server: {
        url: origin,
        cleartext: false,
      },
      android: {
        allowMixedContent: false,
        backgroundColor: '#F4F6FA',
      },
    },
    null,
    2
  );

  const capacitorCommands = `# Build standalone Android APK with Capacitor
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init "${appName}" "${appId}" --web-dir dist
npm run build
npx cap add android
npx cap sync android
npx cap open android
# In Android Studio: Build -> Generate Signed Bundle / APK`;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Direct Android Install Card */}
      <div className={`${cardCls} p-5 flex flex-col md:flex-row md:items-center justify-between gap-4`}>
        <div className="space-y-1">
          <div className={`flex items-center gap-2 text-sm font-semibold ${titleCls}`}>
            <Smartphone className={`w-4 h-4 ${isLight ? 'text-emerald-600' : 'text-emerald-400'}`} />
            Installable Android & Mobile PWA Ready
          </div>
          <p className={`text-xs ${subCls} max-w-2xl`}>
            PolyCore includes a Web App Manifest, Service Worker, and adaptive Android icons. Open this app in Chrome on Android to install directly onto your phone home screen, or build a signed `.apk` / `.aab` below for Google Play Store publishing.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {isInstalled ? (
            <span
              className={`px-3.5 py-2 rounded-lg border text-xs font-medium ${
                isLight
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-emerald-800 bg-emerald-950/50 text-emerald-300'
              }`}
            >
              Installed as Standalone App
            </span>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Install App Now
            </button>
          ) : (
            <span className={`text-xs font-mono ${subCls}`}>
              Chrome menu → Install app
            </span>
          )}
        </div>
      </div>

      {/* Package Identity Settings */}
      <div className={`${cardCls} p-5 grid grid-cols-1 md:grid-cols-2 gap-4`}>
        <div>
          <label className={`block text-xs font-medium ${labelCls} mb-1.5`}>
            Android Package ID (Play Store)
          </label>
          <input
            type="text"
            value={appId}
            onChange={(e) => setAppId(e.target.value)}
            className={`${inputCls} text-sm font-mono`}
          />
        </div>
        <div>
          <label className={`block text-xs font-medium ${labelCls} mb-1.5`}>
            Android App Title
          </label>
          <input
            type="text"
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
            className={`${inputCls} text-sm`}
          />
        </div>
      </div>

      {/* Play Store TWA & Capacitor APK Kits */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={`${cardCls} p-5 space-y-3`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className={`text-sm font-semibold ${titleCls}`}>
                01. Google Play Store TWA (.aab / .apk)
              </h3>
              <p className={`text-xs ${subCls} mt-0.5`}>
                Wraps your live PolyCore PWA into a Play Store-ready Android App Bundle using Bubblewrap.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('twa', twaCommands)}
              className={copyBtnCls}
            >
              {copiedKey === 'twa' ? (
                <Check className={`w-3.5 h-3.5 ${isLight ? 'text-emerald-600' : 'text-emerald-400'}`} />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === 'twa' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className={preCls}>
            {twaCommands}
          </pre>
        </div>

        <div className={`${cardCls} p-5 space-y-3`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className={`text-sm font-semibold ${titleCls}`}>
                02. Native Capacitor APK Config
              </h3>
              <p className={`text-xs ${subCls} mt-0.5`}>
                Download capacitor.config.json and build a direct Android APK in Android Studio.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleDownload('capacitor.config.json', capacitorConfig)}
                className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Config
              </button>
              <button
                type="button"
                onClick={() => handleCopy('cap', capacitorCommands)}
                className={copyBtnCls}
              >
                {copiedKey === 'cap' ? (
                  <Check className={`w-3.5 h-3.5 ${isLight ? 'text-emerald-600' : 'text-emerald-400'}`} />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'cap' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <pre className={preCls}>
            {capacitorCommands}
          </pre>
        </div>
      </div>

      {/* Open Source GitHub Privacy & Portable Windows .EXE Release Card */}
      <div className={`${cardCls} p-5 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className={`text-sm font-semibold ${titleCls}`}>
              03. Unzip &amp; Run on Windows Desktop (.exe / .zip) + GitHub Release
            </h3>
            <p className={`text-xs ${subCls} mt-0.5`}>
              Download the clean Desktop Kit ZIP, unzip it anywhere on your Windows Desktop, and double-click <span className="font-mono">2_Build_PolyCore_EXE.bat</span> to output a standalone <span className="font-mono">PolyCore.exe</span> (or run <span className="font-mono">1_Run_PolyCore_Desktop.bat</span> immediately). User vaults (<span className="font-mono">data/</span>) and credentials are never included.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/api/export/desktop-zip"
              download="PolyCore-Desktop.zip"
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download Desktop Kit (.zip)
            </a>
            <button
              type="button"
              onClick={() =>
                handleCopy(
                  'gh',
                  `git add .\ngit commit -m "Release PolyCore v1.0.0"\ngit tag v1.0.0\ngit push origin main --tags`
                )
              }
              className={copyBtnCls}
            >
              {copiedKey === 'gh' ? (
                <Check className={`w-3.5 h-3.5 ${isLight ? 'text-emerald-600' : 'text-emerald-400'}`} />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === 'gh' ? 'Copied' : 'Copy GitHub Commands'}
            </button>
          </div>
        </div>
        <pre className={preCls}>
{`# Option A: Unzip PolyCore-Desktop.zip on Windows Desktop and double-click:
#   1_Run_PolyCore_Desktop.bat  -> launches PolyCore desktop app immediately
#   2_Build_PolyCore_EXE.bat    -> builds standalone release\\PolyCore.exe & release\\PolyCore-win-x64.zip

# Option B: Publish to GitHub (private vaults/data/ ignored via .gitignore) for auto .exe builds:
git add .
git commit -m "Release PolyCore v1.0.0"
git tag v1.0.0
git push origin main --tags`}
        </pre>
      </div>
    </div>
  );
}
