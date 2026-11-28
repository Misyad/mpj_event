<?php

namespace App\Modules\Event\Services;

use App\Modules\Event\Support\PaymenkuFeature;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

class PaymenkuClient
{
    public function __construct(private readonly PaymentGatewayCredentialService $credentials) {}

    public function channels($credential): array
    {
        return $this->request($credential)->get('/payment-channels')->throw()->json('data') ?? [];
    }

    public function create($credential, array $payload, string $idempotencyKey): array
    {
        $response = $this->request($credential)
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->post('/transaction/create', $payload)
            ->throw();
        $data = $response->json('data');
        if (!is_array($data) || empty($data['trx_id']) || empty($data['reference_id'])) {
            throw new \RuntimeException('Respons create Paymenku tidak lengkap.');
        }
        return $data;
    }

    public function status($credential, string $reference): array
    {
        $data = $this->request($credential)->get('/check-status/'.rawurlencode($reference))->throw()->json('data');
        if (!is_array($data)) throw new \RuntimeException('Respons status Paymenku tidak valid.');
        return $data;
    }

    private function request($credential): PendingRequest
    {
        PaymenkuFeature::assertEnabled();
        $baseUrl = rtrim((string) config('services.paymenku.base_url'), '/');
        if ($baseUrl === '') throw new \RuntimeException('PAYMENKU_API_BASE_URL belum dikonfigurasi.');
        return Http::baseUrl($baseUrl)
            ->acceptJson()
            ->asJson()
            ->withToken($this->credentials->apiKey($credential))
            ->connectTimeout(5)
            ->timeout((int) config('services.paymenku.timeout_seconds', 10));
    }
}
