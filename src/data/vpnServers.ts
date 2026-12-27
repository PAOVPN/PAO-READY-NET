export type VpnProtocol = 'VLESS' | 'VMess' | 'Shadowsocks' | 'SSH WS' | 'SlowDNS' | 'ZiVPN UDP';

export type JsonProtocolKey = 'vless' | 'vmess' | 'shadowsocks' | 'ssh' | 'slowdns' | 'zivpn';

export type ConnectionState = 'DISCONNECTED' | 'CONNECTING' | 'VERIFYING' | 'CONNECTED';

export interface ServerNode {
  id: string;
  name: string;
  countryCode: string;
  countryName: string;
  protocol: VpnProtocol;
  protocolKey: JsonProtocolKey;
  badgeLabel: string;
  port: number;
  subtitle: string;
  pingMs: number;
  host: string;
  uuid?: string;
  username?: string;
  password?: string;
  proxyHost?: string;
  proxyPort?: number;
  payload?: string;
  dnsResolver?: string;
  dnsMode?: string;
  nameserver?: string;
  obfs?: string;
  portRange?: string;
  sni?: string;
  wsHost?: string;
  path?: string;
  publicKey?: string;
  transport?: string;
  security?: string;
  flow?: string;
  fingerprint?: string;
  shortId?: string;
  alpn?: string;
  alterId?: number;
  vmessSecurity?: string;
  encryption?: string;
  cipher?: string;
  allowInsecure?: boolean;
  info: string;
  isProtected: boolean;
  isCustom?: boolean;
  expiresAt?: string;
  adminNote?: string;
  lockedDeviceId?: string;
}

export interface RemoteServerConfigPayload {
  version: string;
  announcement: string;
  updatedAt: string;
  servers: Array<{
    id?: string;
    name: string;
    country?: string;
    countryCode?: string;
    countryName?: string;
    network?: string;
    config?: string;
    protocol?: string;
    host?: string;
    port?: number;
    uuid?: string;
    username?: string;
    password?: string;
    proxyHost?: string;
    proxyPort?: number;
    payload?: string;
    dnsResolver?: string;
    dns?: string;
    dnsIp?: string;
    resolver?: string;
    dnsMode?: string;
    mode?: string;
    nameserver?: string;
    ns?: string;
    nsDomain?: string;
    domain?: string;
    obfs?: string;
    obfsPassword?: string;
    obfuscation?: string;
    portRange?: string;
    ports?: string;
    port_range?: string;
    sni?: string;
    wsHost?: string;
    path?: string;
    publicKey?: string;
    pubkey?: string;
    pbk?: string;
    transport?: string;
    security?: string;
    flow?: string;
    fingerprint?: string;
    shortId?: string;
    alpn?: string;
    alterId?: number;
    vmessSecurity?: string;
    encryption?: string;
    cipher?: string;
    allowInsecure?: boolean;
    info?: string;
    pingMs?: number;
    isProtected?: boolean;
    expiresAt?: string;
    lockedDeviceId?: string;
  }>;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'CORE' | 'SLOWDNS' | 'ZIVPN' | 'WARN' | 'OK';
  message: string;
}

// Default subscription URL placeholder — replace with your own raw JSON, URI list, or Base64 subscription link
export const DEFAULT_UPDATE_URL =
  'https://raw.githubusercontent.com/PAOVPN/PAO-V2ray/main/servers.json';

export const DEFAULT_VERSION = 'v4';

export const DEFAULT_ANNOUNCEMENT =
  'No servers loaded • Tap Update Servers or Import VIP Config';

export const PROTOCOL_FILTERS: Array<{ value: 'All' | VpnProtocol; label: string }> = [
  { value: 'All', label: 'All' },
  { value: 'VLESS', label: 'VLESS' },
  { value: 'VMess', label: 'VMess' },
  { value: 'Shadowsocks', label: 'Shadowsocks (SS)' },
  { value: 'SSH WS', label: 'SSH WS' },
  { value: 'SlowDNS', label: 'SlowDNS' },
  { value: 'ZiVPN UDP', label: 'ZiVPN UDP' },
];

export const PROTOCOL_META: Record<
  JsonProtocolKey,
  { protocol: VpnProtocol; badgeLabel: string; filterLabel: string }
> = {
  vless: { protocol: 'VLESS', badgeLabel: 'VLESS', filterLabel: 'VLESS' },
  vmess: { protocol: 'VMess', badgeLabel: 'VMESS', filterLabel: 'VMess' },
  shadowsocks: {
    protocol: 'Shadowsocks',
    badgeLabel: 'SS',
    filterLabel: 'Shadowsocks (SS)',
  },
  ssh: {
    protocol: 'SSH WS',
    badgeLabel: 'SSH',
    filterLabel: 'SSH WS',
  },
  slowdns: {
    protocol: 'SlowDNS',
    badgeLabel: 'SLOWDNS',
    filterLabel: 'SlowDNS',
  },
  zivpn: {
    protocol: 'ZiVPN UDP',
    badgeLabel: 'ZIVPN',
    filterLabel: 'ZiVPN UDP',
  },
};

export const EMPTY_SERVERS_PAYLOAD: RemoteServerConfigPayload = {
  version: DEFAULT_VERSION,
  announcement: DEFAULT_ANNOUNCEMENT,
  updatedAt: '',
  servers: [],
};

export function formatSyncTimestamp(date: Date = new Date()): string {
  return date.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function normalizeProtocolKey(rawProto?: string): JsonProtocolKey | null {
  const lower = (rawProto || '').trim().toLowerCase();
  if (lower === 'vless') return 'vless';
  if (lower === 'vmess') return 'vmess';
  if (lower === 'ss' || lower === 'shadowsocks') return 'shadowsocks';
  if (
    lower === 'ssh' ||
    lower === 'ssh-ws' ||
    lower === 'sshws' ||
    lower === 'ssh_ws' ||
    lower === 'ssh ws' ||
    lower === 'ssh-ssl' ||
    lower === 'ssh-payload'
  ) {
    return 'ssh';
  }
  if (
    lower === 'slowdns' ||
    lower === 'dnstt' ||
    lower === 'dns' ||
    lower === 'slow_dns' ||
    lower === 'slow-dns'
  ) {
    return 'slowdns';
  }
  if (
    lower === 'zivpn' ||
    lower === 'zivpn-udp' ||
    lower === 'zivpn_udp' ||
    lower === 'zivpn udp' ||
    lower === 'udp-zivpn' ||
    lower === 'udp_zivpn' ||
    lower === 'hysteria' ||
    lower === 'hysteria1' ||
    lower === 'hy'
  ) {
    return 'zivpn';
  }
  return null;
}

export function normalizeZiVpnPortSpec(raw?: string): { primaryPort: number; spec: string; isRange: boolean } {
  const clean = (raw || '').trim();
  if (!clean) return { primaryPort: 5667, spec: '5667', isRange: false };
  const segments: Array<{ start: number; text: string; isRange: boolean }> = [];
  for (const rawSeg of clean.split(',')) {
    const token = rawSeg.trim().replace(/:/g, '-');
    if (!token) continue;
    if (token.includes('-')) {
      const [a, b] = token.split('-');
      const start = Number(a.trim());
      const end = Number(b.trim());
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end <= 65535 && start <= end) {
        segments.push({ start, text: `${start}-${end}`, isRange: true });
      }
    } else {
      const single = Number(token);
      if (Number.isInteger(single) && single >= 1 && single <= 65535) {
        segments.push({ start: single, text: String(single), isRange: false });
      }
    }
  }
  if (segments.length === 0) return { primaryPort: 5667, spec: '5667', isRange: false };
  return {
    primaryPort: segments[0].start,
    spec: segments.map((s) => s.text).join(','),
    isRange: segments.some((s) => s.isRange) || segments.length > 1,
  };
}

export function isValidZiVpnPortSpec(raw?: string): boolean {
  const clean = (raw || '').trim();
  if (!clean) return false;
  const partsList = clean.split(',');
  if (partsList.length === 0) return false;
  return partsList.every((rawSeg) => {
    const token = rawSeg.trim().replace(/:/g, '-');
    if (!token) return false;
    if (token.includes('-')) {
      const parts = token.split('-');
      if (parts.length !== 2) return false;
      const start = Number(parts[0].trim());
      const end = Number(parts[1].trim());
      return Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end <= 65535 && start <= end;
    }
    const single = Number(token);
    return Number.isInteger(single) && single >= 1 && single <= 65535;
  });
}

export function normalizeSlowDnsMode(rawMode?: string, rawResolver = ''): 'udp' | 'doh' | 'dot' {
  const lower = (rawMode || '').trim().toLowerCase();
  if (lower === 'doh' || lower === 'https') return 'doh';
  if (lower === 'dot' || lower === 'tls') return 'dot';
  if (lower === 'udp') return 'udp';
  const r = rawResolver.trim().toLowerCase();
  if (r.startsWith('https://') || r.startsWith('http://')) return 'doh';
  if (r.endsWith(':853')) return 'dot';
  return 'udp';
}

