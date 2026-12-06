import React, { useState } from 'react';
import { Check, Gauge, ShieldCheck, Ban, Cable, X } from 'lucide-react';
import { AccessState, ConnectedDevice, QosPriority } from '../types/netis';
import { formatKbps } from '../services/netisProtocol';

interface BandwidthSheetProps {
  device: ConnectedDevice;
  maxDownMbps: number;
  maxUpMbps: number;
  autoAllowCable: boolean;
  onSave: (updated: ConnectedDevice) => void;
  onClose: () => void;
}

const SPEED_PRESETS = [
  { label: 'Unlimited', down: 0, up: 0 },
  { label: '1 Mbps', down: 1024, up: 512 },
  { label: '2 Mbps', down: 2048, up: 512 },
  { label: '5 Mbps', down: 5120, up: 1024 },
  { label: '10 Mbps', down: 10240, up: 3072 },
];

export const BandwidthSheet: React.FC<BandwidthSheetProps> = ({
  device,
  maxDownMbps,
  maxUpMbps,
  autoAllowCable,
  onSave,
  onClose,
}) => {
  const isCable = device.band === 'LAN Cable' && autoAllowCable;
  const [name, setName] = useState(device.name);
  const [accessState, setAccessState] = useState<AccessState>(
    isCable ? 'approved' : device.accessState
  );
  const [downKbps, setDownKbps] = useState(device.downloadLimitKbps);
  const [upKbps, setUpKbps] = useState(device.uploadLimitKbps);
  const [priority, setPriority] = useState<QosPriority>(device.priority);
  const [staticReserved, setStaticReserved] = useState(device.staticReserved);

  const maxDownKbps = maxDownMbps * 1024;
  const maxUpKbps = maxUpMbps * 1024;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalAccess: AccessState = isCable ? 'approved' : accessState;
    onSave({
      ...device,
      name: name.trim() || device.hostname,
      accessState: finalAccess,
      downloadLimitKbps: finalAccess === 'approved' ? downKbps : 0,
      uploadLimitKbps: finalAccess === 'approved' ? upKbps : 0,
      priority,
      staticReserved,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 lg:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full lg:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl lg:rounded-2xl bg-white border border-slate-200 shadow-2xl"
      >
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm border-b border-slate-100 px-5 pt-3 pb-4">
          <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-3 lg:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900 truncate">{device.name}</h2>
              <p className="text-xs font-mono text-slate-600 mt-0.5 tabular-nums truncate">
                MAC {device.mac} · {device.ip} · {device.band}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close device settings"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-6">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5" htmlFor="device-alias">
              Device Label
            </label>
            <input
              id="device-alias"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-[#0264C8] focus:outline-none"
              placeholder="e.g. Guest Android Phone"
            />
          </div>

          {isCable ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
              <Cable className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-slate-900">Cable Connection — Auto-Allowed</p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Every wired Ethernet cable connection is automatically permitted without manual approval.
                </p>
              </div>
            </div>
          ) : (
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-2">
                Internet Permission
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAccessState('approved')}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    accessState === 'approved'
                      ? 'border-[#0264C8] bg-[#0264C8]/8 text-[#0264C8]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Allow Internet</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAccessState('blocked')}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    accessState === 'blocked'
                      ? 'border-rose-600 bg-rose-50 text-rose-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Ban className="w-4 h-4" />
                  <span>Block Internet</span>
                </button>
              </div>
            </div>
          )}

          {(accessState === 'approved' || isCable) && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-[#0264C8]" />
                  <span className="text-sm font-bold text-slate-900">Bandwidth Restriction</span>
                </div>
                <span className="text-xs font-mono text-slate-600 tabular-nums">
                  {formatKbps(downKbps)} ↓ / {formatKbps(upKbps)} ↑
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SPEED_PRESETS.map((preset) => {
                  const active = downKbps === preset.down && upKbps === preset.up;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setDownKbps(preset.down);
                        setUpKbps(preset.up);
                      }}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-slate-700">Download Max Limit</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatKbps(downKbps)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={maxDownKbps}
                  step={256}
                  value={Math.min(downKbps, maxDownKbps)}
                  onChange={(e) => setDownKbps(Number(e.target.value))}
                  className="w-full netis-slider"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-slate-700">Upload Max Limit</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatKbps(upKbps)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={maxUpKbps}
                  step={128}
                  value={Math.min(upKbps, maxUpKbps)}
                  onChange={(e) => setUpKbps(Number(e.target.value))}
                  className="w-full netis-slider"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">QoS Queue Priority</span>
                <div className="grid grid-cols-3 gap-2">
                  {(['high', 'normal', 'low'] as QosPriority[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold capitalize border transition-colors cursor-pointer ${
                        priority === p
                          ? 'border-[#0264C8] bg-[#0264C8] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-white cursor-pointer min-h-[56px]">
            <div>
              <span className="block text-sm font-semibold text-slate-900">Bind Static LAN IP ({device.ip})</span>
              <span className="block text-xs text-slate-500">
                Keep MAC {device.mac} pinned so speed &amp; internet rules always stick
              </span>
            </div>
            <input
              type="checkbox"
              checked={staticReserved}
              onChange={(e) => setStaticReserved(e.target.checked)}
              className="h-5 w-5 rounded border-slate-300 text-[#0264C8] focus:ring-[#0264C8]"
            />
          </label>
        </div>

        <div className="sticky bottom-0 bg-white border-t border-slate-100 p-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[48px] rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-2 min-h-[48px] px-6 rounded-xl bg-[#0264C8] text-sm font-semibold text-white hover:bg-[#0254A8] flex items-center justify-center gap-2 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Save Device Rule</span>
          </button>
        </div>
      </form>
    </div>
  );
};
