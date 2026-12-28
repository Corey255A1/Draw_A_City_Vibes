import os from 'node:os';

const VIRTUAL = /^(lo|docker|br-|veth|virbr|vmnet|vboxnet|vEthernet|tun|tap|utun|tailscale|wg|zt|cni|flannel|podman|lxc|awdl|llw)/i;
const isPrivate = (ip) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);

/** LAN IPv4 addresses of real interfaces, most likely one first. */
export function lanAddresses(interfaces = os.networkInterfaces()) {
  const found = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      found.push({ address: a.address, score: (isPrivate(a.address) ? 2 : 0) + (/^(en|eth|wl)/i.test(name) ? 1 : 0) });
    }
  }
  return found.sort((a, b) => b.score - a.score).map((f) => f.address);
}

/** Address phones should open. SCAN_URL overrides all of it, LAN_IP only the address. */
export function scanUrl(port, env = process.env, interfaces) {
  if (env.SCAN_URL) return env.SCAN_URL;
  const ip = env.LAN_IP || lanAddresses(interfaces)[0];
  return ip ? `https://${ip}${port === 443 ? '' : `:${port}`}/scan.html` : null;
}

/** Steering needs no camera, so phones get the plain address without a certificate warning. */
export function driveUrl(httpPort, env = process.env, interfaces) {
  if (env.SCAN_URL) return new URL('drive.html', env.SCAN_URL).href;
  const ip = env.LAN_IP || lanAddresses(interfaces)[0];
  return ip ? `http://${ip}${httpPort === 80 ? '' : `:${httpPort}`}/drive.html` : null;
}
