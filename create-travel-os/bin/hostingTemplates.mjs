/**
 * Universal Hosting & Edge Deployment Templates for Travel-OS (T8.4).
 *
 * Pure ESM JavaScript so `npx travel-os hosting-init` and standalone starters work
 * identically across Nginx/PM2 VPS, Docker containers, systemd, and Apache+PHP shared hosting.
 */

export const HOSTING_TARGETS = Object.freeze(['nginx', 'apache-php', 'docker', 'vps']);

export function normalizeHostingTarget(rawTarget) {
  const value = String(rawTarget || 'all').trim().toLowerCase();
  if (!value || value === 'all') return 'all';
  if (HOSTING_TARGETS.includes(value)) return value;
  throw new Error(
    `Invalid hosting target "${rawTarget}". Valid targets: all, ${HOSTING_TARGETS.join(', ')}`
  );
}

export function buildNginxConfigTemplate({ siteHost = 'example.com', port = 4321, appName = 'travel-os-site' } = {}) {
  const safeUpstream = String(appName || 'travel-os-site').replace(/[^a-zA-Z0-9_]/g, '_') + '_upstream';
  const safeHost = String(siteHost || 'example.com').replace(/[^a-zA-Z0-9.-]/g, '') || 'example.com';
  const safePort = Number.isInteger(Number(port)) && Number(port) > 0 && Number(port) <= 65535 ? Number(port) : 4321;

  return `# Travel-OS Production Nginx Reverse Proxy Template
# Adjust server_name and TLS certificates for your environment.

upstream ${safeUpstream} {
  server 127.0.0.1:${safePort};
  keepalive 32;
}

server {
  listen 80;
  listen [::]:80;
  server_name ${safeHost} www.${safeHost};
  return 301 https://$host$request_uri;
}

server {
  listen 443 ssl http2;
  listen [::]:443 ssl http2;
  server_name ${safeHost} www.${safeHost};

  # ssl_certificate /etc/letsencrypt/live/${safeHost}/fullchain.pem;
  # ssl_certificate_key /etc/letsencrypt/live/${safeHost}/privkey.pem;

  client_max_body_size 16m;

  # Immutable static assets built by Astro
  location /_astro/ {
    proxy_pass http://${safeUpstream};
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    expires 1y;
    add_header Cache-Control "public, max-age=31536000, immutable";
  }

  # Catalogs & agent specs keep cache headers resolved by Travel-OS SSR/middleware
  location ~* ^/(llms(?:-full|-es)?\\.txt|api/(?:catalog\\.json|agent/openapi\\.json))$ {
    proxy_pass http://${safeUpstream};
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
  }

  # Dynamic Travel-OS endpoints & verification paths (NEVER cache at proxy/CDN, case-insensitive)
  location ~* ^/(?:api/(?!catalog\\.json$|agent/openapi\\.json$)|admin(?:/|$)|afiliados(?:/|$)|pay(?:/|$)|voucher(?:/|$)|\\.well-known/travel-os\\.json|r(?:/|$)) {
    proxy_pass http://${safeUpstream};
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_no_cache 1;
    proxy_cache_bypass 1;
  }

  # All public pages (Astro Node standalone server)
  location / {
    proxy_pass http://${safeUpstream};
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
  }
}
`;
}

export function buildApacheHtaccessTemplate() {
  return `# Travel-OS Apache + PHP Bridge (.htaccess)
# Use this on Apache / cPanel shared hostings where PHP forwards dynamic requests
# to your local Node SSR process on 127.0.0.1.

<IfModule mod_rewrite.c>
  RewriteEngine On

  # 1. Dynamic Travel-OS routes always go directly to PHP -> Node SSR bridge
  RewriteRule ^(?:api(?:/.*)?|admin(?:/.*)?|afiliados(?:/.*)?|pay(?:/.*)?|voucher(?:/.*)?|r(?:/.*)?|\\.well-known/travel-os\\.json|llms(?:-full|-es)?\\.txt)$ index.php [L,QSA,NC]

  # 2. Serve compiled static assets directly when present on disk
  RewriteCond %{REQUEST_FILENAME} -f [OR]
  RewriteCond %{REQUEST_FILENAME} -d
  RewriteRule ^ - [L]

  # 3. Fallback dynamic SSR routes through index.php
  RewriteRule ^ index.php [L,QSA]
</IfModule>

<IfModule mod_headers.c>
  <FilesMatch "\\.(?:html|htm)$">
    Header set Cache-Control "public, max-age=0, must-revalidate"
  </FilesMatch>
</IfModule>
`;
}

