import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Smartphone,
  Router,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  INITIAL_DEVICES,
  INITIAL_ROUTER_PROFILE,
} from './data/initialNetisState';
import {
  AccessState,
  ConnectedDevice,
  ConnectionMode,
  RouterProfile,
  SyncStatus,
} from './types/netis';
import {
  buildNetisCgiPayloads,
  fetchLiveClientsFromRouter,
  isCapacitorNative,
  isHttpsBrowserMixedContentRisk,
  pushPayloadsToRouter,
} from './services/netisProtocol';
import { AccessGateView } from './components/AccessGateView';
import { DevicesView } from './components/DevicesView';
import { RouterControlView } from './components/RouterControlView';
import { BandwidthSheet } from './components/BandwidthSheet';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

type ActiveTab = 'gate' | 'devices' | 'router';

const STORAGE_KEY = 'netisgate_n2_state_v3';

interface PersistedState {
  profile: RouterProfile;
  devices: ConnectedDevice[];
}

function normalizeConnectionMode(mode: unknown): ConnectionMode {
  return mode === 'bridge' ? 'bridge' : 'direct';
}

function sanitizeProfile(profile: RouterProfile): RouterProfile {
  return {
    ...INITIAL_ROUTER_PROFILE,
    ...profile,
    connectionMode: normalizeConnectionMode(profile.connectionMode),
    wan: { ...INITIAL_ROUTER_PROFILE.wan, ...profile.wan },
    lan: { ...INITIAL_ROUTER_PROFILE.lan, ...profile.lan },
    wireless: { ...INITIAL_ROUTER_PROFILE.wireless, ...profile.wireless },
  };
}

function normalizeDevicesWithCableRule(
  list: ConnectedDevice[],
  autoAllowCable: boolean
): ConnectedDevice[] {
  return list.map((d) =>
    d.band === 'LAN Cable' && autoAllowCable
      ? { ...d, accessState: 'approved' }
      : d
  );
}

function loadInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (parsed.profile && Array.isArray(parsed.devices)) {
        const cleanProfile = sanitizeProfile(parsed.profile);
        return {
          profile: cleanProfile,
          devices: normalizeDevicesWithCableRule(
            parsed.devices,
            cleanProfile.autoAllowCableConnections ?? true
          ),
        };
      }
    }
    const legacyRaw =
      localStorage.getItem('netisgate_n2_state_v2') ||
      localStorage.getItem('netisgate_n2_state_v1');
    localStorage.removeItem('netisgate_n2_state_v1');
    localStorage.removeItem('netisgate_n2_state_v2');
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Partial<PersistedState>;
      if (legacy.profile) {
        return {
          profile: sanitizeProfile(legacy.profile),
          devices: [],
        };
      }
    }
  } catch {
    // Use defaults if storage is unavailable
  }
  return {
    profile: INITIAL_ROUTER_PROFILE,
    devices: INITIAL_DEVICES,
  };
}

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);
  const [activeTab, setActiveTab] = useState<ActiveTab>('gate');
  const [profile, setProfile] = useState<RouterProfile>(initial.profile);
  const [devices, setDevices] = useState<ConnectedDevice[]>(initial.devices);
  const [editingDevice, setEditingDevice] = useState<ConnectedDevice | null>(null);
  const [hasPendingSync, setHasPendingSync] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [toast, setToast] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    state: 'idle',
    message: `Ready for live HTTP connection to ${initial.profile.routerIp}.`,
    lastSyncedAt: null,
  });

  const latestRef = useRef({ profile, devices });
  latestRef.current = { profile, devices };
  const isBusyRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ profile, devices }));
    } catch {
      // Ignore storage quota errors
    }
  }, [profile, devices]);

  const payloads = useMemo(
    () => buildNetisCgiPayloads(profile, devices),
    [profile, devices]
  );

  const showToast = useCallback((kind: 'ok' | 'warn', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((current) => (current?.text === text ? null : current));
    }, 4200);
  }, []);

  const pollRouterClients = useCallback(
    async (interactive: boolean) => {
      if (isBusyRef.current) return;
      const { profile: currProfile, devices: currDevices } = latestRef.current;

      if (!interactive && isHttpsBrowserMixedContentRisk(currProfile)) {
        return;
      }

      isBusyRef.current = true;
      setIsPolling(true);
      if (interactive) {
        setSyncStatus((prev) => ({
          state: 'syncing',
          message: `Connecting to ${currProfile.routerIp} for live MAC addresses...`,
          lastSyncedAt: prev.lastSyncedAt,
        }));
      }

      try {
        const result = await fetchLiveClientsFromRouter(currProfile, currDevices);
        const nowStr = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });

        if (result.ok) {
          setDevices(result.devices);
          if (result.updatedProfile) {
            setProfile(result.updatedProfile);
          }
          setSyncStatus({
            state: 'success',
            message: result.message,
            lastSyncedAt: nowStr,
          });
          if (interactive) {
            showToast('ok', result.message);
          }
        } else {
          setSyncStatus((prev) => ({
            state: 'error',
            message: result.message,
            lastSyncedAt: prev.lastSyncedAt,
          }));
          if (interactive) {
            showToast('warn', result.message);
          }
        }
      } finally {
        isBusyRef.current = false;
        setIsPolling(false);
      }
    },
    [showToast]
  );

  // Initial automatic scan inside Android APK or Termux bridge, plus 10s real-time polling
  useEffect(() => {
    const canPoll =
      isCapacitorNative() ||
      profile.connectionMode === 'bridge' ||
      !isHttpsBrowserMixedContentRisk(profile);

    if (canPoll && (isCapacitorNative() || profile.connectionMode === 'bridge')) {
      void pollRouterClients(false);
    }

    if (!autoRefreshEnabled || !canPoll) return;

    const interval = window.setInterval(() => {
      void pollRouterClients(false);
    }, 10000);

    return () => window.clearInterval(interval);
  }, [autoRefreshEnabled, profile.connectionMode, profile.routerIp, pollRouterClients]);

  const executeRouterPolicyPush = async (
    nextProfile: RouterProfile,
    nextDevices: ConnectedDevice[],
    successMessage: string,
    onSuccessCommit: () => void
  ) => {
    isBusyRef.current = true;
    setSyncStatus((prev) => ({
      state: 'syncing',
      message: `Sending command to ${nextProfile.routerIp}...`,
      lastSyncedAt: prev.lastSyncedAt,
    }));

    try {
      const nextPayloads = buildNetisCgiPayloads(nextProfile, nextDevices);
      const pushRes = await pushPayloadsToRouter(nextProfile, nextPayloads);
      const nowStr = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });

      if (pushRes.ok) {
        onSuccessCommit();
        setHasPendingSync(false);
        setSyncStatus({
          state: 'success',
          message: pushRes.message,
          lastSyncedAt: nowStr,
        });
        showToast('ok', successMessage);
      } else {
        setSyncStatus((prev) => ({
          state: 'error',
          message: pushRes.message,
          lastSyncedAt: prev.lastSyncedAt,
        }));
        showToast('warn', pushRes.message);
      }
    } finally {
      isBusyRef.current = false;
    }
  };

  const handleToggleZeroTrust = async () => {
    const nextGate = !profile.zeroTrustGateEnabled;
    const nextProfile: RouterProfile = { ...profile, zeroTrustGateEnabled: nextGate };
    await executeRouterPolicyPush(
      nextProfile,
      devices,
      nextGate
        ? `Wi-Fi Gate enabled on ${profile.routerIp}: new Wi-Fi MACs require Allow Internet.`
        : `Wi-Fi Gate paused on ${profile.routerIp}: new Wi-Fi MACs receive internet automatically.`,
      () => setProfile(nextProfile)
    );
  };

  const handleRefreshLiveClients = async () => {
    await pollRouterClients(true);
  };

  const handleQuickApprove = async (deviceId: string, limitKbps: number) => {
    const updatedDevices = devices.map((d) =>
      d.id === deviceId
        ? {
            ...d,
            accessState: 'approved' as AccessState,
            downloadLimitKbps: limitKbps,
            uploadLimitKbps: limitKbps > 0 ? Math.max(512, Math.round(limitKbps / 4)) : 0,
            liveDownKbps: limitKbps > 0 ? Math.min(limitKbps, 940) : d.liveDownKbps,
          }
        : d
    );
    const targetDev = updatedDevices.find((d) => d.id === deviceId);
    const msg =
      limitKbps > 0
        ? `Allowed ${targetDev?.mac ?? 'device'} on ${profile.routerIp} (${Math.round(limitKbps / 1024)} Mbps cap).`
        : `Allowed internet for ${targetDev?.mac ?? 'device'} on ${profile.routerIp}.`;

    await executeRouterPolicyPush(profile, updatedDevices, msg, () =>
      setDevices(updatedDevices)
    );
  };

  const handleBlockDevice = async (deviceId: string) => {
    const targetDev = devices.find((d) => d.id === deviceId);
    if (!targetDev || targetDev.band === 'LAN Cable') return;

    const updatedDevices = devices.map((d) =>
      d.id === deviceId
        ? {
            ...d,
            accessState: 'blocked' as AccessState,
            liveDownKbps: 0,
            liveUpKbps: 0,
          }
        : d
    );

    await executeRouterPolicyPush(
      profile,
      updatedDevices,
      `Blocked internet for ${targetDev.mac} on ${profile.routerIp}.`,
      () => setDevices(updatedDevices)
    );
  };

  const handleQuickAccessChange = async (deviceId: string, nextState: AccessState) => {
    if (nextState === 'approved') {
      await handleQuickApprove(deviceId, 0);
      return;
    }
    await handleBlockDevice(deviceId);
  };

  const handleSaveDevice = async (updated: ConnectedDevice) => {
    const updatedDevices = devices.map((d) => (d.id === updated.id ? updated : d));
    await executeRouterPolicyPush(
      profile,
      updatedDevices,
      `Applied rule for ${updated.name} (${updated.mac}) on ${profile.routerIp}.`,
      () => {
        setDevices(updatedDevices);
        setEditingDevice(null);
      }
    );
  };

  const handleAddDevice = async (device: ConnectedDevice) => {
    const updatedDevices = [device, ...devices];
    await executeRouterPolicyPush(
      profile,
      updatedDevices,
      `Bound MAC ${device.mac} (${device.ip}) on ${profile.routerIp}.`,
      () => setDevices(updatedDevices)
    );
  };

  const handleToggleWanLink = async () => {
    const nextStatus =
      profile.wan.linkStatus === 'Connected' ? 'Disconnected' : 'Connected';
    const nextProfile: RouterProfile = {
      ...profile,
      wan: { ...profile.wan, linkStatus: nextStatus },
    };

    await executeRouterPolicyPush(
      nextProfile,
      devices,
      `PPPoE WAN ${nextStatus === 'Connected' ? 'connected' : 'disconnected'} on ${profile.routerIp}.`,
      () => setProfile(nextProfile)
    );
  };

  const handlePushToRouter = async () => {
    isBusyRef.current = true;
    setSyncStatus((prev) => ({
      state: 'syncing',
      message: `Applying ${payloads.length} Netis N2v2 batches to ${profile.routerIp}...`,
      lastSyncedAt: prev.lastSyncedAt,
    }));

    try {
      const result = await pushPayloadsToRouter(profile, payloads);
      const nowStr = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });

      setSyncStatus((prev) => ({
        state: result.ok ? 'success' : 'error',
        message: result.message,
        lastSyncedAt: result.ok ? nowStr : prev.lastSyncedAt,
      }));

      if (result.ok) {
        setHasPendingSync(false);
        showToast('ok', result.message);
      } else {
        showToast('warn', result.message);
      }
    } finally {
      isBusyRef.current = false;
    }
  };

  const pendingCount = devices.filter(
    (d) => d.band !== 'LAN Cable' && d.accessState === 'pending'
  ).length;

  const navItems: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'gate', label: 'Access Gate', icon: ShieldCheck },
    { id: 'devices', label: 'Connected MACs', icon: Smartphone },
    { id: 'router', label: 'Router & APK', icon: Router },
  ];

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 pb-24 lg:pb-10">
      {/* Desktop Top Bar */}
      <header className="hidden lg:block sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('gate')}
            className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            NetisGate N2
          </button>

          <nav className="flex items-center gap-8 text-sm font-medium text-slate-600">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#0264C8] text-slate-900 font-semibold'
                      : 'border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {item.id === 'devices' && pendingCount > 0 ? ` (${pendingCount})` : ''}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handlePushToRouter}
              disabled={syncStatus.state === 'syncing'}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0264C8] text-white text-xs font-semibold hover:bg-[#0254A8] disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncStatus.state === 'syncing' ? 'animate-spin' : ''}`} />
              <span>{hasPendingSync ? 'Sync Pending Rules' : 'Sync Router'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Compact Top App Bar */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] px-4 bg-white/95 backdrop-blur-md border-b border-slate-200 flex items-center justify-between gap-3 pt-safe">
        <button
          type="button"
          onClick={() => setActiveTab('gate')}
          className="text-base font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          NetisGate N2
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={handlePushToRouter}
            disabled={syncStatus.state === 'syncing'}
            aria-label="Sync rules to Netis router"
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#0264C8] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncStatus.state === 'syncing' ? 'animate-spin' : ''}`} />
            <span>{hasPendingSync ? 'Sync' : 'Apply'}</span>
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 sm:pt-6">
        {activeTab === 'gate' && (
          <AccessGateView
            profile={profile}
            devices={devices}
            syncStatus={syncStatus}
            isPolling={isPolling}
            onToggleZeroTrust={handleToggleZeroTrust}
            onRefreshLiveClients={handleRefreshLiveClients}
            onQuickApprove={handleQuickApprove}
            onBlockDevice={handleBlockDevice}
            onEditDevice={setEditingDevice}
            onToggleWanLink={handleToggleWanLink}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'devices' && (
          <DevicesView
            devices={devices}
            isPolling={isPolling}
            onRefreshLiveClients={handleRefreshLiveClients}
            onEditDevice={setEditingDevice}
            onQuickAccessChange={handleQuickAccessChange}
            onAddDevice={handleAddDevice}
          />
        )}

        {activeTab === 'router' && (
          <RouterControlView
            profile={profile}
            payloads={payloads}
            syncStatus={syncStatus}
            isPolling={isPolling}
            autoRefreshEnabled={autoRefreshEnabled}
            onToggleAutoRefresh={() => setAutoRefreshEnabled((v) => !v)}
            onUpdateProfile={(patch) => {
              setProfile((prev) => {
                const next = { ...prev, ...patch };
                setDevices((curr) =>
                  normalizeDevicesWithCableRule(curr, next.autoAllowCableConnections)
                );
                return next;
              });
              setHasPendingSync(true);
            }}
            onUpdateWireless={(patch) => {
              setProfile((prev) => ({
                ...prev,
                wireless: { ...prev.wireless, ...patch },
              }));
              setHasPendingSync(true);
            }}
            onUpdateWan={(patch) => {
              setProfile((prev) => ({
                ...prev,
                wan: { ...prev.wan, ...patch },
              }));
              setHasPendingSync(true);
            }}
            onRefreshLiveClients={handleRefreshLiveClients}
            onPushToRouter={handlePushToRouter}
          />
        )}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar */}
      <nav
        aria-label="Primary mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-3 items-center h-16 pb-safe"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                active ? 'text-[#0264C8]' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-[22px] h-[22px]" />
              <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                {item.label}
                {item.id === 'devices' && pendingCount > 0 ? ` (${pendingCount})` : ''}
              </span>
            </button>
          );
        })}
      </nav>

      {editingDevice && (
        <BandwidthSheet
          device={editingDevice}
          maxDownMbps={profile.totalWanDownMbps}
          maxUpMbps={profile.totalWanUpMbps}
          autoAllowCable={profile.autoAllowCableConnections}
          onSave={handleSaveDevice}
          onClose={() => setEditingDevice(null)}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 lg:bottom-6 right-4 z-50 max-w-sm rounded-xl px-4 py-3 text-xs font-semibold shadow-lg flex items-center gap-2.5 ${
            toast.kind === 'ok'
              ? 'bg-slate-900 text-white'
              : 'bg-amber-600 text-white'
          }`}
        >
          {toast.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
