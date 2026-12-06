import React from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Wifi,
  Gauge,
  Check,
  Ban,
  SlidersHorizontal,
  ArrowDown,
  ArrowUp,
  Globe,
  Cable,
  RefreshCw,
} from 'lucide-react';
import { ConnectedDevice, RouterProfile, SyncStatus } from '../types/netis';
import { formatKbps } from '../services/netisProtocol';

interface AccessGateViewProps {
  profile: RouterProfile;
  devices: ConnectedDevice[];
  syncStatus: SyncStatus;
  isPolling: boolean;
  onToggleZeroTrust: () => void;
  onRefreshLiveClients: () => void;
  onQuickApprove: (deviceId: string, limitKbps: number) => void;
  onBlockDevice: (deviceId: string) => void;
  onEditDevice: (device: ConnectedDevice) => void;
  onToggleWanLink: () => void;
  onNavigate: (tab: 'gate' | 'devices' | 'router') => void;
}

export const AccessGateView: React.FC<AccessGateViewProps> = ({
  profile,
  devices,
  syncStatus,
  isPolling,
  onToggleZeroTrust,
  onRefreshLiveClients,
  onQuickApprove,
  onBlockDevice,
  onEditDevice,
  onToggleWanLink,
  onNavigate,
}) => {
  const cableDevices = devices.filter((d) => d.band === 'LAN Cable');
  const pendingWifiDevices = devices.filter(
    (d) => d.band !== 'LAN Cable' && d.accessState === 'pending'
  );
  const approvedWifiDevices = devices.filter(
    (d) => d.band !== 'LAN Cable' && d.accessState === 'approved'
  );
  const throttledCount = devices.filter(
    (d) => d.accessState === 'approved' && d.downloadLimitKbps > 0
  ).length;
  const totalLiveDown = devices.reduce((sum, d) => sum + d.liveDownKbps, 0);
  const totalLiveUp = devices.reduce((sum, d) => sum + d.liveUpKbps, 0);

  return (
    <div className="space-y-6">
      {/* Primary Policy Control Banner */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0264C8]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Netis {profile.model} · {profile.routerIp} · Firmware {profile.firmware}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight text-balance">
              Wi-Fi Approval Gate &amp; Auto-Allowed Cable LAN
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Everyone can connect to <span className="font-medium text-slate-900">{profile.wireless.ssid24}</span> or{' '}
              <span className="font-medium text-slate-900">{profile.wireless.ssid5g}</span>, while Wi-Fi internet stays held
              until you click <span className="font-medium text-slate-900">Allow Internet</span>. Every wired cable connection is allowed automatically.
            </p>
            <p
              className={`text-xs font-medium pt-0.5 ${
                syncStatus.state === 'error'
                  ? 'text-amber-700'
                  : syncStatus.state === 'success'
                    ? 'text-emerald-700'
                    : 'text-slate-500'
              }`}
            >
              {syncStatus.message}
              {syncStatus.lastSyncedAt ? ` (Updated ${syncStatus.lastSyncedAt})` : ''}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onRefreshLiveClients}
              disabled={isPolling}
              className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 text-[#0264C8] ${isPolling ? 'animate-spin' : ''}`} />
              <span>{isPolling ? 'Scanning MACs...' : 'Scan Connected MACs'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleZeroTrust}
              className={`min-h-[48px] px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                profile.zeroTrustGateEnabled
                  ? 'bg-[#0264C8] text-white hover:bg-[#0254A8]'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              {profile.zeroTrustGateEnabled ? (
                <>
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Wi-Fi Gate: Active</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>Wi-Fi Gate: Paused</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 4-Metric Strip */}
        <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('devices')}
            className="text-left p-3 rounded-xl bg-slate-50 hover:bg-slate-100/80 transition-colors cursor-pointer"
          >
            <span className="text-xs font-medium text-slate-500">Waiting Wi-Fi MACs</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {pendingWifiDevices.length}
              </span>
              <span className="text-xs font-medium text-amber-700">
                {pendingWifiDevices.length > 0 ? 'Needs permission' : 'All cleared'}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('devices')}
            className="text-left p-3 rounded-xl bg-slate-50 hover:bg-slate-100/80 transition-colors cursor-pointer"
          >
            <span className="text-xs font-medium text-slate-500">Allowed Wi-Fi</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {approvedWifiDevices.length}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {throttledCount} speed-capped
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('devices')}
            className="text-left p-3 rounded-xl bg-slate-50 hover:bg-slate-100/80 transition-colors cursor-pointer"
          >
            <span className="text-xs font-medium text-slate-500">Wired Cable Ports</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {cableDevices.length}
              </span>
              <span className="text-xs font-medium text-emerald-700">Auto-Allowed</span>
            </div>
          </button>

          <div className="p-3 rounded-xl bg-slate-50">
            <span className="text-xs font-medium text-slate-500">Live WAN Load</span>
            <div className="mt-1 flex items-center gap-3 text-sm font-mono font-bold text-slate-900 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <ArrowDown className="w-3.5 h-3.5 text-[#0264C8]" />
                {formatKbps(totalLiveDown)}
              </span>
              <span className="inline-flex items-center gap-1 text-slate-600 font-semibold">
                <ArrowUp className="w-3.5 h-3.5" />
                {formatKbps(totalLiveUp)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Main Split: Connected MACs Queue + Live Router Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Connected Now (MAC List + One-Click Allow Internet) */}
        <section className="lg:col-span-7 space-y-5">
          {/* Pending One-Click Approval Queue */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  New Wi-Fi MACs Waiting Permission ({pendingWifiDevices.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  One click to grant internet immediately or apply a bandwidth limit
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('devices')}
                className="text-xs font-semibold text-[#0264C8] hover:underline whitespace-nowrap shrink-0 min-h-[44px] px-2 flex items-center cursor-pointer"
              >
                All MACs ({devices.length})
              </button>
            </div>

            {pendingWifiDevices.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200">
                <ShieldCheck className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-900">No Wi-Fi devices waiting</p>
                <p className="text-xs text-slate-500 mt-1">
                  Tap &ldquo;Scan Connected MACs&rdquo; to check for new devices on {profile.wireless.ssid24} or {profile.wireless.ssid5g}.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {pendingWifiDevices.map((dev) => (
                  <div key={dev.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 truncate">{dev.name}</h3>
                        <p className="text-xs font-mono font-semibold text-slate-800 mt-0.5 tabular-nums">
                          MAC: {dev.mac}
                        </p>
                        <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums truncate">
                          {dev.ip} · {dev.band} · {dev.connectedSince}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-amber-700 whitespace-nowrap shrink-0">
                        No Internet
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onQuickApprove(dev.id, 0)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0264C8] text-white text-xs font-semibold hover:bg-[#0254A8] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>Allow Internet</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickApprove(dev.id, 2048)}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Gauge className="w-3.5 h-3.5" />
                        <span>Allow 2 Mbps</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditDevice(dev)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Custom</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onBlockDevice(dev.id)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Block</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Connected Now Summary (All MACs with Cable Auto-Allow) */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Connected Now — MAC Directory ({devices.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Every wired cable connection is allowed automatically; Wi-Fi devices show one-click control
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {devices.length === 0 ? (
                <div className="py-8 px-4 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200">
                  <p className="text-sm font-semibold text-slate-900">No live MAC addresses loaded yet</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Enter your router password in Router &amp; APK and tap Scan Connected MACs while on your Wi-Fi.
                  </p>
                </div>
              ) : (
                devices.map((dev) => {
                  const isCable = dev.band === 'LAN Cable';
                  return (
                    <div key={dev.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">{dev.name}</span>
                          <span className="text-xs text-slate-500 whitespace-nowrap">· {dev.band}</span>
                        </div>
                        <p className="text-xs font-mono text-slate-600 tabular-nums truncate">
                          {dev.mac} · {dev.ip}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isCable ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                            <Cable className="w-3.5 h-3.5" />
                            <span>Cable Auto-Allowed</span>
                          </span>
                        ) : dev.accessState === 'approved' ? (
                          <button
                            type="button"
                            onClick={() => onEditDevice(dev)}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer tabular-nums"
                          >
                            {dev.downloadLimitKbps > 0 ? formatKbps(dev.downloadLimitKbps) : 'Allowed'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onQuickApprove(dev.id, 0)}
                            className="min-h-[38px] px-3 rounded-lg bg-[#0264C8] text-white text-xs font-semibold hover:bg-[#0254A8] whitespace-nowrap cursor-pointer"
                          >
                            Allow Internet
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        {/* Live Netis N2v2 Status Snapshot */}
        <aside className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#0264C8]" />
                <h2 className="text-base font-bold text-slate-900">WAN &amp; PPPoE Status</h2>
              </div>
              <button
                type="button"
                onClick={onToggleWanLink}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  profile.wan.linkStatus === 'Connected'
                    ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                    : 'bg-[#0264C8] text-white hover:bg-[#0254A8]'
                }`}
              >
                {profile.wan.linkStatus === 'Connected' ? 'Disconnect WAN' : 'Connect PPPoE'}
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs">
              <div>
                <dt className="text-slate-500">Connection Type</dt>
                <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                  {profile.wan.connectionType} · {profile.wan.username}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Link Status</dt>
                <dd className={`font-semibold mt-0.5 ${profile.wan.linkStatus === 'Connected' ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {profile.wan.linkStatus}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">WAN IP Address</dt>
                <dd className="font-mono text-slate-900 mt-0.5 tabular-nums">{profile.wan.ip}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Default Gateway</dt>
                <dd className="font-mono text-slate-900 mt-0.5 tabular-nums">{profile.wan.gateway}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-slate-500">DNS Servers</dt>
                <dd className="font-mono text-slate-900 mt-0.5 tabular-nums">
                  {profile.wan.primaryDns} · {profile.wan.secondaryDns}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wifi className="w-4 h-4 text-[#0264C8]" />
                <h2 className="text-base font-bold text-slate-900">Wireless &amp; LAN Summary</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('router')}
                className="text-xs font-semibold text-[#0264C8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Router &amp; GitHub APK
              </button>
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">2.4 GHz (Ch {profile.wireless.channel24})</dt>
                <dd className="font-mono font-semibold text-slate-900 truncate">{profile.wireless.ssid24}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">5 GHz (Ch {profile.wireless.channel5g})</dt>
                <dd className="font-mono font-semibold text-slate-900 truncate">{profile.wireless.ssid5g}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Router Admin IP</dt>
                <dd className="font-mono text-slate-900 tabular-nums">{profile.routerIp}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">DHCP Range</dt>
                <dd className="font-mono text-slate-900 tabular-nums">
                  {profile.lan.dhcpStart} – {profile.lan.dhcpEnd}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <dt className="text-slate-500 flex items-center gap-1.5">
                  <Cable className="w-3.5 h-3.5 text-slate-500" />
                  <span>Cable Connections</span>
                </dt>
                <dd className="font-semibold text-emerald-700">
                  Allowed Automatically
                </dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
};
