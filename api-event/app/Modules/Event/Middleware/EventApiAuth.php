<?php

namespace App\Modules\Event\Middleware;

use Closure;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class EventApiAuth
{
    private const MAX_AGE_SECONDS = 60;
    private const MAX_FUTURE_SKEW_SECONDS = 15;
    private const ACTOR_ATTRIBUTE = 'event.actor';

    public function handle(Request $request, Closure $next): Response
    {
        $expectedToken = (string) env('EVENT_API_TOKEN', '');
        $providedToken = (string) ($request->bearerToken() ?? '');

        if ($expectedToken === '' || $providedToken === '' || !hash_equals($expectedToken, $providedToken)) {
            return $this->reject('Unauthenticated.', 401);
        }

        $secret = (string) env('EVENT_API_ACTOR_HMAC_SECRET', '');
        if (strlen($secret) < 32) {
            return $this->reject('Actor authentication is not configured securely.', 500);
        }

        $version = (string) $request->header('x-mpj-signature-version', '');
        $encodedActor = (string) $request->header('x-mpj-actor', '');
        $timestampHeader = (string) $request->header('x-mpj-actor-timestamp', '');
        $nonce = strtolower((string) $request->header('x-mpj-actor-nonce', ''));
        $providedBodyHash = strtolower((string) $request->header('x-mpj-content-sha256', ''));
        $providedSignature = strtolower((string) $request->header('x-mpj-actor-signature', ''));

        if ($version !== '2' || $encodedActor === '' || $timestampHeader === '' || $nonce === '' || $providedBodyHash === '' || $providedSignature === '') {
            return $this->reject('Actor authentication required.', 401);
        }

        if (
            !ctype_digit($timestampHeader)
            || !preg_match('/^[a-f0-9-]{36}$/', $nonce)
            || !preg_match('/^[a-f0-9]{64}$/', $providedBodyHash)
            || !preg_match('/^[a-f0-9]{64}$/', $providedSignature)
        ) {
            return $this->reject('Invalid actor authentication.', 401);
        }

        $timestamp = (int) $timestampHeader;
        $now = time();
        if ($timestamp < $now - self::MAX_AGE_SECONDS || $timestamp > $now + self::MAX_FUTURE_SKEW_SECONDS) {
            return $this->reject('Expired actor authentication.', 401);
        }

        $actualBodyHash = hash('sha256', $request->getContent());
        if (!hash_equals($actualBodyHash, $providedBodyHash)) {
            return $this->reject('Invalid request body digest.', 401);
        }

        $rawMethod = strtoupper((string) $request->server->get('REQUEST_METHOD', ''));
        $rawUri = (string) $request->server->get('REQUEST_URI', '');
        [$rawPath, $rawQuery] = array_pad(explode('?', $rawUri, 2), 2, '');
        if ($rawMethod === '' || $rawPath === '' || str_contains($rawPath, '#')) {
            return $this->reject('Invalid request target.', 400);
        }

        $canonical = implode("\n", [
            'v2',
            $timestampHeader,
            $nonce,
            $rawMethod,
            $rawPath,
            $rawQuery,
            $providedBodyHash,
            $encodedActor,
        ]);
        $expectedSignature = hash_hmac('sha256', $canonical, $secret);
        if (!hash_equals($expectedSignature, $providedSignature)) {
            return $this->reject('Invalid actor authentication.', 401);
        }

        $actor = $this->decodeActor($encodedActor);
        if ($actor === null || !$this->validActor($actor)) {
            return $this->reject('Actor is not authorized.', 403);
        }
        if (!$this->actorMatchesCurrentDatabaseState($actor)) {
            return $this->reject('Actor session is no longer authorized.', 403);
        }

        if (!$this->consumeNonce($nonce, $timestamp)) {
            return $this->reject('Actor authentication replayed.', 409);
        }

        $request->attributes->set(self::ACTOR_ATTRIBUTE, $actor);

        return $next($request);
    }

    private function actorMatchesCurrentDatabaseState(array $actor): bool
    {
        $session = DB::table('admin_sessions as s')
            ->join('users as u', 'u.id', '=', 's.user_id')
            ->where('s.id', $actor['session_id'])
            ->where('s.user_id', $actor['sub'])
            ->where('s.role_code', $actor['role'])
            ->whereNull('s.revoked_at')
            ->where('s.expires_at', '>', now())
            ->where('u.status', 'active')
            ->select(['s.regional_id'])
            ->first();
        if ($session === null) {
            return false;
        }

        $hasRole = DB::table('user_roles as ur')
            ->join('roles as r', 'r.id', '=', 'ur.role_id')
            ->where('ur.user_id', $actor['sub'])
            ->where('r.code', $actor['role'])
            ->exists();
        if (!$hasRole) {
            return false;
        }

        $hasPermission = DB::table('user_roles as ur')
            ->join('roles as r', 'r.id', '=', 'ur.role_id')
            ->join('role_permissions as rp', 'rp.role_id', '=', 'ur.role_id')
            ->join('permissions as p', 'p.id', '=', 'rp.permission_id')
            ->where('ur.user_id', $actor['sub'])
            ->where('r.code', $actor['role'])
            ->whereIn('p.code', ['*', $actor['permission']])
            ->exists();
        if (!$hasPermission) {
            return false;
        }

        $storedRegionId = $session->regional_id === null ? null : (string) $session->regional_id;
        if ($actor['role'] === 'super-admin') {
            return $storedRegionId === null && $actor['region_id'] === null;
        }

        if ($storedRegionId === null || !hash_equals($storedRegionId, $actor['region_id'])) {
            return false;
        }

        return DB::table('admin_regional_access as ara')
            ->join('regionals as rg', 'rg.id', '=', 'ara.regional_id')
            ->where('ara.user_id', $actor['sub'])
            ->where('ara.regional_id', $actor['region_id'])
            ->where('rg.status', 'active')
            ->exists();
    }

    private function consumeNonce(string $nonce, int $timestamp): bool
    {
        try {
            DB::table('event_api_nonces')->insert([
                'nonce' => $nonce,
                'actor_timestamp' => $timestamp,
                'expires_at' => now()->addSeconds(self::MAX_AGE_SECONDS + self::MAX_FUTURE_SKEW_SECONDS),
                'created_at' => now(),
            ]);
            if (random_int(1, 100) === 1) {
                DB::table('event_api_nonces')->where('expires_at', '<', now())->delete();
            }
            return true;
        } catch (QueryException $error) {
            if (in_array((string) $error->getCode(), ['23000', '23505'], true)) {
                return false;
            }
            throw $error;
        }
    }

    private function decodeActor(string $encoded): ?array
    {
        if (strlen($encoded) > 4096 || !preg_match('/^[A-Za-z0-9_-]+$/', $encoded)) {
            return null;
        }

        $remainder = strlen($encoded) % 4;
        if ($remainder === 1) {
            return null;
        }
        $padded = strtr($encoded, '-_', '+/').str_repeat('=', (4 - $remainder) % 4);
        $json = base64_decode($padded, true);
        if ($json === false) {
            return null;
        }

        try {
            $actor = json_decode($json, true, 8, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return null;
        }

        return is_array($actor) ? $actor : null;
    }

    private function validActor(array $actor): bool
    {
        $keys = array_keys($actor);
        sort($keys);
        if ($keys !== ['permission', 'region_id', 'role', 'session_id', 'sub', 'v']) {
            return false;
        }
        if ($actor['v'] !== 2 || !$this->validIdentifier($actor['sub']) || !$this->validIdentifier($actor['session_id'])) {
            return false;
        }
        if (!is_string($actor['permission']) || !preg_match('/^(?:\*|[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*)$/', $actor['permission'])) {
            return false;
        }
        if (!is_string($actor['role']) || !in_array($actor['role'], ['super-admin', 'regional-admin'], true)) {
            return false;
        }
        if ($actor['role'] === 'super-admin') {
            return $actor['region_id'] === null;
        }

        return $this->validIdentifier($actor['region_id']);
    }

    private function validIdentifier(mixed $value): bool
    {
        return is_string($value) && trim($value) !== '' && strlen($value) <= 128;
    }

    private function reject(string $message, int $status): Response
    {
        return response()->json(['success' => false, 'message' => $message], $status);
    }
}
