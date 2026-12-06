import {
  BandType,
  ConnectedDevice,
  NetisCgiPayload,
  RouterProfile,
} from '../types/netis';

export function formatKbps(kbps: number): string {
  if (kbps <= 0) return 'Unlimited';
  if (kbps >= 1024) {
    const mbps = kbps / 1024;
    return `${Number.isInteger(mbps) ? mbps : mbps.toFixed(1)} Mbps`;
  }
  return `${kbps} Kbps`;
}

function getTargetEndpoint(profile: RouterProfile, cgiPath: string): string {
  if (profile.connectionMode === 'bridge') {
    const base = profile.bridgeUrl.replace(/\/$/, '');
    return `${base}/proxy${cgiPath}`;
  }
  return `http://${profile.routerIp}${cgiPath}`;
}

function buildAuthHeaders(profile: RouterProfile): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Netis-Target': `http://${profile.routerIp}`,
  };
  if (profile.adminUsername.trim() && profile.adminPassword.trim()) {
    headers.Authorization = `Basic ${btoa(`${profile.adminUsername}:${profile.adminPassword}`)}`;
  }
  return headers;
}

/**
 * Generates authentic Netis N2v2 (V1.0.1.451) /netcore_set.cgi batches:
 * 1. Every LAN Cable connection is automatically allowed.
 * 2. Wi-Fi clients follow the Zero-Trust Internet Gate (whitelist until approved).
 * 3. Per-device QoS bandwidth limits.
 * 4. Wireless SSID & PPPoE WAN status.
 */
export function buildNetisCgiPayloads(
  profile: RouterProfile,
  devices: ConnectedDevice[]
): NetisCgiPayload[] {
  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const payloads: NetisCgiPayload[] = [];

  // 1. Static DHCP reservations
  const staticEntries = devices
    .filter((d) => d.staticReserved)
    .map((d) => `${d.mac},${d.ip},${d.name.replace(/,/g, '')}`);

  payloads.push({
    id: 'cgi-dhcp-static',
    title: 'LAN DHCP & Static MAC Bindings',
    endpoint: '/netcore_set.cgi',
    createdAt: now,
    synced: false,
    params: {
      mode_name: 'netcore_set',
      lan_ip: profile.lan.ip,
      lan_mask: profile.lan.subnet,
      dhcp_enable: profile.lan.dhcpEnabled ? '1' : '0',
      dhcp_start_ip: profile.lan.dhcpStart,
      dhcp_end_ip: profile.lan.dhcpEnd,
      dhcp_static_num: String(staticEntries.length),
      dhcp_static_list: staticEntries.join(';'),
    },
  });

  // 2. Internet Gate: Wired Cable Connections ALWAYS Allowed + Approved Wi-Fi Whitelist
  const allowedDevices = devices.filter(
    (d) =>
      (d.band === 'LAN Cable' && profile.autoAllowCableConnections) ||
      d.accessState === 'approved'
  );

  const allowIpEntries = allowedDevices.map(
    (d) => `${d.ip}-${d.ip},ALL,1-65535,${d.mac}`
  );
  const allowMacEntries = allowedDevices.map(
    (d) => `${d.mac},${d.name.replace(/,/g, '')}`
  );

  const deniedWifiEntries = devices
    .filter(
      (d) =>
        d.band !== 'LAN Cable' &&
        (d.accessState === 'blocked' ||
          (profile.zeroTrustGateEnabled && d.accessState === 'pending'))
    )
    .map((d) => `${d.ip}-${d.ip},ALL,1-65535,WAIT_${d.mac}`);

  payloads.push({
    id: 'cgi-access-gate',
    title: profile.zeroTrustGateEnabled
      ? `Internet Whitelist (${allowedDevices.length} allowed, Cable auto-allowed)`
      : `MAC/IP Access Control (${deniedWifiEntries.length} blocked)`,
    endpoint: '/netcore_set.cgi',
    createdAt: now,
    synced: false,
    params: {
      mode_name: 'netcore_set',
      ip_filter_enable: '1',
      ip_filter_mode: profile.zeroTrustGateEnabled ? '1' : '0',
      ip_filter_allow_list: allowIpEntries.join(';'),
      ip_filter_deny_list: deniedWifiEntries.join(';'),
      mac_filter_enable: profile.zeroTrustGateEnabled ? '1' : '0',
      mac_filter_mode: profile.zeroTrustGateEnabled ? '1' : '0',
      mac_filter_allow_list: allowMacEntries.join(';'),
    },
  });

  // 3. Per-Device QoS Bandwidth Control
  const throttledDevices = allowedDevices.filter(
    (d) => d.downloadLimitKbps > 0 || d.uploadLimitKbps > 0
  );

  const qosRules = throttledDevices.map((d, idx) => {
    const downMax =
      d.downloadLimitKbps > 0 ? d.downloadLimitKbps : profile.totalWanDownMbps * 1024;
    const upMax =
      d.uploadLimitKbps > 0 ? d.uploadLimitKbps : profile.totalWanUpMbps * 1024;
    return `${idx + 1},${d.ip},${d.ip},0,${upMax},0,${downMax},${d.priority === 'high' ? 1 : d.priority === 'normal' ? 2 : 3},${d.mac}`;
  });

  payloads.push({
    id: 'cgi-qos-bandwidth',
    title: `Per-Device Bandwidth Control (${throttledDevices.length} active limits)`,
    endpoint: '/netcore_set.cgi',
    createdAt: now,
    synced: false,
    params: {
      mode_name: 'netcore_set',
      qos_enable: throttledDevices.length > 0 ? '1' : '0',
      qos_up_bw: String(profile.totalWanUpMbps * 1024),
      qos_down_bw: String(profile.totalWanDownMbps * 1024),
      qos_rule_num: String(qosRules.length),
      qos_rule_list: qosRules.join(';'),
    },
  });

  // 4. Wireless & PPPoE WAN Settings
  payloads.push({
    id: 'cgi-wireless-wan',
    title: 'Wireless SSID & PPPoE WAN Configuration',
    endpoint: '/netcore_set.cgi',
    createdAt: now,
    synced: false,
    params: {
      mode_name: 'netcore_set',
      wl_enable: profile.wireless.enabled ? '1' : '0',
      wl_ssid: profile.wireless.ssid24,
      wl5g_ssid: profile.wireless.ssid5g,
      wl_channel: String(profile.wireless.channel24),
      wl5g_channel: String(profile.wireless.channel5g),
      wl_sec_mode: profile.wireless.securityEnabled ? 'WPAPSKWPA2PSK' : 'NONE',
      conntype: profile.wan.connectionType === 'PPPoE' ? '3' : '1',
      pppoe_user: profile.wan.username,
      wan_action: profile.wan.linkStatus === 'Connected' ? 'connect' : 'disconnect',
    },
  });

  return payloads;
}

