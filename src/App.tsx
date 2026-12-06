import React, { useEffect, useMemo, useState } from 'react';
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
  RouterProfile,
  SyncStatus,
} from './types/netis';
import {
  buildNetisCgiPayloads,
  fetchLiveClientsFromRouter,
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
        return {
          profile: parsed.profile,
          devices: normalizeDevicesWithCableRule(
            parsed.devices,
            parsed.profile.autoAllowCableConnections ?? true
          ),
        };
      }
    }
    // Clear legacy cached fake devices while keeping user's router profile if present
    const legacyRaw = localStorage.getItem('netisgate_n2_state_v2') || localStorage.getItem('netisgate_n2_state_v1');
    localStorage.removeItem('netisgate_n2_state_v1');
    localStorage.removeItem('netisgate_n2_state_v2');
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Partial<PersistedState>;
      if (legacy.profile) {
        return {
          profile: legacy.profile,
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
  const [toast, setToast] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    state: 'idle',
    message: 'Ready to scan MACs or push Netis N2v2 policies.',
    lastSyncedAt: null,
  });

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

  const showToast = (kind: 'ok' | 'warn', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((current) => (current?.text === text ? null : current));
    }, 3800);
  };

  const handleToggleZeroTrust = () => {
    setProfile((prev) => {
      const next = !prev.zeroTrustGateEnabled;
      showToast(
        'ok',
        next
          ? 'Wi-Fi Gate active: new Wi-Fi MACs require one-click Allow Internet.'
          : 'Wi-Fi Gate paused: new Wi-Fi devices receive internet automatically.'
      );
      return { ...prev, zeroTrustGateEnabled: next };
    });
    setHasPendingSync(true);
  };

  const handleRefreshLiveClients = async () => {
    setIsPolling(true);
    setSyncStatus({
      state: 'syncing',
      message: `Polling ${profile.routerIp} for live MAC addresses...`,
      lastSyncedAt: syncStatus.lastSyncedAt,
    });

    const result = await fetchLiveClientsFromRouter(profile, devices);
    setIsPolling(false);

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
      showToast('ok', result.message);
    } else {
      setSyncStatus({
        state: 'error',
        message: result.message,
        lastSyncedAt: syncStatus.lastSyncedAt,
      });
      showToast('warn', result.message);
    }
  };

  const handleQuickApprove = async (deviceId: string, limitKbps: number) => {
    const updatedDevices = devices.map((d) =>
      d.id === deviceId
        ? {
            ...d,
            accessState: 'approved' as AccessState,
            downloadLimitKbps: limitKbps,
            uploadLimitKbps: limitKbps > 0 ? Math.max(512, Math.round(limitKbps / 4)) : 0,
            liveDownKbps: limitKbps > 0 ? Math.min(limitKbps, 940) : 1280,
            liveUpKbps: 180,
          }
        : d
    );
    setDevices(updatedDevices);
    setHasPendingSync(true);

    const targetDev = updatedDevices.find((d) => d.id === deviceId);
    if (profile.connectionMode !== 'staged') {
      const nextPayloads = buildNetisCgiPayloads(profile, updatedDevices);
      const pushRes = await pushPayloadsToRouter(profile, nextPayloads);
      if (pushRes.ok) {
        setHasPendingSync(false);
        showToast(
          'ok',
          `Allowed internet for ${targetDev?.mac ?? 'device'} on ${profile.routerIp}.`
        );
        return;
      }
    }

    showToast(
      'ok',
      limitKbps > 0
        ? `Allowed ${targetDev?.mac ?? 'device'} with ${Math.round(limitKbps / 1024)} Mbps limit.`
        : `Allowed internet for ${targetDev?.mac ?? 'device'}.`
    );
  };

  const handleBlockDevice = (deviceId: string) => {
    setDevices((prev) =>
      prev.map((d) =>
        d.id === deviceId && d.band !== 'LAN Cable'
          ? {
              ...d,
              accessState: 'blocked',
              liveDownKbps: 0,
              liveUpKbps: 0,
            }
          : d
      )
    );
    setHasPendingSync(true);
    showToast('warn', 'Wi-Fi device internet blocked.');
  };

  const handleQuickAccessChange = (deviceId: string, nextState: AccessState) => {
    if (nextState === 'approved') {
      void handleQuickApprove(deviceId, 0);
      return;
    }
    setDevices((prev) =>
      prev.map((d) =>
        d.id === deviceId && d.band !== 'LAN Cable'
          ? {
              ...d,
              accessState: nextState,
              liveDownKbps: 0,
              liveUpKbps: 0,
            }
          : d
      )
    );
    setHasPendingSync(true);
    showToast('warn', 'Wi-Fi device internet blocked.');
  };

  const handleSaveDevice = (updated: ConnectedDevice) => {
    setDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    setEditingDevice(null);
    setHasPendingSync(true);
    showToast('ok', `Saved rule for ${updated.name} (${updated.mac}).`);
  };

  const handleAddDevice = (device: ConnectedDevice) => {
    setDevices((prev) => [device, ...prev]);
    setHasPendingSync(true);
    showToast('ok', `Bound MAC ${device.mac} to ${device.ip}.`);
  };

  const handleToggleWanLink = () => {
    setProfile((prev) => {
      const nextStatus =
        prev.wan.linkStatus === 'Connected' ? 'Disconnected' : 'Connected';
      showToast(
        nextStatus === 'Connected' ? 'ok' : 'warn',
        `PPPoE WAN ${nextStatus === 'Connected' ? 'reconnected' : 'disconnected'}.`
      );
      return {
        ...prev,
        wan: { ...prev.wan, linkStatus: nextStatus },
      };
    });
    setHasPendingSync(true);
  };

  const handlePushToRouter = async () => {
    setSyncStatus({
      state: 'syncing',
      message: `Applying ${payloads.length} Netis N2v2 batches...`,
      lastSyncedAt: syncStatus.lastSyncedAt,
    });

    const result = await pushPayloadsToRouter(profile, payloads);
    const nowStr = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    setSyncStatus({
      state: result.mode === 'synced' ? 'success' : result.mode === 'staged' ? 'staged' : 'error',
      message: result.message,
      lastSyncedAt: result.ok ? nowStr : syncStatus.lastSyncedAt,
    });

    if (result.ok) {
      setHasPendingSync(false);
      showToast('ok', result.message);
    } else {
      showToast('warn', result.message);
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
