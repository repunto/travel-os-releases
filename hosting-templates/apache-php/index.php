<?php
/**
 * Travel-OS Shared Hosting PHP -> Node SSR Reverse Bridge
 * Safe localhost-only proxy (127.0.0.1:4321) with header & cookie forwarding.
 */
declare(strict_types=1);

$backendHost = '127.0.0.1';
$backendPort = (int) (getenv('TRAVEL_OS_PORT') ?: 4321);
if ($backendPort < 1 || $backendPort > 65535) {
    $backendPort = 4321;
}

$requestUri = $_SERVER['REQUEST_URI'] ?? '/';
$parsedPath = parse_url($requestUri, PHP_URL_PATH) ?: '/';
$queryString = parse_url($requestUri, PHP_URL_QUERY);
$targetUrl = 'http://' . $backendHost . ':' . $backendPort . $parsedPath . ($queryString ? '?' . $queryString : '');

$isDynamicRoute = (bool) preg_match(
    '#^/(?:api/(?!catalog\.json$|agent/openapi\.json$).+|admin(?:/.*)?|afiliados(?:/.*)?|pay(?:/.*)?|voucher(?:/.*)?|r(?:/.*)?|\.well-known/travel-os\.json)$#i',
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
        $cleanValue = preg_replace('/[\x00-\x1F\x7F]+/', '', (string) $value);
        $forwardedHeaders[] = $cleanName . ': ' . $cleanValue;
    }
}

$rawHost = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
$publicHost = preg_replace('/[^a-zA-Z0-9.:-]/', '', $rawHost) ?: 'localhost';
$proto = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
$clientIp = preg_replace('/[\x00-\x1F\x7F]+/', '', (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')) ?: '127.0.0.1';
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