export function extractPortFromDnsResolver(resolver: string, mode: string): number {
  const clean = resolver.trim();
  if (clean.toLowerCase().startsWith('https://')) {
    const afterScheme = clean.slice(8).split('/')[0];
    const colon = afterScheme.lastIndexOf(':');
    if (colon > 0) {
      const p = Number(afterScheme.slice(colon + 1));
      if (Number.isInteger(p) && p >= 1 && p <= 65535) return p;
    }
    return 443;
  }
  if (clean.toLowerCase().startsWith('http://')) {
    return 80;
  }
  if (clean.startsWith('[')) {
    const close = clean.indexOf(']');
    if (close > 0 && close + 1 < clean.length && clean[close + 1] === ':') {
      const p = Number(clean.slice(close + 2));
      if (Number.isInteger(p) && p >= 1 && p <= 65535) return p;
    }
  } else {
    const firstColon = clean.indexOf(':');
    const lastColon = clean.lastIndexOf(':');
    if (lastColon > 0 && firstColon === lastColon) {
      const p = Number(clean.slice(lastColon + 1));
      if (Number.isInteger(p) && p >= 1 && p <= 65535) return p;
    }
  }
  if (mode === 'doh') return 443;
  if (mode === 'dot') return 853;
  return 53;
}

export function isSupportedProtocol(value?: string): value is VpnProtocol {
  return (
    value === 'VLESS' ||
    value === 'VMess' ||
    value === 'Shadowsocks' ||
    value === 'SSH WS' ||
    value === 'SlowDNS' ||
    value === 'ZiVPN UDP'
  );
}

export async function mapRemotePayloadToServersAsync(
  payload: RemoteServerConfigPayload,
  isCustom = false,
  currentDeviceId = ''
): Promise<{ nodes: ServerNode[]; lastError?: string }> {
  const nodes: ServerNode[] = [];
  let lastError: string | undefined;

  for (let idx = 0; idx < payload.servers.length; idx++) {
    const item = payload.servers[idx];
    const rawConfig = item.config?.trim();
    if (rawConfig && /^paovip(1:|\/\/)/i.test(rawConfig)) {
      const vipRes = await importVipConfig(rawConfig, currentDeviceId);
      if (!vipRes.ok) {
        lastError = vipRes.error;
        continue;
      }
      const itemExpiry = item.expiresAt?.trim() || undefined;
      if (itemExpiry && isDateExpired(itemExpiry)) {
        lastError = `This VIP Config expired on ${itemExpiry}`;
        continue;
      }
      const itemLockedDevice = item.lockedDeviceId?.trim().toUpperCase() || undefined;
      if (itemLockedDevice && itemLockedDevice !== currentDeviceId.trim().toUpperCase()) {
        lastError = `This VIP Config is locked to Device ID ${itemLockedDevice} (Your ID: ${currentDeviceId})`;
        continue;
      }
      vipRes.result.servers.forEach((vipNode, vipIdx) => {
        const resolvedName =
          item.name?.trim() && item.name.trim() !== 'Unnamed Server'
            ? item.name.trim()
            : vipNode.name;
        const code = detectCountryCode(
          `${item.country || ''} ${resolvedName}`,
          vipNode.host,
          item.countryCode || vipNode.countryCode
        );
        const subtitleText = item.network?.trim() || item.info?.trim() || vipNode.subtitle;
        const baseId =
          item.id ||
          `${isCustom ? 'custom' : vipNode.protocolKey}-${code || 'un'}-${Date.now()}-${idx}`;
        const nodeId = vipRes.result.servers.length === 1 ? baseId : `${baseId}-${vipIdx}`;
        nodes.push({
          ...vipNode,
          id: nodeId,
          name: resolvedName,
          countryCode: code,
          countryName: item.countryName || (code || 'UN').toUpperCase(),
          subtitle: subtitleText,
          info: subtitleText,
          pingMs: item.pingMs ?? vipNode.pingMs,
          isProtected: true,
          isCustom,
          expiresAt: itemExpiry || vipNode.expiresAt,
          lockedDeviceId: itemLockedDevice || vipNode.lockedDeviceId,
        });
      });
      continue;
    }

    const mappedSingle = mapRemotePayloadToServers(
      {
        version: payload.version,
        announcement: payload.announcement,
        updatedAt: payload.updatedAt,
        servers: [item],
      },
      isCustom
    );
    nodes.push(...mappedSingle);
  }

  return { nodes, lastError };
}

export function mapRemotePayloadToServers(
  payload: RemoteServerConfigPayload,
  isCustom = false
): ServerNode[] {
  return payload.servers.flatMap<ServerNode>((item, idx) => {
    const rawConfig = item.config?.trim();
    if (rawConfig) {
      const parsed = parseShareUri(rawConfig);
      if (!parsed.ok) return [];
      const resolvedName = item.name?.trim() || parsed.node.name;
      const code = detectCountryCode(
        `${item.country || ''} ${resolvedName}`,
        parsed.node.host,
        item.countryCode || parsed.node.countryCode
      );
      const subtitleText = item.network?.trim() || item.info?.trim() || parsed.node.subtitle;
      return [
        {
          ...parsed.node,
          id: item.id || `${isCustom ? 'custom' : parsed.node.protocolKey}-${code || 'un'}-${Date.now()}-${idx}`,
          name: resolvedName,
          countryCode: code,
          countryName: item.countryName || (code || 'UN').toUpperCase(),
          subtitle: subtitleText,
          info: subtitleText,
          pingMs: item.pingMs ?? parsed.node.pingMs,
          isProtected: item.isProtected ?? parsed.node.isProtected,
          isCustom,
          expiresAt: item.expiresAt?.trim() || parsed.node.expiresAt,
          lockedDeviceId: item.lockedDeviceId?.trim().toUpperCase() || parsed.node.lockedDeviceId,
        },
      ];
    }

    const key = normalizeProtocolKey(item.protocol);
    if (!key) return [];
    const meta = PROTOCOL_META[key];

    if (key === 'slowdns') {
      const ns = (item.nameserver || item.ns || item.nsDomain || item.domain || item.sni || item.host || '').trim();
      const resolver = (
        item.dnsResolver ||
        item.dns ||
        item.dnsIp ||
        item.resolver ||
        item.proxyHost ||
        item.host ||
        ''
      ).trim();
      if (!ns || !resolver) return [];
      const mode = normalizeSlowDnsMode(item.dnsMode || item.mode, resolver);
      const validPort = extractPortFromDnsResolver(resolver, mode);
      const pubKey = (item.publicKey || item.pubkey || item.pbk || '').trim() || undefined;
      const resolvedName = item.name || `SlowDNS ${ns}`;
      const code = detectCountryCode(resolvedName, ns, item.countryCode);
      const subtitleText = item.info || `SlowDNS • ${mode.toUpperCase()} • ${resolver}`;
      return [
        {
          id: item.id || `${isCustom ? 'custom' : key}-${code || 'un'}-${Date.now()}-${idx}`,
          name: resolvedName,
          countryCode: code,
          countryName: item.countryName || (code || 'UN').toUpperCase(),
          protocol: meta.protocol,
          protocolKey: key,
          badgeLabel: meta.badgeLabel,
          port: validPort,
          subtitle: subtitleText,
          pingMs: item.pingMs ?? 0,
          host: ns,
          username: item.username?.trim() || undefined,
          password: item.password,
          dnsResolver: resolver,
          dnsMode: mode,
          nameserver: ns,
          publicKey: pubKey,
          info: subtitleText,
          isProtected: item.isProtected ?? false,
          isCustom,
          expiresAt: item.expiresAt?.trim() || undefined,
          lockedDeviceId: item.lockedDeviceId?.trim().toUpperCase() || undefined,
        },
      ];
    }

    if (key === 'zivpn') {
      const host = (item.host || '').trim();
      if (!host) return [];
      const rawSpec = (item.portRange || item.ports || item.port_range || (item.port ? String(item.port) : '5667')).trim();
      const { primaryPort, spec, isRange } = normalizeZiVpnPortSpec(rawSpec);
      const obfs = (item.obfs || item.obfsPassword || item.obfuscation || '').trim() || undefined;
      const resolvedName = item.name || `ZiVPN ${host}`;
      const code = detectCountryCode(resolvedName, host, item.countryCode);
      const subtitleText = item.info || `ZiVPN UDP • :${spec}${obfs ? ` • obfs=${obfs}` : ''}`;
      return [
        {
          id: item.id || `${isCustom ? 'custom' : key}-${code || 'un'}-${Date.now()}-${idx}`,
          name: resolvedName,
          countryCode: code,
          countryName: item.countryName || (code || 'UN').toUpperCase(),
          protocol: meta.protocol,
          protocolKey: key,
          badgeLabel: meta.badgeLabel,
          port: primaryPort,
          portRange: isRange ? spec : undefined,
          subtitle: subtitleText,
          pingMs: item.pingMs ?? 0,
          host,
          password: item.password,
          obfs,
          info: subtitleText,
          isProtected: item.isProtected ?? false,
          isCustom,
          expiresAt: item.expiresAt?.trim() || undefined,
          lockedDeviceId: item.lockedDeviceId?.trim().toUpperCase() || undefined,
        },
      ];
    }

    const host = (item.host || '').trim();
    const port = Number(item.port);
    if (!host || port < 1 || port > 65535) {
      return [];
    }

    const validPort = Math.min(65535, Math.max(1, port || 443));
    const resolvedName = item.name || `${meta.badgeLabel} ${host}`;
    const code = detectCountryCode(resolvedName, host, item.countryCode);
    const subtitleText =
      item.info ||
      (key === 'ssh' && item.proxyHost
        ? `SSH WS • :${validPort} via ${item.proxyHost.trim()}:${item.proxyPort ?? validPort}`
        : `${meta.protocol} • :${validPort}`);
    return [
      {
        id: item.id || `${isCustom ? 'custom' : key}-${code || 'un'}-${Date.now()}-${idx}`,
        name: resolvedName,
        countryCode: code,
        countryName: item.countryName || (code || 'UN').toUpperCase(),
        protocol: meta.protocol,
        protocolKey: key,
        badgeLabel: meta.badgeLabel,
        port: validPort,
        subtitle: subtitleText,
        pingMs: item.pingMs ?? 0,
        host,
        uuid: item.uuid?.trim(),
        username: item.username?.trim(),
        password: item.password,
        proxyHost: item.proxyHost?.trim(),
        proxyPort: item.proxyPort,
        payload: item.payload,
        sni: item.sni?.trim(),
        wsHost: item.wsHost?.trim(),
        path: item.path?.trim(),
        publicKey: item.publicKey?.trim(),
        transport: item.transport?.trim().toLowerCase(),
        security: item.security?.trim().toLowerCase(),
        flow: item.flow?.trim(),
        fingerprint: item.fingerprint?.trim(),
        shortId: item.shortId?.trim(),
        alpn: item.alpn?.trim(),
        alterId: item.alterId ?? 0,
        vmessSecurity: item.vmessSecurity?.trim(),
        encryption: item.encryption?.trim(),
        cipher: item.cipher?.trim(),
        allowInsecure: item.allowInsecure ?? false,
        info: subtitleText,
        isProtected: item.isProtected ?? false,
        isCustom,
        expiresAt: item.expiresAt?.trim() || undefined,
        lockedDeviceId: item.lockedDeviceId?.trim().toUpperCase() || undefined,
      },
    ];
  });
}

