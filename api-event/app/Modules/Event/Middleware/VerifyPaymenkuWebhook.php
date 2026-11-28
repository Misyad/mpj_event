<?php

namespace App\Modules\Event\Middleware;

use App\Modules\Event\Services\PaymentGatewayCredentialService;
use App\Modules\Event\Support\PaymenkuFeature;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class VerifyPaymenkuWebhook
{
    public function __construct(private readonly PaymentGatewayCredentialService $credentials) {}

    public function handle(Request $request, Closure $next): Response
    {
        if (!PaymenkuFeature::enabled()) return $this->disabled();
        $credential = $this->credentials->byEndpointKey((string) $request->route('endpointKey'));
        if (!$credential) return $this->unauthorized();

        $signature = trim((string) $request->header('X-PaymenKu-Signature', ''));
        $timestamp = trim((string) $request->header('X-PaymenKu-Timestamp', ''));
        if (!preg_match('/\A[0-9]{10,13}\z/', $timestamp) || !preg_match('/\A[a-f0-9]{64}\z/i', $signature)) {
            return $this->unauthorized();
        }
        $seconds = strlen($timestamp) === 13 ? intdiv((int) $timestamp, 1000) : (int) $timestamp;
        if (abs(time() - $seconds) > (int) config('services.paymenku.webhook_max_age_seconds', 300)) {
            return $this->unauthorized();
        }

        $rawBody = $request->getContent();
        $expected = hash_hmac('sha256', $timestamp.'.'.$rawBody, $this->credentials->webhookSecret($credential));
        if (!hash_equals($expected, strtolower($signature))) return $this->unauthorized();

        $request->attributes->set('paymenku.credential', $credential);
        $request->attributes->set('paymenku.raw_body', $rawBody);
        return $next($request);
    }

    private function unauthorized(): Response
    {
        return response()->json(['success' => false, 'message' => 'Signature webhook tidak valid.'], 401);
    }

    private function disabled(): Response
    {
        return response()->json(['success' => false, 'message' => 'Paymenku sedang dinonaktifkan.'], 503);
    }
}