export function buildApachePhpBridgeTemplate({ port = 4321 } = {}) {
  const safePort = Number.isInteger(Number(port)) && Number(port) > 0 && Number(port) <= 65535 ? Number(port) : 4321;

  return `<?php
/**
 * Travel-OS Shared Hosting PHP -> Node SSR Reverse Bridge
 * Safe localhost-only proxy (127.0.0.1:${safePort}) with header & cookie forwarding.
 */
declare(strict_types=1);

$backendHost = '127.0.0.1';
$backendPort = (int) (getenv('TRAVEL_OS_PORT') ?: ${safePort});
if ($backendPort < 1 || $backendPort > 65535) {
    $backendPort = ${safePort};
}

$requestUri = $_SERVER['REQUEST_URI'] ?? '/';
$parsedPath = parse_url($requestUri, PHP_URL_PATH) ?: '/';
$queryString = parse_url($requestUri, PHP_URL_QUERY);
$targetUrl = 'http://' . $backendHost . ':' . $backendPort . $parsedPath . ($queryString ? '?' . $queryString : '');

$isDynamicRoute = (bool) preg_match(
    '#^/(?:api/(?!catalog\\.json$|agent/openapi\\.json$).+|admin(?:/.*)?|afiliados(?:/.*)?|pay(?:/.*)?|voucher(?:/.*)?|r(?:/.*)?|\\.well-known/travel-os\\.json)$#i',
    $parsedPath
);

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$rawBody = ($method === 'GET' || $method === 'HEAD') ? '' : file_get_contents('php://input');

// Strip hop-by-hop & spoofable proxy headers supplied by remote clients (H-1)
$blockedRequestHeaders = [
    'host',
    'connection',
    'content-length',
    'transfer-encoding',
    'x-forwarded-for',
    'x-forwarded-host',
    'x-forwarded-proto',
    'x-real-ip',
    'forwarded',
    'x-travel-os-bridge',
];

$forwardedHeaders = [];
if (function_exists('getallheaders')) {
    foreach (getallheaders() as $name => $value) {
        $cleanName = trim((string) $name);
        if ($cleanName === '' || !preg_match('/^[A-Za-z0-9-]+$/', $cleanName)) {
            continue;
        }
        $lower = strtolower($cleanName);
        if (in_array($lower, $blockedRequestHeaders, true)) {
            continue;
        }
        $cleanValue = preg_replace('/[\\x00-\\x1F\\x7F]+/', '', (string) $value);
        $forwardedHeaders[] = $cleanName . ': ' . $cleanValue;
    }
}

$rawHost = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
$publicHost = preg_replace('/[^a-zA-Z0-9.:-]/', '', $rawHost) ?: 'localhost';
$proto = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
$clientIp = preg_replace('/[\\x00-\\x1F\\x7F]+/', '', (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')) ?: '127.0.0.1';
$forwardedHeaders[] = 'Host: ' . $publicHost;
$forwardedHeaders[] = 'X-Forwarded-Host: ' . $publicHost;
$forwardedHeaders[] = 'X-Forwarded-Proto: ' . $proto;
$forwardedHeaders[] = 'X-Real-IP: ' . $clientIp;
$forwardedHeaders[] = 'X-Forwarded-For: ' . $clientIp;
$forwardedHeaders[] = 'X-Travel-OS-Bridge: apache-php';

$ch = curl_init($targetUrl);
$responseHeaders = [];

$curlOpts = [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HEADER => false,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => $isDynamicRoute ? 45 : 20,
    CURLOPT_HTTPHEADER => $forwardedHeaders,
    CURLOPT_HEADERFUNCTION => static function ($curl, $headerLine) use (&$responseHeaders) {
        $len = strlen($headerLine);
        $trimmed = trim($headerLine);
        if ($trimmed === '' || str_starts_with(strtoupper($trimmed), 'HTTP/')) {
            return $len;
        }
        $parts = explode(':', $trimmed, 2);
        if (count($parts) === 2) {
            $headerName = trim($parts[0]);
            $headerValue = trim($parts[1]);
            $lower = strtolower($headerName);
            if (!in_array($lower, ['transfer-encoding', 'connection', 'keep-alive', 'content-length'], true)) {
                $responseHeaders[] = [$headerName, $headerValue];
            }
        }
        return $len;
    },
];

if ($method === 'HEAD') {
    $curlOpts[CURLOPT_NOBODY] = true;
} elseif ($method !== 'GET') {
    $curlOpts[CURLOPT_CUSTOMREQUEST] = $method;
    if ($rawBody !== false && $rawBody !== '') {
        $curlOpts[CURLOPT_POSTFIELDS] = $rawBody;
    }
}

curl_setopt_array($ch, $curlOpts);

$body = curl_exec($ch);
$curlErr = curl_errno($ch);
$statusCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($curlErr !== 0 || $statusCode === 0) {
    http_response_code(503);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('CDN-Cache-Control: no-store');
    echo json_encode(['ok' => false, 'code' => 'UPSTREAM_UNAVAILABLE', 'error' => 'Travel-OS runtime is unavailable.']);
    exit;
}

http_response_code($statusCode);
foreach ($responseHeaders as [$headerName, $headerValue]) {
    $replace = strtolower($headerName) !== 'set-cookie';
    header($headerName . ': ' . $headerValue, $replace);
}

if ($isDynamicRoute) {
    header('CDN-Cache-Control: no-store');
    header('Cloudflare-CDN-Cache-Control: no-store');
}

echo $body === false ? '' : $body;
`;
}