function encodeBase64UrlUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Flexible(input: string): string {
  const clean = input.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean.padEnd(clean.length + ((4 - (clean.length % 4)) % 4), '=');
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function exportLockedConfig(node: ServerNode): string {
  const payload = JSON.stringify({
    ...node,
    isProtected: true,
    isCustom: true,
  });
  return `paolock://${encodeBase64UrlUtf8(payload)}`;
}

const DEVICE_ID_STORAGE_KEY = 'pao_vpn_web_device_id';
const ADMIN_PASSWORD_SALT = 'PAO-ADMIN-SALT-2026:';
const ADMIN_PASSWORD_SHA256_HEX =
  '47a828f287e479a12f1ecbb16e8de607bcc8296db033c0c9d04c9965765d3573';
const VIP_CRYPTO_SECRET = 'PAO-V2RAY-NET-LOCK-V1-2026';
const PAOVIP_PREFIX = 'PAOVIP1:';

export function getOrCreateWebDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^PAO-[0-9A-F]{4}-[0-9A-F]{4}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(4);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 4; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join('');
    const formatted = `PAO-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, formatted);
    return formatted;
  } catch {
    return 'PAO-8F2A-19C4';
  }
}

async function sha256Buffer(input: string): Promise<ArrayBuffer> {
  const data = new TextEncoder().encode(input);
  return crypto.subtle.digest('SHA-256', data);
}

export async function verifyAdminPassword(candidate: string): Promise<boolean> {
  const clean = candidate.trim();
  if (!clean) return false;
  const digest = new Uint8Array(await sha256Buffer(`${ADMIN_PASSWORD_SALT}${clean}`));
  const hex = Array.from(digest)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (hex.length !== ADMIN_PASSWORD_SHA256_HEX.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) {
    diff |= hex.charCodeAt(i) ^ ADMIN_PASSWORD_SHA256_HEX.charCodeAt(i);
  }
  return diff === 0;
}

export interface VipCountdownStatus {
  text: string;
  isExpired: boolean;
  isExpiringSoon: boolean;
}

export function parseExpiryMillis(rawDate?: string): number | null {
  const clean = (rawDate || '').trim();
  if (!clean) return null;
  const slashNorm = clean.replace(/\//g, '-');
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(slashNorm)
    ? `${slashNorm}T23:59:59.999`
    : slashNorm.replace(' ', 'T');
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? null : parsed;
}

export function isDateExpired(rawDate?: string): boolean {
  const parsed = parseExpiryMillis(rawDate);
  if (parsed === null) return false;
  return Date.now() > parsed;
}

export function formatVipExpirationCountdown(
  rawDate?: string,
  nowMillis: number = Date.now()
): VipCountdownStatus | null {
  const clean = (rawDate || '').trim();
  if (!clean) return null;
  const targetMs = parseExpiryMillis(clean);
  if (targetMs === null) {
    return {
      text: `VIP Expires on: ${clean}`,
      isExpired: false,
      isExpiringSoon: false,
    };
  }
  const diff = targetMs - nowMillis;
  if (diff <= 0) {
    return {
      text: `VIP Expired (${clean})`,
      isExpired: true,
      isExpiringSoon: true,
    };
  }
  const totalMinutes = Math.max(1, Math.floor(diff / 60_000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  return {
    text: `VIP Expires in: ${days}d ${hours}h ${minutes}m`,
    isExpired: false,
    isExpiringSoon: diff < 24 * 3_600_000,
  };
}

async function deriveVipAesKey(usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const rawKey = await sha256Buffer(VIP_CRYPTO_SECRET);
  return crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, [usage]);
}

export interface VipConfigEnvelope {
  format: string;
  targetDeviceId?: string;
  expiresAt?: string;
  adminNote?: string;
  createdAt: number;
  servers: ServerNode[];
}

export interface VipImportResult {
  servers: ServerNode[];
  targetDeviceId?: string;
  expiresAt?: string;
  adminNote?: string;
}

export async function exportVipConfig(
  nodes: ServerNode[],
  targetDeviceId?: string,
  expiresAt?: string,
  adminNote?: string
): Promise<string> {
  if (!nodes.length) {
    throw new Error('Select at least one server to export');
  }
  const cleanDevice = targetDeviceId?.trim().toUpperCase() || undefined;
  const cleanExpiry = expiresAt?.trim() || undefined;
  const cleanNote = adminNote?.trim() || undefined;

  const sanitizedServers = nodes.map((node) => ({
    ...node,
    isProtected: true,
    isCustom: true,
    expiresAt: cleanExpiry || node.expiresAt,
    adminNote: cleanNote || node.adminNote,
    lockedDeviceId: cleanDevice || node.lockedDeviceId,
  }));

  const envelope: VipConfigEnvelope = {
    format: 'PAO_VIP_V1',
    targetDeviceId: cleanDevice,
    expiresAt: cleanExpiry,
    adminNote: cleanNote,
    createdAt: Date.now(),
    servers: sanitizedServers,
  };

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveVipAesKey('encrypt');
  const encoded = new TextEncoder().encode(JSON.stringify(envelope));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
  );
  const combined = new Uint8Array(iv.length + ciphertext.length);
  combined.set(iv, 0);
  combined.set(ciphertext, iv.length);

  let bin = '';
  combined.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return `${PAOVIP_PREFIX}${btoa(bin)}`;
}

export function exportStandardShareUri(node: ServerNode): string {
  const enc = (v: string) => encodeURIComponent(v);
  switch (node.protocolKey) {
    case 'vless': {
      const p = new URLSearchParams();
      p.set('encryption', node.encryption || 'none');
      p.set('security', node.security || 'none');
      p.set('type', node.transport || 'tcp');
      if (node.wsHost) p.set('host', node.wsHost);
      if (node.sni) p.set('sni', node.sni);
      if (node.path) p.set('path', node.path);
      if (node.fingerprint) p.set('fp', node.fingerprint);
      if (node.publicKey) p.set('pbk', node.publicKey);
      if (node.shortId) p.set('sid', node.shortId);
      if (node.flow) p.set('flow', node.flow);
      if (node.alpn) p.set('alpn', node.alpn);
      if (node.allowInsecure) p.set('allowInsecure', '1');
      return `vless://${enc(node.uuid || '')}@${node.host}:${node.port}?${p.toString()}#${enc(node.name)}`;
    }
    case 'vmess': {
      const obj: Record<string, string> = {
        v: '2',
        ps: node.name,
        add: node.host,
        port: String(node.port),
        id: node.uuid || '',
        aid: String(node.alterId ?? 0),
        scy: node.vmessSecurity || 'auto',
        net: node.transport || 'tcp',
        type: 'none',
        host: node.wsHost || '',
        path: node.path || '',
        tls: node.security === 'tls' ? 'tls' : '',
      };
      if (node.sni) obj.sni = node.sni;
      if (node.fingerprint) obj.fp = node.fingerprint;
      if (node.alpn) obj.alpn = node.alpn;
      if (node.allowInsecure) obj.allowInsecure = '1';
      const bytes = new TextEncoder().encode(JSON.stringify(obj));
      let bin = '';
      bytes.forEach((b) => {
        bin += String.fromCharCode(b);
      });
      return `vmess://${btoa(bin)}`;
    }
    case 'shadowsocks': {
      const method = node.cipher || 'aes-256-gcm';
      const rawPass = node.password || '';
      const cred =
        rawPass.includes(':') && rawPass.startsWith(`${method}:`)
          ? rawPass
          : `${method}:${rawPass.includes(':') ? rawPass.split(':').slice(1).join(':') : rawPass}`;
      return `ss://${encodeBase64UrlUtf8(cred)}@${node.host}:${node.port}#${enc(node.name)}`;
    }
    case 'ssh': {
      const user = enc(node.username || 'root');
      const pass = enc(node.password || '');
      const p = new URLSearchParams();
      if (node.proxyHost) p.set('proxy', `${node.proxyHost}:${node.proxyPort || node.port}`);
      if (node.sni) p.set('sni', node.sni);
      if (node.security) p.set('security', node.security);
      if (node.transport) p.set('type', node.transport);
      if (node.payload) p.set('payload', node.payload);
      const q = p.toString();
      return `ssh://${user}:${pass}@${node.host}:${node.port}${q ? `?${q}` : ''}#${enc(node.name)}`;
    }
    case 'slowdns': {
      const ns = node.nameserver || node.host;
      const resolver = node.dnsResolver || '1.1.1.1:53';
      const mode = node.dnsMode || 'udp';
      const p = new URLSearchParams();
      p.set('dns', resolver);
      p.set('mode', mode);
      if (node.publicKey) p.set('pubkey', node.publicKey);
      if (node.username) p.set('user', node.username);
      if (node.password) p.set('pass', node.password);
      return `slowdns://${enc(ns)}?${p.toString()}#${enc(node.name)}`;
    }
    case 'zivpn': {
      const pass = enc(node.password || '');
      const portSpec = node.portRange || String(node.port || 5667);
      const obfs = (node.obfs || '').trim();
      const p = new URLSearchParams();
      if (obfs) p.set('obfs', obfs);
      if (portSpec.includes('-') || portSpec.includes(',')) p.set('ports', portSpec);
      const qs = p.toString();
      return `zivpn://${pass}@${node.host}:${node.port}${qs ? `?${qs}` : ''}#${enc(node.name)}`;
    }
  }
}

