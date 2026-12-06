import { ConnectedDevice, RouterProfile } from '../types/netis';

export const INITIAL_ROUTER_PROFILE: RouterProfile = {
  model: 'N2v2',
  firmware: 'V1.0.1.451',
  routerIp: '192.168.1.254',
  bridgeUrl: 'http://127.0.0.1:8787',
  adminUsername: 'guest',
  adminPassword: '',
  connectionMode: 'direct',
  zeroTrustGateEnabled: true,
  autoAllowCableConnections: true,
  totalWanDownMbps: 30,
  totalWanUpMbps: 15,
  wan: {
    connectionType: 'PPPoE',
    username: '674191',
    passwordMasked: '••••••',
    mac: 'bc:62:ce:dd:f0:c0',
    ip: '10.119.219.21',
    subnet: '255.255.255.255',
    gateway: '10.138.109.1',
    primaryDns: '8.8.8.8',
    secondaryDns: '45.125.222.158',
    linkStatus: 'Connected',
  },
  lan: {
    mac: 'bc:62:ce:dd:f0:bf',
    ip: '192.168.1.254',
    subnet: '255.255.255.0',
    dhcpEnabled: true,
    dhcpStart: '192.168.1.100',
    dhcpEnd: '192.168.1.200',
  },
  wireless: {
    enabled: true,
    ssid24: 'Raihan _Bostrobitan',
    ssid5g: 'Raihan_Kabir_5G',
    password: '•••••••••••',
    securityEnabled: true,
    authType: 'WPA/WPA2-PSK',
    radioMode: 'AP',
    channel24: 1,
    channel5g: 36,
  },
};

export const INITIAL_DEVICES: ConnectedDevice[] = [];
