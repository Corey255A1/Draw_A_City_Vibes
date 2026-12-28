import { X509Certificate } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generate } from 'selfsigned';
import { lanAddresses } from './net.mjs';

const DAY = 86400_000;

/** Self-signed certificate cached in the data folder; remade when it nears expiry or this PC's addresses change. */
export async function getCertificate(dataDir, ips = [process.env.LAN_IP, ...lanAddresses()].filter(Boolean)) {
  const keyFile = path.join(dataDir, 'cert', 'key.pem');
  const certFile = path.join(dataDir, 'cert', 'cert.pem');
  const wanted = [...new Set(['127.0.0.1', ...ips])];
  try {
    const [key, cert] = await Promise.all([readFile(keyFile, 'utf8'), readFile(certFile, 'utf8')]);
    const x = new X509Certificate(cert);
    if (Date.parse(x.validTo) > Date.now() + 7 * DAY && wanted.every((ip) => x.checkIP(ip))) return { key, cert };
  } catch { /* none yet, or unreadable: make a new one */ }

  const host = os.hostname();
  const pems = await generate([{ name: 'commonName', value: 'Coloring City' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notBeforeDate: new Date(Date.now() - DAY),
    notAfterDate: new Date(Date.now() + 800 * DAY), // iOS rejects certificates valid for more than 825 days
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          ...(/^[a-z0-9.-]+$/i.test(host) ? [{ type: 2, value: host }] : []),
          ...wanted.map((ip) => ({ type: 7, ip })),
        ],
      },
    ],
  });
  await mkdir(path.dirname(keyFile), { recursive: true });
  await writeFile(keyFile, pems.private, { mode: 0o600 });
  await writeFile(certFile, pems.cert);
  return { key: pems.private, cert: pems.cert };
}