export async function exportConfigForDialog(
  node: ServerNode,
  locked: boolean,
  targetDeviceId?: string,
  expiresAt?: string
): Promise<string> {
  const cleanDevice = targetDeviceId?.trim().toUpperCase() || undefined;
  const cleanExpiry = expiresAt?.trim() || undefined;
  if (locked) {
    return exportVipConfig([node], cleanDevice, cleanExpiry);
  }
  if (!cleanDevice && !cleanExpiry) {
    return exportStandardShareUri(node);
  }
  const code = detectCountryCode(node.name, node.host, node.countryCode);
  const item: RemoteServerConfigPayload['servers'][number] = {
    id: node.id,
    name: node.name,
    countryCode: code,
    countryName: (code || 'UN').toUpperCase(),
    protocol: node.protocolKey,
    host: node.host,
    port: node.port,
    ...(node.uuid ? { uuid: node.uuid } : {}),
    ...(node.username ? { username: node.username } : {}),
    ...(node.password ? { password: node.password } : {}),
    ...(node.proxyHost ? { proxyHost: node.proxyHost } : {}),
    ...(node.proxyPort ? { proxyPort: node.proxyPort } : {}),
    ...(node.payload ? { payload: node.payload } : {}),
    ...(node.dnsResolver ? { dnsResolver: node.dnsResolver } : {}),
    ...(node.dnsMode ? { dnsMode: node.dnsMode } : {}),
    ...(node.nameserver ? { nameserver: node.nameserver } : {}),
    ...(node.sni ? { sni: node.sni } : {}),
    ...(node.wsHost ? { wsHost: node.wsHost } : {}),
    ...(node.path ? { path: node.path } : {}),
    ...(node.publicKey ? { publicKey: node.publicKey } : {}),
    ...(node.transport ? { transport: node.transport } : {}),
    ...(node.security ? { security: node.security } : {}),
    ...(node.flow ? { flow: node.flow } : {}),
    ...(node.fingerprint ? { fingerprint: node.fingerprint } : {}),
    ...(node.shortId ? { shortId: node.shortId } : {}),
    ...(node.alpn ? { alpn: node.alpn } : {}),
    ...(node.alterId ? { alterId: node.alterId } : {}),
    ...(node.vmessSecurity ? { vmessSecurity: node.vmessSecurity } : {}),
    ...(node.encryption ? { encryption: node.encryption } : {}),
    ...(node.cipher ? { cipher: node.cipher } : {}),
    ...(node.allowInsecure ? { allowInsecure: node.allowInsecure } : {}),
    info: node.subtitle,
    pingMs: node.pingMs,
    isProtected: false,
    ...(cleanExpiry ? { expiresAt: cleanExpiry } : {}),
    ...(cleanDevice ? { lockedDeviceId: cleanDevice } : {}),
  };
  return JSON.stringify(item, null, 2);
}

export async function importVipConfig(
  rawContent: string,
  currentDeviceId: string
): Promise<{ ok: true; result: VipImportResult } | { ok: false; error: string }> {
  const trimmed = rawContent.trim();
  if (!trimmed) {
    return { ok: false, error: 'VIP config file or text is empty' };
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('paovip1:') || lower.startsWith('paovip://')) {
    try {
      const prefixLen = lower.startsWith('paovip1:') ? 8 : 9;
      const b64 = trimmed
        .slice(prefixLen)
        .trim()
        .replace(/-/g, '+')
        .replace(/_/g, '/');
      const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=');
      const bin = atob(padded);
      const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
      if (bytes.length <= 12) {
        return { ok: false, error: 'Corrupted encrypted VIP config payload' };
      }
      const iv = bytes.slice(0, 12);
      const ciphertext = bytes.slice(12);
      const key = await deriveVipAesKey('decrypt');
      const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
      const envelope = JSON.parse(new TextDecoder().decode(decrypted)) as VipConfigEnvelope;

      const targetId = envelope.targetDeviceId?.trim().toUpperCase() || undefined;
      if (targetId && targetId !== currentDeviceId.trim().toUpperCase()) {
        return {
          ok: false,
          error: `This VIP Config is locked to Device ID ${targetId} (Your ID: ${currentDeviceId})`,
        };
      }

      const expiry = envelope.expiresAt?.trim() || undefined;
      if (expiry && isDateExpired(expiry)) {
        return { ok: false, error: `This VIP Config expired on ${expiry}` };
      }

      const note = envelope.adminNote?.trim() || undefined;
      const stamp = Date.now();
      const imported: ServerNode[] = [];
      (envelope.servers || []).forEach((n, idx) => {
        const protoKey = normalizeProtocolKey(n.protocolKey || n.protocol);
        if (!protoKey) return;
        const meta = PROTOCOL_META[protoKey];
        const sub = n.subtitle || n.info || `${meta.protocol} • :${n.port}`;
        imported.push({
          ...n,
          id: `vip-${stamp}-${idx}`,
          protocol: meta.protocol,
          protocolKey: protoKey,
          badgeLabel: n.badgeLabel || meta.badgeLabel,
          subtitle: sub,
          info: n.info || sub,
          isProtected: true,
          isCustom: true,
          expiresAt: expiry || n.expiresAt,
          adminNote: note || n.adminNote,
          lockedDeviceId: targetId || n.lockedDeviceId,
        });
      });

      if (!imported.length) {
        return { ok: false, error: 'VIP Config contains 0 valid servers' };
      }

      return {
        ok: true,
        result: {
          servers: imported,
          targetDeviceId: targetId,
          expiresAt: expiry,
          adminNote: note,
        },
      };
    } catch {
      return { ok: false, error: 'Failed to decrypt VIP config (invalid file or key)' };
    }
  }

  const fallback = importConfigText(trimmed, true, 'vip');
  if (!fallback.ok) {
    return fallback;
  }
  for (const n of fallback.nodes) {
    if (
      n.lockedDeviceId &&
      n.lockedDeviceId.trim().toUpperCase() !== currentDeviceId.trim().toUpperCase()
    ) {
      return {
        ok: false,
        error: `This VIP Config is locked to Device ID ${n.lockedDeviceId}`,
      };
    }
    if (n.expiresAt && isDateExpired(n.expiresAt)) {
      return { ok: false, error: `This VIP Config expired on ${n.expiresAt}` };
    }
  }
  return {
    ok: true,
    result: {
      servers: fallback.nodes.map((n) => ({ ...n, isCustom: true })),
    },
  };
}

function extractFlagEmojiCountryCode(text: string): string | null {
  const cps = Array.from(text).map((ch) => ch.codePointAt(0) ?? 0);
  for (let i = 0; i < cps.length - 1; i++) {
    const cp1 = cps[i];
    const cp2 = cps[i + 1];
    if (cp1 >= 0x1f1e6 && cp1 <= 0x1f1ff && cp2 >= 0x1f1e6 && cp2 <= 0x1f1ff) {
      const c1 = String.fromCharCode(97 + (cp1 - 0x1f1e6));
      const c2 = String.fromCharCode(97 + (cp2 - 0x1f1e6));
      return `${c1}${c2}`;
    }
  }
  return null;
}