export function buildDockerTemplates({ port = 4321, appName = 'travel-os-site' } = {}) {
  const safePort = Number.isInteger(Number(port)) && Number(port) > 0 && Number(port) <= 65535 ? Number(port) : 4321;
  const safeName = String(appName || 'travel-os-site').replace(/[^a-zA-Z0-9_-]/g, '-') || 'travel-os-site';

  return {
    dockerfile: `# Travel-OS Production Dockerfile (Node 24 + Astro Standalone)
FROM node:24-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY vendor ./vendor
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY . .
ENV NODE_ENV=production
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=${safePort}

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/vendor ./vendor
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/src/content ./src/content
COPY --from=builder /app/repunto.config.* ./

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE ${safePort}

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \\
  CMD node -e "fetch('http://127.0.0.1:${safePort}/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "./dist/server/entry.mjs"]
`,
    compose: `services:
  ${safeName}:
    build:
      context: ../..
      dockerfile: deploy/docker/Dockerfile
    restart: unless-stopped
    env_file:
      - ../../.env
    environment:
      HOST: 0.0.0.0
      PORT: "${safePort}"
      NODE_ENV: production
    ports:
      - "127.0.0.1:${safePort}:${safePort}"
    volumes:
      - ../../data:/app/data
`,
    dockerignore: `node_modules
dist
data
.git
.env
.env.*
*.db
*.db-wal
*.db-shm
*.sqlite*
.DS_Store
.vscode
.release-*
dist.prev-*
`,
  };
}

