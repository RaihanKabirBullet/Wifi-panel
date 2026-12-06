import { Capacitor, CapacitorHttp } from '@capacitor/core';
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
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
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

// In-memory session cookie captured from native CapacitorHttp responses
let capturedSessionCookie = '';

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
  if (capturedSessionCookie) {
    headers.Cookie = capturedSessionCookie;
  }
  return headers;
}

interface HttpResult {
  status: number;
  ok: boolean;
  bodyText: string;
}

function captureCookieFromHeaders(headers: Record<string, string> | undefined): void {
  if (!headers) return;
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === 'set-cookie' && val) {
      const firstPart = val.split(';')[0]?.trim();
      if (firstPart) {
        capturedSessionCookie = firstPart;
      }
    }
  }
}

/**
 * Executes HTTP requests against the Netis N2v2 router using Android native
 * CapacitorHttp when running inside the compiled APK, bypassing WebView CORS.
 */
async function routerHttpRequest(params: {
  profile: RouterProfile;
  path: string;
  method: 'GET' | 'POST';
  body?: string;
  contentType?: string;
  timeoutMs?: number;
}): Promise<HttpResult> {
  const url = getTargetEndpoint(params.profile, params.path);
  const headers = buildHeaders(params.profile, params.contentType);
  const timeout = params.timeoutMs ?? 5000;

  if (isCapacitorNative()) {
    const res = await CapacitorHttp.request({
      url,
      method: params.method,
      headers,
      data: params.method === 'POST' ? params.body : undefined,
      connectTimeout: timeout,
      readTimeout: timeout,
      responseType: 'text',
    });

    captureCookieFromHeaders(res.headers);
    const bodyText =
      typeof res.data === 'string'
        ? res.data
        : res.data != null
          ? JSON.stringify(res.data)
          : '';

    return {
      status: res.status,
      ok: res.status >= 200 && res.status < 300,
      bodyText,
    };
  }

  // Browser fallback (used for Termux HTTP bridge or local HTTP dev)
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      method: params.method,
      headers,
      body: params.method === 'POST' ? params.body : undefined,
      credentials: 'include',
      signal: controller.signal,
    });
    const bodyText = await response.text();
    return {
      status: response.status,
      ok: response.ok,
      bodyText,
    };
  } finally {
    window.clearTimeout(timer);
  }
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
  hwaddr?: string;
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