const COUNTRY_KEYWORD_MAP: Array<[string, string]> = [
  ['myanmar', 'mm'],
  ['burma', 'mm'],
  ['yangon', 'mm'],
  ['mandalay', 'mm'],
  ['thailand', 'th'],
  ['thai', 'th'],
  ['bangkok', 'th'],
  ['singapore', 'sg'],
  ['united states', 'us'],
  ['america', 'us'],
  ['los angeles', 'us'],
  ['new york', 'us'],
  ['japan', 'jp'],
  ['tokyo', 'jp'],
  ['osaka', 'jp'],
  ['united kingdom', 'gb'],
  ['britain', 'gb'],
  ['england', 'gb'],
  ['london', 'gb'],
  ['korea', 'kr'],
  ['seoul', 'kr'],
  ['indonesia', 'id'],
  ['jakarta', 'id'],
  ['hong kong', 'hk'],
  ['hongkong', 'hk'],
  ['taiwan', 'tw'],
  ['taipei', 'tw'],
  ['malaysia', 'my'],
  ['vietnam', 'vn'],
  ['hanoi', 'vn'],
  ['germany', 'de'],
  ['frankfurt', 'de'],
  ['france', 'fr'],
  ['paris', 'fr'],
  ['netherlands', 'nl'],
  ['amsterdam', 'nl'],
  ['india', 'in'],
  ['mumbai', 'in'],
  ['australia', 'au'],
  ['sydney', 'au'],
  ['canada', 'ca'],
  ['toronto', 'ca'],
  ['finland', 'fi'],
  ['helsinki', 'fi'],
  ['philippines', 'ph'],
  ['manila', 'ph'],
  ['cambodia', 'kh'],
  ['laos', 'la'],
];

const COUNTRY_TOKEN_MAP: Record<string, string> = {
  mm: 'mm',
  mmr: 'mm',
  th: 'th',
  tha: 'th',
  bkk: 'th',
  sg: 'sg',
  sgp: 'sg',
  us: 'us',
  usa: 'us',
  jp: 'jp',
  jpn: 'jp',
  gb: 'gb',
  uk: 'gb',
  gbr: 'gb',
  kr: 'kr',
  kor: 'kr',
  id: 'id',
  idn: 'id',
  hk: 'hk',
  hkg: 'hk',
  tw: 'tw',
  twn: 'tw',
  my: 'my',
  mys: 'my',
  vn: 'vn',
  vnm: 'vn',
  de: 'de',
  deu: 'de',
  fr: 'fr',
  fra: 'fr',
  nl: 'nl',
  nld: 'nl',
  in: 'in',
  ind: 'in',
  au: 'au',
  aus: 'au',
  ca: 'ca',
  can: 'ca',
  fi: 'fi',
  fin: 'fi',
  ph: 'ph',
  phl: 'ph',
  kh: 'kh',
  la: 'la',
};

function detectCountryFromText(text: string): string | null {
  const lower = text.trim().toLowerCase();
  if (!lower) return null;

  for (const [kw, code] of COUNTRY_KEYWORD_MAP) {
    if (lower.includes(kw)) return code;
  }

  const tokens = lower.split(/[^a-z]+/).filter(Boolean);
  for (const tok of tokens) {
    if (COUNTRY_TOKEN_MAP[tok]) {
      return COUNTRY_TOKEN_MAP[tok];
    }
  }
  return null;
}

export function detectCountryCode(
  name: string,
  host = '',
  explicitCode?: string
): string {
  const fromEmoji = extractFlagEmojiCountryCode(name);
  if (fromEmoji) return fromEmoji;

  const fromName = detectCountryFromText(name);
  if (fromName) return fromName;

  const cleanExplicit = (explicitCode || '').trim().toLowerCase();
  if (/^[a-z]{2}$/.test(cleanExplicit)) {
    return cleanExplicit === 'uk' ? 'gb' : cleanExplicit;
  }

  return detectCountryFromText(host) || '';
}

export function countryCodeToFlagEmoji(countryCode?: string): string {
  const raw = (countryCode || '').trim().toLowerCase();
  const normalized = raw === 'uk' ? 'gb' : raw;
  if (!/^[a-z]{2}$/.test(normalized)) {
    return '🌐';
  }
  return String.fromCodePoint(
    0x1f1e6 + (normalized.charCodeAt(0) - 97),
    0x1f1e6 + (normalized.charCodeAt(1) - 97)
  );
}

function inferCountryCode(name: string, host: string): string {
  return detectCountryCode(name, host);
}

function splitUriParts(raw: string, defaultPort: number) {
  const afterScheme = raw.slice(raw.indexOf('://') + 3);
  const fragIdx = afterScheme.indexOf('#');
  const beforeFrag = fragIdx >= 0 ? afterScheme.substring(0, fragIdx) : afterScheme;
  const fragment = fragIdx >= 0 ? decodeURIComponent(afterScheme.substring(fragIdx + 1)) : '';
  const queryIdx = beforeFrag.indexOf('?');
  const authority = queryIdx >= 0 ? beforeFrag.substring(0, queryIdx) : beforeFrag;
  const rawQuery = queryIdx >= 0 ? beforeFrag.substring(queryIdx + 1) : '';
  const params = new URLSearchParams(rawQuery);
  const atIdx = authority.lastIndexOf('@');
  const userInfo = atIdx >= 0 ? decodeURIComponent(authority.substring(0, atIdx)) : '';
  const hostPort = (atIdx >= 0 ? authority.substring(atIdx + 1) : authority).split('/')[0];

  let host = hostPort;
  let port = defaultPort;
  if (hostPort.startsWith('[')) {
    const closeBracket = hostPort.indexOf(']');
    host = hostPort.substring(1, closeBracket);
    const portPart = hostPort.substring(closeBracket + 1).replace(/^:/, '');
    if (portPart) {
      const p = Number(portPart);
      if (Number.isInteger(p) && p >= 1 && p <= 65535) {
        port = p;
      } else {
        port = -1;
      }
    }
  } else {
    const colon = hostPort.lastIndexOf(':');
    if (colon > 0) {
      host = hostPort.substring(0, colon);
      const p = Number(hostPort.substring(colon + 1));
      if (Number.isInteger(p) && p >= 1 && p <= 65535) {
        port = p;
      } else {
        port = -1;
      }
    }
  }
  return { userInfo, host: host.trim(), port, params, fragment: fragment.trim() };
}

