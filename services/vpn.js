import VpnController from '../server/vpn_controller.js';
import net from 'net';
async function detectProxy() {
  const httpPorts = [10809, 8080, 2080, 8889];
  const socksPorts = [10801, 1080];
  let http = null;
  for (const p of httpPorts) {
    const ok = await new Promise((resolve) => {
      const s = net.connect({ host: '127.0.0.1', port: p }, () => resolve(true));
      s.on('error', () => resolve(false));
      s.setTimeout(1000, () => { try { s.destroy(); } catch {} resolve(false); });
    });
    if (ok) { http = `http://127.0.0.1:${p}`; break; }
  }
  let socks = null;
  if (!http) {
    for (const sp of socksPorts) {
      const ok = await new Promise((resolve) => {
        const s = net.connect({ host: '127.0.0.1', port: sp }, () => resolve(true));
        s.on('error', () => resolve(false));
        s.setTimeout(1000, () => { try { s.destroy(); } catch {} resolve(false); });
      });
      if (ok) { socks = `socks5h://127.0.0.1:${sp}`; break; }
    }
  }
  return { http, socks };
}
async function startVpn(KernelLogger) {
  const proxy = process.env.HTTP_PROXY;
  if (proxy && proxy.startsWith('http://')) {
    KernelLogger.log('INFO', `[VPN] External HTTP proxy detected (${proxy}). Skipping built-in Xray.`);
    return;
  }
  const auto = await detectProxy();
  if (auto.http) {
    process.env.HTTP_PROXY = auto.http;
    KernelLogger.log('INFO', `[VPN] Auto-detected HTTP proxy (${auto.http}). Skipping built-in Xray.`);
    return;
  }
  if (auto.socks) {
    process.env.SOCKS_PROXY = auto.socks;
    KernelLogger.log('INFO', `[VPN] Auto-detected SOCKS proxy (${auto.socks}). Skipping built-in Xray.`);
    return;
  }
  VpnController.init().catch(e => KernelLogger.log('ERROR', `VPN Init Failed: ${e.message}`));
}

export default { startVpn };
