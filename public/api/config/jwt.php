<?php
/**
 * Standalone JSON Web Token (JWT) Service for SINESA
 * Implements HMAC-SHA256 (HS256) signature verification and creation without external dependencies.
 * Supports Access Tokens, HttpOnly Refresh Tokens, and frontend payload formatting.
 */

declare(strict_types=1);

require_once __DIR__ . '/database.php';

class JWT {
    /**
     * Get secret key from environment or fallback
     */
    public static function getSecret(): string {
        $secret = Database::getEnv('JWT_SECRET');
        if (!empty($secret) && strlen($secret) >= 32) {
            return $secret;
        }

        throw new RuntimeException('JWT_SECRET environment variable is missing or too short.');
    }

    /**
     * Base64URL encode string
     */
    private static function base64UrlEncode(string $data): string {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    /**
     * Base64URL decode string
     */
    private static function base64UrlDecode(string $data): string {
        return base64_decode(strtr($data, '-_', '+/') . str_repeat('=', (4 - strlen($data) % 4) % 4));
    }

    /**
     * Generate signed JWT token
     *
     * @param array $payload Data to embed in token (user id, role, email, name, etc.)
     * @param int $ttl Time to live in seconds (default 86400 = 24 hours)
     * @param string|null $secret Custom secret key (optional)
     * @return string Signed JWT string
     */
    public static function encode(array $payload, int $ttl = 86400, ?string $secret = null): string {
        $secret = $secret ?? self::getSecret();
        $header = ['typ' => 'JWT', 'alg' => 'HS256'];

        $now = time();
        $payload['iat'] = $payload['iat'] ?? $now;
        $payload['exp'] = $payload['exp'] ?? ($now + $ttl);

        $base64Header = self::base64UrlEncode((string)json_encode($header));
        $base64Payload = self::base64UrlEncode((string)json_encode($payload));

        $signature = hash_hmac('sha256', "{$base64Header}.{$base64Payload}", $secret, true);
        $base64Signature = self::base64UrlEncode($signature);

        return "{$base64Header}.{$base64Payload}.{$base64Signature}";
    }

    /**
     * Verify and decode a JWT token
     *
     * @param string $token Encoded JWT string
     * @param string|null $secret Custom secret key (optional)
     * @param bool $checkRevocation Check against revoked_tokens table (default true)
     * @return array|null Returns decoded payload array or null if invalid/expired
     */
    public static function decode(string $token, ?string $secret = null, bool $checkRevocation = true): ?array {
        $secret = $secret ?? self::getSecret();
        $parts = explode('.', $token);

        if (count($parts) !== 3) {
            return null;
        }

        list($base64Header, $base64Payload, $base64Signature) = $parts;

        // Verify signature
        $expectedSignature = hash_hmac('sha256', "{$base64Header}.{$base64Payload}", $secret, true);
        $providedSignature = self::base64UrlDecode($base64Signature);

        if (!hash_equals($expectedSignature, $providedSignature)) {
            return null; // Signature mismatch
        }

        // Decode payload
        $payloadJson = self::base64UrlDecode($base64Payload);
        $payload = json_decode($payloadJson, true);

        if (!is_array($payload)) {
            return null;
        }

        // Check expiration
        if (isset($payload['exp']) && (int)$payload['exp'] < time()) {
            return null; // Token expired
        }

        // Check revocation
        if ($checkRevocation && self::isTokenRevoked($token)) {
            return null; // Token has been revoked on logout
        }

        return $payload;
    }

    /**
     * Backward-compatible decode alias (used by realtime stream)
     */
    public static function decodeToken(string $token): ?array {
        return self::decode($token);
    }

    /**
     * Check if a token has been explicitly revoked
     */
    public static function isTokenRevoked(string $token): bool {
        $token = trim($token);
        if (stripos($token, 'Bearer ') === 0) {
            $token = trim(substr($token, 7));
        }

        if (empty($token)) {
            return false;
        }

        $tokenHash = hash('sha256', $token);

        try {
            $pdo = get_db();
            $stmt = $pdo->prepare("SELECT 1 FROM revoked_tokens WHERE token_hash = :hash LIMIT 1");
            $stmt->execute([':hash' => $tokenHash]);
            return (bool)$stmt->fetchColumn();
        } catch (Throwable $e) {
            error_log('[JWT_REVOCATION_CHECK_ERROR] ' . $e->getMessage());
            return false;
        }
    }

    /**
     * Blacklist / Revoke a JWT token until its natural expiration
     */
    public static function revokeToken(string $token, ?string $userId = null): bool {
        $token = trim($token);
        if (stripos($token, 'Bearer ') === 0) {
            $token = trim(substr($token, 7));
        }

        if (empty($token)) {
            return false;
        }

        // Decode token payload to inspect its expiry & claims
        $payload = self::decode($token, null, false);
        $expiresAt = null;
        $type = 'access';

        $parts = explode('.', $token);
        if (!$payload && count($parts) === 3) {
            $unverified = json_decode(self::base64UrlDecode($parts[1]), true);
            if (is_array($unverified)) {
                $payload = $unverified;
            }
        }

        if ($payload && isset($payload['exp'])) {
            $expiresAt = gmdate('Y-m-d H:i:s', (int)$payload['exp']);
            $userId = $userId ?? ($payload['sub'] ?? null);
            $type = $payload['type'] ?? 'access';
        } else {
            // If token cannot be decoded or has no exp, default to 7 days from now (UTC)
            $expiresAt = gmdate('Y-m-d H:i:s', time() + 604800);
        }

        $tokenHash = hash('sha256', $token);

        try {
            $pdo = get_db();
            $stmt = $pdo->prepare("
                INSERT INTO revoked_tokens (token_hash, user_id, token_type, expires_at, created_at)
                VALUES (:hash, :user_id, :type, :expires_at, UTC_TIMESTAMP())
                ON DUPLICATE KEY UPDATE expires_at = VALUES(expires_at)
            ");
            $res = $stmt->execute([
                ':hash'       => $tokenHash,
                ':user_id'    => $userId,
                ':type'       => $type,
                ':expires_at' => $expiresAt,
            ]);

            // Periodic garbage collection: Clean expired tokens (UTC-consistent across PHP & MySQL)
            if (mt_rand(1, 20) === 1) {
                $pdo->exec("DELETE FROM revoked_tokens WHERE expires_at < UTC_TIMESTAMP()");
            }

            return $res;
        } catch (Throwable $e) {
            error_log('[JWT_REVOKE_ERROR] ' . $e->getMessage());
            return false;
        }
    }

    /**
     * Create short-lived Access Token (15 minutes default)
     */
    public static function createAccessToken(array $userProfile, int $ttl = 900): string {
        $payload = [
            'sub'   => $userProfile['id'],
            'role'  => $userProfile['role'],
            'email' => $userProfile['email'],
            'name'  => $userProfile['full_name'],
            'type'  => 'access',
            'jti'   => generate_uuid(),
        ];
        return self::encode($payload, $ttl);
    }

    /**
     * Create long-lived Refresh Token (7 days default)
     */
    public static function createRefreshToken(string $userId, int $ttl = 604800): string {
        $payload = [
            'sub'   => $userId,
            'type'  => 'refresh',
            'token_version' => 1,
            'jti'   => generate_uuid(),
        ];
        return self::encode($payload, $ttl);
    }

    /**
     * Set HttpOnly, Secure, SameSite cookie for refresh token
     */
    public static function setRefreshTokenCookie(string $token, int $ttl = 604800): void {
        $isHttps = (isset($_SERVER['HTTPS']) && strtolower($_SERVER['HTTPS']) === 'on')
                || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower($_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https')
                || (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443);

        setcookie('sinesa_refresh_token', $token, [
            'expires'  => time() + $ttl,
            'path'     => '/api/auth',
            'domain'   => '',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax'
        ]);
    }

    /**
     * Clear HttpOnly refresh token cookie on logout
     */
    public static function clearRefreshTokenCookie(): void {
        $isHttps = (isset($_SERVER['HTTPS']) && strtolower($_SERVER['HTTPS']) === 'on')
                || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower($_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https')
                || (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443);

        setcookie('sinesa_refresh_token', '', [
            'expires'  => time() - 86400,
            'path'     => '/api/auth',
            'domain'   => '',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax'
        ]);

        setcookie('sinesa_refresh_token', '', [
            'expires'  => time() - 86400,
            'path'     => '/',
            'domain'   => '',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax'
        ]);
    }

    /**
     * Extract refresh token from HttpOnly cookie
     */
    public static function getRefreshTokenFromCookie(): ?string {
        if (isset($_COOKIE['sinesa_refresh_token']) && is_string($_COOKIE['sinesa_refresh_token'])) {
            $token = trim($_COOKIE['sinesa_refresh_token']);
            return $token !== '' ? $token : null;
        }
        return null;
    }

    /**
     * Format user & profile objects to match SINESA frontend contracts
     */
    public static function formatAuthPayload(array $profileRow): array {
        $user = [
            'id'            => $profileRow['id'],
            'email'         => $profileRow['email'],
            'role'          => $profileRow['role'],
            'user_metadata' => [
                'role'       => $profileRow['role'],
                'full_name'  => $profileRow['full_name'],
                'avatar_url' => $profileRow['avatar_url'] ?? null,
                'username'   => $profileRow['username'] ?? null,
                'class_id'   => $profileRow['class_id'] ?? null,
                'class_name' => $profileRow['class_name'] ?? null,
                'nisn'       => $profileRow['nisn'] ?? null,
                'nip'        => $profileRow['nip'] ?? null,
            ],
            'created_at'    => $profileRow['created_at'],
        ];

        $profile = [
            'id'         => $profileRow['id'],
            'role'       => $profileRow['role'],
            'full_name'  => $profileRow['full_name'],
            'avatar_url' => $profileRow['avatar_url'] ?? null,
            'username'   => $profileRow['username'] ?? null,
            'status'     => $profileRow['status'] ?? 'active',
            'email'      => $profileRow['email'],
            'class_id'   => $profileRow['class_id'] ?? null,
            'class_name' => $profileRow['class_name'] ?? null,
            'nisn'       => $profileRow['nisn'] ?? null,
            'nip'        => $profileRow['nip'] ?? null,
            'created_at' => $profileRow['created_at'],
        ];

        return [
            'user'    => $user,
            'profile' => $profile,
        ];
    }
}