export function parseShareUri(
  rawInput: string
): { ok: true; node: ServerNode } | { ok: false; error: string } {
  const raw = rawInput.trim();
  if (!raw) {
    return { ok: false, error: 'Clipboard / URI is empty' };
  }

  try {
    const lower = raw.toLowerCase();

    if (lower.startsWith('paolock://')) {
      const decoded = decodeBase64Flexible(raw.slice(10));
      const parsed = JSON.parse(decoded) as ServerNode;
      if (!parsed.host) return { ok: false, error: 'Corrupted paolock:// payload' };
      const key = normalizeProtocolKey(parsed.protocolKey || parsed.protocol);
      if (!key) {
        return {
          ok: false,
          error: 'Unsupported protocol in paolock:// (only VLESS, VMess, Shadowsocks, SSH WS, SlowDNS, ZiVPN UDP supported)',
        };
      }
      const meta = PROTOCOL_META[key];
      return {
        ok: true,
        node: {
          ...parsed,
          id: `custom-${Date.now()}`,
          protocol: meta.protocol,
          protocolKey: key,
          badgeLabel: meta.badgeLabel,
          isProtected: true,
          isCustom: true,
        },
      };
    }

    if (lower.startsWith('vless://')) {
      const { userInfo: uuid, host, port, params, fragment } = splitUriParts(raw, 443);
      if (!host || !uuid) return { ok: false, error: 'Missing host or UUID in vless:// URI' };
      if (port < 1 || port > 65535) return { ok: false, error: 'Port must be between 1 and 65535' };
      const remark = fragment || `VLESS ${host}:${port}`;
      const rawType = (params.get('type') || 'tcp').toLowerCase();
      const network = rawType === 'websocket' ? 'ws' : rawType === 'raw' ? 'tcp' : rawType;
      const pbk = params.get('pbk') || undefined;
      const security =
        (
          params.get('security') ||
          (pbk ? 'reality' : [443, 2053, 2083, 2087, 2096, 8443].includes(port) ? 'tls' : 'none')
        ).toLowerCase();
      const wsHost = params.get('host') || undefined;
      const sni = params.get('sni') || wsHost || undefined;
      const path = params.get('path') || params.get('serviceName') || undefined;
      const flow = params.get('flow') || undefined;
      const fingerprint = params.get('fp') || undefined;
      const shortId = params.get('sid') || undefined;
      const alpn = params.get('alpn') || undefined;
      const encryption = params.get('encryption') || 'none';
      const allowInsecure =
        params.get('allowInsecure') === '1' ||
        params.get('allowInsecure') === 'true' ||
        params.get('insecure') === '1';
      const country = inferCountryCode(remark, host);
      return {
        ok: true,
        node: {
          id: `custom-${Date.now()}`,
          name: remark,
          countryCode: country,
          countryName: country.toUpperCase(),
          protocol: 'VLESS',
          protocolKey: 'vless',
          badgeLabel: 'VLESS',
          port,
          host,
          uuid,
          sni,
          wsHost,
          path,
          publicKey: pbk,
          flow,
          fingerprint,
          shortId,
          alpn,
          encryption,
          allowInsecure,
          transport: network,
          security,
          subtitle: `VLESS • ${network.toUpperCase()} / ${security.toUpperCase()} • :${port}`,
          info: `VLESS • ${network.toUpperCase()} / ${security.toUpperCase()} • :${port}`,
          pingMs: 0,
          isProtected: false,
          isCustom: true,
        },
      };
    }

    if (lower.startsWith('vmess://')) {
      const after = raw.slice(8).trim();
      const encoded = after.split('#')[0];
      const fallbackRemark = after.includes('#') ? decodeURIComponent(after.split('#')[1] || '') : '';
      const decoded = decodeBase64Flexible(encoded);
      const obj = JSON.parse(decoded) as Record<string, string | number | undefined>;
      const host = String(obj.add || '').trim();
      const uuid = String(obj.id || '').trim();
      const port = Number(obj.port);
      if (!host || !uuid) return { ok: false, error: 'Missing add/id in vmess:// JSON' };
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return { ok: false, error: 'Port must be between 1 and 65535' };
      }
      const remark = String(obj.ps || fallbackRemark || `VMess ${host}:${port}`);
      const rawNet = String(obj.net || 'tcp').toLowerCase();
      const network = rawNet === 'websocket' ? 'ws' : rawNet;
      const security = obj.tls === 'tls' || obj.tls === 1 || obj.tls === '1' ? 'tls' : 'none';
      const wsHost = obj.host ? String(obj.host) : undefined;
      const sni = obj.sni ? String(obj.sni) : wsHost;
      const path = obj.path ? String(obj.path) : undefined;
      const fingerprint = obj.fp ? String(obj.fp) : undefined;
      const alpn = obj.alpn ? String(obj.alpn) : undefined;
      const alterId = Number(obj.aid ?? obj.alterId ?? 0) || 0;
      const vmessSecurity = String(obj.scy || obj.security || 'auto');
      const allowInsecure = obj.allowInsecure === 1 || obj.allowInsecure === '1' || obj.allowInsecure === 'true';
      const country = inferCountryCode(remark, host);
      return {
        ok: true,
        node: {
          id: `custom-${Date.now()}`,
          name: remark,
          countryCode: country,
          countryName: country.toUpperCase(),
          protocol: 'VMess',
          protocolKey: 'vmess',
          badgeLabel: 'VMESS',
          port,
          host,
          uuid,
          sni,
          wsHost,
          path,
          fingerprint,
          alpn,
          alterId,
          vmessSecurity,
          allowInsecure,
          transport: network,
          security,
          subtitle: `VMess • ${network.toUpperCase()} / ${security.toUpperCase()} • :${port}`,
          info: `VMess • ${network.toUpperCase()} / ${security.toUpperCase()} • :${port}`,
          pingMs: 0,
          isProtected: false,
          isCustom: true,
        },
      };
    }

    if (lower.startsWith('ss://')) {
      const body = raw.slice(5);
      const [mainAndQuery, rawFrag] = body.split('#', 2);
      const remark = rawFrag ? decodeURIComponent(rawFrag) : '';
      const mainPart = mainAndQuery.split('?')[0];
      let cred = '';
      let hostPort = '';
      if (mainPart.includes('@')) {
        const atIdx = mainPart.lastIndexOf('@');
        const left = mainPart.slice(0, atIdx);
        const right = mainPart.slice(atIdx + 1);
        const decLeft = decodeURIComponent(left);
        cred = decLeft.includes(':') ? decLeft : decodeBase64Flexible(left);
        hostPort = right;
      } else {
        const decoded = decodeBase64Flexible(mainPart);
        const atIdx = decoded.lastIndexOf('@');
        if (atIdx <= 0) return { ok: false, error: 'Invalid ss:// URI format' };
        cred = decoded.slice(0, atIdx);
        hostPort = decoded.slice(atIdx + 1);
      }
      const cleanHp = hostPort.split('/')[0];
      const lastColon = cleanHp.lastIndexOf(':');
      if (lastColon <= 0) return { ok: false, error: 'Invalid host:port in ss:// URI' };
      const host = cleanHp.slice(0, lastColon).replace(/^\[|\]$/g, '');
      const port = Number(cleanHp.slice(lastColon + 1));
      if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
        return { ok: false, error: 'Invalid host or port (1-65535) in ss:// URI' };
      }
      const colonIdx = cred.indexOf(':');
      const method = colonIdx > 0 ? cred.slice(0, colonIdx).trim() : 'aes-256-gcm';
      const secret = colonIdx > 0 ? cred.slice(colonIdx + 1) : cred;
      const name = remark || `SS ${host}:${port}`;
      const country = inferCountryCode(name, host);
      return {
        ok: true,
        node: {
          id: `custom-${Date.now()}`,
          name,
          countryCode: country,
          countryName: country.toUpperCase(),
          protocol: 'Shadowsocks',
          protocolKey: 'shadowsocks',
          badgeLabel: 'SS',
          port,
          host,
          password: `${method}:${secret}`,
          cipher: method,
          subtitle: `Shadowsocks • ${method} • :${port}`,
          info: `Shadowsocks • ${method} • :${port}`,
          pingMs: 0,
          isProtected: false,
          isCustom: true,
        },
      };
    }

    if (lower.startsWith('ssh://')) {
      const { userInfo, host, port, params, fragment } = splitUriParts(raw, 22);
      if (!host) return { ok: false, error: 'Missing host in ssh:// URI' };
      if (port < 1 || port > 65535) {
        return { ok: false, error: 'Invalid port in ssh:// URI (must be 1-65535)' };
      }

      const colonIdx = userInfo.indexOf(':');
      const username = (colonIdx >= 0 ? userInfo.slice(0, colonIdx) : userInfo).trim() || 'root';
      const password = colonIdx >= 0 ? userInfo.slice(colonIdx + 1) : '';

      const proxyParam = params.get('proxy')?.trim();
      let proxyHost = params.get('proxyHost')?.trim() || undefined;
      const rawProxyPort = Number(params.get('proxyPort'));
      let proxyPort =
        Number.isInteger(rawProxyPort) && rawProxyPort >= 1 && rawProxyPort <= 65535
          ? rawProxyPort
          : undefined;
      if (proxyParam) {
        const colon = proxyParam.lastIndexOf(':');
        if (colon > 0) {
          proxyHost = proxyParam.slice(0, colon).trim();
          const pp = Number(proxyParam.slice(colon + 1));
          if (Number.isInteger(pp) && pp >= 1 && pp <= 65535) {
            proxyPort = pp;
          }
        } else {
          proxyHost = proxyParam;
        }
      }

      const sni = params.get('sni')?.trim() || undefined;
      const payload = params.get('payload') || undefined;
      const rawSec = params.get('security')?.trim().toLowerCase();
      const tlsParam = params.get('tls');
      const security =
        rawSec ||
        ((tlsParam === '1' || tlsParam?.toLowerCase() === 'true' || port === 443) &&
        sni &&
        !payload
          ? 'tls'
          : 'none');
      const transport =
        params.get('type')?.trim().toLowerCase() ||
        params.get('transport')?.trim().toLowerCase() ||
        (security === 'tls' ? 'ssl' : 'ws');

      const remark = fragment || `SSH WS ${host}:${port}`;
      const country = inferCountryCode(remark, host);
      const sub = proxyHost
        ? `SSH WS • :${port} via ${proxyHost}:${proxyPort ?? port}`
        : `SSH WS • :${port}`;

      return {
        ok: true,
        node: {
          id: `custom-${Date.now()}`,
          name: remark,
          countryCode: country,
          countryName: country.toUpperCase(),
          protocol: 'SSH WS',
          protocolKey: 'ssh',
          badgeLabel: 'SSH',
          port,
          host,
          username,
          password,
          proxyHost,
          proxyPort,
          payload,
          sni,
          transport,
          security,
          subtitle: sub,
          info: sub,
          pingMs: 0,
          isProtected: false,
          isCustom: true,
        },
      };
    }

    if (lower.startsWith('slowdns://') || lower.startsWith('dnstt://')) {
      const afterScheme = raw.slice(raw.indexOf('://') + 3).trim();
      const beforeFrag = afterScheme.split('#')[0];
      const rawFrag = afterScheme.includes('#') ? decodeURIComponent(afterScheme.slice(afterScheme.indexOf('#') + 1)) : '';

      if (!beforeFrag.includes('?') && !beforeFrag.includes('@') && !beforeFrag.includes('.')) {
        try {
          const decoded = decodeBase64Flexible(beforeFrag);
          if (decoded.trim().startsWith('{')) {
            const obj = JSON.parse(decoded) as Record<string, unknown>;
            const ns = String(obj.ns || obj.nameserver || obj.domain || obj.host || '').trim();
            const resolver = String(obj.dns || obj.dnsResolver || obj.dnsIp || obj.resolver || '1.1.1.1:53').trim();
            const pubKey = String(obj.pubkey || obj.publicKey || obj.pbk || '').trim();
            if (!ns || !pubKey) {
              return { ok: false, error: 'Missing nameserver or pubkey in slowdns:// JSON' };
            }
            const mode = normalizeSlowDnsMode(String(obj.mode || obj.dnsMode || ''), resolver);
            const resolvedPort = extractPortFromDnsResolver(resolver, mode);
            const remark = String(obj.ps || obj.name || obj.remark || rawFrag || `SlowDNS ${ns}`).trim();
            const country = inferCountryCode(remark, ns);
            return {
              ok: true,
              node: {
                id: `custom-${Date.now()}`,
                name: remark,
                countryCode: country,
                countryName: country.toUpperCase(),
                protocol: 'SlowDNS',
                protocolKey: 'slowdns',
                badgeLabel: 'SLOWDNS',
                port: resolvedPort,
                host: ns,
                username: String(obj.user || obj.username || '').trim() || undefined,
                password: obj.pass !== undefined ? String(obj.pass) : obj.password !== undefined ? String(obj.password) : undefined,
                dnsResolver: resolver,
                dnsMode: mode,
                nameserver: ns,
                publicKey: pubKey,
                subtitle: `SlowDNS • ${mode.toUpperCase()} • ${resolver}`,
                info: `SlowDNS • ${mode.toUpperCase()} • ${resolver}`,
                pingMs: 0,
                isProtected: false,
                isCustom: true,
              },
            };
          }
        } catch {
          // Fall through to URL-style parser
        }
      }

      const { userInfo, host: parsedHost, params, fragment } = splitUriParts(raw, 53);
      const ns =
        params.get('ns')?.trim() ||
        params.get('nameserver')?.trim() ||
        params.get('domain')?.trim() ||
        parsedHost;
      if (!ns) return { ok: false, error: 'Missing nameserver in slowdns:// URI' };

      let resolver =
        params.get('dns')?.trim() ||
        params.get('dnsResolver')?.trim() ||
        params.get('resolver')?.trim() ||
        params.get('dnsIp')?.trim() ||
        (params.get('ns')?.trim() && parsedHost ? parsedHost : '1.1.1.1:53');

      const dnsPortParam = Number(params.get('port'));
      if (
        Number.isInteger(dnsPortParam) &&
        dnsPortParam >= 1 &&
        dnsPortParam <= 65535 &&
        !resolver.includes(':') &&
        !resolver.toLowerCase().startsWith('http')
      ) {
        resolver = `${resolver}:${dnsPortParam}`;
      }

      const mode = normalizeSlowDnsMode(
        params.get('mode') || params.get('dnsMode') || params.get('type') || undefined,
        resolver
      );

      let pubKey =
        params.get('pubkey')?.trim() ||
        params.get('publicKey')?.trim() ||
        params.get('pbk')?.trim() ||
        params.get('key')?.trim() ||
        '';

      let username = params.get('user')?.trim() || params.get('username')?.trim() || undefined;
      let password = params.get('pass') ?? params.get('password') ?? undefined;

      if (userInfo) {
        if (userInfo.includes(':')) {
          const colonIdx = userInfo.indexOf(':');
          if (!username) username = userInfo.slice(0, colonIdx).trim() || undefined;
          if (password === undefined) password = userInfo.slice(colonIdx + 1);
        } else if (!pubKey && userInfo.length >= 32) {
          pubKey = userInfo.trim();
        } else if (!username) {
          username = userInfo.trim();
        }
      }

      if (!pubKey) {
        return { ok: false, error: 'Missing public key (pubkey=) in slowdns:// URI' };
      }

      const resolvedPort = extractPortFromDnsResolver(resolver, mode);
      const remark = fragment || `SlowDNS ${ns}`;
      const country = inferCountryCode(remark, ns);
      return {
        ok: true,
        node: {
          id: `custom-${Date.now()}`,
          name: remark,
          countryCode: country,
          countryName: country.toUpperCase(),
          protocol: 'SlowDNS',
          protocolKey: 'slowdns',
          badgeLabel: 'SLOWDNS',
          port: resolvedPort,
          host: ns,
          username,
          password,
          dnsResolver: resolver,
          dnsMode: mode,
          nameserver: ns,
          publicKey: pubKey,
          subtitle: `SlowDNS • ${mode.toUpperCase()} • ${resolver}`,
          info: `SlowDNS • ${mode.toUpperCase()} • ${resolver}`,
          pingMs: 0,
          isProtected: false,
          isCustom: true,
        },
      };
    }

    if (
      lower.startsWith('zivpn://') ||
      lower.startsWith('hysteria://') ||
      lower.startsWith('udp://')
    ) {
      const { userInfo, host, port, params, fragment } = splitUriParts(raw, 5667);
      const cleanHost = host.trim();
      if (!cleanHost) return { ok: false, error: 'Missing server host/IP in zivpn:// URI' };
      const rawSpec = (
        params.get('ports') ||
        params.get('portRange') ||
        params.get('port') ||
        String(port || 5667)
      ).trim();
      const { primaryPort, spec, isRange } = normalizeZiVpnPortSpec(rawSpec);
      const password = (
        params.get('auth_str') ||
        params.get('auth') ||
        params.get('pass') ||
        params.get('password') ||
        userInfo ||
        ''
      ).trim();
      if (!password) {
        return { ok: false, error: 'Missing password (auth_str) in zivpn:// URI' };
      }
      const obfs = (params.get('obfs') || params.get('obfsParam') || '').trim() || undefined;
      const remark = fragment || `ZiVPN ${cleanHost}`;
      const country = inferCountryCode(remark, cleanHost);
      const sub = `ZiVPN UDP • :${spec}${obfs ? ` • obfs=${obfs}` : ''}`;
      return {
        ok: true,
        node: {
          id: `custom-${Date.now()}`,
          name: remark,
          countryCode: country,
          countryName: country.toUpperCase(),
          protocol: 'ZiVPN UDP',
          protocolKey: 'zivpn',
          badgeLabel: 'ZIVPN',
          port: primaryPort,
          portRange: isRange ? spec : undefined,
          host: cleanHost,
          password,
          obfs,
          subtitle: sub,
          info: sub,
          pingMs: 0,
          isProtected: false,
          isCustom: true,
        },
      };
    }

    return {
      ok: false,
      error: 'Unsupported scheme. Use vless://, vmess://, ss://, ssh://, slowdns://, zivpn://, or paolock://',
    };
  } catch {
    return { ok: false, error: 'Could not parse URI configuration' };
  }
}

