import React, { useMemo, useState } from 'react';
import {
  Laptop,
  Smartphone,
  Tv,
  Cpu,
  Search,
  Plus,
  ShieldCheck,
  Ban,
  Clock,
  SlidersHorizontal,
  Cable,
  RefreshCw,
  Check,
  X,
} from 'lucide-react';
import { AccessState, BandType, ConnectedDevice, DeviceCategory } from '../types/netis';
import { formatKbps } from '../services/netisProtocol';

interface DevicesViewProps {
  devices: ConnectedDevice[];
  isPolling: boolean;
  onRefreshLiveClients: () => void;
  onEditDevice: (device: ConnectedDevice) => void;
  onQuickAccessChange: (deviceId: string, nextState: AccessState) => void;
  onAddDevice: (device: ConnectedDevice) => void;
}

type FilterKey = 'all' | AccessState | 'cable';

function getDeviceIcon(category: DeviceCategory, band: BandType) {
  if (band === 'LAN Cable') return Cable;
  switch (category) {
    case 'phone':
      return Smartphone;
    case 'laptop':
      return Laptop;
    case 'tv':
      return Tv;
    default:
      return Cpu;
  }
}

function getAccessDisplay(device: ConnectedDevice) {
  if (device.band === 'LAN Cable') {
    return { label: 'Cable · Auto-Allowed', textClass: 'text-emerald-700', Icon: Cable };
  }
  switch (device.accessState) {
    case 'approved':
      return { label: 'Internet Allowed', textClass: 'text-emerald-700', Icon: ShieldCheck };
    case 'pending':
      return { label: 'Awaiting Permission', textClass: 'text-amber-700', Icon: Clock };
    case 'blocked':
      return { label: 'Internet Blocked', textClass: 'text-rose-700', Icon: Ban };
  }
}