interface RawNetisClient {
  mac?: string;
  ip?: string;
  host?: string;
  hostname?: string;
  name?: string;
  band?: string;
  type?: string;
  iface?: string;
}

function normalizeMac(raw: string): string {
  return raw.trim().toLowerCase().replace(/-/g, ':');
}

function inferBand(entry: RawNetisClient, wl24Macs: Set<string>, wl5gMacs: Set<string>): BandType {
  const mac = normalizeMac(entry.mac || '');
  if (wl5gMacs.has(mac)) return '5GHz';
  if (wl24Macs.has(mac)) return '2.4GHz';
  const hint = `${entry.band || ''} ${entry.type || ''} ${entry.iface || ''}`.toLowerCase();
  if (hint.includes('5g')) return '5GHz';
  if (hint.includes('2.4') || hint.includes('wl0') || hint.includes('wifi')) return '2.4GHz';
  return 'LAN Cable';
}

function parseNetisStateResponse(
  rawText: string,
  existingDevices: ConnectedDevice[],
  autoAllowCable: boolean
): ConnectedDevice[] {
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    // Some Netis builds return JS object literals or trailing commas
    const cleaned = rawText
      .trim()
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/^[a-zA-Z0-9_]+\s*=\s*/, '')
      .replace(/;\s*$/, '');
    data = JSON.parse(cleaned) as Record<string, unknown>;
  }

  if (!data || typeof data !== 'object') {
    return existingDevices;
  }

  const wl24Macs = new Set<string>();
  const wl5gMacs = new Set<string>();

  const sta24 = Array.isArray(data.wl_sta_list) ? (data.wl_sta_list as RawNetisClient[]) : [];
  const sta5g = Array.isArray(data.wl5g_sta_list) ? (data.wl5g_sta_list as RawNetisClient[]) : [];
  sta24.forEach((s) => s.mac && wl24Macs.add(normalizeMac(s.mac)));
  sta5g.forEach((s) => s.mac && wl5gMacs.add(normalizeMac(s.mac)));

  const dhcpList = Array.isArray(data.dhcp_list) ? (data.dhcp_list as RawNetisClient[]) : [];
  const arpList = Array.isArray(data.arp_list) ? (data.arp_list as RawNetisClient[]) : [];
  const mergedRaw = [...dhcpList, ...arpList, ...sta24, ...sta5g];

  if (mergedRaw.length === 0) {
    return existingDevices;
  }

  const existingByMac = new Map(
    existingDevices.map((d) => [normalizeMac(d.mac), d])
  );
  const discoveredByMac = new Map<string, ConnectedDevice>();

  for (const item of mergedRaw) {
    if (!item.mac) continue;
    const mac = normalizeMac(item.mac);
    const prev = existingByMac.get(mac);
    const band = inferBand(item, wl24Macs, wl5gMacs);
    const hostname = item.hostname || item.host || item.name || prev?.hostname || 'Connected-Client';

    // Cable connections are always auto-allowed
    const isCable = band === 'LAN Cable';
    const accessState = isCable && autoAllowCable
      ? 'approved'
      : prev?.accessState ?? 'pending';

    discoveredByMac.set(mac, {
      id: prev?.id ?? `dev-${mac.replace(/:/g, '')}`,
      name: prev?.name ?? hostname,
      hostname,
      mac,
      ip: item.ip || prev?.ip || '192.168.1.x',
      band,
      category: prev?.category ?? (isCable ? 'iot' : 'phone'),
      accessState,
      downloadLimitKbps: prev?.downloadLimitKbps ?? 0,
      uploadLimitKbps: prev?.uploadLimitKbps ?? 0,
      priority: prev?.priority ?? 'normal',
      liveDownKbps: prev?.liveDownKbps ?? 0,
      liveUpKbps: prev?.liveUpKbps ?? 0,
      connectedSince: prev?.connectedSince ?? 'Live now',
      staticReserved: prev?.staticReserved ?? isCable,
    });
  }

  return Array.from(discoveredByMac.values());
}

