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

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function isHttpsBrowserMixedContentRisk(profile: RouterProfile): boolean {
  if (typeof window === 'undefined') return false;
  if (isCapacitorNative()) return false;
  return window.location.protocol === 'https:' && profile.connectionMode === 'direct';
}

function getTargetEndpoint(profile: RouterProfile, cgiPath: string): string {
  if (profile.connectionMode === 'bridge') {
    const base = profile.bridgeUrl.replace(/\/$/, '');
    return `${base}/proxy${cgiPath}`;
  }
  return `http://${profile.routerIp}${cgiPath}`;
}

function buildHeaders(
  profile: RouterProfile,
  contentType?: string
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (contentType) {
    headers['Content-Type'] = contentType;
  }
  if (profile.connectionMode === 'bridge') {
    headers['X-Netis-Target'] = `http://${profile.routerIp}`;
  }
  if (profile.adminUsername.trim() && profile.adminPassword.trim()) {
    headers.Authorization = `Basic ${btoa(`${profile.adminUsername}:${profile.adminPassword}`)}`;
  }
  return headers;
}

/**
 * Generates Netis N2v2 (V1.0.1.451) /cgi-bin-igd/netcore_set.cgi batches.
 * Note: Every LAN Cable connection is automatically included in the allow list.
 */