export const DevicesView: React.FC<DevicesViewProps> = ({
  devices,
  isPolling,
  onRefreshLiveClients,
  onEditDevice,
  onQuickAccessChange,
  onAddDevice,
}) => {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);

  const [newName, setNewName] = useState('');
  const [newMac, setNewMac] = useState('');
  const [newIp, setNewIp] = useState('192.168.1.115');
  const [newBand, setNewBand] = useState<BandType>('5GHz');
  const [newState, setNewState] = useState<AccessState>('approved');
  const [newLimitKbps, setNewLimitKbps] = useState(2048);

  const counts = useMemo(
    () => ({
      all: devices.length,
      pending: devices.filter((d) => d.band !== 'LAN Cable' && d.accessState === 'pending').length,
      approved: devices.filter((d) => d.accessState === 'approved').length,
      cable: devices.filter((d) => d.band === 'LAN Cable').length,
      blocked: devices.filter((d) => d.band !== 'LAN Cable' && d.accessState === 'blocked').length,
    }),
    [devices]
  );

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (filter === 'cable') {
        if (d.band !== 'LAN Cable') return false;
      } else if (filter === 'pending') {
        if (d.band === 'LAN Cable' || d.accessState !== 'pending') return false;
      } else if (filter === 'blocked') {
        if (d.band === 'LAN Cable' || d.accessState !== 'blocked') return false;
      } else if (filter === 'approved') {
        if (d.accessState !== 'approved') return false;
      }

      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.hostname.toLowerCase().includes(q) ||
        d.ip.toLowerCase().includes(q) ||
        d.mac.toLowerCase().includes(q)
      );
    });
  }, [devices, filter, search]);

  const handleCreateDevice = (e: React.FormEvent) => {
    e.preventDefault();
    const macClean = newMac.trim();
    if (!macClean) return;
    const isCable = newBand === 'LAN Cable';
    const finalAccess: AccessState = isCable ? 'approved' : newState;

    const created: ConnectedDevice = {
      id: `dev-${Date.now()}`,
      name: newName.trim() || 'Authorized Device',
      hostname: (newName.trim() || 'device').replace(/\s+/g, '-'),
      mac: macClean.toLowerCase(),
      ip: newIp.trim() || '192.168.1.115',
      band: newBand,
      category: isCable ? 'iot' : 'phone',
      accessState: finalAccess,
      downloadLimitKbps: finalAccess === 'approved' ? newLimitKbps : 0,
      uploadLimitKbps:
        finalAccess === 'approved' && newLimitKbps > 0
          ? Math.max(512, Math.round(newLimitKbps / 4))
          : 0,
      priority: 'normal',
      liveDownKbps: 0,
      liveUpKbps: 0,
      connectedSince: isCable ? 'Wired LAN' : 'Pre-authorized',
      staticReserved: true,
    };
    onAddDevice(created);
    setShowAddModal(false);
    setNewName('');
    setNewMac('');
  };

  const tabs: { key: FilterKey; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'pending', label: 'Waiting', count: counts.pending },
    { key: 'approved', label: 'Allowed', count: counts.approved },
    { key: 'cable', label: 'Cable', count: counts.cable },
    { key: 'blocked', label: 'Blocked', count: counts.blocked },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">
              Connected MAC Addresses &amp; Bandwidth Limits
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              One-click internet permission for Wi-Fi MACs. All wired cable connections are allowed automatically.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefreshLiveClients}
              disabled={isPolling}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0264C8] ${isPolling ? 'animate-spin' : ''}`} />
              <span>{isPolling ? 'Scanning...' : 'Refresh MACs'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0264C8] text-white text-xs font-semibold hover:bg-[#0254A8] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add MAC</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by MAC address, IP, or device name..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-[#0264C8] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
            {tabs.map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
        {filteredDevices.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-slate-900">No connected devices match this filter</p>
            <p className="text-xs text-slate-500 mt-1">
              Clear your search query or switch tabs to see all connected MAC addresses.
            </p>
          </div>
        ) : (
          filteredDevices.map((device) => {
            const Icon = getDeviceIcon(device.category, device.band);
            const accessInfo = getAccessDisplay(device);
            const StatusIcon = accessInfo.Icon;
            const isCable = device.band === 'LAN Cable';
            const isApproved = device.accessState === 'approved' || isCable;

            return (
              <div
                key={device.id}
                className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h3 className="text-sm font-bold text-slate-900 truncate">{device.name}</h3>
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${accessInfo.textClass}`}>
                        <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>{accessInfo.label}</span>
                      </span>
                    </div>
                    <p className="text-xs font-mono font-semibold text-slate-800 mt-0.5 tabular-nums">
                      MAC: {device.mac}
                    </p>
                    <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums truncate">
                      {device.ip} · {device.band} · {device.connectedSince}
                      {device.staticReserved ? ' · Static IP' : ''}
                    </p>
                    <p className="text-xs text-slate-600 mt-1 tabular-nums">
                      {isApproved ? (
                        <>
                          Speed Cap:{' '}
                          <span className="font-mono font-semibold text-slate-900">
                            {formatKbps(device.downloadLimitKbps)} ↓ / {formatKbps(device.uploadLimitKbps)} ↑
                          </span>
                          {device.liveDownKbps > 0 && (
                            <span className="text-slate-500">
                              {' '}· Live {formatKbps(device.liveDownKbps)}
                            </span>
                          )}
                        </>
                      ) : (
                        <span>Wi-Fi connected, internet blocked until approved</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 pl-13 lg:pl-0">
                  {!isCable && (
                    device.accessState === 'approved' ? (
                      <button
                        type="button"
                        onClick={() => onQuickAccessChange(device.id, 'blocked')}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Block Internet
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onQuickAccessChange(device.id, 'approved')}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0264C8] text-white text-xs font-semibold hover:bg-[#0254A8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>Allow Internet</span>
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() => onEditDevice(device)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Speed &amp; Rules</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setShowAddModal(false)}
        >
          <form
            onSubmit={handleCreateDevice}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Add / Pre-Authorize MAC</h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Device Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Guest Tablet"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">MAC Address</label>
                <input
                  type="text"
                  required
                  value={newMac}
                  onChange={(e) => setNewMac(e.target.value)}
                  placeholder="aa:bb:cc:dd:ee:ff"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Reserved IP</label>
                  <input
                    type="text"
                    required
                    value={newIp}
                    onChange={(e) => setNewIp(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Connection Type</label>
                  <select
                    value={newBand}
                    onChange={(e) => setNewBand(e.target.value as BandType)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
                  >
                    <option value="5GHz">5GHz Wi-Fi</option>
                    <option value="2.4GHz">2.4GHz Wi-Fi</option>
                    <option value="LAN Cable">LAN Cable (Auto-Allow)</option>
                  </select>
                </div>
              </div>

              {newBand !== 'LAN Cable' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Policy</label>
                    <select
                      value={newState}
                      onChange={(e) => setNewState(e.target.value as AccessState)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none"
                    >
                      <option value="approved">Allow Internet</option>
                      <option value="pending">Wait for Approval</option>
                      <option value="blocked">Block Internet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Download Cap</label>
                    <select
                      value={newLimitKbps}
                      onChange={(e) => setNewLimitKbps(Number(e.target.value))}
                      disabled={newState !== 'approved'}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:border-[#0264C8] focus:outline-none disabled:opacity-50"
                    >
                      <option value={0}>Unlimited</option>
                      <option value={1024}>1 Mbps</option>
                      <option value={2048}>2 Mbps</option>
                      <option value={5120}>5 Mbps</option>
                      <option value={10240}>10 Mbps</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full min-h-[48px] rounded-xl bg-[#0264C8] text-white text-sm font-semibold hover:bg-[#0254A8] cursor-pointer"
            >
              Save &amp; Bind MAC
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
