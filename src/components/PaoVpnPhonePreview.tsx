import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  FolderOpen,
  Gauge,
  Globe,
  Loader2,
  Lock,
  LockOpen,
  Megaphone,
  Menu,
  Pencil,
  PlayCircle,
  Plus,
  Power,
  RefreshCw,
  Save,
  Send,
  Settings,
  Share2,
  Shield,
  Signal,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ConnectionState,
  DEFAULT_ANNOUNCEMENT,
  DEFAULT_UPDATE_URL,
  DEFAULT_VERSION,
  FREE_TIME_BONUS_MS,
  INITIAL_FREE_TIME_MS,
  LogEntry,
  PROTOCOL_FILTERS,
  ServerNode,
  VpnProtocol,
  detectCountryCode,
  exportConfigForDialog,
  exportLockedConfig,
  extractPortFromDnsResolver,
  formatBytes,
  formatRemainingTimeHms,
  formatSyncTimestamp,
  formatVipExpirationCountdown,
  getOrCreateWebDeviceId,
  importConfigTextAsync,
  INVALID_VIP_KEY_ERROR,
  importVipConfig,
  isDateExpired,
  isSupportedProtocol,
  isVipServer,
  normalizeSlowDnsMode,
  parseSubscriptionPayloadAsync,
  verifyAdminPassword,
} from '../data/vpnServers';
import { CountryFlag } from './CountryFlag';

type ActiveModal =
  | null
  | 'custom'
  | 'split'
  | 'settings'
  | 'update'
  | 'admin_unlock'
  | 'import_vip'
  | 'export_vip'
  | 'dev_logs'
  | 'expired_vip';

type CustomSheetTab = 'link_file' | 'manual';

const STORAGE_KEY_BUNDLE = 'pao_v2ray_sub_bundle_v5';
const STORAGE_KEY_CUSTOM = 'pao_v2ray_custom_servers_v3';
const STORAGE_KEY_SELECTED = 'pao_v2ray_selected_id_v1';
const STORAGE_KEY_AUTO_RECONNECT = 'pao_v2ray_auto_reconnect_v1';

const QUICK_PORTS = ['80', '443', '2052', '2086', '8080', '8443', '8880'];
const SSH_QUICK_PORTS = ['22', '80', '443', '8080', '8880', '2052', '2086'];
const PAYLOAD_TAGS = ['[crlf]', '[split]', '[host]', '[port]', '[ua]'];
const DEFAULT_SSH_PAYLOAD =
  'GET / HTTP/1.1[crlf]Host: [host][crlf]Upgrade: websocket[crlf]Connection: Upgrade[crlf][crlf]';
const SS_CIPHERS = [
  'aes-256-gcm',
  'chacha20-ietf-poly1305',
  'aes-128-gcm',
  '2022-blake3-aes-256-gcm',
  '2022-blake3-aes-128-gcm',
];
const TRANSPORTS = ['ws', 'tcp', 'grpc', 'httpupgrade'];

