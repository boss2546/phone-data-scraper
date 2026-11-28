import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function generateMockFbCert() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-cert-'));
  const keyPath = path.join(tempDir, 'mock-fb.key.pem');
  const certPath = path.join(tempDir, 'mock-fb.cert.pem');
  const confPath = path.join(tempDir, 'openssl-san.cnf');

  const opensslConfig = `[req]
default_bits = 2048
prompt = no
default_md = sha256
x509_extensions = v3_req
distinguished_name = dn

[dn]
CN = www.facebook.com
O = Mock Facebook E2E Harness

[v3_req]
subjectAltName = @alt_names
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth

[alt_names]
DNS.1 = www.facebook.com
DNS.2 = *.facebook.com
DNS.3 = web.facebook.com
DNS.4 = scontent.fbcdn.net
DNS.5 = *.fbcdn.net
DNS.6 = video.fbcdn.net
DNS.7 = static.xx.fbcdn.net
DNS.8 = localhost
IP.1 = 127.0.0.1
`;

  fs.writeFileSync(confPath, opensslConfig, 'utf8');

  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-sha256',
        '-days',
        '2',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-config',
        confPath
      ],
      { stdio: 'pipe' }
    );
  } catch (err) {
    fs.rmSync(tempDir, { recursive: true, force: true });
    throw new Error(`Failed to generate SAN TLS cert via openssl: ${err.message}`);
  }

  const key = fs.readFileSync(keyPath);
  const cert = fs.readFileSync(certPath);

  return {
    key,
    cert,
    keyPath,
    certPath,
    tempDir,
    cleanup() {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  };
}
