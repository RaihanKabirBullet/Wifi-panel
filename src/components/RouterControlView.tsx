import React, { useState } from 'react';
import {
  Router,
  Copy,
  Check,
  Download,
  RefreshCw,
  Wifi,
  Terminal,
  Eye,
  EyeOff,
  GitBranch,
  Cable,
} from 'lucide-react';
import {
  ConnectionMode,
  NetisCgiPayload,
  RouterProfile,
  SyncStatus,
} from '../types/netis';
import {
  generateAndroidBridgeScript,
  isCapacitorNative,
  isHttpsBrowserMixedContentRisk,
} from '../services/netisProtocol';
import { PWAInstallButton } from './PWAInstallButton';

interface RouterControlViewProps {
  profile: RouterProfile;
  payloads: NetisCgiPayload[];
  syncStatus: SyncStatus;
  isPolling: boolean;
  autoRefreshEnabled: boolean;
  onToggleAutoRefresh: () => void;
  onUpdateProfile: (patch: Partial<RouterProfile>) => void;
  onUpdateWireless: (patch: Partial<RouterProfile['wireless']>) => void;
  onUpdateWan: (patch: Partial<RouterProfile['wan']>) => void;
  onRefreshLiveClients: () => void;
  onPushToRouter: () => void;
}

export const RouterControlView: React.FC<RouterControlViewProps> = ({
  profile,
  payloads,
  syncStatus,
  isPolling,
  autoRefreshEnabled,
  onToggleAutoRefresh,
  onUpdateProfile,
  onUpdateWireless,
  onUpdateWan,
  onRefreshLiveClients,
  onPushToRouter,
}) => {
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [showWifiPass, setShowWifiPass] = useState(false);
  const [copiedBridge, setCopiedBridge] = useState(false);

  const runningNativeApk = isCapacitorNative();
  const browserMixedRisk = isHttpsBrowserMixedContentRisk(profile);

  const bridgeScript = generateAndroidBridgeScript(profile.routerIp);

  const handleCopyBridge = async () => {
    try {
      await navigator.clipboard.writeText(bridgeScript);
      setCopiedBridge(true);
      setTimeout(() => setCopiedBridge(false), 2000);
    } catch {
      setCopiedBridge(false);
    }
  };

  const handleDownloadBridge = () => {
    const blob = new Blob([bridgeScript], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'netis-bridge.mjs';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Router Connection & Credentials */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0264C8]">
              <Router className="w-4 h-4" />
              <span>Netis {profile.model} · {profile.firmware}</span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 mt-1">
              Router Connection &amp; GitHub APK Build
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Credentials stay locally on your phone (never committed to GitHub).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefreshLiveClients}
              disabled={isPolling}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0264C8] ${isPolling ? 'animate-spin' : ''}`} />
              <span>{isPolling ? 'Connecting...' : 'Test & Scan Live MACs'}</span>
            </button>
            <PWAInstallButton />
          </div>
        </div>

        {/* Live Environment & Diagnostic Readout */}
        <div
          className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
            syncStatus.state === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : syncStatus.state === 'error' || browserMixedRisk
                ? 'border-amber-200 bg-amber-50 text-amber-950'
                : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          <p className="font-semibold">
            {runningNativeApk
              ? 'Running inside Android APK (Native HTTP enabled — direct 192.168.1.254 connection supported).'
              : browserMixedRisk
                ? `Running in HTTPS Browser: Chrome blocks direct http://${profile.routerIp} requests. Install the new GitHub Android APK (CapacitorHttp enabled) or use Android Termux Bridge below.`
                : `Connection Status: ${syncStatus.message}`}
          </p>
          {(syncStatus.state === 'error' || syncStatus.state === 'success') && (
            <p className="mt-1 opacity-90">{syncStatus.message}</p>
          )}
        </div>

        {/* Mode Selector */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(
            [
              {
                mode: 'direct' as ConnectionMode,
                title: 'Direct Router HTTP (Android APK)',
                desc: `Connects directly to http://${profile.routerIp} inside the compiled Android APK using native CapacitorHttp (cleartext HTTP enabled).`,
              },
              {
                mode: 'bridge' as ConnectionMode,
                title: 'Android Termux Bridge',
                desc: 'For Chrome HTTPS browser preview: relays requests via http://127.0.0.1:8787 to your local Netis router.',
              },
            ]
          ).map((item) => {
            const active = profile.connectionMode === item.mode;
            return (
              <button
                key={item.mode}
                type="button"
                onClick={() => onUpdateProfile({ connectionMode: item.mode })}
                className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? 'border-[#0264C8] bg-[#0264C8]/6'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <span className={`block text-sm font-bold ${active ? 'text-[#0264C8]' : 'text-slate-900'}`}>
                  {item.title}
                </span>
                <span className="block text-xs text-slate-600 mt-1 leading-relaxed">
                  {item.desc}
                </span>
              </button>
            );
          })}
        </div>

        {/* Router Credentials */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Router LAN IP</label>
            <input
              type="text"
              value={profile.routerIp}
              onChange={(e) => onUpdateProfile({ routerIp: e.target.value })}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Bridge Endpoint</label>
            <input
              type="text"
              value={profile.bridgeUrl}
              onChange={(e) => onUpdateProfile({ bridgeUrl: e.target.value })}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Router Username</label>
            <input
              type="text"
              value={profile.adminUsername}
              onChange={(e) => onUpdateProfile({ adminUsername: e.target.value })}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Router Password</label>
            <div className="relative">
              <input
                type={showAdminPass ? 'text' : 'password'}
                value={profile.adminPassword}
                onChange={(e) => onUpdateProfile({ adminPassword: e.target.value })}
                placeholder="Enter router password"
                className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowAdminPass((s) => !s)}
                aria-label="Toggle router password visibility"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center absolute right-0 top-0 text-slate-500 cursor-pointer"
              >
                {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Live Auto-Refresh Policy */}
        <label className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between gap-4 cursor-pointer">
          <div className="flex items-start gap-3">
            <RefreshCw className="w-5 h-5 text-[#0264C8] shrink-0 mt-0.5" />
            <div>
              <span className="block text-sm font-bold text-slate-900">
                Real-Time MAC Polling (Every 10s)
              </span>
              <span className="block text-xs text-slate-600 mt-0.5">
                Automatically polls {profile.routerIp} for newly connected Wi-Fi and LAN cable clients while the app is open.
              </span>
            </div>
          </div>
          <input
            type="checkbox"
            checked={autoRefreshEnabled}
            onChange={onToggleAutoRefresh}
            className="h-5 w-5 rounded border-slate-300 text-[#0264C8] focus:ring-[#0264C8] shrink-0"
          />
        </label>

        {/* Wired Cable Auto-Allow Policy */}
        <label className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between gap-4 cursor-pointer">
          <div className="flex items-start gap-3">
            <Cable className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <span className="block text-sm font-bold text-slate-900">
                Allow All Cable Connections Automatically
              </span>
              <span className="block text-xs text-slate-600 mt-0.5">
                Any device plugged into LAN Ethernet ports receives full internet automatically without Wi-Fi approval.
              </span>
            </div>
          </div>
          <input
            type="checkbox"
            checked={profile.autoAllowCableConnections}
            onChange={(e) => onUpdateProfile({ autoAllowCableConnections: e.target.checked })}
            className="h-5 w-5 rounded border-slate-300 text-[#0264C8] focus:ring-[#0264C8] shrink-0"
          />
        </label>

        {/* GitHub Actions APK Build Ready Card */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#0264C8] shrink-0" />
            <span className="text-sm font-bold text-slate-900">
              GitHub Actions Android APK Pipeline Included
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            This repository includes <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200">.github/workflows/build-android.yml</code> and{' '}
            <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200">capacitor.config.json</code>. Push to GitHub <code className="font-mono">main</code>, open the <strong>Actions</strong> tab, and download the compiled <strong>NetisGate-N2-debug-apk</strong> artifact directly onto your Android phone.
          </p>
        </div>

        {/* Termux Local Bridge Helper */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-slate-700 shrink-0" />
              <span className="text-sm font-bold text-slate-900">Browser Bridge Script (Optional for Chrome PWA)</span>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              If using the web app in Chrome instead of the GitHub APK, run <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200">node netis-bridge.mjs</code> in Termux.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyBridge}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {copiedBridge ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedBridge ? 'Copied' : 'Copy Script'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadBridge}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .mjs</span>
            </button>
          </div>
        </div>
      </section>

      {/* Split: Wireless & PPPoE Quick Setup + CGI Payload Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Wifi className="w-4 h-4 text-[#0264C8]" />
            <h2 className="text-base font-bold text-slate-900">Wireless &amp; PPPoE Setup</h2>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">SSID (2.4 GHz)</label>
              <input
                type="text"
                value={profile.wireless.ssid24}
                onChange={(e) => onUpdateWireless({ ssid24: e.target.value })}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">SSID (5 GHz)</label>
              <input
                type="text"
                value={profile.wireless.ssid5g}
                onChange={(e) => onUpdateWireless({ ssid5g: e.target.value })}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Wi-Fi Password (8–63 chars)</label>
              <div className="relative">
                <input
                  type={showWifiPass ? 'text' : 'password'}
                  value={profile.wireless.password}
                  onChange={(e) => onUpdateWireless({ password: e.target.value })}
                  className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowWifiPass((s) => !s)}
                  aria-label="Toggle Wi-Fi password visibility"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center absolute right-0 top-0 text-slate-500 cursor-pointer"
                >
                  {showWifiPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">PPPoE Username</label>
                <input
                  type="text"
                  value={profile.wan.username}
                  onChange={(e) => onUpdateWan({ username: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Total WAN Down (Mbps)</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={profile.totalWanDownMbps}
                  onChange={(e) => onUpdateProfile({ totalWanDownMbps: Math.max(1, Number(e.target.value)) })}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Netis N2v2 CGI Commands ({payloads.length} batches)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {syncStatus.message}
              </p>
            </div>
            <button
              type="button"
              onClick={onPushToRouter}
              disabled={syncStatus.state === 'syncing'}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0264C8] text-white text-xs font-semibold hover:bg-[#0254A8] disabled:opacity-60 flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncStatus.state === 'syncing' ? 'animate-spin' : ''}`} />
              <span>{syncStatus.state === 'syncing' ? 'Applying...' : 'Apply to Router'}</span>
            </button>
          </div>

          <div className="space-y-3">
            {payloads.map((batch) => (
              <div key={batch.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-slate-900">{batch.title}</span>
                  <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap shrink-0">
                    POST {batch.endpoint}
                  </span>
                </div>
                <pre className="text-[11px] font-mono text-slate-700 bg-white border border-slate-200 rounded-lg p-2.5 overflow-x-auto leading-relaxed">
                  {Object.entries(batch.params)
                    .map(([k, v]) => `${k}=${v || '(empty)'}`)
                    .join('\n')}
                </pre>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