export function importConfigText(
  rawContent: string,
  markAsCustom = true,
  idPrefix = 'custom'
): { ok: true; nodes: ServerNode[] } | { ok: false; error: string } {
  const trimmed = rawContent.trim();
  if (!trimmed) {
    return { ok: false, error: 'Configuration input or file is empty' };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const mapped = mapRemotePayloadToServers(
          {
            version: 'v1',
            announcement: DEFAULT_ANNOUNCEMENT,
            updatedAt: '',
            servers: parsed as RemoteServerConfigPayload['servers'],
          },
          markAsCustom
        );
        if (mapped.length > 0) return { ok: true, nodes: mapped };
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.servers)) {
          const mapped = mapRemotePayloadToServers(
            obj as unknown as RemoteServerConfigPayload,
            markAsCustom
          );
          if (mapped.length > 0) return { ok: true, nodes: mapped };
        } else if (typeof obj.host === 'string' && obj.host.trim()) {
          const mapped = mapRemotePayloadToServers(
            {
              version: 'v1',
              announcement: DEFAULT_ANNOUNCEMENT,
              updatedAt: '',
              servers: [obj as unknown as RemoteServerConfigPayload['servers'][number]],
            },
            markAsCustom
          );
          if (mapped.length > 0) return { ok: true, nodes: mapped };
        }
      }
    } catch {
      // Fallback to URI / Base64 parsing
    }
  }

  let normalizedText = trimmed;
  if (!trimmed.includes('://')) {
    try {
      const decoded = decodeBase64Flexible(trimmed.replace(/\s+/g, ''));
      if (decoded.includes('://')) {
        normalizedText = decoded;
      }
    } catch {
      // Leave raw text as-is
    }
  }

  const lines = normalizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));

  const nodes: ServerNode[] = [];
  let lastError = '';
  const stamp = Date.now();
  lines.forEach((line, idx) => {
    const res = parseShareUri(line);
    if (res.ok) {
      nodes.push({
        ...res.node,
        id: `${idPrefix}-${stamp}-${idx}`,
        isCustom: markAsCustom,
      });
    } else {
      lastError = res.error;
    }
  });

  if (nodes.length > 0) {
    return { ok: true, nodes };
  }

  return {
    ok: false,
    error:
      lastError ||
      'No valid vless://, vmess://, ss://, ssh://, slowdns://, or paolock:// config found',
  };
}

export function exportGitHubUpdateJson(
  servers: ServerNode[],
  announcement: string,
  version: string = DEFAULT_VERSION
): string {
  const payload: RemoteServerConfigPayload = {
    version: version.trim() || DEFAULT_VERSION,
    announcement: announcement.trim() || DEFAULT_ANNOUNCEMENT,
    updatedAt: formatSyncTimestamp(),
    servers: servers.map((node) => {
      const code = detectCountryCode(node.name, node.host, node.countryCode);
      const item: RemoteServerConfigPayload['servers'][number] = {
        id: node.id,
        name: node.name,
        countryCode: code,
        countryName: (code || 'UN').toUpperCase(),
        protocol: node.protocolKey,
        host: node.host,
        port: node.port,
      };
      if (node.uuid) item.uuid = node.uuid;
      if (node.username) item.username = node.username;
      if (node.password) item.password = node.password;
      if (node.proxyHost) item.proxyHost = node.proxyHost;
      if (node.proxyPort) item.proxyPort = node.proxyPort;
      if (node.payload) item.payload = node.payload;
      if (node.dnsResolver) item.dnsResolver = node.dnsResolver;
      if (node.dnsMode) item.dnsMode = node.dnsMode;
      if (node.nameserver) item.nameserver = node.nameserver;
      if (node.sni) item.sni = node.sni;
      if (node.wsHost) item.wsHost = node.wsHost;
      if (node.path) item.path = node.path;
      if (node.publicKey) item.publicKey = node.publicKey;
      if (node.transport) item.transport = node.transport;
      if (node.security) item.security = node.security;
      if (node.flow) item.flow = node.flow;
      if (node.fingerprint) item.fingerprint = node.fingerprint;
      if (node.shortId) item.shortId = node.shortId;
      if (node.alpn) item.alpn = node.alpn;
      if (node.alterId) item.alterId = node.alterId;
      if (node.vmessSecurity) item.vmessSecurity = node.vmessSecurity;
      if (node.encryption) item.encryption = node.encryption;
      if (node.cipher) item.cipher = node.cipher;
      if (node.allowInsecure) item.allowInsecure = node.allowInsecure;
      if (node.obfs) item.obfs = node.obfs;
      if (node.portRange) item.portRange = node.portRange;
      item.info =
        node.protocol === 'SlowDNS'
          ? 'SlowDNS • Protected Config'
          : node.protocol === 'ZiVPN UDP'
            ? 'ZiVPN UDP • Protected Config'
            : 'V2Ray • Protected';
      item.pingMs = node.pingMs;
      item.isProtected = node.isProtected;
      return item;
    }),
  };
  return JSON.stringify(payload, null, 2);
}

