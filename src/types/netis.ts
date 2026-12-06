export type AccessState = 'pending' | 'approved' | 'blocked';

export type BandType = '2.4GHz' | '5GHz' | 'LAN Cable';

export type DeviceCategory = 'phone' | 'laptop' | 'tv' | 'iot' | 'unknown';

export type QosPriority = 'high' | 'normal' | 'low';

export type ConnectionMode = 'direct' | 'bridge' | 'staged';

export interface ConnectedDevice {
  id: string;
  name: string;
  hostname: string;
  mac: string;
  ip: string;
  band: BandType;
  category: DeviceCategory;
  accessState: AccessState;
  downloadLimitKbps: number; // 0 = Unlimited
  uploadLimitKbps: number;   // 0 = Unlimited
  priority: QosPriority;
  liveDownKbps: number;
  liveUpKbps: number;
  connectedSince: string;
  staticReserved: boolean;
}

export interface RouterProfile {
  model: string;
  firmware: string;
  routerIp: string;
  bridgeUrl: string;
  adminUsername: string;
  adminPassword: string;
  connectionMode: ConnectionMode;
  zeroTrustGateEnabled: boolean;
  autoAllowCableConnections: boolean;
  totalWanDownMbps: number;
  totalWanUpMbps: number;
  wan: {
    connectionType: 'PPPoE' | 'DHCP' | 'Static IP';
    username: string;
    passwordMasked: string;
    mac: string;
    ip: string;
    subnet: string;
    gateway: string;
    primaryDns: string;
    secondaryDns: string;
    linkStatus: 'Connected' | 'Disconnected';
  };
  lan: {
    mac: string;
    ip: string;
    subnet: string;
    dhcpEnabled: boolean;
    dhcpStart: string;
    dhcpEnd: string;
  };
  wireless: {
    enabled: boolean;
    ssid24: string;
    ssid5g: string;
    password: string;
    securityEnabled: boolean;
    authType: string;
    radioMode: string;
    channel24: number;
    channel5g: number;
  };
}

export interface NetisCgiPayload {
  id: string;
  title: string;
  endpoint: string;
  params: Record<string, string>;
  createdAt: string;
  synced: boolean;
}

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'success' | 'error' | 'staged';
  message: string;
  lastSyncedAt: string | null;
}
