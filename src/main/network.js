// Everything that keeps this application off the network. The layers are redundant on
// purpose: documents may contain protected health information.

const APP_SCHEME = 'stackedit';
const APP_ORIGIN = `${APP_SCHEME}://app`;
const PRINT_SCHEME = 'stackedit-print';

const LOCAL_PROTOCOLS = new Set([`${APP_SCHEME}:`, `${PRINT_SCHEME}:`, 'blob:', 'data:', 'about:']);

/** Whether a URL can be loaded without touching the network or the file system. */
function isLocalUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (!LOCAL_PROTOCOLS.has(parsed.protocol)) return false;
  // blob:https://example.com/... would not leave the process, but nothing should create one
  if (parsed.protocol === 'blob:') return url.startsWith(`blob:${APP_ORIGIN}/`);
  if (parsed.protocol === `${APP_SCHEME}:`) return parsed.host === 'app';
  return true;
}

/** Chromium switches, to be applied before the app is ready. */
function applySwitches(commandLine) {
  // Every host name and IP address fails to resolve, for every network stack user
  commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
  // No background services
  commandLine.appendSwitch('disable-background-networking');
  commandLine.appendSwitch('disable-component-update');
  commandLine.appendSwitch('disable-domain-reliability');
  commandLine.appendSwitch('disable-sync');
  commandLine.appendSwitch('no-pings');
  commandLine.appendSwitch('dns-prefetch-disable');
  commandLine.appendSwitch('disable-quic');
  commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');
  commandLine.appendSwitch('disable-features', [
    'MediaRouter', 'DialMediaRouteProvider', 'OptimizationHints', 'Translate',
    'NetworkTimeServiceQuerying', 'CertificateTransparencyComponentUpdater', 'AsyncDns',
    'SpareRendererForSitePerProcess',
  ].join(','));
}

/** Per session rules. Must be applied to every session. */
function lockSession(session, { onBlocked = () => {} } = {}) {
  session.webRequest.onBeforeRequest((details, callback) => {
    const cancel = !isLocalUrl(details.url);
    if (cancel) onBlocked(details);
    callback({ cancel });
  });
  // No camera, location, notifications... Keep the database out of storage eviction.
  const allowed = new Set(['clipboard-sanitized-write', 'persistent-storage']);
  session.setPermissionRequestHandler((webContents, permission, callback) =>
    callback(allowed.has(permission)));
  session.setPermissionCheckHandler((webContents, permission) => allowed.has(permission));
  session.setDevicePermissionHandler(() => false);
}

module.exports = {
  APP_SCHEME, APP_ORIGIN, PRINT_SCHEME, isLocalUrl, applySwitches, lockSession,
};