export async function importConfigTextAsync(
  rawContent: string,
  markAsCustom = true,
  idPrefix = 'custom',
  currentDeviceId = ''
): Promise<{ ok: true; nodes: ServerNode[] } | { ok: false; error: string }> {
  const trimmed = rawContent.trim();
  if (!trimmed) {
    return { ok: false, error: 'Configuration input or file is empty' };
  }

  if (/^paovip(1:|\/\/)/i.test(trimmed) && !trimmed.includes('\n')) {
    const vip = await importVipConfig(trimmed, currentDeviceId);
    if (!vip.ok) return vip;
    return {
      ok: true,
      nodes: vip.result.servers.map((n, idx) => ({
        ...n,
        id: `${idPrefix}-${Date.now()}-${idx}`,
        isProtected: true,
        isCustom: markAsCustom,
      })),
    };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const res = await mapRemotePayloadToServersAsync(
          {
            version: 'v1',
            announcement: DEFAULT_ANNOUNCEMENT,
            updatedAt: '',
            servers: parsed as RemoteServerConfigPayload['servers'],
          },
          markAsCustom,
          currentDeviceId
        );
        if (res.nodes.length > 0) return { ok: true, nodes: res.nodes };
        if (res.lastError) return { ok: false, error: res.lastError };
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.servers)) {
          const res = await mapRemotePayloadToServersAsync(
            obj as unknown as RemoteServerConfigPayload,
            markAsCustom,
            currentDeviceId
          );
          if (res.nodes.length > 0) return { ok: true, nodes: res.nodes };
          if (res.lastError) return { ok: false, error: res.lastError };
        } else if (
          (typeof obj.host === 'string' && obj.host.trim()) ||
          (typeof obj.config === 'string' && obj.config.trim())
        ) {
          const res = await mapRemotePayloadToServersAsync(
            {
              version: 'v1',
              announcement: DEFAULT_ANNOUNCEMENT,
              updatedAt: '',
              servers: [obj as unknown as RemoteServerConfigPayload['servers'][number]],
            },
            markAsCustom,
            currentDeviceId
          );
          if (res.nodes.length > 0) return { ok: true, nodes: res.nodes };
          if (res.lastError) return { ok: false, error: res.lastError };
        }
      }
    } catch {
      // Fallback to URI / Base64 parsing
    }
  }

  let normalizedText = trimmed;
  if (!trimmed.includes('://') && !/^paovip1:/i.test(trimmed)) {
    try {
      const decoded = decodeBase64Flexible(trimmed.replace(/\s+/g, ''));
      if (decoded.includes('://') || /^paovip1:/i.test(decoded.trim())) {
        normalizedText = decoded;
      }
    } catch {
      // Leave raw text as-is
    }
  }

  const lines = normalizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));

  const nodes: ServerNode[] = [];
  let lastError = '';
  const stamp = Date.now();
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (/^paovip(1:|\/\/)/i.test(line)) {
      const vipRes = await importVipConfig(line, currentDeviceId);
      if (vipRes.ok) {
        vipRes.result.servers.forEach((n, vipIdx) => {
          nodes.push({
            ...n,
            id: `${idPrefix}-${stamp}-${idx}-${vipIdx}`,
            isProtected: true,
            isCustom: markAsCustom,
          });
        });
      } else {
        lastError = vipRes.error;
      }
    } else {
      const res = parseShareUri(line);
      if (res.ok) {
        nodes.push({
          ...res.node,
          id: `${idPrefix}-${stamp}-${idx}`,
          isCustom: markAsCustom,
        });
      } else {
        lastError = res.error;
      }
    }
  }

  if (nodes.length > 0) {
    return { ok: true, nodes };
  }

  return {
    ok: false,
    error:
      lastError ||
      'No valid vless://, vmess://, ss://, ssh://, slowdns://, paolock://, or PAOVIP1: config found',
  };
}

export async function parseSubscriptionPayloadAsync(
  rawBody: string,
  currentDeviceId = ''
): Promise<
  | { ok: true; version: string; announcement: string; updatedAt: string; servers: ServerNode[] }
  | { ok: false; error: string }
> {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    return { ok: false, error: 'Subscription response is empty' };
  }

  if (/^paovip(1:|\/\/)/i.test(trimmed)) {
    const vip = await importVipConfig(trimmed, currentDeviceId);
    if (!vip.ok) return vip;
    return {
      ok: true,
      version: DEFAULT_VERSION,
      announcement: `Synced ${vip.result.servers.length} VIP server(s) from subscription`,
      updatedAt: formatSyncTimestamp(),
      servers: vip.result.servers.map((n) => ({ ...n, isCustom: false, isProtected: true })),
    };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const res = await mapRemotePayloadToServersAsync(
          {
            version: DEFAULT_VERSION,
            announcement: '',
            updatedAt: '',
            servers: parsed as RemoteServerConfigPayload['servers'],
          },
          false,
          currentDeviceId
        );
        if (res.nodes.length === 0) {
          return {
            ok: false,
            error: res.lastError || 'Subscription JSON contains 0 supported servers',
          };
        }
        return {
          ok: true,
          version: DEFAULT_VERSION,
          announcement: `Synced ${res.nodes.length} servers from JSON subscription`,
          updatedAt: formatSyncTimestamp(),
          servers: res.nodes,
        };
      }
      if (parsed && typeof parsed === 'object') {
        const payload = parsed as RemoteServerConfigPayload;
        if (Array.isArray(payload.servers)) {
          const res = await mapRemotePayloadToServersAsync(payload, false, currentDeviceId);
          if (res.nodes.length === 0) {
            return {
              ok: false,
              error: res.lastError || 'Subscription returned 0 supported servers',
            };
          }
          return {
            ok: true,
            version: payload.version?.trim() || DEFAULT_VERSION,
            announcement:
              payload.announcement?.trim() || `Synced ${res.nodes.length} servers from subscription`,
            updatedAt: payload.updatedAt?.trim() || formatSyncTimestamp(),
            servers: res.nodes,
          };
        }
      }
    } catch {
      // Fallback to URI/Base64 parsing
    }
  }

  const imported = await importConfigTextAsync(trimmed, false, 'sub', currentDeviceId);
  if (!imported.ok) {
    return { ok: false, error: imported.error };
  }
  return {
    ok: true,
    version: DEFAULT_VERSION,
    announcement: `Synced ${imported.nodes.length} servers from subscription feed`,
    updatedAt: formatSyncTimestamp(),
    servers: imported.nodes,
  };
}

export function parseSubscriptionPayload(
  rawBody: string
):
  | { ok: true; version: string; announcement: string; updatedAt: string; servers: ServerNode[] }
  | { ok: false; error: string } {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    return { ok: false, error: 'Subscription response is empty' };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const mapped = mapRemotePayloadToServers(
          {
            version: DEFAULT_VERSION,
            announcement: '',
            updatedAt: '',
            servers: parsed as RemoteServerConfigPayload['servers'],
          },
          false
        );
        if (mapped.length === 0) {
          return { ok: false, error: 'Subscription JSON contains 0 supported servers' };
        }
        return {
          ok: true,
          version: DEFAULT_VERSION,
          announcement: `Synced ${mapped.length} servers from JSON subscription`,
          updatedAt: formatSyncTimestamp(),
          servers: mapped,
        };
      }
      if (parsed && typeof parsed === 'object') {
        const payload = parsed as RemoteServerConfigPayload;
        if (Array.isArray(payload.servers)) {
          const mapped = mapRemotePayloadToServers(payload, false);
          if (mapped.length === 0) {
            return { ok: false, error: 'Subscription returned 0 supported servers' };
          }
          return {
            ok: true,
            version: payload.version?.trim() || DEFAULT_VERSION,
            announcement:
              payload.announcement?.trim() || `Synced ${mapped.length} servers from subscription`,
            updatedAt: payload.updatedAt?.trim() || formatSyncTimestamp(),
            servers: mapped,
          };
        }
      }
    } catch {
      // Fallback to URI/Base64 parsing
    }
  }

  const imported = importConfigText(trimmed, false, 'sub');
  if (!imported.ok) {
    return { ok: false, error: imported.error };
  }
  return {
    ok: true,
    version: DEFAULT_VERSION,
    announcement: `Synced ${imported.nodes.length} servers from subscription feed`,
    updatedAt: formatSyncTimestamp(),
    servers: imported.nodes,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val < 10 && exp > 0 ? val.toFixed(2) : val < 100 && exp > 0 ? val.toFixed(1) : Math.round(val)} ${units[exp]}`;
}