const MAC_REGEX = /([0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i;
const IP_REGEX = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;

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

function coerceRawClient(item: unknown, bandHint?: string): RawNetisClient | null {
  if (!item) return null;
  if (typeof item === 'string') {
    const macMatch = item.match(MAC_REGEX);
    if (!macMatch) return null;
    const ipMatch = item.match(IP_REGEX);
    const parts = item.split(/[,|;\t ]+/).filter(Boolean);
    const nameCandidate = parts.find(
      (p) => !MAC_REGEX.test(p) && !IP_REGEX.test(p) && p.length > 1
    );
    return {
      mac: macMatch[0],
      ip: ipMatch?.[0],
      hostname: nameCandidate,
      band: bandHint,
    };
  }
  if (Array.isArray(item)) {
    const joined = item.map(String).join(' ');
    const macMatch = joined.match(MAC_REGEX);
    if (!macMatch) return null;
    const ipMatch = joined.match(IP_REGEX);
    const nameCandidate = item
      .map(String)
      .find((p) => !MAC_REGEX.test(p) && !IP_REGEX.test(p) && p.trim().length > 1);
    return {
      mac: macMatch[0],
      ip: ipMatch?.[0],
      hostname: nameCandidate,
      band: bandHint,
    };
  }
  if (typeof item === 'object') {
    const obj = item as RawNetisClient;
    const macVal = obj.mac || obj.mac_addr || obj.hwaddr;
    if (!macVal || !MAC_REGEX.test(macVal)) return null;
    return { ...obj, band: obj.band || bandHint };
  }
  return null;
}

function pickClientList(data: Record<string, unknown>, key: string, bandHint?: string): RawNetisClient[] {
  const val = data[key];
  let items: unknown[] = [];
  if (Array.isArray(val)) {
    items = val;
  } else if (typeof val === 'string' && val.trim()) {
    items = val.split(';').filter(Boolean);
  } else if (val && typeof val === 'object') {
    const nested = val as Record<string, unknown>;
    if (Array.isArray(nested.list)) items = nested.list;
    else if (Array.isArray(nested.data)) items = nested.data;
  }
  return items
    .map((entry) => coerceRawClient(entry, bandHint))
    .filter((entry): entry is RawNetisClient => entry !== null);
}

function extractClientArrays(data: Record<string, unknown>): {
  wl24: RawNetisClient[];
  wl5g: RawNetisClient[];
  all: RawNetisClient[];
} {
  const wl24 = [
    ...pickClientList(data, 'wl_sta_list', '2.4GHz'),
    ...pickClientList(data, 'wl24_sta_list', '2.4GHz'),
    ...pickClientList(data, 'wl_sta_24g_list', '2.4GHz'),
    ...pickClientList(data, 'sta_list', '2.4GHz'),
  ];
  const wl5g = [
    ...pickClientList(data, 'wl5g_sta_list', '5GHz'),
    ...pickClientList(data, 'wl_5g_sta_list', '5GHz'),
    ...pickClientList(data, 'wl_sta_5g_list', '5GHz'),
  ];
  const knownAll = [
    ...pickClientList(data, 'dhcp_list'),
    ...pickClientList(data, 'dhcp_lease_list'),
    ...pickClientList(data, 'dhcp_client_list'),
    ...pickClientList(data, 'dhcp_cli_list'),
    ...pickClientList(data, 'dhcp_clients'),
    ...pickClientList(data, 'arp_list'),
    ...pickClientList(data, 'host_list'),
    ...pickClientList(data, 'lan_host_list'),
    ...pickClientList(data, 'lan_clients'),
    ...pickClientList(data, 'client_list'),
    ...pickClientList(data, 'online_list'),
    ...pickClientList(data, 'online_dev_list'),
    ...pickClientList(data, 'dev_list'),
    ...wl24,
    ...wl5g,
  ];

  // Fallback scan for any firmware-specific client list key (excluding static/filter rule keys)
  const extraClients: RawNetisClient[] = [];
  for (const key of Object.keys(data)) {
    const lk = key.toLowerCase();
    if (
      (lk.includes('sta') || lk.includes('dhcp') || lk.includes('arp') || lk.includes('client') || lk.includes('host') || lk.includes('online')) &&
      !lk.includes('filter') &&
      !lk.includes('static') &&
      !lk.includes('qos') &&
      !lk.includes('rule')
    ) {
      const bandHint = lk.includes('5g') ? '5GHz' : lk.includes('wl') || lk.includes('sta') ? '2.4GHz' : undefined;
      extraClients.push(...pickClientList(data, key, bandHint));
    }
  }

  return { wl24, wl5g, all: [...knownAll, ...extraClients] };
}

function inferBand(entry: RawNetisClient, wl24Macs: Set<string>, wl5gMacs: Set<string>): BandType {
  const mac = normalizeMac(entry.mac || entry.mac_addr || entry.hwaddr || '');
  if (wl5gMacs.has(mac)) return '5GHz';
  if (wl24Macs.has(mac)) return '2.4GHz';
  const hint = `${entry.band || ''} ${entry.type || ''} ${entry.iface || ''} ${entry.mode || ''}`.toLowerCase();
  if (hint.includes('5g')) return '5GHz';
  if (hint.includes('2.4') || hint.includes('wl0') || hint.includes('wifi') || hint.includes('wireless')) return '2.4GHz';
  return 'LAN Cable';
}

function mergeRouterProfileData(
  profile: RouterProfile,
  data: Record<string, unknown>
): RouterProfile {
  const str = (key: string, fallback: string) =>
    typeof data[key] === 'string' && String(data[key]).trim() ? String(data[key]).trim() : fallback;

  const rawLink = String(
    data.link_status ?? data.wan_link_status ?? data.pppoe_status ?? data.wan_status ?? ''
  ).toLowerCase();
  const nextLinkStatus =
    rawLink === '1' || rawLink === 'connected' || rawLink === 'up'
      ? 'Connected'
      : rawLink === '0' || rawLink === 'disconnected' || rawLink === 'down'
        ? 'Disconnected'
        : profile.wan.linkStatus;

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
      linkStatus: nextLinkStatus,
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
    return [];
  }

  const wl24Macs = new Set<string>();
  const wl5gMacs = new Set<string>();
  wl24.forEach((s) => (s.mac || s.mac_addr) && wl24Macs.add(normalizeMac(s.mac || s.mac_addr || '')));
  wl5g.forEach((s) => (s.mac || s.mac_addr) && wl5gMacs.add(normalizeMac(s.mac || s.mac_addr || '')));

  const existingByMac = new Map(existingDevices.map((d) => [normalizeMac(d.mac), d]));
  const discoveredByMac = new Map<string, ConnectedDevice>();

  for (const item of all) {
    const rawMac = item.mac || item.mac_addr || item.hwaddr;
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

  return Array.from(discoveredByMac.values());
}

async function tryNetisSessionLogin(profile: RouterProfile): Promise<void> {
  if (!profile.adminUsername.trim() || !profile.adminPassword.trim()) return;
  const loginPaths = [
    '/login.cgi',
    '/cgi-bin-igd/login.cgi',
    '/cgi-bin/login.cgi',
    '/goform/login',
  ];
  const body = new URLSearchParams({
    username: profile.adminUsername,
    password: profile.adminPassword,
    user: profile.adminUsername,
    pass: profile.adminPassword,
    login_name: profile.adminUsername,
    login_pwd: profile.adminPassword,
  }).toString();

  for (const path of loginPaths) {
    try {
      const res = await routerHttpRequest({
        profile,
        path,
        method: 'POST',
        body,
        contentType: 'application/x-www-form-urlencoded',
        timeoutMs: 2500,
      });
      if (res.ok && capturedSessionCookie) {
        break;
      }
    } catch {
      // Best-effort session login probe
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
  if (isHttpsBrowserMixedContentRisk(profile)) {
    return {
      ok: false,
      devices: existingDevices,
      message: `HTTPS browser preview cannot open http://${profile.routerIp} directly. Install the Android APK (uses native CapacitorHttp) or switch to Local HTTP Bridge.`,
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
      path: '/cgi-bin-igd/netcore_get.cgi?mode_name=netcore_get&no=no',
      method: 'GET',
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
    {
      path: '/cgi-bin/skk_get.cgi',
      method: 'POST',
      body: 'mode_name=netcore_get&no=no',
    },
  ];

  const attemptErrors: string[] = [];

  for (const probe of probes) {
    try {
      const response = await routerHttpRequest({
        profile,
        path: probe.path,
        method: probe.method,
        body: probe.body,
        contentType: probe.method === 'POST' ? 'application/x-www-form-urlencoded' : undefined,
        timeoutMs: 4500,
      });

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          devices: existingDevices,
          message: `Router ${profile.routerIp} rejected authentication (HTTP ${response.status}). Check username (${profile.adminUsername}) and password.`,
        };
      }

      if (!response.ok) {
        attemptErrors.push(`${probe.path}: HTTP ${response.status}`);
        continue;
      }

      const parsed = parseNetisJson(response.bodyText);
      if (!parsed) {
        const lower = response.bodyText.toLowerCase();
        if (lower.includes('login') || lower.includes('password')) {
          attemptErrors.push(`${probe.path}: login page returned (verify password)`);
        } else {
          attemptErrors.push(`${probe.path}: non-JSON response`);
        }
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
        message: `Connected to ${profile.routerIp} (${probe.path}) — ${updatedDevices.length} live client(s) read.`,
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
        ? `Termux Bridge (${profile.bridgeUrl}) unreachable. Run "node netis-bridge.mjs" in Termux while connected to ${profile.wireless.ssid5g}.`
        : `Could not reach http://${profile.routerIp} (${attemptErrors[0] ?? 'Timeout'}). Ensure phone is connected to ${profile.wireless.ssid24} / ${profile.wireless.ssid5g} with mobile data off or Wi-Fi priority active.`,
  };
}

export async function pushPayloadsToRouter(
  profile: RouterProfile,
  payloads: NetisCgiPayload[]
): Promise<{ ok: boolean; mode: 'synced' | 'error'; message: string }> {
  if (isHttpsBrowserMixedContentRisk(profile)) {
    return {
      ok: false,
      mode: 'error',
      message: `HTTPS browser cannot send commands to http://${profile.routerIp}. Run inside the Android APK or use Local HTTP Bridge.`,
    };
  }

  await tryNetisSessionLogin(profile);

  const setEndpoints = [
    '/cgi-bin-igd/netcore_set.cgi',
    '/netcore_set.cgi',
    '/cgi-bin/netis.cgi',
    '/cgi-bin/skk_set.cgi',
  ];
  let activeSetEndpoint = setEndpoints[0];

  try {
    for (let i = 0; i < payloads.length; i++) {
      const batch = payloads[i];
      const formBody = new URLSearchParams(batch.params).toString();
      let sent = false;
      let lastStatus = 0;

      const endpointsToTry = i === 0 ? setEndpoints : [activeSetEndpoint];
      for (const ep of endpointsToTry) {
        const response = await routerHttpRequest({
          profile,
          path: ep,
          method: 'POST',
          body: formBody,
          contentType: 'application/x-www-form-urlencoded',
          timeoutMs: 5000,
        });
        lastStatus = response.status;

        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            mode: 'error',
            message: `Router authentication failed (HTTP ${response.status}). Check username and password.`,
          };
        }

        if (response.ok) {
          const lower = response.bodyText.toLowerCase();
          if (lower.includes('<html') && lower.includes('login')) {
            return {
              ok: false,
              mode: 'error',
              message: `Router redirected to login page on ${ep}. Enter the correct router password.`,
            };
          }
          activeSetEndpoint = ep;
          sent = true;
          break;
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
      message: `Applied ${payloads.length} rule batches to ${profile.routerIp} (${activeSetEndpoint}).`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Network unreachable';
    return {
      ok: false,
      mode: 'error',
      message: `Router action failed for ${profile.routerIp} (${detail}). Ensure phone is connected to ${profile.wireless.ssid5g}.`,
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