export function buildVpsTemplates({ port = 4321, appName = 'travel-os-site' } = {}) {
  const safePort = Number.isInteger(Number(port)) && Number(port) > 0 && Number(port) <= 65535 ? Number(port) : 4321;
  const safeName = String(appName || 'travel-os-site').replace(/[^a-zA-Z0-9_-]/g, '-') || 'travel-os-site';

  return {
    pm2: `module.exports = {
  apps: [
    {
      name: ${JSON.stringify(safeName)},
      script: './dist/server/entry.mjs',
      cwd: __dirname + '/../..',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '5s',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: ${safePort},
      },
    },
  ],
};
`,
    systemd: `[Unit]
Description=Travel-OS Website (${safeName})
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/var/www/${safeName}
EnvironmentFile=/var/www/${safeName}/.env
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=${safePort}
ExecStart=/usr/bin/node /var/www/${safeName}/dist/server/entry.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
`,
  };
}

export function buildHostingReadme({ port = 4321 } = {}) {
  const safePort = Number.isInteger(Number(port)) && Number(port) > 0 && Number(port) <= 65535 ? Number(port) : 4321;
  return `# Universal Hosting Templates (Travel-OS)

This folder contains ready-to-use deployment configurations generated for your Travel-OS website:

- \`nginx/travel-os.conf\`: Nginx reverse proxy -> \`127.0.0.1:${safePort}\` with zero proxy caching on \`/api/*\`, \`/admin\`, \`/pay\`, \`/voucher\`, \`/.well-known/travel-os.json\`.
- \`vps/ecosystem.config.cjs\` & \`vps/travel-os.service\`: PM2 and systemd definitions to run \`dist/server/entry.mjs\` on \`127.0.0.1:${safePort}\`.
- \`docker/Dockerfile\`, \`docker/docker-compose.yml\`, \`docker/.dockerignore\`: Containerized Node 24 production build with persistent \`./data\` volume.
- \`apache-php/.htaccess\` & \`apache-php/index.php\`: Shared-hosting Apache + PHP bridge forwarding dynamic routes cleanly to \`127.0.0.1:${safePort}\` without stripping cookies or \`CDN-Cache-Control: no-store\`.

Re-generate or add missing templates any time from your project root:

\`\`\`bash
npx travel-os hosting-init
\`\`\`
`;
}

/**
 * Generates file map (relative paths inside output dir -> UTF-8 contents) for the selected target.
 */
export function buildHostingTemplateFiles({
  target = 'all',
  siteUrl = 'https://example.com',
  port = 4321,
  appName = 'travel-os-site',
} = {}) {
  const normalizedTarget = normalizeHostingTarget(target);
  let siteHost = 'example.com';
  try {
    const parsed = new URL(String(siteUrl).startsWith('http') ? String(siteUrl) : `https://${siteUrl}`);
    siteHost = parsed.hostname || 'example.com';
  } catch {
    siteHost = 'example.com';
  }

  const files = {
    'README.md': buildHostingReadme({ port }),
  };

  if (normalizedTarget === 'all' || normalizedTarget === 'nginx') {
    files['nginx/travel-os.conf'] = buildNginxConfigTemplate({ siteHost, port, appName });
  }
  if (normalizedTarget === 'all' || normalizedTarget === 'apache-php') {
    files['apache-php/.htaccess'] = buildApacheHtaccessTemplate();
    files['apache-php/index.php'] = buildApachePhpBridgeTemplate({ port });
  }
  if (normalizedTarget === 'all' || normalizedTarget === 'docker') {
    const docker = buildDockerTemplates({ port, appName });
    files['docker/Dockerfile'] = docker.dockerfile;
    files['docker/docker-compose.yml'] = docker.compose;
    files['docker/Dockerfile.dockerignore'] = docker.dockerignore;
    files['docker/.dockerignore'] = docker.dockerignore;
  }
  if (normalizedTarget === 'all' || normalizedTarget === 'vps') {
    const vps = buildVpsTemplates({ port, appName });
    files['vps/ecosystem.config.cjs'] = vps.pm2;
    files['vps/travel-os.service'] = vps.systemd;
  }

  return files;
}