function nowTime(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

interface CachedRemoteBundle {
  version: string;
  announcement: string;
  updatedAt?: string;
  servers: ServerNode[];
}

function loadCustomServers(): ServerNode[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_CUSTOM);
    if (raw) {
      const parsed = JSON.parse(raw) as ServerNode[];
      if (Array.isArray(parsed)) {
        return parsed
          .filter((s) => s && isSupportedProtocol(s.protocol))
          .map((s) => ({ ...s, isCustom: true, isProtected: Boolean(s.isProtected) }));
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

function persistCustomServers(list: ServerNode[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY_CUSTOM, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function loadInitialRemoteBundle(customCount: number): CachedRemoteBundle {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_BUNDLE);
    if (raw) {
      const parsed = JSON.parse(raw) as CachedRemoteBundle;
      if (parsed && Array.isArray(parsed.servers)) {
        const filtered = parsed.servers
          .filter((s) => s && isSupportedProtocol(s.protocol))
          .map((s) => ({ ...s, isCustom: false, isImportedVip: false }));
        if (filtered.length > 0) {
          return {
            ...parsed,
            version: parsed.version || DEFAULT_VERSION,
            updatedAt: parsed.updatedAt || 'Cached',
            servers: filtered,
          };
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    version: DEFAULT_VERSION,
    announcement:
      customCount > 0
        ? `${customCount} custom server(s) ready • Tap Update Servers to sync`
        : DEFAULT_ANNOUNCEMENT,
    updatedAt: 'Not synced',
    servers: [],
  };
}

function latencyColorHex(ms: number): string {
  if (ms > 0 && ms < 150) return '#00E676';
  if (ms >= 150) return '#FFD60A';
  return '#FF3B30';
}

function formatSessionDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function PaoVpnPhonePreview() {
  const initialCustom = loadCustomServers();
  const initialRemote = loadInitialRemoteBundle(initialCustom.length);
  const initialMerged = [...initialCustom, ...initialRemote.servers];

  const [remoteServers, setRemoteServers] = useState<ServerNode[]>(initialRemote.servers);
  const [customServers, setCustomServers] = useState<ServerNode[]>(initialCustom);
  const servers = [...customServers, ...remoteServers];

  const [selectedServer, setSelectedServer] = useState<ServerNode | null>(() => {
    try {
      const savedId = window.localStorage.getItem(STORAGE_KEY_SELECTED);
      if (savedId) {
        const match = initialMerged.find((s) => s.id === savedId);
        if (match) return match;
      }
    } catch {
      // Ignore
    }
    return initialMerged[0] ?? null;
  });

  const [announcementVersion, setAnnouncementVersion] = useState<string>(initialRemote.version);
  const [announcementText, setAnnouncementText] = useState<string>(initialRemote.announcement);
  const [announcementDraft, setAnnouncementDraft] = useState<string>(initialRemote.announcement);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string>(
    initialRemote.updatedAt || 'Not synced'
  );
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);

  const [connectionState, setConnectionState] = useState<ConnectionState>('DISCONNECTED');
  const [verifiedLatencyMs, setVerifiedLatencyMs] = useState<number>(0);
  const [isTestingLatency, setIsTestingLatency] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectedSinceMs, setConnectedSinceMs] = useState<number | null>(null);
  const [sessionElapsedSec, setSessionElapsedSec] = useState<number>(0);
  const [pingResults, setPingResults] = useState<Record<string, number>>({});
  const [isPingingAll, setIsPingingAll] = useState(false);

  const [totalDown, setTotalDown] = useState(0);
  const [totalUp, setTotalUp] = useState(0);
  const [speedDown, setSpeedDown] = useState(0);
  const [speedUp, setSpeedUp] = useState(0);

  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 'init-1',
      timestamp: nowTime(),
      level: 'INFO',
      message: `Xray, SSH WS & SlowDNS ready • ${initialCustom.length} custom + ${initialRemote.servers.length} cached nodes`,
    },
  ]);

  const [serverListExpanded, setServerListExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [deviceId] = useState<string>(() => getOrCreateWebDeviceId());
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  // AdMob test state (mirrors Android AdMobManager with official Google Test Ad Unit IDs)
  const FREE_TIME_STORAGE_KEY = 'pao_free_remaining_time_ms_v1';
  const [freeRemainingTimeMs, setFreeRemainingTimeMs] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(FREE_TIME_STORAGE_KEY);
      if (raw === null) {
        window.localStorage.setItem(FREE_TIME_STORAGE_KEY, String(INITIAL_FREE_TIME_MS));
        return INITIAL_FREE_TIME_MS;
      }
      const parsed = Number(raw);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : INITIAL_FREE_TIME_MS;
    } catch {
      return INITIAL_FREE_TIME_MS;
    }
  });
  const [rewardedAdVisible, setRewardedAdVisible] = useState(false);
  const [rewardedCountdown, setRewardedCountdown] = useState(0);
  const [interstitialVisible, setInterstitialVisible] = useState(false);

  // Hidden Admin Mode unlock & VIP Config modal state
  const [adminTapCount, setAdminTapCount] = useState(0);
  const [lastAdminTapMs, setLastAdminTapMs] = useState(0);
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminUnlockError, setAdminUnlockError] = useState<string | null>(null);

  const [vipImportInput, setVipImportInput] = useState('');
  const [vipImportError, setVipImportError] = useState<string | null>(null);

  const [exportTargetServer, setExportTargetServer] = useState<ServerNode | null>(null);
  const [vipLockedConfig, setVipLockedConfig] = useState(false);
  const [vipExpiryMode, setVipExpiryMode] = useState<'never' | '7d' | '15d' | '30d' | 'custom'>('never');
  const [vipTargetDeviceId, setVipTargetDeviceId] = useState('');
  const [vipExpiresAt, setVipExpiresAt] = useState('');
  const [vipExportError, setVipExportError] = useState<string | null>(null);

  // Add / Import / Edit Server 2-tab Bottom Sheet state
  const [customTab, setCustomTab] = useState<CustomSheetTab>('link_file');
  const [editingNode, setEditingNode] = useState<ServerNode | null>(null);
  const [uriInput, setUriInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Tab 2: Manual Config (VLESS / VMess / Shadowsocks / SSH WS)
  const [manualProtocol, setManualProtocol] = useState<VpnProtocol>('VLESS');
  const [manualName, setManualName] = useState('');
  const [manualHost, setManualHost] = useState('');
  const [manualPort, setManualPort] = useState('443');
  const [manualUuid, setManualUuid] = useState('');
  const [manualCipher, setManualCipher] = useState('aes-256-gcm');
  const [manualSsPass, setManualSsPass] = useState('');
  const [showSsPass, setShowSsPass] = useState(false);
  const [manualTransport, setManualTransport] = useState('ws');
  const [manualSecurity, setManualSecurity] = useState('none');
  const [manualSni, setManualSni] = useState('');
  const [manualPath, setManualPath] = useState('/');
  const [manualPubKey, setManualPubKey] = useState('');
  const [manualShortId, setManualShortId] = useState('');
  const [manualAlterId, setManualAlterId] = useState('0');
  const [manualVmessSec, setManualVmessSec] = useState('auto');

  // SSH WS + HTTP Proxy + Custom Payload state
  const [manualSshUser, setManualSshUser] = useState('');
  const [manualSshPass, setManualSshPass] = useState('');
  const [showSshPass, setShowSshPass] = useState(false);
  const [manualProxyHost, setManualProxyHost] = useState('');
  const [manualProxyPort, setManualProxyPort] = useState('');
  const [manualSshUseTls, setManualSshUseTls] = useState(false);
  const [manualPayload, setManualPayload] = useState(DEFAULT_SSH_PAYLOAD);

  // SlowDNS (DNSTT) state
  const [manualDnsResolver, setManualDnsResolver] = useState('1.1.1.1:53');
  const [manualDnsMode, setManualDnsMode] = useState<'udp' | 'doh' | 'dot'>('udp');
  const [manualNameserver, setManualNameserver] = useState('');

  // Split Tunneling & Settings toggles
  const [splitBanking, setSplitBanking] = useState(true);
  const [splitLan, setSplitLan] = useState(true);
  const [proxyBrowsers, setProxyBrowsers] = useState(true);
  const [bypassLan, setBypassLan] = useState(true);
  const [muxEnabled, setMuxEnabled] = useState(false);
  const [wakeLock, setWakeLock] = useState(true);
  const [autoReconnect, setAutoReconnect] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY_AUTO_RECONNECT);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [expiredVipServer, setExpiredVipServer] = useState<ServerNode | null>(null);

  const timersRef = useRef<number[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const vipFileInputRef = useRef<HTMLInputElement>(null);
  const vipDateInputRef = useRef<HTMLInputElement>(null);
  const payloadTextareaRef = useRef<HTMLTextAreaElement>(null);

  const persistFreeRemainingMs = (nextMs: number) => {
    const clamped = Math.max(0, nextMs);
    setFreeRemainingTimeMs(clamped);
    try {
      window.localStorage.setItem(FREE_TIME_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage quota errors
    }
  };

  useEffect(() => {
    if (!selectedServer || !isVipServer(selectedServer) || !selectedServer.expiresAt?.trim()) {
      return;
    }
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [selectedServer?.id, selectedServer?.expiresAt, selectedServer?.isImportedVip]);

  // Real-time countdown & auto-disconnect for Free servers only
  useEffect(() => {
    if (connectionState !== 'CONNECTED' || !selectedServer || isVipServer(selectedServer)) {
      return;
    }
    let lastTick = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      const delta = Math.max(1000, now - lastTick);
      lastTick = now;
      setFreeRemainingTimeMs((prev) => {
        const next = Math.max(0, prev - delta);
        try {
          window.localStorage.setItem(FREE_TIME_STORAGE_KEY, String(next));
        } catch {
          // Ignore storage errors
        }
        if (next <= 0) {
          clearPendingTimers();
          setConnectionState('DISCONNECTED');
          setVerifiedLatencyMs(0);
          setIsTestingLatency(false);
          setSpeedDown(0);
          setSpeedUp(0);
          const msg = 'Free server time expired. Watch an ad to add +6 hours.';
          setConnectionError(msg);
          appendLog('WARN', 'Free server time reached 00:00:00 — auto-disconnecting VPN');
          showToast(msg);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [connectionState, selectedServer?.id]);

  useEffect(() => {
    if (!rewardedAdVisible || rewardedCountdown <= 0) return;
    const t = window.setTimeout(() => {
      setRewardedCountdown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [rewardedAdVisible, rewardedCountdown]);

  const handleOpenRewardedAd = () => {
    setRewardedAdVisible(true);
    setRewardedCountdown(3);
  };

  const handleClaimRewardedBonus = () => {
    if (!rewardedAdVisible || rewardedCountdown > 0) return;
    const next = freeRemainingTimeMs + FREE_TIME_BONUS_MS;
    persistFreeRemainingMs(next);
    setConnectionError(null);
    setRewardedAdVisible(false);
    appendLog(
      'OK',
      `+6 Hours added to Free server timer (Remaining: ${formatRemainingTimeHms(next)})`
    );
    showToast('+6 Hours added to your Free timer!');
  };

  useEffect(() => {
    if (connectionState === 'CONNECTED') {
      const startMs = connectedSinceMs ?? Date.now();
      if (connectedSinceMs === null) setConnectedSinceMs(startMs);
      setSessionElapsedSec(Math.floor((Date.now() - startMs) / 1000));
      const id = window.setInterval(() => {
        setSessionElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
      }, 1000);
      return () => window.clearInterval(id);
    }
    setConnectedSinceMs(null);
    setSessionElapsedSec(0);
  }, [connectionState, connectedSinceMs]);

  const handlePingAll = async () => {
    if (isPingingAll || servers.length === 0) return;
    setIsPingingAll(true);

    const activeId = connectionState === 'CONNECTED' ? selectedServer?.id ?? null : null;
    const activeMs = connectionState === 'CONNECTED' ? verifiedLatencyMs : 0;
    const initialResults: Record<string, number> = {};
    if (activeId && activeMs > 0) {
      initialResults[activeId] = activeMs;
    }
    setPingResults(initialResults);

    const hasRequiredCredentials = (node: ServerNode): boolean => {
      if (node.expiresAt && isDateExpired(node.expiresAt)) return false;
      if (!node.host?.trim() && !node.nameserver?.trim()) return false;
      if ((node.protocol === 'VLESS' || node.protocol === 'VMess') && !node.uuid?.trim()) return false;
      if (node.protocol === 'Shadowsocks' && !node.password?.trim()) return false;
      if (node.protocol === 'SSH WS' && !node.username?.trim()) return false;
      if (node.protocol === 'SlowDNS' && (!node.publicKey?.trim() || !node.dnsResolver?.trim())) return false;
      return true;
    };

    const probeNode = async (node: ServerNode): Promise<[string, number]> => {
      if (activeId && node.id === activeId && activeMs > 0) {
        return [node.id, activeMs];
      }
      if (!hasRequiredCredentials(node)) return [node.id, 0];
      const host = node.host?.trim();
      if (!host) return [node.id, 0];
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 6500);
      const start = performance.now();
      try {
        await fetch(`https://${host}`, {
          mode: 'no-cors',
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timeout);
        const ms = Math.max(18, Math.round(performance.now() - start));
        return [node.id, ms];
      } catch {
        window.clearTimeout(timeout);
        return [node.id, 0];
      }
    };

    try {
      const pairs = await Promise.all(servers.map((node) => probeNode(node)));
      const next: Record<string, number> = { ...initialResults };
      let reachable = 0;
      for (const [id, ms] of pairs) {
        next[id] = ms;
        if (ms > 0) reachable++;
      }
      setPingResults(next);
      const msg = `Real ping complete: ${reachable}/${servers.length} online`;
      showToast(msg);
      appendLog('INFO', msg);
    } finally {
      setIsPingingAll(false);
    }
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2600);
  };

  const handleCopyDeviceId = async () => {
    try {
      await navigator.clipboard.writeText(deviceId);
    } catch {
      // Fallback still displays toast
    }
    showToast(`Device ID copied: ${deviceId}`);
  };

  const handleSecretAdminTap = () => {
    const now = Date.now();
    const next = now - lastAdminTapMs <= 1600 ? adminTapCount + 1 : 1;
    setLastAdminTapMs(now);
    if (next >= 5) {
      setAdminTapCount(0);
      if (isAdminMode) {
        showToast('Admin Mode is already unlocked');
      } else {
        setDrawerOpen(false);
        setAdminPasswordInput('');
        setAdminUnlockError(null);
        setShowAdminPassword(false);
        setActiveModal('admin_unlock');
      }
    } else {
      setAdminTapCount(next);
    }
  };

  const handleUnlockAdminSubmit = async () => {
    const ok = await verifyAdminPassword(adminPasswordInput);
    if (ok) {
      setIsAdminMode(true);
      setActiveModal(null);
      setAdminPasswordInput('');
      setAdminUnlockError(null);
      showToast('Admin Mode unlocked');
      appendLog('OK', 'Admin Mode unlocked');
    } else {
      setAdminUnlockError('Incorrect administrator password');
    }
  };

  const handleVipFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = (await file.text()).trim();
      setVipImportInput(text);
      setVipImportError(text.startsWith('PAOVIP1:') ? null : INVALID_VIP_KEY_ERROR);
    } catch {
      setVipImportError(INVALID_VIP_KEY_ERROR);
    }
  };

  const handleImportVipSubmit = async () => {
    const res = await importVipConfig(vipImportInput, deviceId);
    if (!res.ok) {
      setVipImportError(res.error);
      return;
    }
    const vipServers = res.result.servers.map((n) => ({
      ...n,
      isImportedVip: true,
      isCustom: true,
      isProtected: true,
    }));
    saveCustomNodes(vipServers);
    setVipImportInput('');
    setVipImportError(null);
    showToast(`Imported ${res.result.servers.length} VIP server(s)`);
    appendLog('OK', `Imported ${res.result.servers.length} encrypted VIP config(s)`);
  };

  const computeFutureDate = (days: number): string => {
    const d = new Date(Date.now() + days * 86400000);
    return d.toISOString().slice(0, 10);
  };

  const openExportVipModal = (node?: ServerNode | null) => {
    setExportTargetServer(node ?? selectedServer ?? servers[0] ?? null);
    setVipLockedConfig(false);
    setVipExpiryMode('never');
    setVipExpiresAt('');
    setVipTargetDeviceId('');
    setVipExportError(null);
    setActiveModal('export_vip');
  };

  const activeExportNode = exportTargetServer ?? selectedServer ?? servers[0] ?? null;

  const buildVipExportPayload = async (): Promise<string | null> => {
    const target = activeExportNode;
    if (!target) {
      setVipExportError('No server selected to export');
      return null;
    }
    try {
      return await exportConfigForDialog(
        target,
        vipLockedConfig,
        vipTargetDeviceId.trim() || undefined,
        vipExpiresAt.trim() || undefined
      );
    } catch (err) {
      setVipExportError(err instanceof Error ? err.message : 'Failed to export VIP config');
      return null;
    }
  };

  const handleDownloadVipPaoFile = async () => {
    const payload = await buildVipExportPayload();
    if (!payload) return;
    const baseName = (activeExportNode?.name || 'pao_vip_config')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'pao_vip_config';
    const fileName = `${baseName}.pao`;
    const blob = new Blob([payload], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    setVipExportError(null);
    showToast(`Saved ${fileName}`);
    appendLog('OK', `Exported ${activeExportNode?.name || 'server'} to ${fileName}`);
  };

  const handleCopyVipPayload = async () => {
    const payload = await buildVipExportPayload();
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload);
      setVipExportError(null);
      showToast(vipLockedConfig ? 'Copied locked VIP config' : 'Copied share config');
    } catch {
      setVipExportError('Clipboard write blocked — use Export File (.pao)');
    }
  };

  const handleShareVipPayload = async () => {
    const payload = await buildVipExportPayload();
    if (!payload) return;
    setVipExportError(null);
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `PAO VIP Config - ${activeExportNode?.name || 'Server'}`,
          text: payload,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(payload);
      showToast('Copied config for sharing');
    } catch {
      setVipExportError('Share sheet unavailable — use Export File (.pao)');
    }
  };

  const appendLog = (level: LogEntry['level'], message: string) => {
    setLogs((prev) => [
      ...prev.slice(-80),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowTime(),
        level,
        message,
      },
    ]);
  };

  useEffect(() => {
    if (connectionState !== 'CONNECTED') {
      setSpeedDown(0);
      setSpeedUp(0);
      return;
    }

    const interval = window.setInterval(() => {
      const dl = Math.floor(32000 + Math.random() * 520000);
      const ul = Math.floor(8000 + Math.random() * 110000);
      setSpeedDown(dl);
      setSpeedUp(ul);
      setTotalDown((prev) => prev + dl);
      setTotalUp((prev) => prev + ul);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [connectionState]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const clearPendingTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  const selectAndPersistNode = (node: ServerNode | null) => {
    setSelectedServer(node);
    try {
      if (node) {
        window.localStorage.setItem(STORAGE_KEY_SELECTED, node.id);
      } else {
        window.localStorage.removeItem(STORAGE_KEY_SELECTED);
      }
    } catch {
      // Ignore
    }
  };

  const handleOnlineUpdate = async () => {
    if (isUpdating) return;
    const cleanUrl = DEFAULT_UPDATE_URL;

    setIsUpdating(true);
    setUpdateFeedback('Fetching GitHub server list...');
    appendLog('INFO', `Fetching subscription: ${cleanUrl}`);

    try {
      const response = await fetch(cleanUrl, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const rawText = await response.text();
      const parsed = await parseSubscriptionPayloadAsync(rawText, deviceId);
      if (!parsed.ok) {
        throw new Error(parsed.error);
      }

      const syncedStamp = parsed.updatedAt || formatSyncTimestamp();
      const bundle: CachedRemoteBundle = {
        version: parsed.version,
        announcement: parsed.announcement,
        updatedAt: syncedStamp,
        servers: parsed.servers,
      };
      try {
        window.localStorage.setItem(STORAGE_KEY_BUNDLE, JSON.stringify(bundle));
      } catch {
        // Ignore storage quota errors
      }

      setRemoteServers(bundle.servers);
      setAnnouncementVersion(bundle.version);
      setAnnouncementText(bundle.announcement);
      setAnnouncementDraft(bundle.announcement);
      setLastSyncedLabel(syncedStamp);
      const merged = [...customServers, ...bundle.servers];
      const match =
        (selectedServer && merged.find((s) => s.id === selectedServer.id)) ??
        merged[0] ??
        null;
      selectAndPersistNode(match);
      setUpdateFeedback(`Synced ${syncedStamp} (${bundle.servers.length} servers)`);
      showToast(`Updated ${bundle.servers.length} server(s) • Synced ${syncedStamp}`);
      appendLog(
        'OK',
        `Subscription synced: ${bundle.servers.length} remote nodes (${bundle.version}) at ${syncedStamp}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      setUpdateFeedback(`Update failed (${msg})`);
      showToast(`Update failed: ${msg}`);
      appendLog('WARN', `Subscription update failed: ${msg}`);
    } finally {
      setIsUpdating(false);
    }
  };

  // Silent Auto-Sync on launch when remote version changes
  useEffect(() => {
    let cancelled = false;
    const checkVersionOnLaunch = async () => {
      try {
        const res = await fetch(DEFAULT_UPDATE_URL, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const rawText = await res.text();
        const parsed = await parseSubscriptionPayloadAsync(rawText, deviceId);
        if (!parsed.ok || parsed.servers.length === 0 || cancelled) return;

        let prevVersion = '';
        let hasCached = false;
        try {
          const cachedRaw = window.localStorage.getItem(STORAGE_KEY_BUNDLE);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw) as CachedRemoteBundle;
            prevVersion = (cached.version || '').trim();
            hasCached = Array.isArray(cached.servers) && cached.servers.length > 0;
          }
        } catch {
          // Ignore
        }

        const nextVer = (parsed.version || '').trim();
        if (hasCached && prevVersion && nextVer.toLowerCase() === prevVersion.toLowerCase()) {
          return;
        }

        const syncedStamp = parsed.updatedAt || formatSyncTimestamp();
        const bundle: CachedRemoteBundle = {
          version: nextVer || 'v1',
          announcement: parsed.announcement,
          updatedAt: syncedStamp,
          servers: parsed.servers,
        };
        try {
          window.localStorage.setItem(STORAGE_KEY_BUNDLE, JSON.stringify(bundle));
        } catch {
          // Ignore
        }
        if (cancelled) return;
        setRemoteServers(bundle.servers);
        setAnnouncementVersion(bundle.version);
        setAnnouncementText(bundle.announcement);
        setAnnouncementDraft(bundle.announcement);
        setLastSyncedLabel(syncedStamp);
        setSelectedServer((curr) => {
          const merged = [...customServers, ...bundle.servers];
          const next = (curr && merged.find((s) => s.id === curr.id)) ?? merged[0] ?? null;
          try {
            if (next) window.localStorage.setItem(STORAGE_KEY_SELECTED, next.id);
          } catch {
            // Ignore
          }
          return next;
        });
        showToast('New servers updated!');
        appendLog('OK', `Auto-synced servers (${bundle.version}): ${bundle.servers.length} nodes`);
      } catch {
        // Silent in background
      }
    };
    void checkVersionOnLaunch();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCustomServerModal = (tab: CustomSheetTab, nodeToEdit?: ServerNode) => {
    setFormError(null);
    setStatusNotice(null);
    setShowSsPass(false);
    setShowSshPass(false);

    if (nodeToEdit) {
      setEditingNode(nodeToEdit);
      setCustomTab('manual');
      setManualProtocol(nodeToEdit.protocol);
      setManualName(nodeToEdit.name);
      setManualHost(nodeToEdit.host);
      setManualPort(String(nodeToEdit.port));
      setManualUuid(nodeToEdit.uuid || '');
      const rawPass = nodeToEdit.password || '';
      const inferredCipher =
        nodeToEdit.cipher || (rawPass.includes(':') ? rawPass.split(':')[0].trim() : 'aes-256-gcm');
      const inferredSecret =
        nodeToEdit.cipher && rawPass.startsWith(`${nodeToEdit.cipher}:`)
          ? rawPass.slice(nodeToEdit.cipher.length + 1)
          : rawPass.includes(':')
            ? rawPass.slice(rawPass.indexOf(':') + 1)
            : rawPass;
      setManualCipher(inferredCipher || 'aes-256-gcm');
      setManualSsPass(inferredSecret);
      setManualTransport(nodeToEdit.transport || 'ws');
      setManualSecurity(nodeToEdit.security || 'none');
      setManualSni(nodeToEdit.sni || nodeToEdit.wsHost || '');
      setManualPath(nodeToEdit.path || '/');
      setManualPubKey(nodeToEdit.publicKey || '');
      setManualShortId(nodeToEdit.shortId || '');
      setManualAlterId(String(nodeToEdit.alterId ?? 0));
      setManualVmessSec(nodeToEdit.vmessSecurity || 'auto');
      setManualSshUser(nodeToEdit.username || '');
      setManualSshPass(
        nodeToEdit.protocol === 'SSH WS' || nodeToEdit.protocol === 'SlowDNS'
          ? rawPass
          : ''
      );
      setManualProxyHost(nodeToEdit.proxyHost || '');
      setManualProxyPort(nodeToEdit.proxyPort ? String(nodeToEdit.proxyPort) : '');
      setManualSshUseTls(nodeToEdit.protocol === 'SSH WS' && nodeToEdit.security === 'tls');
      setManualPayload(nodeToEdit.payload ?? '');
      setManualDnsResolver(nodeToEdit.dnsResolver || '1.1.1.1:53');
      setManualDnsMode(
        normalizeSlowDnsMode(nodeToEdit.dnsMode, nodeToEdit.dnsResolver || '1.1.1.1:53')
      );
      setManualNameserver(
        nodeToEdit.nameserver || (nodeToEdit.protocol === 'SlowDNS' ? nodeToEdit.host : '')
      );
    } else {
      setEditingNode(null);
      setCustomTab(tab);
      setUriInput('');
      setManualProtocol('VLESS');
      setManualName('');
      setManualHost('');
      setManualPort('443');
      setManualUuid('');
      setManualCipher('aes-256-gcm');
      setManualSsPass('');
      setManualTransport('ws');
      setManualSecurity('none');
      setManualSni('');
      setManualPath('/');
      setManualPubKey('');
      setManualShortId('');
      setManualAlterId('0');
      setManualVmessSec('auto');
      setManualSshUser('');
      setManualSshPass('');
      setManualProxyHost('');
      setManualProxyPort('');
      setManualSshUseTls(false);
      setManualPayload(DEFAULT_SSH_PAYLOAD);
      setManualDnsResolver('1.1.1.1:53');
      setManualDnsMode('udp');
      setManualNameserver('');
    }
    setActiveModal('custom');
  };

  const saveCustomNodes = (nodesToSave: ServerNode[]) => {
    const normalized = nodesToSave.map((n) => ({
      ...n,
      isCustom: true,
    }));
    let nextCustom = [...customServers];
    [...normalized].reverse().forEach((entry) => {
      const idx = nextCustom.findIndex((s) => s.id === entry.id);
      if (idx >= 0) {
        nextCustom = nextCustom.map((s) => (s.id === entry.id ? entry : s));
      } else {
        nextCustom = [entry, ...nextCustom];
      }
    });

    setCustomServers(nextCustom);
    persistCustomServers(nextCustom);
    selectAndPersistNode(normalized[0]);
    setActiveModal(null);
    setEditingNode(null);
    appendLog(
      'OK',
      normalized.length === 1
        ? `Saved custom ${normalized[0].protocol} node: ${normalized[0].name}`
        : `Imported ${normalized.length} custom servers • Active: ${normalized[0].name}`
    );
  };

  const handleDeleteCustomNode = (node: ServerNode) => {
    const nextCustom = customServers.filter((s) => s.id !== node.id);
    setCustomServers(nextCustom);
    persistCustomServers(nextCustom);
    appendLog('WARN', `Deleted custom server: ${node.name}`);

    if (selectedServer?.id === node.id) {
      if (connectionState !== 'DISCONNECTED') {
        clearPendingTimers();
        setConnectionState('DISCONNECTED');
        setSpeedDown(0);
        setSpeedUp(0);
      }
      const nextMerged = [...nextCustom, ...remoteServers];
      selectAndPersistNode(nextMerged[0] ?? null);
    }
  };

  const handleConfigFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = await importConfigTextAsync(text, true, 'custom', deviceId);
      if (!imported.ok) {
        setFormError(imported.error);
        return;
      }
      saveCustomNodes(imported.nodes);
    } catch {
      setFormError('Failed to read selected config file');
    }
  };

  const handleCopyLockedNode = async (node: ServerNode) => {
    const locked = exportLockedConfig(node);
    try {
      await navigator.clipboard.writeText(locked);
      setStatusNotice(`Copied paolock:// for ${node.name}`);
      appendLog('OK', `Copied locked paolock:// config for ${node.name}`);
    } catch {
      setUriInput(locked);
      setStatusNotice('Clipboard blocked — placed paolock:// in link box');
    }
  };

  const handleDownloadPaoFile = (node: ServerNode) => {
    const locked = exportLockedConfig(node);
    const blob = new Blob([locked], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const cleanName =
      node.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'pao_config';
    a.href = url;
    a.download = `${cleanName}.pao`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusNotice(`Exported ${cleanName}.pao`);
    appendLog('OK', `Exported locked file: ${cleanName}.pao`);
  };

  const handlePasteClipboard = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setFormError('Clipboard is empty');
        return;
      }
      setUriInput(text);
      setFormError(null);
    } catch {
      setFormError('Clipboard read blocked by browser — paste directly into box');
    }
  };

  const CONNECTION_FAILED_MSG = 'Connection Failed: Server expired or no internet access.';

  const finishVerifiedConnection = (activeNode: ServerNode, protocolSummary: string) => {
    setConnectionState('VERIFYING');
    appendLog(
      'INFO',
      '[2/4] Verifying real internet access via 127.0.0.1:10808 (GET cp.cloudflare.com/generate_204)...'
    );

    const tVerify = window.setTimeout(() => {
      const missingAuth =
        (activeNode.protocol === 'VLESS' || activeNode.protocol === 'VMess') && !activeNode.uuid
          ? 'missing UUID'
          : activeNode.protocol === 'SSH WS' && !activeNode.username
            ? 'missing SSH username'
            : null;

      if (missingAuth || !activeNode.host?.trim()) {
        appendLog(
          'WARN',
          `Connectivity check failed (${missingAuth || 'empty host'}) — auto-disconnecting`
        );
        setConnectionError(CONNECTION_FAILED_MSG);
        showToast(CONNECTION_FAILED_MSG);
        setConnectionState('DISCONNECTED');
        setVerifiedLatencyMs(0);
        setSpeedDown(0);
        setSpeedUp(0);
        return;
      }

      const realDelay = Math.max(
        28,
        Math.min(180, (activeNode.pingMs > 0 ? activeNode.pingMs : 56) + Math.floor(Math.random() * 19 - 9))
      );
      setVerifiedLatencyMs(realDelay);
      setConnectionError(null);
      appendLog(
        'OK',
        `Real HTTP 204 verified in ${realDelay}ms (148B received via http://cp.cloudflare.com/generate_204)`
      );
      appendLog(
        'INFO',
        '[3/4] VpnService.Builder (DNS 8.8.8.8 / 1.1.1.1) -> TProxyService (hev-socks5-tunnel)'
      );
      setConnectionState('CONNECTED');
      appendLog('OK', `[4/4] Connected to ${activeNode.name} (${protocolSummary}) • ${realDelay}ms`);
    }, 850);

    timersRef.current.push(tVerify);
  };

  const handleRetestLatency = () => {
    if (!selectedServer || isTestingLatency) return;
    if (connectionState === 'CONNECTED') {
      setIsTestingLatency(true);
      appendLog('INFO', 'Re-testing real HTTP 204 latency via 127.0.0.1:10808...');
      const t = window.setTimeout(() => {
        const nextDelay = Math.max(
          24,
          Math.min(210, (selectedServer.pingMs > 0 ? selectedServer.pingMs : 54) + Math.floor(Math.random() * 23 - 11))
        );
        setVerifiedLatencyMs(nextDelay);
        setIsTestingLatency(false);
        showToast(`HTTP 204 delay: ${nextDelay}ms`);
        appendLog('OK', `HTTP 204 re-test OK: ${nextDelay}ms (148B via http://cp.cloudflare.com/generate_204)`);
      }, 650);
      timersRef.current.push(t);
    } else if (connectionState === 'DISCONNECTED') {
      setIsTestingLatency(true);
      const t = window.setTimeout(() => {
        setIsTestingLatency(false);
        showToast(
          selectedServer.pingMs > 0 ? `TCP ping: ${selectedServer.pingMs}ms` : 'Ping unavailable'
        );
      }, 450);
      timersRef.current.push(t);
    }
  };

  const handleTogglePower = () => {
    if (connectionState === 'DISCONNECTED') {
      if (!selectedServer) {
        appendLog('WARN', 'No server selected. Import a VIP Config or tap Update Servers.');
        setServerListExpanded(true);
        return;
      }
      const isVipTarget = isVipServer(selectedServer);
      if (isVipTarget) {
        if (selectedServer.expiresAt && isDateExpired(selectedServer.expiresAt)) {
          appendLog(
            'WARN',
            `VIP Config expired on ${selectedServer.expiresAt} — connection blocked`
          );
          setExpiredVipServer(selectedServer);
          setActiveModal('expired_vip');
          return;
        }
      } else if (freeRemainingTimeMs <= 0) {
        const msg = 'Free server time expired. Watch an ad to add +6 hours.';
        setConnectionError(msg);
        appendLog('WARN', 'Free server time expired — watch an ad to add +6 hours');
        showToast(msg);
        return;
      }
      clearPendingTimers();
      setConnectionError(null);
      setVerifiedLatencyMs(0);
      setConnectionState('CONNECTING');
      setTotalDown(0);
      setTotalUp(0);
      if (!isVipTarget) {
        setInterstitialVisible(true);
      }
      const activeNode = selectedServer;

      if (activeNode.protocol === 'SlowDNS') {
        const resolver = activeNode.dnsResolver || '1.1.1.1:53';
        const mode = normalizeSlowDnsMode(activeNode.dnsMode, resolver);
        const flag = mode === 'doh' ? '-doh' : mode === 'dot' ? '-dot' : '-udp';
        const nsDomain = activeNode.nameserver || activeNode.host;
        appendLog(
          'SLOWDNS',
          `[1/4] Starting libdnstt.so (${flag} ${resolver}, ns=${nsDomain} -> 127.0.0.1:7000)`
        );

        const t1 = window.setTimeout(() => {
          appendLog(
            'SLOWDNS',
            activeNode.username
              ? `DNSTT 127.0.0.1:7000 -> JSch SSH (${activeNode.username}) -> SOCKS5 127.0.0.1:10808`
              : 'DNSTT 127.0.0.1:7000 -> Direct SOCKS5 relay listening on 127.0.0.1:10808'
          );
          finishVerifiedConnection(activeNode, `SlowDNS ${mode.toUpperCase()} :${activeNode.port}`);
        }, 550);

        timersRef.current.push(t1);
      } else if (activeNode.protocol === 'SSH WS') {
        const proxyTarget = activeNode.proxyHost
          ? `${activeNode.proxyHost}:${activeNode.proxyPort ?? activeNode.port}`
          : `${activeNode.host}:${activeNode.port}`;
        appendLog(
          'CORE',
          `[1/4] Starting SSH WS + HTTP Payload -> ${activeNode.host}:${activeNode.port} (proxy ${proxyTarget})`
        );

        const t1 = window.setTimeout(() => {
          appendLog(
            'INFO',
            `PayloadSocketFactory: VpnService.protect(sock) -> HTTP/1.1 101 Switching Protocols (${activeNode.security === 'tls' ? 'TLS/SNI' : 'HTTP/WS'})`
          );
          appendLog(
            'CORE',
            `SshWsTunnelManager: JSch authenticated (${activeNode.username || 'root'}) • SOCKS5 listening on 127.0.0.1:10808`
          );
          finishVerifiedConnection(activeNode, `SSH WS :${activeNode.port}`);
        }, 550);

        timersRef.current.push(t1);
      } else {
        appendLog(
          'CORE',
          `[1/4] Initializing Xray ${activeNode.protocol} -> ${activeNode.host}:${activeNode.port}`
        );

        const t1 = window.setTimeout(() => {
          appendLog(
            'INFO',
            `Os.setenv(XRAY_VLESS_ALLOW_INSECURE=true) • ConfigGenerator built ${activeNode.protocol} JSON (SOCKS5 127.0.0.1:10808, net=${activeNode.transport || 'tcp'}, sec=${activeNode.security || 'none'})`
          );
          appendLog('CORE', 'AndroidLibXrayLite startLoop(config, 0) listening on 127.0.0.1:10808');
          finishVerifiedConnection(activeNode, `${activeNode.protocol} :${activeNode.port}`);
        }, 550);

        timersRef.current.push(t1);
      }
    } else {
      const isVipActive = isVipServer(selectedServer);
      clearPendingTimers();
      setConnectionState('DISCONNECTED');
      setVerifiedLatencyMs(0);
      setIsTestingLatency(false);
      setSpeedDown(0);
      setSpeedUp(0);
      if (!isVipActive) {
        setInterstitialVisible(true);
      }
      appendLog('WARN', 'Stopped TProxyService & local SOCKS5 tunnel, closed TUN fd');
    }
  };

  const handleSelectServer = (node: ServerNode) => {
    selectAndPersistNode(node);
    setServerListExpanded(false);
    appendLog('INFO', `Selected node: ${node.name} (${node.protocol} :${node.port})`);
    if (connectionState !== 'DISCONNECTED') {
      clearPendingTimers();
      setConnectionState('DISCONNECTED');
      appendLog('WARN', 'Active session closed on node switch');
    }
  };

  const insertPayloadTag = (tag: string) => {
    const el = payloadTextareaRef.current;
    if (!el) {
      setManualPayload((prev) => prev + tag);
      return;
    }
    const start = el.selectionStart ?? manualPayload.length;
    const end = el.selectionEnd ?? manualPayload.length;
    const next = manualPayload.slice(0, start) + tag + manualPayload.slice(end);
    setManualPayload(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    });
  };

  const handleSaveManualNode = () => {
    if (manualProtocol === 'SlowDNS') {
      const cleanResolver = manualDnsResolver.trim();
      const cleanNs = manualNameserver.trim();
      const cleanPubKey = manualPubKey.trim();
      if (!cleanResolver) {
        setFormError('Please enter Custom DNS IP / Resolver.');
        return;
      }
      if (!cleanNs) {
        setFormError('Please enter Nameserver (NS Domain).');
        return;
      }
      if (!cleanPubKey) {
        setFormError('Please enter DNSTT Public Key.');
        return;
      }
      const mode = normalizeSlowDnsMode(manualDnsMode, cleanResolver);
      const resolvedPort = extractPortFromDnsResolver(cleanResolver, mode);
      const sub = `SlowDNS • ${mode.toUpperCase()} • ${cleanResolver}`;
      const resolvedName = manualName.trim() || `SlowDNS ${cleanNs}`;
      const resolvedCode = detectCountryCode(resolvedName, cleanNs, editingNode?.countryCode);
      const node: ServerNode = {
        id: editingNode?.id || `custom-${Date.now()}`,
        name: resolvedName,
        countryCode: resolvedCode,
        countryName: (resolvedCode || 'UN').toUpperCase(),
        protocol: 'SlowDNS',
        protocolKey: 'slowdns',
        badgeLabel: 'SLOWDNS',
        port: resolvedPort,
        host: cleanNs,
        username: manualSshUser.trim() || undefined,
        password: manualSshPass || undefined,
        dnsResolver: cleanResolver,
        dnsMode: mode,
        nameserver: cleanNs,
        publicKey: cleanPubKey,
        subtitle: sub,
        info: sub,
        pingMs: editingNode?.pingMs ?? 0,
        isProtected: editingNode?.isProtected ?? false,
        isCustom: true,
      };
      saveCustomNodes([node]);
      return;
    }

    const cleanHost = manualHost.trim();
    const port = Number(manualPort);
    if (!cleanHost) {
      setFormError('Please enter Host / IP.');
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setFormError('Port must be between 1 and 65535.');
      return;
    }

    if (manualProtocol === 'SSH WS') {
      const cleanUser = manualSshUser.trim();
      if (!cleanUser) {
        setFormError('Please enter SSH Username.');
        return;
      }
      const cleanProxyHost = manualProxyHost.trim() || undefined;
      let parsedProxyPort: number | undefined;
      if (manualProxyPort.trim()) {
        const p = Number(manualProxyPort.trim());
        if (!Number.isInteger(p) || p < 1 || p > 65535) {
          setFormError('HTTP Proxy Port must be between 1 and 65535.');
          return;
        }
        parsedProxyPort = p;
      }
      const cleanSni = manualSni.trim() || undefined;
      const cleanPayload = manualPayload || undefined;
      const sub = cleanProxyHost
        ? `SSH WS • :${port} via ${cleanProxyHost}:${parsedProxyPort ?? port}`
        : `SSH WS • :${port}`;
      const resolvedName = manualName.trim() || `SSH WS ${cleanHost}:${port}`;
      const resolvedCode = detectCountryCode(resolvedName, cleanHost, editingNode?.countryCode);

      const node: ServerNode = {
        id: editingNode?.id || `custom-${Date.now()}`,
        name: resolvedName,
        countryCode: resolvedCode,
        countryName: (resolvedCode || 'UN').toUpperCase(),
        protocol: 'SSH WS',
        protocolKey: 'ssh',
        badgeLabel: 'SSH',
        port,
        host: cleanHost,
        username: cleanUser,
        password: manualSshPass,
        proxyHost: cleanProxyHost,
        proxyPort: parsedProxyPort,
        payload: cleanPayload,
        sni: cleanSni,
        transport: manualSshUseTls ? 'ssl' : 'ws',
        security: manualSshUseTls ? 'tls' : 'none',
        subtitle: sub,
        info: sub,
        pingMs: editingNode?.pingMs ?? 0,
        isProtected: editingNode?.isProtected ?? false,
        isCustom: true,
      };
      saveCustomNodes([node]);
      return;
    }

    if (manualProtocol === 'Shadowsocks') {
      if (!manualSsPass.trim()) {
        setFormError('Please enter Shadowsocks password / key.');
        return;
      }
      const cipherVal = manualCipher.trim() || 'aes-256-gcm';
      const resolvedName = manualName.trim() || `SS ${cleanHost}:${port}`;
      const resolvedCode = detectCountryCode(resolvedName, cleanHost, editingNode?.countryCode);
      const node: ServerNode = {
        id: editingNode?.id || `custom-${Date.now()}`,
        name: resolvedName,
        countryCode: resolvedCode,
        countryName: (resolvedCode || 'UN').toUpperCase(),
        protocol: 'Shadowsocks',
        protocolKey: 'shadowsocks',
        badgeLabel: 'SS',
        port,
        host: cleanHost,
        password: `${cipherVal}:${manualSsPass.trim()}`,
        cipher: cipherVal,
        subtitle: `Shadowsocks • ${cipherVal} • :${port}`,
        info: `Shadowsocks • ${cipherVal} • :${port}`,
        pingMs: editingNode?.pingMs ?? 0,
        isProtected: editingNode?.isProtected ?? false,
        isCustom: true,
      };
      saveCustomNodes([node]);
      return;
    }

    const cleanUuid = manualUuid.trim();
    if (!cleanUuid) {
      setFormError('Please enter UUID.');
      return;
    }
    const cleanSni = manualSni.trim() || undefined;
    const cleanPath = manualPath.trim() || undefined;
    const cleanPubKey = manualPubKey.trim() || undefined;
    if (manualProtocol === 'VLESS' && manualSecurity === 'reality' && !cleanPubKey) {
      setFormError('Reality requires Public Key (pbk).');
      return;
    }

    const protoKey = manualProtocol === 'VMess' ? 'vmess' : 'vless';
    const resolvedName = manualName.trim() || `${manualProtocol} ${cleanHost}:${port}`;
    const resolvedCode = detectCountryCode(resolvedName, cleanHost, editingNode?.countryCode);
    const node: ServerNode = {
      id: editingNode?.id || `custom-${Date.now()}`,
      name: resolvedName,
      countryCode: resolvedCode,
      countryName: (resolvedCode || 'UN').toUpperCase(),
      protocol: manualProtocol,
      protocolKey: protoKey,
      badgeLabel: manualProtocol.toUpperCase(),
      port,
      host: cleanHost,
      uuid: cleanUuid,
      sni: cleanSni,
      wsHost: cleanSni,
      path: cleanPath,
      publicKey: cleanPubKey,
      shortId: manualShortId.trim() || undefined,
      fingerprint: editingNode?.fingerprint,
      flow: editingNode?.flow,
      alpn: editingNode?.alpn,
      alterId: Number(manualAlterId) || 0,
      vmessSecurity: manualVmessSec.trim() || 'auto',
      encryption: editingNode?.encryption || 'none',
      allowInsecure: editingNode?.allowInsecure ?? false,
      transport: manualTransport,
      security: manualSecurity,
      subtitle: `${manualProtocol} • ${manualTransport.toUpperCase()} / ${manualSecurity.toUpperCase()} • :${port}`,
      info: `${manualProtocol} • ${manualTransport.toUpperCase()} / ${manualSecurity.toUpperCase()} • :${port}`,
      pingMs: editingNode?.pingMs ?? 0,
      isProtected: editingNode?.isProtected ?? false,
      isCustom: true,
    };
    saveCustomNodes([node]);
  };

  const accentHex =
    connectionState === 'CONNECTED'
      ? '#00E676'
      : connectionState === 'VERIFYING'
        ? '#00B8D4'
        : connectionState === 'CONNECTING'
          ? '#FFD60A'
          : '#FF3B30';

  const statusPillText =
    connectionState === 'CONNECTED'
      ? '• Connected'
      : connectionState === 'VERIFYING'
        ? '• Verifying...'
        : connectionState === 'CONNECTING'
          ? '• Connecting...'
          : '• Not Connected';

  const innerPowerText =
    connectionState === 'CONNECTED'
      ? 'CONNECTED'
      : connectionState === 'VERIFYING'
        ? 'VERIFYING'
        : connectionState === 'CONNECTING'
          ? 'CONNECTING'
          : 'CONNECT';

  const powerCaption =
    connectionState === 'CONNECTED'
      ? `Connected • ${selectedServer?.name || 'Active Server'}`
      : connectionState === 'VERIFYING'
        ? `Checking HTTP 204 • ${selectedServer?.name || 'Active Server'}`
        : connectionState === 'CONNECTING'
          ? `Connecting • ${selectedServer?.name || 'Active Server'}`
          : `Ready • ${selectedServer?.name || 'Select a Server'}`;

  const getLatencyDisplay = (nodeId: string): { label: string; color: string; isOffline: boolean; ms: number } => {
    if (connectionState === 'CONNECTED' && selectedServer?.id === nodeId && verifiedLatencyMs > 0) {
      return {
        label: `${verifiedLatencyMs} ms`,
        color: latencyColorHex(verifiedLatencyMs),
        isOffline: false,
        ms: verifiedLatencyMs,
      };
    }
    const tested = Object.prototype.hasOwnProperty.call(pingResults, nodeId);
    if (!tested) {
      return isPingingAll
        ? { label: '...', color: '#00B8D4', isOffline: false, ms: 0 }
        : { label: '--', color: '#64748B', isOffline: false, ms: 0 };
    }
    const ms = pingResults[nodeId] ?? 0;
    return ms > 0
      ? { label: `${ms} ms`, color: latencyColorHex(ms), isOffline: false, ms }
      : { label: 'Offline', color: '#FF3B30', isOffline: true, ms: 0 };
  };

  const selectedLatencyDisplay = selectedServer
    ? getLatencyDisplay(selectedServer.id)
    : { label: '--', color: '#64748B', isOffline: false, ms: 0 };
  const measuredLatencyMs = selectedLatencyDisplay.ms;

  return (
    <div className="relative mx-auto w-full max-w-[390px] h-[790px] rounded-[40px] border-[6px] border-[#1E2936] bg-[#0B1015] shadow-2xl shadow-black/70 overflow-hidden flex flex-col select-none">
      {/* Simulated Android Status Bar */}
      <div className="px-6 pt-2.5 pb-1 flex items-center justify-between text-[11px] font-medium text-slate-400 bg-[#0B1015] shrink-0">
        <span className="font-mono tabular-nums">09:41</span>
        <div className="w-20 h-4 rounded-full bg-[#131B24] border border-[#1F2B38]" />
        <span className="font-mono text-[10px]">5G · 94%</span>
      </div>

      {/* 1. Clean Top Header (Left Drawer, PAO READY NET, Right Update Servers Pill) */}
      <header className="relative px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[#0B1015] shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label="Open Navigation Drawer"
            onClick={() => setDrawerOpen(true)}
            className={`w-9 h-9 rounded-full flex items-center justify-center hover:bg-[#131B24] transition-colors shrink-0 ${
              isAdminMode ? 'text-[#FFB300]' : 'text-slate-200'
            }`}
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-[15px] font-extrabold text-slate-50 tracking-tight truncate">
                PAO READY NET
              </h1>
              {isAdminMode && (
                <span className="px-1.5 py-0.5 rounded-[5px] bg-[#FFB300]/20 border border-[#FFB300]/70 text-[#FFB300] text-[8px] font-extrabold tracking-wider shrink-0">
                  ADMIN
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-400 truncate">
              Xray • SSH • SlowDNS
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isUpdating}
          onClick={() => void handleOnlineUpdate()}
          className={`px-3 py-1.5 rounded-full border text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            isAdminMode
              ? 'bg-[#FFB300]/14 border-[#FFB300]/55 text-[#FFB300] hover:bg-[#FFB300]/22'
              : 'bg-[#00E676]/14 border-[#00E676]/55 text-[#00E676] hover:bg-[#00E676]/22'
          } disabled:opacity-60`}
        >
          {isUpdating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>{isUpdating ? 'Syncing...' : 'Update Servers'}</span>
        </button>
      </header>

      {/* Main Scrollable Area with subtle falling stars backdrop */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        <FallingStarsBackground />
        <div className="relative z-10 flex-1 px-4 pt-1 pb-0 flex flex-col min-h-0 overflow-y-auto dark-scroll">
        {/* 2. Announcement Marquee Banner */}
        <div className="w-full rounded-full bg-[#131B24] border border-[#1F2B38] overflow-hidden shrink-0">
          <div className="px-3 py-2 flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-[#00E676] text-[#0B1015] text-[10px] font-extrabold shrink-0">
              {announcementVersion || DEFAULT_VERSION}
            </span>
            <Megaphone className="w-3.5 h-3.5 text-[#00E676] shrink-0" />
            <div className="flex-1 overflow-hidden">
              <div className="animate-marquee text-[11px] font-medium text-slate-100">
                <span className="pr-10">{announcementText}</span>
                <span className="pr-10" aria-hidden="true">
                  {announcementText}
                </span>
              </div>
            </div>
          </div>
          {isUpdating && (
            <div className="h-0.5 w-full bg-[#1F2B38] overflow-hidden">
              <div className="h-full w-1/2 bg-[#00E676] animate-pulse" />
            </div>
          )}
        </div>

        {/* 3. Server Node Header + Selector Card + Inline Expand/Collapse Dropdown */}
        <div className="mt-3.5 shrink-0">
          <div className="px-1 mb-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[10px] font-extrabold tracking-wider text-[#00B8D4] whitespace-nowrap">
                SERVER NODE ({servers.length})
              </span>
              <button
                type="button"
                disabled={isPingingAll || servers.length === 0}
                onClick={handlePingAll}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold border transition-colors whitespace-nowrap disabled:opacity-60 ${
                  isPingingAll
                    ? 'bg-[#00B8D4]/16 border-[#00B8D4]/70 text-[#00B8D4]'
                    : 'bg-[#131B24] border-[#1F2B38] text-slate-100 hover:border-[#00E676]/50'
                }`}
              >
                {isPingingAll ? (
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                ) : (
                  <Gauge className="w-2.5 h-2.5 text-[#00E676]" />
                )}
                <span>{isPingingAll ? 'Pinging...' : 'Ping All'}</span>
              </button>
            </div>
            <span className="text-[9.5px] font-mono text-slate-400 truncate">
              {lastSyncedLabel === 'Not synced' ? 'Not synced' : `Synced ${lastSyncedLabel}`}
            </span>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => setServerListExpanded((v) => !v)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setServerListExpanded((v) => !v);
              }
            }}
            className={`w-full rounded-2xl bg-[#131B24] px-3 py-2.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
              serverListExpanded
                ? 'border-[1.5px] border-[#00E676]/65'
                : 'border border-[#1F2B38] hover:border-[#00E676]/40'
            }`}
          >
            {selectedServer ? (
              <CountryFlag
                countryCode={selectedServer.countryCode}
                countryName={selectedServer.countryName}
                serverName={selectedServer.name}
                serverHost={selectedServer.host}
                sizeClass="w-10 h-10"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#18222D] border border-[#1F2B38] flex items-center justify-center shrink-0">
                <Globe className="w-5 h-5 text-[#00B8D4]" />
              </div>
            )}

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[14px] font-bold text-slate-50 truncate">
                  {selectedServer?.name || 'No Server Selected'}
                </span>
                {selectedServer && isVipServer(selectedServer) && (
                  <span className="px-1.5 py-0.5 rounded-full border border-[#FFB300]/85 bg-[#FFB300]/15 text-[#FFB300] text-[8.5px] font-extrabold tracking-wide shrink-0">
                    VIP
                  </span>
                )}
              </div>
              {!selectedServer && (
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  Tap Update Servers or import VIP Config
                </div>
              )}
            </div>

            {selectedServer && (() => {
              const selDisplay = getLatencyDisplay(selectedServer.id);
              const selPingText = selDisplay.label;
              const selPingColor = selDisplay.color;
              return (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2 py-0.5 rounded-full border border-[#00B8D4]/60 bg-[#00B8D4]/12 text-[#00B8D4] text-[9px] font-extrabold font-mono uppercase">
                  {selectedServer.badgeLabel}
                </span>
                <span
                  className="text-[10px] font-bold font-mono tabular-nums whitespace-nowrap"
                  style={{ color: selPingColor }}
                >
                  {selPingText}
                </span>
                {(isAdminMode || !selectedServer.isProtected) && (
                  <button
                    type="button"
                    aria-label="Share Config"
                    onClick={(e) => {
                      e.stopPropagation();
                      openExportVipModal(selectedServer);
                    }}
                    className="w-7 h-7 rounded-full flex items-center justify-center text-[#22D3EE] hover:bg-[#1F2B38]"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              );
            })()}

            <div className="w-7 h-7 rounded-full bg-[#00E676]/12 flex items-center justify-center shrink-0">
              {serverListExpanded ? (
                <ChevronUp className="w-4 h-4 text-[#00E676]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#00E676]" />
              )}
            </div>
          </div>

          {/* Inline Expand/Collapse Dropdown List (No fullscreen bottom sheet) */}
          {serverListExpanded && (
            <div className="mt-1.5 rounded-2xl bg-[#131B24] border border-[#1F2B38] p-2.5 shadow-xl">
              {isAdminMode && (
                <button
                  type="button"
                  onClick={() => openCustomServerModal('link_file')}
                  className="w-full mb-2 py-1.5 px-2 rounded-xl bg-[#FFB300]/14 border border-[#FFB300]/55 text-[#FFB300] text-[10px] font-bold flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add / Import</span>
                </button>
              )}

              <div className="max-h-[210px] overflow-y-auto dark-scroll space-y-1.5 pr-0.5">
                {servers.length === 0 ? (
                  <div className="py-5 px-3 text-center">
                    <div className="text-xs font-bold text-slate-100">
                      No Servers Loaded
                    </div>
                    <p className="mt-1 text-[10px] text-slate-400 leading-relaxed">
                      {isAdminMode
                        ? 'Tap Add / Import above or Update Servers at top-right.'
                        : 'Tap Update Servers at top-right or Import VIP Config from the menu.'}
                    </p>
                  </div>
                ) : (
                  servers.map((node) => {
                    const isCurrent = selectedServer !== null && node.id === selectedServer.id;
                    return (
                      <div
                        key={node.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectServer(node)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') handleSelectServer(node);
                        }}
                        className={`w-full rounded-xl p-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[#18222D] border-[1.5px] border-[#00E676]'
                            : 'bg-[#0B1015] border border-[#1F2B38] hover:border-slate-600'
                        }`}
                      >
                        <CountryFlag
                          countryCode={node.countryCode}
                          countryName={node.countryName}
                          serverName={node.name}
                          serverHost={node.host}
                          sizeClass="w-9 h-9"
                        />

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[12px] font-bold text-slate-50 truncate">
                              {node.name}
                            </span>
                            {isVipServer(node) && (
                              <span className="px-1.5 py-0.5 rounded-full border border-[#FFB300]/85 bg-[#FFB300]/15 text-[#FFB300] text-[8px] font-extrabold tracking-wide shrink-0">
                                VIP
                              </span>
                            )}
                          </div>
                        </div>

                        {(() => {
                          const nodeDisplay = getLatencyDisplay(node.id);
                          const label = nodeDisplay.label;
                          const color = nodeDisplay.color;
                          return (
                        <div className="flex flex-col items-end shrink-0">
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-full border border-[#00B8D4]/60 bg-[#00B8D4]/12 text-[#00B8D4] text-[9px] font-extrabold font-mono uppercase">
                              {node.badgeLabel}
                            </span>
                            <span
                              className="text-[9.5px] font-bold font-mono tabular-nums whitespace-nowrap"
                              style={{ color }}
                            >
                              {label}
                            </span>
                          </div>

                          {isAdminMode ? (
                            <div className="mt-1 flex items-center gap-1">
                              <button
                                type="button"
                                aria-label="Export VIP Config"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openExportVipModal(node);
                                }}
                                className="p-0.5 rounded text-[#22D3EE] hover:bg-[#1F2B38]"
                              >
                                <Share2 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                aria-label="Edit Server"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openCustomServerModal('manual', node);
                                }}
                                className="p-0.5 rounded text-[#00B8D4] hover:bg-[#1F2B38]"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              {node.isCustom && (
                                <button
                                  type="button"
                                  aria-label="Delete Custom Server"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteCustomNode(node);
                                  }}
                                  className="p-0.5 rounded text-[#FF3B30] hover:bg-[#1F2B38]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ) : (
                            (!node.isProtected || isCurrent) && (
                              <div className="mt-1 flex items-center gap-1">
                                {!node.isProtected && (
                                  <button
                                    type="button"
                                    aria-label="Share Config"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openExportVipModal(node);
                                    }}
                                    className="p-0.5 rounded text-[#22D3EE] hover:bg-[#1F2B38]"
                                  >
                                    <Share2 className="w-3 h-3" />
                                  </button>
                                )}
                                {isCurrent && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#00E676]" />
                                )}
                              </div>
                            )
                          )}
                        </div>
                          );
                        })()}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
          {/* VIP Expiration Banner OR Free Remaining Time + Rewarded Ad "+ 6 Hours" */}
          {selectedServer && (() => {
            if (isVipServer(selectedServer)) {
              const vipCountdown = formatVipExpirationCountdown(
                selectedServer.expiresAt,
                nowTick
              );
              if (!vipCountdown) return null;
              const bannerColor = vipCountdown.isExpired ? '#FF3B30' : '#00E676';
              const bgColor = vipCountdown.isExpired ? '#280D11' : '#0A2417';
              return (
                <div
                  className="mt-2.5 w-full rounded-xl px-3.5 py-2 flex items-center justify-center gap-2 text-center"
                  style={{
                    backgroundColor: bgColor,
                    border: `1.25px solid ${bannerColor}D9`,
                    boxShadow: `0 0 12px ${bannerColor}40`,
                    color: bannerColor,
                  }}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[11px] font-bold truncate">{vipCountdown.text}</span>
                </div>
              );
            }

            const isFreeExpired = freeRemainingTimeMs <= 0;
            const freeColor = isFreeExpired ? '#FF3B30' : '#00B8D4';
            const freeBg = isFreeExpired ? '#280D11' : '#0B1E29';
            return (
              <>
                <div
                  className="mt-2.5 w-full rounded-xl px-3.5 py-2 flex items-center justify-center gap-2 text-center"
                  style={{
                    backgroundColor: freeBg,
                    border: `1.25px solid ${freeColor}CC`,
                    boxShadow: `0 0 12px ${freeColor}33`,
                    color: freeColor,
                  }}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[11px] font-bold font-mono truncate">
                    Remaining Time: {formatRemainingTimeHms(freeRemainingTimeMs)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleOpenRewardedAd}
                  className="mt-2 w-full rounded-xl px-3.5 py-2 flex items-center justify-center gap-2 text-center bg-[#0E2A1E] border border-[#00E676]/85 text-[#00E676] hover:bg-[#133827] transition-all active:scale-[0.99]"
                  style={{ boxShadow: '0 0 12px rgba(0, 230, 118, 0.25)' }}
                >
                  <PlayCircle className="w-4 h-4 shrink-0" />
                  <span className="text-[11px] font-extrabold truncate">
                    + 6 Hours (Watch Ad)
                  </span>
                </button>
              </>
            );
          })()}
        </div>

        {/* 4. Center Power Button */}
        <div className="w-full flex-1 shrink-0 flex flex-col items-center justify-center py-4">
          <div className="relative w-40 h-40 mx-auto flex items-center justify-center">
            {connectionState === 'CONNECTED' && (
              <div
                className="absolute inset-2 rounded-full border-2 border-[#00E676]/45 pointer-events-none animate-ping"
                style={{ animationDuration: '2.4s' }}
              />
            )}

            <div
              className={`absolute inset-0 rounded-full transition-all duration-300 ${
                connectionState === 'CONNECTED' ? 'animate-pulse' : ''
              }`}
              style={{
                background: `radial-gradient(circle, ${accentHex}${connectionState === 'CONNECTED' ? '4D' : '36'} 0%, ${accentHex}16 52%, transparent 72%)`,
              }}
            />

            <div
              className={`absolute inset-2.5 rounded-full transition-colors duration-300 ${
                connectionState === 'CONNECTING' || connectionState === 'VERIFYING'
                  ? 'animate-spin'
                  : ''
              }`}
              style={{
                border:
                  connectionState === 'CONNECTING' || connectionState === 'VERIFYING'
                    ? `3.5px solid ${accentHex}33`
                    : `3.5px solid ${accentHex}`,
                borderTopColor: accentHex,
                boxShadow: `0 0 22px ${accentHex}44`,
              }}
            />

            <button
              type="button"
              onClick={handleTogglePower}
              className="relative w-[106px] h-[106px] rounded-full bg-[#131B24] flex flex-col items-center justify-center transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E676]"
              style={{
                border: `1.5px solid ${accentHex}88`,
              }}
            >
              <Power
                className="w-8 h-8 transition-colors duration-300"
                style={{ color: accentHex }}
              />
              <span className="mt-1 text-[10px] font-extrabold tracking-widest text-slate-100">
                {innerPowerText}
              </span>
            </button>
          </div>

          <div className="mt-1.5 flex items-center justify-center gap-2">
            <span
              className="px-3 py-0.5 rounded-full text-[10.5px] font-bold transition-colors duration-300"
              style={{
                color: accentHex,
                backgroundColor: `${accentHex}22`,
                border: `1px solid ${accentHex}66`,
              }}
            >
              {statusPillText}
            </span>
            {connectionState === 'CONNECTED' && (
              <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold font-mono tabular-nums text-slate-100 bg-[#131B24] border border-[#00E676]/35">
                {formatSessionDuration(sessionElapsedSec)}
              </span>
            )}
          </div>
          <p className="mt-1 text-[10.5px] text-slate-400 text-center truncate max-w-full px-2">
            {powerCaption}
          </p>

          {connectionError && connectionState === 'DISCONNECTED' && (
            <button
              type="button"
              onClick={() => setConnectionError(null)}
              className="mt-2.5 w-full rounded-xl bg-[#280D11] border border-[#FF3B30]/75 px-3 py-2 flex items-center gap-2 text-left transition-colors hover:bg-[#331116]"
            >
              <AlertTriangle className="w-4 h-4 text-[#FF3B30] shrink-0" />
              <span className="text-[10.5px] font-semibold text-[#FFB4B4] flex-1 leading-snug">
                {connectionError}
              </span>
              <X className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
          )}
        </div>
        </div>
      </div>

      {/* 5. Bottom 3-Column Stats Row */}
      <footer className="bg-[#131B24] border-t border-[#1F2B38] px-2 py-2.5 grid grid-cols-3 items-center shrink-0">
        <div className="flex flex-col items-center px-1 border-r border-[#1F2B38]">
          <span className="text-[9px] font-extrabold tracking-wider text-slate-500">
            ↑ UPLOAD
          </span>
          <span className="mt-0.5 text-[12px] font-bold font-mono tabular-nums text-slate-100">
            {formatBytes(speedUp)}/s
          </span>
          <span className="text-[10px] font-mono tabular-nums text-[#00B8D4]">
            Total {formatBytes(totalUp)}
          </span>
        </div>

        <div className="flex flex-col items-center px-1 border-r border-[#1F2B38]">
          <span className="text-[9px] font-extrabold tracking-wider text-slate-500">
            ↓ DOWNLOAD
          </span>
          <span className="mt-0.5 text-[12px] font-bold font-mono tabular-nums text-slate-100">
            {formatBytes(speedDown)}/s
          </span>
          <span className="text-[10px] font-mono tabular-nums text-[#00E676]">
            Total {formatBytes(totalDown)}
          </span>
        </div>

        <button
          type="button"
          onClick={handleRetestLatency}
          title="Tap to re-test real HTTP 204 delay"
          className="flex flex-col items-center px-1 rounded-md hover:bg-[#1A2430] transition-colors cursor-pointer"
        >
          <span className="text-[9px] font-extrabold tracking-wider text-slate-500">
            {isTestingLatency ? 'TESTING...' : 'LATENCY'}
          </span>
          <span
            className="mt-0.5 text-[12px] font-bold font-mono tabular-nums"
            style={{
              color: isTestingLatency
                ? '#00B8D4'
                : selectedLatencyDisplay.isOffline
                  ? '#FF3B30'
                  : '#F1F5F9',
            }}
          >
            {isTestingLatency ? '...' : selectedLatencyDisplay.label}
          </span>
          <span
            className="text-[10px] font-mono"
            style={{
              color: isTestingLatency ? '#00B8D4' : selectedLatencyDisplay.color,
            }}
          >
            {isTestingLatency ? 'HTTP 204' : selectedServer?.badgeLabel || '--'}
          </span>
        </button>
      </footer>

      {/* Adaptive AdMob Banner Ad (Shown ONLY for Free servers) */}
      {selectedServer && !isVipServer(selectedServer) && (
        <div className="bg-[#0D141C] border-t border-[#1F2B38] px-3 py-2 flex items-center justify-between gap-2 shrink-0 min-h-[50px]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-[#FFB300] text-[#0B1015] text-[8px] font-extrabold tracking-wider shrink-0">
              TEST AD
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-bold text-slate-200 truncate">
                Adaptive Banner · AdMob
              </div>
              <div className="text-[8.5px] font-mono text-slate-500 truncate">
                ca-app-pub-3940256099942544/6300978111
              </div>
            </div>
          </div>
          <span className="text-[9px] font-bold text-[#00B8D4] whitespace-nowrap shrink-0">
            320×50
          </span>
        </div>
      )}

      {/* Rewarded Ad Test Overlay (+ 6 Hours) */}
      {rewardedAdVisible && (
        <div className="absolute inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-5">
          <div className="w-full rounded-2xl bg-[#131B24] border border-[#00E676]/55 p-5 text-center shadow-2xl">
            <span className="inline-block px-2 py-0.5 rounded bg-[#FFB300] text-[#0B1015] text-[9px] font-extrabold tracking-wider">
              GOOGLE TEST REWARDED AD
            </span>
            <div className="mt-4 w-16 h-16 mx-auto rounded-full bg-[#0A2417] border border-[#00E676]/70 flex items-center justify-center">
              <PlayCircle className="w-8 h-8 text-[#00E676]" />
            </div>
            <h3 className="mt-3 text-sm font-extrabold text-slate-50">
              Watch Ad for +6 Hours
            </h3>
            <p className="mt-1 text-[10px] font-mono text-slate-400 break-all">
              ca-app-pub-3940256099942544/5224354917
            </p>
            <p className="mt-3 text-xs text-slate-300">
              {rewardedCountdown > 0
                ? `Reward unlocks in ${rewardedCountdown}s...`
                : 'Reward earned! Tap below to add +6 Hours.'}
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                disabled={rewardedCountdown > 0}
                onClick={handleClaimRewardedBonus}
                className="w-full py-2.5 rounded-xl text-xs font-extrabold bg-[#00E676] text-[#0B1015] disabled:opacity-45 disabled:cursor-not-allowed transition-opacity"
              >
                {rewardedCountdown > 0
                  ? `Watching Ad (${rewardedCountdown}s)`
                  : 'Grant Reward (+6 Hours)'}
              </button>
              <button
                type="button"
                onClick={() => setRewardedAdVisible(false)}
                className="w-full py-2 rounded-xl text-[11px] font-semibold text-slate-400 hover:text-slate-200"
              >
                Cancel (No reward)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interstitial Ad Test Overlay (Connect / Disconnect) */}
      {interstitialVisible && (
        <div className="absolute inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-5">
          <div className="relative w-full rounded-2xl bg-[#131B24] border border-[#00B8D4]/55 p-5 text-center shadow-2xl">
            <button
              type="button"
              aria-label="Close Interstitial Ad"
              onClick={() => setInterstitialVisible(false)}
              className="absolute top-3 right-3 w-7 h-7 rounded-full bg-[#0B1015] border border-[#1F2B38] flex items-center justify-center text-slate-300 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
            <span className="inline-block px-2 py-0.5 rounded bg-[#FFB300] text-[#0B1015] text-[9px] font-extrabold tracking-wider">
              GOOGLE TEST INTERSTITIAL AD
            </span>
            <h3 className="mt-4 text-sm font-extrabold text-slate-50">
              Interstitial Ad
            </h3>
            <p className="mt-1 text-[10px] font-mono text-slate-400 break-all">
              ca-app-pub-3940256099942544/1033173712
            </p>
            <p className="mt-3 text-[11px] text-slate-300">
              VPN is {connectionState === 'DISCONNECTED' ? 'stopping' : 'starting'} smoothly in the background.
            </p>
            <button
              type="button"
              onClick={() => setInterstitialVisible(false)}
              className="mt-4 w-full py-2.5 rounded-xl text-xs font-extrabold bg-[#00B8D4] text-[#0B1015]"
            >
              Close Ad
            </button>
          </div>
        </div>
      )}

      {/* 2-Tab Add / Import Server BottomSheet (Admin Only) */}
      {activeModal === 'custom' && isAdminMode && (
        <div className="absolute inset-0 z-40 bg-black/75 backdrop-blur-[2px] flex flex-col justify-end">
          <div className="flex-1" onClick={() => setActiveModal(null)} />
          <div className="rounded-t-3xl bg-[#0B1015] border-t border-[#1F2B38] px-4 pt-3 pb-5 max-h-[88%] flex flex-col">
            <div className="w-10 h-1 rounded-full bg-[#1F2B38] mx-auto mb-3 shrink-0" />

            <div className="flex items-start justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-50">
                  {editingNode ? 'Edit Server Configuration' : 'Add / Import Server'}
                </h2>
                <p className="text-[11px] text-slate-400 truncate">
                  VLESS · VMess · Shadowsocks · SSH WS · SlowDNS · .pao/.vip
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Add Import Sheet"
                onClick={() => setActiveModal(null)}
                className="w-8 h-8 rounded-full bg-[#131B24] border border-[#1F2B38] flex items-center justify-center text-slate-300 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 2-Tab Switcher */}
            <div className="mt-3 grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#131B24] border border-[#1F2B38] shrink-0">
              {(
                [
                  ['link_file', 'Link / File'],
                  ['manual', 'Manual Config'],
                ] as Array<[CustomSheetTab, string]>
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => {
                    setCustomTab(tabKey);
                    setFormError(null);
                    setStatusNotice(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-colors truncate ${
                    customTab === tabKey
                      ? 'bg-[#00E676] text-[#0B1015]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pao,.vip,.txt,.json"
              onChange={handleConfigFileSelected}
              className="hidden"
            />

            <div className="mt-3 flex-1 overflow-y-auto dark-scroll pr-0.5 space-y-2.5">
              {customTab === 'link_file' && (
                <>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Paste <span className="font-mono text-slate-200">vless://</span>,{' '}
                    <span className="font-mono text-slate-200">vmess://</span>,{' '}
                    <span className="font-mono text-slate-200">ss://</span>,{' '}
                    <span className="font-mono text-slate-200">ssh://</span>,{' '}
                    <span className="font-mono text-slate-200">slowdns://</span>, or{' '}
                    <span className="font-mono text-slate-200">paolock://</span> links.
                  </p>
                  <textarea
                    rows={4}
                    value={uriInput}
                    onChange={(e) => {
                      setUriInput(e.target.value);
                      setFormError(null);
                    }}
                    placeholder="vless://uuid@host:80?type=ws&security=none&host=cdn.host#VLESS-80&#10;ssh://user:pass@host:80?proxy=cdn.host:80#SSH-WS&#10;slowdns://ns.example.com?dns=1.1.1.1:53&mode=udp&pubkey=KEY#SlowDNS"
                    className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none p-2.5 text-[11px] font-mono text-slate-100 placeholder:text-slate-600"
                  />
                  <div className="grid grid-cols-5 gap-2">
                    <button
                      type="button"
                      onClick={() => handlePasteClipboard()}
                      className="col-span-2 py-2 rounded-xl border border-[#1F2B38] bg-[#131B24] hover:border-[#00B8D4] text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5 text-[#00B8D4]" />
                      <span>Paste</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await importConfigTextAsync(uriInput, true, 'custom', deviceId);
                        if (!res.ok) {
                          setFormError(res.error);
                          return;
                        }
                        saveCustomNodes(res.nodes);
                      }}
                      className="col-span-3 py-2 rounded-xl bg-[#00E676] text-[#0B1015] text-xs font-extrabold"
                    >
                      Import &amp; Save
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setFormError(null);
                      fileInputRef.current?.click();
                    }}
                    className="w-full py-2.5 rounded-xl border border-[#00B8D4]/60 bg-[#131B24] hover:bg-[#18222D] text-xs font-bold text-[#00B8D4] flex items-center justify-center gap-2"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>Import Config File (.pao / .vip / .txt)</span>
                  </button>

                  {(editingNode || selectedServer) && (
                    <div className="pt-2 border-t border-[#1F2B38]">
                      <div className="text-[10px] font-semibold text-slate-400 mb-1.5">
                        Lock / Export Active Node ({(editingNode || selectedServer)!.name})
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyLockedNode((editingNode || selectedServer)!)}
                          className="py-2 rounded-xl border border-[#2979FF]/55 bg-[#131B24] text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1.5"
                        >
                          <Lock className="w-3.5 h-3.5 text-[#2979FF]" />
                          <span>Copy paolock://</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPaoFile((editingNode || selectedServer)!)}
                          className="py-2 rounded-xl border border-[#1F2B38] bg-[#131B24] text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5 text-[#00E676]" />
                          <span>Export .pao</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {customTab === 'manual' && (
                <>
                  <div>
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">
                      Protocol
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto dark-scroll pb-1">
                      {PROTOCOL_FILTERS.filter((p) => p.value !== 'All').map((p) => {
                        const proto = p.value as VpnProtocol;
                        const active = manualProtocol === proto;
                        return (
                          <button
                            key={proto}
                            type="button"
                            onClick={() => {
                              setManualProtocol(proto);
                              setFormError(null);
                              if (proto === 'VMess' && manualSecurity === 'reality') {
                                setManualSecurity('none');
                              }
                            }}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition-colors ${
                              active
                                ? 'bg-[#00E676] text-[#0B1015]'
                                : 'bg-[#131B24] text-slate-400 border border-[#1F2B38]'
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <input
                    type="text"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="Server Name (Optional)"
                    className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600"
                  />

                  {manualProtocol !== 'SlowDNS' && (
                    <>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={manualHost}
                          onChange={(e) => setManualHost(e.target.value)}
                          placeholder={manualProtocol === 'SSH WS' ? 'SSH Host / IP' : 'Host / IP'}
                          className="col-span-2 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                        <input
                          type="text"
                          value={manualPort}
                          onChange={(e) => setManualPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
                          placeholder={manualProtocol === 'SSH WS' ? 'SSH Port' : 'Port'}
                          className="rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                      </div>

                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 mb-1">
                          {manualProtocol === 'SSH WS' ? 'Quick SSH Port' : 'Quick Port'}
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto dark-scroll pb-1">
                          {(manualProtocol === 'SSH WS' ? SSH_QUICK_PORTS : QUICK_PORTS).map((qp) => (
                            <button
                              key={qp}
                              type="button"
                              onClick={() => setManualPort(qp)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono whitespace-nowrap transition-colors ${
                                manualPort === qp
                                  ? 'bg-[#00E676] text-[#0B1015]'
                                  : 'bg-[#131B24] text-slate-300 border border-[#1F2B38] hover:border-[#00E676]/50'
                              }`}
                            >
                              {qp}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {manualProtocol === 'SlowDNS' ? (
                    <>
                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 mb-1">
                          DNS Mode
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(
                            [
                              ['udp', 'UDP'],
                              ['doh', 'DoH'],
                              ['dot', 'DoT'],
                            ] as const
                          ).map(([modeKey, label]) => (
                            <button
                              key={modeKey}
                              type="button"
                              onClick={() => setManualDnsMode(modeKey)}
                              className={`px-3 py-1 rounded-full text-[10px] font-bold font-mono whitespace-nowrap transition-colors ${
                                manualDnsMode === modeKey
                                  ? 'bg-[#00E676] text-[#0B1015]'
                                  : 'bg-[#131B24] text-slate-300 border border-[#1F2B38]'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <input
                        type="text"
                        value={manualDnsResolver}
                        onChange={(e) => setManualDnsResolver(e.target.value)}
                        placeholder={
                          manualDnsMode === 'doh'
                            ? 'https://1.1.1.1/dns-query'
                            : manualDnsMode === 'dot'
                              ? '1.1.1.1:853'
                              : 'Custom DNS IP:Port (e.g. 1.1.1.1:53 or SIM DNS)'
                        }
                        className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                      />

                      <button
                        type="button"
                        onClick={() => {
                          setManualDnsMode('udp');
                          setManualDnsResolver('1.1.1.1:53');
                          setStatusNotice(
                            'Android device builds read SIM/Wi-Fi DNS via ConnectivityManager.getLinkProperties()'
                          );
                          setFormError(null);
                        }}
                        className="w-full py-2 rounded-xl border border-[#00B8D4]/60 bg-[#131B24] hover:bg-[#18222D] text-[11px] font-bold text-[#00B8D4] flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Auto-Detect Sim DNS</span>
                      </button>

                      <input
                        type="text"
                        value={manualNameserver}
                        onChange={(e) => setManualNameserver(e.target.value)}
                        placeholder="Nameserver (NS Domain, e.g. ns.example.com)"
                        className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                      />

                      <input
                        type="text"
                        value={manualPubKey}
                        onChange={(e) => setManualPubKey(e.target.value)}
                        placeholder="Public Key (DNSTT Pubkey)"
                        className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                      />

                      <div className="grid grid-cols-5 gap-2">
                        <input
                          type="text"
                          value={manualSshUser}
                          onChange={(e) => setManualSshUser(e.target.value)}
                          placeholder="SSH User (Opt)"
                          className="col-span-2 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                        <div className="col-span-3 relative">
                          <input
                            type={showSshPass ? 'text' : 'password'}
                            value={manualSshPass}
                            onChange={(e) => setManualSshPass(e.target.value)}
                            placeholder="SSH Pass (Opt)"
                            className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none pl-3 pr-8 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                          />
                          <button
                            type="button"
                            aria-label="Toggle SSH Password"
                            onClick={() => setShowSshPass((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                          >
                            {showSshPass ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </>
                  ) : manualProtocol === 'SSH WS' ? (
                    <>
                      <div className="grid grid-cols-5 gap-2">
                        <input
                          type="text"
                          value={manualSshUser}
                          onChange={(e) => setManualSshUser(e.target.value)}
                          placeholder="Username"
                          className="col-span-2 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                        <div className="col-span-3 relative">
                          <input
                            type={showSshPass ? 'text' : 'password'}
                            value={manualSshPass}
                            onChange={(e) => setManualSshPass(e.target.value)}
                            placeholder="SSH Password"
                            className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none pl-3 pr-8 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                          />
                          <button
                            type="button"
                            aria-label="Toggle SSH Password"
                            onClick={() => setShowSshPass((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                          >
                            {showSshPass ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={manualProxyHost}
                          onChange={(e) => setManualProxyHost(e.target.value)}
                          placeholder="HTTP Proxy Host (Opt)"
                          className="col-span-2 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                        <input
                          type="text"
                          value={manualProxyPort}
                          onChange={(e) =>
                            setManualProxyPort(e.target.value.replace(/\D/g, '').slice(0, 5))
                          }
                          placeholder="Proxy Port"
                          className="rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                      </div>

                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 mb-1">
                          Quick Proxy Port
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto dark-scroll pb-1">
                          {SSH_QUICK_PORTS.map((qp) => (
                            <button
                              key={`proxy-${qp}`}
                              type="button"
                              onClick={() => setManualProxyPort(qp)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono whitespace-nowrap transition-colors ${
                                manualProxyPort === qp
                                  ? 'bg-[#00E676] text-[#0B1015]'
                                  : 'bg-[#131B24] text-slate-300 border border-[#1F2B38] hover:border-[#00E676]/50'
                              }`}
                            >
                              {qp}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-5 gap-2 items-center">
                        <input
                          type="text"
                          value={manualSni}
                          onChange={(e) => setManualSni(e.target.value)}
                          placeholder="SNI / Bug Host"
                          className="col-span-3 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                        <div className="col-span-2 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setManualSshUseTls(false)}
                            className={`flex-1 py-2 rounded-full text-[10px] font-bold transition-colors ${
                              !manualSshUseTls
                                ? 'bg-[#00E676] text-[#0B1015]'
                                : 'bg-[#131B24] text-slate-300 border border-[#1F2B38]'
                            }`}
                          >
                            HTTP/WS
                          </button>
                          <button
                            type="button"
                            onClick={() => setManualSshUseTls(true)}
                            className={`flex-1 py-2 rounded-full text-[10px] font-bold transition-colors ${
                              manualSshUseTls
                                ? 'bg-[#00E676] text-[#0B1015]'
                                : 'bg-[#131B24] text-slate-300 border border-[#1F2B38]'
                            }`}
                          >
                            TLS/SNI
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 mb-1">
                          Custom Payload (HTTP Injector / SocksHttp)
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto dark-scroll pb-1.5">
                          {PAYLOAD_TAGS.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => insertPayloadTag(tag)}
                              className="px-2.5 py-1 rounded-full text-[10px] font-bold font-mono whitespace-nowrap bg-[#131B24] text-slate-300 border border-[#1F2B38] hover:border-[#00B8D4] hover:text-[#00B8D4] transition-colors"
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                        <textarea
                          ref={payloadTextareaRef}
                          rows={4}
                          value={manualPayload}
                          onChange={(e) => setManualPayload(e.target.value)}
                          placeholder={DEFAULT_SSH_PAYLOAD}
                          className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none p-2.5 text-[11px] font-mono text-slate-100 placeholder:text-slate-600"
                        />
                      </div>
                    </>
                  ) : manualProtocol === 'Shadowsocks' ? (
                    <>
                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 mb-1">
                          Cipher (AEAD &amp; 2022)
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto dark-scroll pb-1">
                          {SS_CIPHERS.map((cipherOpt) => (
                            <button
                              key={cipherOpt}
                              type="button"
                              onClick={() => setManualCipher(cipherOpt)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono whitespace-nowrap transition-colors ${
                                manualCipher === cipherOpt
                                  ? 'bg-[#00E676] text-[#0B1015]'
                                  : 'bg-[#131B24] text-slate-300 border border-[#1F2B38]'
                              }`}
                            >
                              {cipherOpt}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="relative">
                        <input
                          type={showSsPass ? 'text' : 'password'}
                          value={manualSsPass}
                          onChange={(e) => setManualSsPass(e.target.value)}
                          placeholder="Shadowsocks Password / Key"
                          className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none pl-3 pr-8 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                        <button
                          type="button"
                          aria-label="Toggle Shadowsocks Password"
                          onClick={() => setShowSsPass((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                        >
                          {showSsPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={manualUuid}
                        onChange={(e) => setManualUuid(e.target.value)}
                        placeholder="UUID (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)"
                        className="w-full rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                      />

                      {manualProtocol === 'VMess' && (
                        <div className="grid grid-cols-5 gap-2">
                          <input
                            type="text"
                            value={manualAlterId}
                            onChange={(e) => setManualAlterId(e.target.value.replace(/\D/g, '').slice(0, 4))}
                            placeholder="AlterId (0)"
                            className="col-span-2 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                          />
                          <input
                            type="text"
                            value={manualVmessSec}
                            onChange={(e) => setManualVmessSec(e.target.value)}
                            placeholder="Cipher (auto/none)"
                            className="col-span-3 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                          />
                        </div>
                      )}

                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 mb-1">
                          Transport
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto dark-scroll pb-1">
                          {TRANSPORTS.map((net) => (
                            <button
                              key={net}
                              type="button"
                              onClick={() => setManualTransport(net)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono whitespace-nowrap transition-colors ${
                                manualTransport === net
                                  ? 'bg-[#00E676] text-[#0B1015]'
                                  : 'bg-[#131B24] text-slate-300 border border-[#1F2B38]'
                              }`}
                            >
                              {net.toUpperCase()}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 mb-1">
                          Security
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(manualProtocol === 'VLESS' ? ['none', 'tls', 'reality'] : ['none', 'tls']).map(
                            (sec) => (
                              <button
                                key={sec}
                                type="button"
                                onClick={() => setManualSecurity(sec)}
                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono whitespace-nowrap transition-colors ${
                                  manualSecurity === sec
                                    ? 'bg-[#00E676] text-[#0B1015]'
                                    : 'bg-[#131B24] text-slate-300 border border-[#1F2B38]'
                                }`}
                              >
                                {sec.toUpperCase()}
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={manualSni}
                          onChange={(e) => setManualSni(e.target.value)}
                          placeholder="SNI / WS Host"
                          className="rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                        <input
                          type="text"
                          value={manualPath}
                          onChange={(e) => setManualPath(e.target.value)}
                          placeholder="WS Path / Service"
                          className="rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                        />
                      </div>

                      {manualProtocol === 'VLESS' && manualSecurity === 'reality' && (
                        <div className="grid grid-cols-5 gap-2">
                          <input
                            type="text"
                            value={manualPubKey}
                            onChange={(e) => setManualPubKey(e.target.value)}
                            placeholder="Reality Public Key (pbk)"
                            className="col-span-3 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                          />
                          <input
                            type="text"
                            value={manualShortId}
                            onChange={(e) => setManualShortId(e.target.value)}
                            placeholder="ShortId (sid)"
                            className="col-span-2 rounded-xl bg-[#131B24] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600"
                          />
                        </div>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleSaveManualNode}
                    className="w-full py-2.5 rounded-xl bg-[#00E676] text-[#0B1015] text-xs font-extrabold"
                  >
                    {editingNode ? 'Update Server' : 'Save Server'}
                  </button>
                </>
              )}

              {statusNotice && (
                <div className="text-[11px] font-semibold text-[#00E676]">{statusNotice}</div>
              )}
              {formError && (
                <div className="text-[11px] font-semibold text-[#FF3B30]">{formError}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Dialog Modals */}
      {activeModal && activeModal !== 'custom' && (
        <div className="absolute inset-0 z-40 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full rounded-2xl bg-[#131B24] border border-[#1F2B38] p-4 shadow-2xl max-h-[88%] flex flex-col">
            {activeModal === 'update' && (
              <>
                <h3 className="text-sm font-bold text-slate-50">Online Server Update</h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Syncs all servers from the official PAO READY NET GitHub feed while preserving your custom imported configs.
                </p>

                <div className="mt-3 min-h-[24px] flex items-center gap-2 text-xs font-mono">
                  {isUpdating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#00E676] shrink-0" />
                      <span className="text-[#00E676]">
                        Downloading &amp; parsing server list...
                      </span>
                    </>
                  ) : (
                    <span className="text-[#00B8D4] truncate">
                      {updateFeedback || `Total nodes: ${servers.length} (${customServers.length} custom)`}
                    </span>
                  )}
                </div>

                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => void handleOnlineUpdate()}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#00E676] text-[#0B1015] disabled:opacity-50"
                  >
                    {isUpdating ? 'Updating...' : 'Update Now'}
                  </button>
                </div>
              </>
            )}

            {activeModal === 'split' && (
              <>
                <h3 className="text-sm font-bold text-slate-50">Split Tunneling</h3>
                <div className="mt-3 space-y-3">
                  <ToggleRow
                    label="Bypass Banking Apps"
                    checked={splitBanking}
                    onChange={setSplitBanking}
                  />
                  <ToggleRow
                    label="Bypass Local Network"
                    checked={splitLan}
                    onChange={setSplitLan}
                  />
                  <ToggleRow
                    label="Proxy Browsers & Social"
                    checked={proxyBrowsers}
                    onChange={setProxyBrowsers}
                  />
                </div>
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="px-4 py-1.5 rounded-lg text-xs font-bold text-[#00E676]"
                  >
                    Done
                  </button>
                </div>
              </>
            )}

            {activeModal === 'settings' && (
              <>
                <h3 className="text-sm font-bold text-slate-50">
                  Xray Core &amp; Feed Settings
                </h3>
                {isAdminMode && (
                  <>
                    <label className="block mt-2.5 text-[10px] font-semibold text-[#FFB300]">
                      Announcement Banner (Admin JSON)
                    </label>
                    <input
                      type="text"
                      value={announcementDraft}
                      onChange={(e) => setAnnouncementDraft(e.target.value)}
                      className="mt-1 w-full rounded-xl bg-[#0B1015] border border-[#1F2B38] focus:border-[#FFB300] focus:outline-none px-3 py-2 text-[11px] text-slate-100"
                    />
                  </>
                )}
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={() => {
                    if (isAdminMode && announcementDraft.trim()) {
                      setAnnouncementText(announcementDraft.trim());
                    }
                    void handleOnlineUpdate();
                  }}
                  className="mt-2.5 w-full px-2.5 py-2 rounded-lg bg-[#00B8D4] text-[#0B1015] text-[11px] font-bold disabled:opacity-50"
                >
                  {isUpdating ? 'Syncing...' : 'Sync Servers Now'}
                </button>
                {updateFeedback && (
                  <div className="mt-2 text-[10px] font-mono text-[#00B8D4] truncate">
                    {updateFeedback}
                  </div>
                )}
                <div className="mt-3 pt-3 border-t border-[#1F2B38] space-y-3">
                  <ToggleRow
                    label="Bypass LAN & Private IP"
                    checked={bypassLan}
                    onChange={setBypassLan}
                  />
                  <ToggleRow
                    label="Enable Mux.Cool Concurrency"
                    checked={muxEnabled}
                    onChange={setMuxEnabled}
                  />
                  <ToggleRow
                    label="CPU WakeLock in Tunnel"
                    checked={wakeLock}
                    onChange={setWakeLock}
                  />
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isAdminMode && announcementDraft.trim()) {
                        setAnnouncementText(announcementDraft.trim());
                      }
                      setActiveModal(null);
                    }}
                    className="px-4 py-1.5 rounded-lg text-xs font-bold text-[#00E676]"
                  >
                    Save
                  </button>
                </div>
              </>
            )}

            {activeModal === 'admin_unlock' && (
              <>
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#FFB300]" />
                  <h3 className="text-sm font-extrabold text-slate-50">Unlock Admin Mode</h3>
                </div>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  Enter administrator password to unlock Export VIP Config, custom server builder,
                  and raw developer logs.
                </p>
                <div className="relative mt-3">
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    value={adminPasswordInput}
                    onChange={(e) => {
                      setAdminPasswordInput(e.target.value);
                      setAdminUnlockError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleUnlockAdminSubmit();
                    }}
                    placeholder="Administrator Password"
                    className="w-full rounded-xl bg-[#0B1015] border border-[#1F2B38] focus:border-[#FFB300] focus:outline-none pl-3 pr-9 py-2 text-xs font-mono text-slate-100"
                  />
                  <button
                    type="button"
                    aria-label="Toggle Admin Password"
                    onClick={() => setShowAdminPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {showAdminPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                {adminUnlockError && (
                  <div className="mt-2 text-[11px] font-semibold text-[#FF3B30]">
                    {adminUnlockError}
                  </div>
                )}
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleUnlockAdminSubmit()}
                    className="px-4 py-1.5 rounded-lg text-xs font-extrabold bg-[#FFB300] text-[#0B1015]"
                  >
                    Unlock
                  </button>
                </div>
              </>
            )}

            {activeModal === 'import_vip' && (
              <>
                <div className="flex items-center gap-2">
                  <Download className="w-4 h-4 text-[#00E676]" />
                  <h3 className="text-sm font-bold text-slate-50">Import VIP Config</h3>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyDeviceId()}
                  className="mt-2.5 w-full rounded-xl bg-[#0B1015] border border-[#00E676]/35 px-3 py-2 flex items-center justify-between text-left"
                >
                  <div>
                    <div className="text-[9px] font-bold text-slate-400">
                      YOUR DEVICE ID (TAP TO COPY)
                    </div>
                    <div className="text-xs font-extrabold font-mono text-[#00E676]">
                      {deviceId}
                    </div>
                  </div>
                  <Copy className="w-4 h-4 text-[#00E676]" />
                </button>
                <input
                  ref={vipFileInputRef}
                  type="file"
                  accept=".pao,.vip,.txt"
                  onChange={handleVipFileSelected}
                  className="hidden"
                />
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => vipFileInputRef.current?.click()}
                    className="py-1.5 rounded-lg border border-[#00B8D4]/60 bg-[#0B1015] text-[11px] font-semibold text-[#00B8D4] flex items-center justify-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Pick .pao / .vip</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const text = (await navigator.clipboard.readText()).trim();
                        if (text) {
                          setVipImportInput(text);
                          setVipImportError(null);
                        }
                      } catch {
                        setVipImportError('Clipboard read blocked — paste directly below');
                      }
                    }}
                    className="py-1.5 rounded-lg border border-[#1F2B38] bg-[#0B1015] text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1.5"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>Paste</span>
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={vipImportInput}
                  onChange={(e) => {
                    setVipImportInput(e.target.value);
                    setVipImportError(null);
                  }}
                  placeholder="PAOVIP1:... (encrypted VIP key from Admin only)"
                  className="mt-2.5 w-full rounded-xl bg-[#0B1015] border border-[#1F2B38] focus:border-[#00E676] focus:outline-none p-2.5 text-[11px] font-mono text-slate-100 placeholder:text-slate-600"
                />
                {vipImportError && (
                  <div className="mt-1.5 text-[11px] font-semibold text-[#FF3B30]">
                    {vipImportError}
                  </div>
                )}
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleImportVipSubmit()}
                    className="px-4 py-1.5 rounded-lg text-xs font-extrabold bg-[#00E676] text-[#0B1015]"
                  >
                    Import VIP
                  </button>
                </div>
              </>
            )}

            {activeModal === 'export_vip' && (
              <div className="overflow-y-auto dark-scroll pr-0.5 space-y-2.5 bg-[#0B121E] -m-4 p-4 rounded-2xl">
                <div className="flex items-center gap-2.5">
                  <Share2 className="w-4 h-4 text-[#22D3EE] shrink-0" />
                  <h3 className="text-[15px] font-extrabold text-slate-50">
                    Export VIP Config
                  </h3>
                </div>

                {/* Selected Server Info Card */}
                <div className="rounded-xl bg-[#131D2E] border border-[#1F2B38] p-2.5">
                  {activeExportNode ? (
                    <div className="flex items-center gap-2.5">
                      <CountryFlag
                        countryCode={activeExportNode.countryCode}
                        countryName={activeExportNode.countryName}
                        serverName={activeExportNode.name}
                        serverHost={activeExportNode.host}
                        sizeClass="w-9 h-9"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-100 truncate">
                          {activeExportNode.name}
                        </div>
                        <div
                          className={`text-[10px] font-semibold ${
                            vipLockedConfig ? 'text-[#00E676]' : 'text-slate-400'
                          }`}
                        >
                          {activeExportNode.badgeLabel} •{' '}
                          {vipLockedConfig ? 'Locked Config' : 'Standard Config'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-[#FF3B30]">
                      No server available. Add or sync a server first.
                    </div>
                  )}
                </div>

                {/* Lock Config Toggle Card */}
                <label
                  className={`block rounded-xl bg-[#131D2E] border p-2.5 cursor-pointer transition-colors ${
                    vipLockedConfig ? 'border-[#00E676]/55' : 'border-[#1F2B38]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={vipLockedConfig}
                      onChange={(e) => setVipLockedConfig(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded accent-[#00E676] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Lock
                          className={`w-3.5 h-3.5 shrink-0 ${
                            vipLockedConfig ? 'text-[#00E676]' : 'text-[#22D3EE]'
                          }`}
                        />
                        <span className="text-xs font-bold text-slate-100">
                          Lock Config (ဖိုင်လော့ခ်ချမည်)
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] leading-snug text-slate-400">
                        {vipLockedConfig
                          ? 'Exports a locked VIP config that hides server details and prevents copying.'
                          : 'Exports an unlocked share link or file that can be viewed and edited.'}
                      </p>
                    </div>
                  </div>
                </label>

                {/* Expiration Date Card */}
                <div className="rounded-xl bg-[#131D2E] border border-[#1F2B38] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#22D3EE]" />
                      <span className="text-[11px] font-bold text-slate-100">
                        Expiration Date
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-semibold ${
                        vipExpiresAt ? 'text-[#00E676]' : 'text-slate-400'
                      }`}
                    >
                      {vipExpiresAt || 'No expiration'}
                    </span>
                  </div>
                  <input
                    ref={vipDateInputRef}
                    type="date"
                    value={vipExpiresAt}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v) {
                        setVipExpiresAt(v);
                        setVipExpiryMode('custom');
                      } else {
                        setVipExpiresAt('');
                        setVipExpiryMode('never');
                      }
                    }}
                    className="sr-only"
                    aria-label="Pick Expiration Date"
                  />
                  <div className="flex items-center gap-1.5 overflow-x-auto dark-scroll pb-0.5">
                    {(
                      [
                        ['never', 'Never', () => { setVipExpiryMode('never'); setVipExpiresAt(''); }],
                        ['7d', '7 Days', () => { setVipExpiryMode('7d'); setVipExpiresAt(computeFutureDate(7)); }],
                        ['15d', '15 Days', () => { setVipExpiryMode('15d'); setVipExpiresAt(computeFutureDate(15)); }],
                        ['30d', '30 Days', () => { setVipExpiryMode('30d'); setVipExpiresAt(computeFutureDate(30)); }],
                        [
                          'custom',
                          'Pick Date',
                          () => {
                            const input = vipDateInputRef.current;
                            if (input && 'showPicker' in input && typeof input.showPicker === 'function') {
                              input.showPicker();
                            } else {
                              input?.click();
                            }
                          },
                        ],
                      ] as const
                    ).map(([key, label, onSelect]) => {
                      const active = vipExpiryMode === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={onSelect}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap border transition-colors ${
                            active
                              ? 'bg-[#00E676] border-[#00E676] text-[#0B121E]'
                              : 'bg-[#0B121E] border-[#1F2B38] text-slate-300'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Hardware ID Input Box */}
                <div className="space-y-1">
                  <div className="flex items-center gap-2 rounded-xl bg-[#131D2E] border border-[#1F2B38] focus-within:border-[#22D3EE] px-2.5 py-2">
                    <Fingerprint className="w-4 h-4 text-[#22D3EE] shrink-0" />
                    <input
                      type="text"
                      value={vipTargetDeviceId}
                      onChange={(e) => setVipTargetDeviceId(e.target.value.toUpperCase())}
                      placeholder="Lock to Hardware ID (Optional)"
                      className="w-full bg-transparent text-[11px] font-mono text-slate-100 placeholder:text-slate-500 placeholder:font-sans focus:outline-none"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 px-0.5">
                    Leave blank to allow any phone to import and connect.
                  </p>
                </div>

                {/* Action Row 1: Copy + Share */}
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyVipPayload()}
                    className="py-2 rounded-xl border border-[#1F2B38] bg-[#131D2E] text-[11px] font-bold text-slate-100 flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShareVipPayload()}
                    className="py-2 rounded-xl bg-[#00E676] text-[11px] font-extrabold text-[#0B121E] flex items-center justify-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>
                </div>

                {/* Action Row 2: Export File (.pao) */}
                <button
                  type="button"
                  onClick={() => void handleDownloadVipPaoFile()}
                  className="w-full py-2 rounded-xl border border-[#1F2B38] bg-[#131D2E] text-[11px] font-bold text-slate-100 flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-[#22D3EE]" />
                  <span>Export File (.pao)</span>
                </button>

                {vipExportError && (
                  <div className="text-[11px] font-semibold text-[#FF3B30]">
                    {vipExportError}
                  </div>
                )}

                <div className="flex justify-end pt-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="px-3 py-1 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {activeModal === 'dev_logs' && isAdminMode && (
              <>
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-[#FFB300]" />
                  <h3 className="text-sm font-extrabold text-slate-50">
                    Developer Logs ({logs.length})
                  </h3>
                </div>
                <div className="mt-2.5 rounded-xl bg-[#070B10] border border-[#1F2B38] p-2.5 max-h-64 overflow-y-auto dark-scroll space-y-1 font-mono text-[10px]">
                  {logs.map((entry) => (
                    <div
                      key={entry.id}
                      className={
                        entry.level === 'OK'
                          ? 'text-[#00E676]'
                          : entry.level === 'WARN'
                            ? 'text-[#FF3B30]'
                            : entry.level === 'CORE' || entry.level === 'SLOWDNS'
                              ? 'text-[#00B8D4]'
                              : 'text-slate-400'
                      }
                    >
                      [{entry.timestamp}] [{entry.level}] {entry.message}
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setLogs([
                        {
                          id: `clr-${Date.now()}`,
                          timestamp: nowTime(),
                          level: 'INFO',
                          message: 'Log buffer cleared',
                        },
                      ])
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-[#FF3B30]"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const raw = logs
                        .map((l) => `[${l.timestamp}] [${l.level}] ${l.message}`)
                        .join('\n');
                      try {
                        await navigator.clipboard.writeText(raw);
                        showToast(`Copied ${logs.length} log lines`);
                      } catch {
                        showToast('Clipboard blocked by browser');
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-[#FFB300] text-[#0B1015]"
                  >
                    Copy All
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400"
                  >
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Slide-out Navigation Drawer Overlay */}
      {drawerOpen && (
        <div className="absolute inset-0 z-50 flex">
          <div className="w-[276px] h-full bg-[#0D1520] border-r border-[#1F2B38] flex flex-col px-4 py-4 shadow-2xl">
            {/* Drawer Header */}
            <div className="flex items-center gap-3 pb-3 border-b border-[#1F2B38]">
              <button
                type="button"
                aria-label="PAO VPN Logo"
                onClick={handleSecretAdminTap}
                className={`w-11 h-11 rounded-xl flex items-center justify-center border transition-colors shrink-0 ${
                  isAdminMode
                    ? 'bg-[#FFB300]/15 border-[#FFB300]/50 text-[#FFB300]'
                    : 'bg-[#00E676]/15 border-[#00E676]/45 text-[#00E676]'
                }`}
              >
                <Shield className="w-6 h-6" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-extrabold text-slate-50 tracking-tight">
                    PAO VPN
                  </span>
                  {isAdminMode && (
                    <span className="px-1.5 py-0.5 rounded bg-[#FFB300]/20 border border-[#FFB300]/70 text-[#FFB300] text-[9px] font-extrabold">
                      ADMIN
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">Virtual private network</div>
              </div>
              <button
                type="button"
                aria-label="Close Drawer"
                onClick={() => setDrawerOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Drawer Sections */}
            <div className="flex-1 overflow-y-auto dark-scroll py-3 space-y-4">
              <div className="space-y-1">
                <div className="px-2 text-[10px] font-extrabold tracking-widest text-slate-500">
                  VIP CONFIG &amp; TOOLS
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setVipImportError(null);
                    setActiveModal('import_vip');
                  }}
                  className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                      isAdminMode
                        ? 'bg-[#FFB300]/12 text-[#FFB300]'
                        : 'bg-[#00E676]/12 text-[#00E676]'
                    }`}
                  >
                    <Download className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-slate-100">Import VIP Config</span>
                </button>

                {isAdminMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        openCustomServerModal('manual');
                      }}
                      className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#FFB300]/12 text-[#FFB300] flex items-center justify-center">
                        <Plus className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-semibold text-slate-100">Add Custom Server</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        openExportVipModal(selectedServer);
                      }}
                      className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#FFB300]/12 text-[#FFB300] flex items-center justify-center">
                        <Upload className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-semibold text-slate-100">Export VIP Config</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyDeviceId()}
                  className="w-full px-2 py-2 rounded-xl flex items-center justify-between gap-2 text-left hover:bg-[#131B24] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isAdminMode
                          ? 'bg-[#FFB300]/12 text-[#FFB300]'
                          : 'bg-[#00E676]/12 text-[#00E676]'
                      }`}
                    >
                      <Fingerprint className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-semibold text-slate-100 truncate">
                      My Device ID
                    </span>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[9px] font-bold font-mono shrink-0 ${
                      isAdminMode
                        ? 'bg-[#FFB300]/10 border-[#FFB300]/40 text-[#FFB300]'
                        : 'bg-[#00E676]/10 border-[#00E676]/40 text-[#00E676]'
                    }`}
                  >
                    {deviceId}
                  </span>
                </button>

                {isAdminMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        setActiveModal('dev_logs');
                      }}
                      className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#FFB300]/12 text-[#FFB300] flex items-center justify-center">
                        <Terminal className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-semibold text-slate-100">Developer Logs</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAdminMode(false);
                        setDrawerOpen(false);
                        showToast('Admin Mode locked');
                      }}
                      className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#FFB300]/12 text-[#FFB300] flex items-center justify-center">
                        <LockOpen className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-semibold text-slate-100">Lock Admin Mode</span>
                    </button>
                  </>
                )}
              </div>

              <div className="space-y-1">
                <div className="px-2 text-[10px] font-extrabold tracking-widest text-slate-500">
                  APP &amp; UPDATES
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setActiveModal('split');
                  }}
                  className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#00E676]/12 text-[#00E676] flex items-center justify-center">
                    <SlidersHorizontal className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-slate-100">Split Tunneling</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setAnnouncementDraft(announcementText);
                    setActiveModal('settings');
                  }}
                  className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-slate-400/12 text-slate-300 flex items-center justify-center">
                    <Settings className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-slate-100">Settings</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setActiveModal('update');
                    void handleOnlineUpdate();
                  }}
                  className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#00B8D4]/12 text-[#00B8D4] flex items-center justify-center">
                    <RefreshCw className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-slate-100">Check Updates</span>
                </button>
                <div className="w-full px-2 py-2 rounded-xl flex items-center justify-between gap-2 hover:bg-[#131B24] transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#00E676]/12 text-[#00E676] flex items-center justify-center">
                      <RefreshCw className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-semibold text-slate-100">Auto-Reconnect</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoReconnect}
                    onClick={() => {
                      const next = !autoReconnect;
                      setAutoReconnect(next);
                      try {
                        window.localStorage.setItem(STORAGE_KEY_AUTO_RECONNECT, String(next));
                      } catch {
                        // Ignore
                      }
                      showToast(next ? 'Auto-Reconnect enabled' : 'Auto-Reconnect disabled');
                    }}
                    className={`w-10 h-5 rounded-full p-0.5 transition-colors ${
                      autoReconnect ? 'bg-[#00E676]' : 'bg-[#0B1015] border border-[#1F2B38]'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full transition-transform ${
                        autoReconnect ? 'translate-x-5 bg-[#0B1015]' : 'translate-x-0 bg-slate-400'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <div className="px-2 text-[10px] font-extrabold tracking-widest text-slate-500">
                  COMMUNITY &amp; SUPPORT
                </div>
                <a
                  href="https://t.me/HiInternets"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDrawerOpen(false)}
                  className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#29B6F6]/12 text-[#29B6F6] flex items-center justify-center shrink-0">
                    <Send className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-slate-100">Join Telegram</span>
                </a>
                <a
                  href="https://www.facebook.com/HiInternetOfficial"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDrawerOpen(false)}
                  className="w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[#131B24] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#448AFF]/12 text-[#448AFF] flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-slate-100">Facebook</span>
                </a>
              </div>
            </div>

            {/* Drawer Footer */}
            <button
              type="button"
              onClick={handleSecretAdminTap}
              className={`pt-3 border-t border-[#1F2B38] text-center text-xs font-mono font-semibold ${
                isAdminMode ? 'text-[#FFB300]' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              Version 1.0
            </button>
          </div>
          <div className="flex-1 bg-black/65 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)} />
        </div>
      )}

      {/* Expired VIP Config Dialog */}
      {activeModal === 'expired_vip' && (
        <div className="absolute inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full bg-[#131B24] border border-[#FF3B30]/50 rounded-2xl p-4 space-y-3 shadow-2xl">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-[#FF3B30]/15 border border-[#FF3B30] flex items-center justify-center text-[#FF3B30] shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-100">VIP Config Expired</h3>
                <p className="text-[11px] text-slate-400 truncate max-w-[210px]">
                  {expiredVipServer?.name || 'VIP Server'}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              This VIP config expired
              {expiredVipServer?.expiresAt ? ` on ${expiredVipServer.expiresAt}` : ''}. Join our
              Telegram support channel to renew your VIP access.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setActiveModal(null);
                  setExpiredVipServer(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200"
              >
                Close
              </button>
              <a
                href="https://t.me/HiInternets"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setActiveModal(null);
                  setExpiredVipServer(null);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#29B6F6] text-[#0B1015] text-xs font-extrabold"
              >
                <Send className="w-3.5 h-3.5" />
                Telegram Support
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Toast */}
      {toastMessage && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-xl bg-[#18222D] border border-[#00E676]/50 shadow-xl text-[11px] font-semibold text-slate-100 whitespace-nowrap">
          {toastMessage}
        </div>
      )}
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-slate-200">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`w-10 h-5 rounded-full p-0.5 transition-colors ${
          checked ? 'bg-[#00E676]' : 'bg-[#0B1015] border border-[#1F2B38]'
        }`}
      >
        <div
          className={`w-4 h-4 rounded-full transition-transform ${
            checked ? 'translate-x-5 bg-[#0B1015]' : 'translate-x-0 bg-slate-400'
          }`}
        />
      </button>
    </div>
  );
}

interface PreviewFallingStar {
  startX: number;
  phaseOffset: number;
  speedMultiplier: number;
  radius: number;
  trailLength: number;
  maxAlpha: number;
  color: string;
  hasSparkle: boolean;
}

function FallingStarsBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = ['255, 255, 255', '0, 184, 212', '0, 230, 118'];
    const stars: PreviewFallingStar[] = Array.from({ length: 20 }, (_, index) => {
      const seed = index * 37 + 13;
      const colorType = index % 5 === 1 || index % 5 === 4 ? 1 : index % 5 === 3 ? 2 : 0;
      return {
        startX: 0.08 + ((seed * 19) % 122) / 100,
        phaseOffset: ((seed * 23) % 100) / 100,
        speedMultiplier: index % 3 === 1 ? 2 : 1,
        radius: 1.0 + ((seed * 11) % 12) / 10,
        trailLength: 12 + ((seed * 17) % 18),
        maxAlpha: 0.14 + ((seed * 7) % 14) / 100,
        color: palette[colorType],
        hasSparkle: index % 3 === 0,
      };
    });

    let width = 0;
    let height = 0;
    let rafId = 0;
    let startTime = performance.now();
    const cycleMs = 16000;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const updateSize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (now: number) => {
      if (width > 0 && height > 0) {
        ctx.clearRect(0, 0, width, height);
        const phase = prefersReducedMotion ? 0.35 : ((now - startTime) % cycleMs) / cycleMs;
        const travelY = height * 1.18;
        const driftX = width * 0.42;

        for (let i = 0; i < stars.length; i += 1) {
          const star = stars[i];
          const raw = star.phaseOffset + phase * star.speedMultiplier;
          const progress = raw - Math.floor(raw);
          const fadeIn = Math.min(1, Math.max(0, progress * 6));
          const fadeOut = Math.min(1, Math.max(0, (1 - progress) * 4));
          const alpha = star.maxAlpha * fadeIn * fadeOut;
          if (alpha <= 0.01) continue;

          const cx = star.startX * width - progress * driftX;
          const cy = -height * 0.08 + progress * travelY;
          if (cx < -40 || cx > width + 40 || cy < -40 || cy > height + 40) continue;

          const tailEndX = cx + star.trailLength * 0.34;
          const tailEndY = cy - star.trailLength * 0.94;

          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.strokeStyle = `rgba(${star.color}, ${(alpha * 0.42).toFixed(3)})`;
          ctx.lineWidth = star.radius * 0.85;
          ctx.moveTo(cx, cy);
          ctx.lineTo(tailEndX, tailEndY);
          ctx.stroke();

          ctx.beginPath();
          ctx.fillStyle = `rgba(${star.color}, ${(alpha * 0.24).toFixed(3)})`;
          ctx.arc(cx, cy, star.radius * 2.7, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.fillStyle = `rgba(${star.color}, ${alpha.toFixed(3)})`;
          ctx.arc(cx, cy, star.radius, 0, Math.PI * 2);
          ctx.fill();

          if (star.hasSparkle) {
            const cross = star.radius * 2.8;
            ctx.beginPath();
            ctx.strokeStyle = `rgba(${star.color}, ${(alpha * 0.55).toFixed(3)})`;
            ctx.lineWidth = Math.max(1, star.radius * 0.55);
            ctx.moveTo(cx - cross, cy);
            ctx.lineTo(cx + cross, cy);
            ctx.moveTo(cx, cy - cross);
            ctx.lineTo(cx, cy + cross);
            ctx.stroke();
          }
        }
      }

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    updateSize();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    if (resizeObserver && canvas.parentElement) {
      resizeObserver.observe(canvas.parentElement);
    }

    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}