export async function fetchLiveClientsFromRouter(
  profile: RouterProfile,
  existingDevices: ConnectedDevice[]
): Promise<{
  ok: boolean;
  devices: ConnectedDevice[];
  message: string;
}> {
  if (profile.connectionMode === 'staged') {
    return {
      ok: false,
      devices: existingDevices,
      message: 'Switch connection mode to Direct LAN HTTP or Android Bridge to poll live MACs from 192.168.1.254.',
    };
  }

  const url = getTargetEndpoint(profile, '/netcore_get.cgi?mode_name=netcore_get');
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: buildAuthHeaders(profile),
      signal: AbortSignal.timeout(4500),
    });

    if (!response.ok) {
      return {
        ok: false,
        devices: existingDevices,
        message: `Router responded HTTP ${response.status}. Verify username (${profile.adminUsername}) and password.`,
      };
    }

    const bodyText = await response.text();
    const updatedDevices = parseNetisStateResponse(
      bodyText,
      existingDevices,
      profile.autoAllowCableConnections
    );

    return {
      ok: true,
      devices: updatedDevices,
      message: `Polled ${updatedDevices.length} connected MAC addresses from ${profile.routerIp}.`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Network unreachable';
    return {
      ok: false,
      devices: existingDevices,
      message: `Cannot reach ${url} (${detail}). Connect Android to ${profile.wireless.ssid5g} or use the Android APK / Termux Bridge.`,
    };
  }
}

export async function pushPayloadsToRouter(
  profile: RouterProfile,
  payloads: NetisCgiPayload[]
): Promise<{ ok: boolean; mode: 'synced' | 'staged' | 'error'; message: string }> {
  if (profile.connectionMode === 'staged') {
    return {
      ok: true,
      mode: 'staged',
      message: `${payloads.length} Netis N2v2 rule batches staged locally.`,
    };
  }

  try {
    const authHeaders = buildAuthHeaders(profile);

    for (const batch of payloads) {
      const url = getTargetEndpoint(profile, batch.endpoint);
      const formBody = new URLSearchParams(batch.params).toString();
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...authHeaders,
        },
        body: formBody,
        signal: AbortSignal.timeout(4500),
      });

      if (!response.ok) {
        return {
          ok: false,
          mode: 'error',
          message: `Router returned HTTP ${response.status} on ${batch.title}. Check router username/password.`,
        };
      }
    }

    return {
      ok: true,
      mode: 'synced',
      message: `Applied ${payloads.length} Netis N2v2 configurations to ${profile.routerIp}.`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Network unreachable';
    return {
      ok: false,
      mode: 'error',
      message: `Could not reach ${profile.routerIp} (${detail}). Make sure you are on ${profile.wireless.ssid24} / ${profile.wireless.ssid5g} using the GitHub Android APK or Termux Bridge.`,
    };
  }
}

export function generateAndroidBridgeScript(routerIp: string): string {
  return `// netis-bridge.mjs — Run in Termux on Android: pkg install nodejs && node netis-bridge.mjs
import http from 'node:http';

const ROUTER = 'http://${routerIp}';
const PORT = 8787;

http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Netis-Target');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const target = req.headers['x-netis-target'] || ROUTER;
  const path = req.url.replace(/^\\/proxy/, '');
  const chunks = [];
  for await (const c of req) chunks.push(c);

  try {
    const upstream = await fetch(\`\${target}\${path}\`, {
      method: req.method,
      headers: {
        'Content-Type': req.headers['content-type'] || 'application/x-www-form-urlencoded',
        ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
      },
      body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'text/plain' });
    res.end(text);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err.message }));
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(\`Netis N2v2 Android Bridge listening on http://127.0.0.1:\${PORT} -> \${ROUTER}\`);
});
`;
}