export function buildNetisCgiPayloads(
  profile: RouterProfile,
  devices: ConnectedDevice[]
): NetisCgiPayload[] {
  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const payloads: NetisCgiPayload[] = [];

  const staticEntries = devices
    .filter((d) => d.staticReserved)
    .map((d) => `${d.mac},${d.ip},${d.name.replace(/,/g, '')}`);

  payloads.push({
    id: 'cgi-dhcp-static',
    title: 'LAN DHCP & Static MAC Bindings',
    endpoint: '/cgi-bin-igd/netcore_set.cgi',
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
    endpoint: '/cgi-bin-igd/netcore_set.cgi',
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
    endpoint: '/cgi-bin-igd/netcore_set.cgi',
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

  payloads.push({
    id: 'cgi-wireless-wan',
    title: 'Wireless SSID & PPPoE WAN Configuration',
    endpoint: '/cgi-bin-igd/netcore_set.cgi',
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
  mac_addr?: string;
  ip?: string;
  ip_addr?: string;
  host?: string;
  hostname?: string;
  name?: string;
  band?: string;
  type?: string;
  iface?: string;
  mode?: string;
}

function normalizeMac(raw: string): string {
  return raw.trim().toLowerCase().replace(/-/g, ':');
}

function parseNetisJson(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('<!') || trimmed.startsWith('<html')) {
    return null;
  }
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const cleaned = trimmed
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/^[a-zA-Z0-9_]+\s*=\s*/, '')
      .replace(/;\s*$/, '');
    try {
      return JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}

function inferBand(entry: RawNetisClient, wl24Macs: Set<string>, wl5gMacs: Set<string>): BandType {
  const mac = normalizeMac(entry.mac || entry.mac_addr || '');
  if (wl5gMacs.has(mac)) return '5GHz';
  if (wl24Macs.has(mac)) return '2.4GHz';
  const hint = `${entry.band || ''} ${entry.type || ''} ${entry.iface || ''} ${entry.mode || ''}`.toLowerCase();
  if (hint.includes('5g')) return '5GHz';
  if (hint.includes('2.4') || hint.includes('wl0') || hint.includes('wifi') || hint.includes('wireless')) return '2.4GHz';
  return 'LAN Cable';
}

function extractClientArrays(data: Record<string, unknown>): {
  wl24: RawNetisClient[];
  wl5g: RawNetisClient[];
  all: RawNetisClient[];
} {
  const pick = (key: string): RawNetisClient[] =>
    Array.isArray(data[key]) ? (data[key] as RawNetisClient[]) : [];

  const wl24 = [...pick('wl_sta_list'), ...pick('wl24_sta_list')];
  const wl5g = [...pick('wl5g_sta_list'), ...pick('wl_5g_sta_list')];
  const all = [
    ...pick('dhcp_list'),
    ...pick('arp_list'),
    ...pick('host_list'),
    ...pick('lan_host_list'),
    ...pick('client_list'),
    ...wl24,
    ...wl5g,
  ];
  return { wl24, wl5g, all };
}

function mergeRouterProfileData(
  profile: RouterProfile,
  data: Record<string, unknown>
): RouterProfile {
  const str = (key: string, fallback: string) =>
    typeof data[key] === 'string' && String(data[key]).trim() ? String(data[key]).trim() : fallback;

  return {
    ...profile,
    wan: {
      ...profile.wan,
      ip: str('wan_ip', profile.wan.ip),
      gateway: str('wan_gw', profile.wan.gateway),
      primaryDns: str('dns1', str('wan_dns1', profile.wan.primaryDns)),
      secondaryDns: str('dns2', str('wan_dns2', profile.wan.secondaryDns)),
      username: str('pppoe_user', profile.wan.username),
      mac: str('wan_mac', profile.wan.mac),
    },
    lan: {
      ...profile.lan,
      ip: str('lan_ip', profile.lan.ip),
      dhcpStart: str('dhcp_start_ip', profile.lan.dhcpStart),
      dhcpEnd: str('dhcp_end_ip', profile.lan.dhcpEnd),
    },
    wireless: {
      ...profile.wireless,
      ssid24: str('wl_ssid', profile.wireless.ssid24),
      ssid5g: str('wl5g_ssid', profile.wireless.ssid5g),
    },
  };
}

function parseNetisStateResponse(
  data: Record<string, unknown>,
  existingDevices: ConnectedDevice[],
  autoAllowCable: boolean
): ConnectedDevice[] {
  const { wl24, wl5g, all } = extractClientArrays(data);
  if (all.length === 0) {
    return existingDevices;
  }

  const wl24Macs = new Set<string>();
  const wl5gMacs = new Set<string>();
  wl24.forEach((s) => (s.mac || s.mac_addr) && wl24Macs.add(normalizeMac(s.mac || s.mac_addr || '')));
  wl5g.forEach((s) => (s.mac || s.mac_addr) && wl5gMacs.add(normalizeMac(s.mac || s.mac_addr || '')));

  const existingByMac = new Map(existingDevices.map((d) => [normalizeMac(d.mac), d]));
  const discoveredByMac = new Map<string, ConnectedDevice>();

  for (const item of all) {
    const rawMac = item.mac || item.mac_addr;
    if (!rawMac) continue;
    const mac = normalizeMac(rawMac);
    const prev = existingByMac.get(mac);
    const band = inferBand(item, wl24Macs, wl5gMacs);
    const hostname = item.hostname || item.host || item.name || prev?.hostname || 'Connected-Client';
    const isCable = band === 'LAN Cable';

    const accessState = isCable && autoAllowCable
      ? 'approved'
      : prev?.accessState ?? 'pending';

    discoveredByMac.set(mac, {
      id: prev?.id ?? `dev-${mac.replace(/:/g, '')}`,
      name: prev?.name ?? hostname,
      hostname,
      mac,
      ip: item.ip || item.ip_addr || prev?.ip || '192.168.1.x',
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

  return discoveredByMac.size > 0 ? Array.from(discoveredByMac.values()) : existingDevices;
}

async function tryNetisSessionLogin(profile: RouterProfile): Promise<void> {
  if (!profile.adminUsername.trim() || !profile.adminPassword.trim()) return;
  const loginPaths = ['/login.cgi', '/cgi-bin-igd/login.cgi'];
  const body = new URLSearchParams({
    username: profile.adminUsername,
    password: profile.adminPassword,
    user: profile.adminUsername,
    pass: profile.adminPassword,
  }).toString();

  for (const path of loginPaths) {
    try {
      await fetch(getTargetEndpoint(profile, path), {
        method: 'POST',
        headers: buildHeaders(profile, 'application/x-www-form-urlencoded'),
        body,
        credentials: 'include',
        signal: AbortSignal.timeout(2500),
      });
    } catch {
      // Best-effort cookie login probe
    }
  }
}

export async function fetchLiveClientsFromRouter(
  profile: RouterProfile,
  existingDevices: ConnectedDevice[]
): Promise<{
  ok: boolean;
  devices: ConnectedDevice[];
  updatedProfile?: RouterProfile;
  endpointUsed?: string;
  message: string;
}> {
  if (profile.connectionMode === 'staged') {
    return {
      ok: false,
      devices: existingDevices,
      message: 'Offline Policy Staging is active. To read live MACs from 192.168.1.254, use the compiled Android APK (Direct Router HTTP) or run Termux Bridge.',
    };
  }

  if (isHttpsBrowserMixedContentRisk(profile)) {
    return {
      ok: false,
      devices: existingDevices,
      message: `Chrome blocks HTTPS web pages from opening http://${profile.routerIp}. Install the GitHub Android APK (uses native HTTP) or switch to Android Termux Bridge.`,
    };
  }

  await tryNetisSessionLogin(profile);

  const probes: { path: string; method: 'POST' | 'GET'; body?: string }[] = [
    {
      path: '/cgi-bin-igd/netcore_get.cgi',
      method: 'POST',
      body: 'mode_name=netcore_get&no=no',
    },
    {
      path: '/netcore_get.cgi',
      method: 'POST',
      body: 'mode_name=netcore_get&no=no',
    },
    {
      path: '/netcore_get.cgi?mode_name=netcore_get&no=no',
      method: 'GET',
    },
    {
      path: '/cgi-bin/netis.cgi',
      method: 'POST',
      body: 'mode_name=netcore_get&no=no',
    },
  ];

  const attemptErrors: string[] = [];

  for (const probe of probes) {
    const url = getTargetEndpoint(profile, probe.path);
    try {
      const response = await fetch(url, {
        method: probe.method,
        headers: buildHeaders(
          profile,
          probe.method === 'POST' ? 'application/x-www-form-urlencoded' : undefined
        ),
        body: probe.body,
        credentials: 'include',
        signal: AbortSignal.timeout(4000),
      });

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          devices: existingDevices,
          message: `Router ${profile.routerIp} rejected login (HTTP ${response.status}). Check username (${profile.adminUsername}) and password.`,
        };
      }

      if (!response.ok) {
        attemptErrors.push(`${probe.path}: HTTP ${response.status}`);
        continue;
      }

      const rawText = await response.text();
      const parsed = parseNetisJson(rawText);
      if (!parsed) {
        attemptErrors.push(`${probe.path}: non-JSON response`);
        continue;
      }

      const updatedDevices = parseNetisStateResponse(
        parsed,
        existingDevices,
        profile.autoAllowCableConnections
      );
      const updatedProfile = mergeRouterProfileData(profile, parsed);

      return {
        ok: true,
        devices: updatedDevices,
        updatedProfile,
        endpointUsed: probe.path,
        message: `Connected to ${profile.routerIp} via ${probe.path} — ${updatedDevices.length} MACs synced.`,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unreachable';
      attemptErrors.push(`${probe.path}: ${detail}`);
    }
  }

  return {
    ok: false,
    devices: existingDevices,
    message:
      profile.connectionMode === 'bridge'
        ? `Termux Bridge (${profile.bridgeUrl}) is not responding. Run "node netis-bridge.mjs" in Termux while on ${profile.wireless.ssid5g}.`
        : `Could not reach http://${profile.routerIp} (${attemptErrors[0] ?? 'Timeout'}). Ensure phone is on ${profile.wireless.ssid24} / ${profile.wireless.ssid5g} and mobile data isn't overriding LAN routing.`,
  };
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

  if (isHttpsBrowserMixedContentRisk(profile)) {
    return {
      ok: false,
      mode: 'error',
      message: `Chrome blocks HTTPS -> http://${profile.routerIp}. Use the GitHub Android APK or Termux Bridge.`,
    };
  }

  await tryNetisSessionLogin(profile);

  const setEndpoints = ['/cgi-bin-igd/netcore_set.cgi', '/netcore_set.cgi'];
  let activeSetEndpoint = setEndpoints[0];

  try {
    // Probe which set endpoint exists with the first batch
    for (let i = 0; i < payloads.length; i++) {
      const batch = payloads[i];
      const formBody = new URLSearchParams(batch.params).toString();
      let sent = false;
      let lastStatus = 0;

      const endpointsToTry = i === 0 ? setEndpoints : [activeSetEndpoint];
      for (const ep of endpointsToTry) {
        const response = await fetch(getTargetEndpoint(profile, ep), {
          method: 'POST',
          headers: buildHeaders(profile, 'application/x-www-form-urlencoded'),
          body: formBody,
          credentials: 'include',
          signal: AbortSignal.timeout(4500),
        });
        lastStatus = response.status;
        if (response.ok) {
          activeSetEndpoint = ep;
          sent = true;
          break;
        }
        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            mode: 'error',
            message: `Router authentication failed (HTTP ${response.status}). Check username and password.`,
          };
        }
      }

      if (!sent) {
        return {
          ok: false,
          mode: 'error',
          message: `Router returned HTTP ${lastStatus} on ${batch.title}.`,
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
      message: `Could not reach ${profile.routerIp} (${detail}). Connect Android to ${profile.wireless.ssid5g}.`,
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
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const target = req.headers['x-netis-target'] || ROUTER;
  const path = req.url.replace(/^\\/proxy/, '');
  const chunks = [];
  for await (const c of req) chunks.push(c);

  try {
    const upstream = await fetch(\`\${target}\${path}\`, {
      method: req.method,
      headers: {
        ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}),
        ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
        ...(req.headers.cookie ? { Cookie: req.headers.cookie } : {}),
      },
      body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
    });
    const text = await upstream.text();
    const setCookie = upstream.headers.get('set-cookie');
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'text/plain',
      ...(setCookie ? { 'Set-Cookie': setCookie } : {}),
    });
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
