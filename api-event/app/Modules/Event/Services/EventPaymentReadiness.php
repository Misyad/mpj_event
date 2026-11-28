<?php

namespace App\Modules\Event\Services;

use App\Modules\Event\Models\Event;
use App\Modules\Event\Models\PaymentGatewayCredential;
use App\Modules\Event\Support\PaymenkuFeature;

class EventPaymentReadiness
{
    public function evaluate(Event $event): array
    {
        if (! $event->is_paid) {
            return ['ready' => true, 'message' => null];
        }

        if ($event->payment_method === 'manual') {
            return $this->manualReadiness($event);
        }

        if ($event->payment_method === 'gateway') {
            return $this->gatewayReadiness($event);
        }

        return $this->notReady('Metode pembayaran event tidak valid.');
    }

    private function manualReadiness(Event $event): array
    {
        $account = $event->relationLoaded('bankAccount') ? $event->bankAccount : null;
        $complete = $account
            && $account->is_active
            && trim((string) $account->bank_name) !== ''
            && trim((string) $account->account_number) !== ''
            && trim((string) $account->account_name) !== '';

        return $complete
            ? ['ready' => true, 'message' => null]
            : $this->notReady('Rekening transfer aktif dan lengkap belum tersedia untuk event ini.');
    }

    private function gatewayReadiness(Event $event): array
    {
        if (! PaymenkuFeature::enabled()) {
            return $this->notReady('Paymenku sedang dinonaktifkan untuk event ini.');
        }

        $channelCode = trim((string) data_get(
            $event->gateway_config,
            'channel_code',
            data_get($event->gateway_config, 'channelCode', '')
        ));
        $credential = $event->relationLoaded('gatewayCredential')
            ? $event->gatewayCredential
            : null;

        if (
            $event->gateway_provider !== 'paymenku'
            || $channelCode === ''
            || ! $this->credentialMatchesEvent($credential, $event)
        ) {
            return $this->notReady('Konfigurasi pembayaran Paymenku belum lengkap atau tidak aktif.');
        }

        return ['ready' => true, 'message' => null];
    }

    private function credentialMatchesEvent(?PaymentGatewayCredential $credential, Event $event): bool
    {
        if (
            ! $credential
            || ! $event->gateway_credential_id
            || $credential->id !== $event->gateway_credential_id
            || $credential->provider !== 'paymenku'
            || ! $credential->is_active
        ) {
            return false;
        }

        if ($event->scope === 'regional') {
            $regionId = (string) $event->region_id;

            return $regionId !== ''
                && $credential->owner_type === 'regional'
                && $credential->owner_key === 'regional:'.$regionId
                && (string) $credential->regional_id === $regionId;
        }

        return $event->scope === 'pusat'
            && $credential->owner_type === 'pusat'
            && $credential->owner_key === 'pusat'
            && $credential->regional_id === null;
    }

    private function notReady(string $message): array
    {
        return ['ready' => false, 'message' => $message];
    }
}
