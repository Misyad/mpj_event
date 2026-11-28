<?php

namespace App\Modules\Event\Services;

use App\Modules\Event\Models\Event;
use App\Modules\Event\Models\PaymentGatewayCredential;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class PaymentGatewayCredentialService
{
    public function forActor(bool $required = true): ?PaymentGatewayCredential
    {
        $actor = request()->attributes->get('event.actor', []);
        $regional = ($actor['role'] ?? null) === 'regional-admin';
        $ownerKey = $regional ? 'regional:'.(string) ($actor['region_id'] ?? '') : 'pusat';
        $credential = PaymentGatewayCredential::query()
            ->where('provider', 'paymenku')
            ->where('owner_key', $ownerKey)
            ->where('is_active', true)
            ->first();
        if (!$credential && $required) $this->reject('Credential Paymenku belum dikonfigurasi.', 503);
        return $credential;
    }

    public function forEvent(Event $event): PaymentGatewayCredential
    {
        $ownerKey = $event->scope === 'regional' ? 'regional:'.(string) $event->region_id : 'pusat';
        $credential = PaymentGatewayCredential::query()
            ->where('provider', 'paymenku')
            ->where('owner_key', $ownerKey)
            ->where('is_active', true)
            ->first();
        if (!$credential) $this->reject('Credential Paymenku event belum dikonfigurasi.', 503);
        return $credential;
    }

    public function byEndpointKey(string $endpointKey): ?PaymentGatewayCredential
    {
        return PaymentGatewayCredential::query()
            ->where('provider', 'paymenku')
            ->where('endpoint_key', $endpointKey)
            ->where('is_active', true)
            ->first();
    }

    public function upsertForActor(array $data): PaymentGatewayCredential
    {
        $actor = request()->attributes->get('event.actor', []);
        $regional = ($actor['role'] ?? null) === 'regional-admin';
        $regionId = $regional ? (string) ($actor['region_id'] ?? '') : null;
        if ($regional && $regionId === '') $this->reject('Scope regional tidak valid.', 403);

        $apiKey = trim((string) ($data['api_key'] ?? $data['apiKey'] ?? ''));
        $webhookSecret = trim((string) ($data['webhook_secret'] ?? $data['webhookSecret'] ?? ''));
        if ($apiKey === '' || $webhookSecret === '') $this->reject('API key dan webhook secret wajib diisi.', 422);
        if (strlen($webhookSecret) < 32) $this->reject('Webhook secret minimum 32 byte.', 422);

        $ownerKey = $regional ? 'regional:'.$regionId : 'pusat';
        return DB::transaction(function () use ($apiKey, $webhookSecret, $regional, $regionId, $ownerKey, $data) {
            $credential = PaymentGatewayCredential::query()->where('provider', 'paymenku')->where('owner_key', $ownerKey)->lockForUpdate()->first();
            if (!$credential) {
                $credential = new PaymentGatewayCredential([
                    'provider' => 'paymenku',
                    'owner_type' => $regional ? 'regional' : 'pusat',
                    'owner_key' => $ownerKey,
                    'regional_id' => $regionId,
                    'endpoint_key' => (string) Str::uuid(),
                ]);
            }
            $credential->fill([
                'api_key_encrypted' => $this->encrypt($apiKey),
                'webhook_secret_encrypted' => $this->encrypt($webhookSecret),
                'api_key_last4' => substr($apiKey, -4),
                'webhook_secret_last4' => substr($webhookSecret, -4),
                'is_active' => ($data['is_active'] ?? $data['isActive'] ?? true) !== false,
            ])->save();
            return $credential->fresh();
        });
    }

    public function summaries(): array
    {
        $actor = request()->attributes->get('event.actor', []);
        if (($actor['role'] ?? null) !== 'super-admin') $this->reject('Forbidden', 403);
        $credentials = PaymentGatewayCredential::query()->where('provider', 'paymenku')->get()->keyBy('owner_key');
        $pusat = $credentials->get('pusat');
        $regionalStatuses = DB::table('regionals')->orderBy('name')->get()->map(function ($region) use ($credentials) {
            $credential = $credentials->get('regional:'.$region->id);
            return [
                'regionalId' => (string) $region->id,
                'regionalName' => (string) $region->name,
                'regionalCode' => (string) $region->code,
                'regionalStatus' => (string) $region->status,
                'hasCredential' => $credential !== null,
                'apiKeyMasked' => $credential ? $this->mask($credential->api_key_last4) : 'Belum diatur',
                'isActive' => (bool) ($credential?->is_active ?? false),
                'updatedAt' => $credential?->updated_at?->toIso8601String(),
            ];
        })->all();
        return ['credential' => $pusat ? $this->summary($pusat) : null, 'regionalStatuses' => $regionalStatuses];
    }

    public function summaryForActor(): ?array
    {
        $actor = request()->attributes->get('event.actor', []);
        $regional = ($actor['role'] ?? null) === 'regional-admin';
        $ownerKey = $regional ? 'regional:'.(string) ($actor['region_id'] ?? '') : 'pusat';
        $credential = PaymentGatewayCredential::query()->where('provider', 'paymenku')->where('owner_key', $ownerKey)->first();
        return $credential ? $this->summary($credential) : null;
    }

    public function apiKey(PaymentGatewayCredential $credential): string { return $this->decrypt($credential->api_key_encrypted); }
    public function webhookSecret(PaymentGatewayCredential $credential): string { return $this->decrypt($credential->webhook_secret_encrypted); }

    private function summary(PaymentGatewayCredential $credential): array
    {
        return [
            'id' => $credential->id,
            'ownerType' => $credential->owner_type,
            'regionalId' => $credential->regional_id,
            'regionalName' => $credential->regional_id ? DB::table('regionals')->where('id', $credential->regional_id)->value('name') : null,
            'provider' => 'paymenku',
            'apiKeyMasked' => $this->mask($credential->api_key_last4),
            'webhookSecretMasked' => $this->mask($credential->webhook_secret_last4),
            'isActive' => (bool) $credential->is_active,
            'updatedAt' => $credential->updated_at?->toIso8601String(),
        ];
    }

    private function key(): string
    {
        $secret = (string) config('services.paymenku.credential_encryption_key');
        if (strlen($secret) < 32) $this->reject('PAYMENT_CREDENTIAL_ENCRYPTION_KEY minimum 32 byte wajib dikonfigurasi.', 503);
        return hash('sha256', $secret, true);
    }

    private function encrypt(string $value): string
    {
        $iv = random_bytes(12);
        $tag = '';
        $encrypted = openssl_encrypt($value, 'aes-256-gcm', $this->key(), OPENSSL_RAW_DATA, $iv, $tag);
        if ($encrypted === false) throw new \RuntimeException('Enkripsi credential gagal.');
        return bin2hex($iv).':'.bin2hex($tag).':'.bin2hex($encrypted);
    }

    private function decrypt(string $value): string
    {
        $parts = explode(':', $value);
        if (count($parts) !== 3 || !ctype_xdigit(implode('', $parts))) throw new \RuntimeException('Format credential gateway tidak valid.');
        $decrypted = openssl_decrypt(hex2bin($parts[2]), 'aes-256-gcm', $this->key(), OPENSSL_RAW_DATA, hex2bin($parts[0]), hex2bin($parts[1]));
        if ($decrypted === false) throw new \RuntimeException('Credential gateway tidak dapat didekripsi.');
        return $decrypted;
    }

    private function mask(?string $last4): string { return $last4 ? '•••• '.$last4 : 'Belum diatur'; }
    private function reject(string $message, int $status): never { abort(response()->json(['success' => false, 'message' => $message], $status)); }
}
