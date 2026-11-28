<?php

namespace App\Modules\Event\Services;

use App\Modules\Event\Models\EventParticipant;
use App\Modules\Event\Models\Payment;
use App\Modules\Event\Models\PaymentGatewayCredential;
use App\Modules\Event\Support\PaymenkuFeature;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class PaymenkuService
{
    public function __construct(
        private readonly PaymentGatewayCredentialService $credentials,
        private readonly PaymenkuClient $client,
        private readonly GatewayPaymentStateService $state,
    ) {}

    public function channels(): array
    {
        PaymenkuFeature::assertEnabled();
        return $this->client->channels($this->credentials->forActor());
    }

    public function createForPayment(Payment $payment): EventParticipant
    {
        PaymenkuFeature::assertEnabled();
        $payment = Payment::withoutGlobalScopes()->findOrFail($payment->id);
        $participant = EventParticipant::withoutGlobalScopes()
            ->with(['event', 'crew', 'guest'])
            ->findOrFail($payment->participant_id);
        $claim = $this->claimGatewayPaymentCreation($payment->id);
        if ($claim === 'already_created') {
            return $participant->fresh(['event', 'crew', 'guest', 'payment']);
        }
        if ($claim === 'busy') {
            throw new \RuntimeException('Pembuatan transaksi Paymenku sedang diproses.');
        }

        try {
            $credential = $this->credentials->forEvent($participant->event);
            $customer = $participant->registration_path === 'NIAM' ? $participant->crew : $participant->guest;
            $channel = (string) data_get($participant->event->gateway_config, 'channel_code', data_get($participant->event->gateway_config, 'channelCode', ''));
            if ($channel === '') $this->reject('Channel Paymenku event belum dikonfigurasi.', 422);

            $payment->update([
                'provider' => 'paymenku',
                'gateway_credential_id' => $credential->id,
                'external_ref' => $payment->external_ref ?: $payment->id,
                'channel_code' => $channel,
                'external_status' => 'provider_initiating',
            ]);
            $data = $this->client->create($credential, [
                'reference_id' => $payment->external_ref,
                'amount' => (int) $payment->amount,
                'customer_name' => (string) ($customer?->full_name ?? 'Peserta Event'),
                'customer_email' => (string) ($customer?->email ?? ''),
                'customer_phone' => (string) ($customer?->whatsapp ?? ''),
                'channel_code' => $channel,
                'return_url' => $this->ticketReturnUrl($participant),
            ], $payment->external_ref);
            if (!hash_equals((string) $payment->external_ref, trim((string) ($data['reference_id'] ?? '')))) {
                throw new \RuntimeException('Respons create Paymenku memiliki reference_id yang tidak cocok.');
            }
            $responseAmount = $this->integerAmount($data['amount'] ?? null);
            if ($responseAmount === null || $responseAmount !== (int) $payment->amount) {
                throw new \RuntimeException('Respons create Paymenku memiliki nominal yang tidak cocok.');
            }
            $info = is_array($data['payment_info'] ?? null) ? $data['payment_info'] : [];
            $payment->update([
                'provider_transaction_id' => (string) $data['trx_id'],
                'provider_amount' => $responseAmount,
                'external_status' => strtolower((string) ($data['status'] ?? 'pending')),
                'checkout_url' => $data['pay_url'] ?? null,
                'payment_info' => $info,
                'expires_at' => $info['expiration_date'] ?? null,
                'next_reconcile_at' => now()->addMinutes(5),
                'last_gateway_error' => null,
            ]);
            DB::table('registration_idempotency_keys')->where('payment_id', $payment->id)->update([
                'status' => 'provider_created',
                'updated_at' => now(),
            ]);
            $this->reprocessQuarantinedReceipts($payment->fresh());
        } catch (\Throwable $error) {
            $payment->update([
                'external_status' => 'provider_pending',
                'last_gateway_error' => mb_substr($error->getMessage(), 0, 500),
                'next_reconcile_at' => now()->addMinutes(5),
                'reconcile_attempts' => DB::raw('reconcile_attempts + 1'),
            ]);
            DB::table('registration_idempotency_keys')->where('payment_id', $payment->id)->update([
                'status' => 'provider_pending',
                'updated_at' => now(),
            ]);
            throw $error;
        }
        return $participant->fresh(['event', 'crew', 'guest', 'payment']);
    }

    public function reconcile(string $paymentId): EventParticipant
    {
        PaymenkuFeature::assertEnabled();
        $payment = Payment::findOrFail($paymentId);
        if ($payment->provider !== 'paymenku' || !$payment->gateway_credential_id) $this->reject('Payment bukan transaksi Paymenku.', 422);
        $credential = PaymentGatewayCredential::query()->whereKey($payment->gateway_credential_id)->where('is_active', true)->firstOrFail();
        $payload = $this->client->status($credential, $payment->provider_transaction_id ?: $payment->external_ref);
        $actor = request()->attributes->get('event.actor', []);
        return $this->state->apply($payment->id, $payload, $actor['sub'] ?? null);
    }

    public function reconcileDuePayments(int $limit = 100): array
    {
        if (!PaymenkuFeature::enabled()) return ['processed' => 0, 'failed' => 0, 'disabled' => true];

        $payments = Payment::withoutGlobalScopes()
            ->where('provider', 'paymenku')
            ->whereNotIn('status', ['Paid', 'Expired', 'Rejected', 'Failed'])
            ->whereNotNull('next_reconcile_at')
            ->where('next_reconcile_at', '<=', now())
            ->orderBy('next_reconcile_at')
            ->limit($limit)
            ->get();
        $result = ['processed' => 0, 'failed' => 0];
        foreach ($payments as $payment) {
            $creating = !$payment->provider_transaction_id;
            try {
                if ($creating) {
                    $this->createForPayment($payment);
                } else {
                    $credential = PaymentGatewayCredential::query()
                        ->whereKey($payment->gateway_credential_id)
                        ->where('is_active', true)
                        ->firstOrFail();
                    $payload = $this->client->status($credential, $payment->provider_transaction_id);
                    $this->state->apply($payment->id, $payload, null, true);
                    $this->reprocessQuarantinedReceipts($payment->fresh());
                }
                $result['processed']++;
            } catch (\Throwable $error) {
                if (!$creating) {
                    Payment::withoutGlobalScopes()->whereKey($payment->id)->update([
                        'last_gateway_error' => mb_substr($error->getMessage(), 0, 500),
                        'next_reconcile_at' => now()->addMinutes(5),
                        'reconcile_attempts' => DB::raw('reconcile_attempts + 1'),
                    ]);
                }
                $result['failed']++;
            }
        }
        return $result;
    }

    public function webhook(PaymentGatewayCredential $credential, string $rawBody, array $payload): array
    {
        PaymenkuFeature::assertEnabled();
        $event = (string) ($payload['event'] ?? '');
        $trxId = trim((string) ($payload['trx_id'] ?? ''));
        if ($event !== 'payment.status_updated' || $trxId === '') $this->reject('Payload webhook tidak valid.', 422);
        $payloadHash = hash('sha256', $rawBody);
        $eventKey = hash('sha256', $credential->id."\n".$rawBody);

        return DB::transaction(function () use ($credential, $eventKey, $payloadHash, $event, $trxId, $payload) {
            $inserted = DB::table('paymenku_webhook_receipts')->insertOrIgnore([
                'id' => (string) Str::uuid(),
                'credential_id' => $credential->id,
                'provider_event_key' => $eventKey,
                'payload_sha256' => $payloadHash,
                'payload_json' => json_encode($payload, JSON_THROW_ON_ERROR),
                'event' => $event,
                'trx_id' => $trxId,
                'external_status' => (string) ($payload['status'] ?? ''),
                'outcome' => 'received',
                'received_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $receipt = DB::table('paymenku_webhook_receipts')
                ->where('provider_event_key', $eventKey)
                ->lockForUpdate()
                ->first();
            if (!$receipt) throw new \RuntimeException('Receipt webhook Paymenku gagal dicatat.');
            if ($inserted === 0 && $receipt->outcome === 'processed') {
                return ['duplicate' => true, 'payment_id' => $receipt->payment_id];
            }

            $payment = Payment::withoutGlobalScopes()
                ->where('gateway_credential_id', $credential->id)
                ->where(function ($query) use ($trxId, $payload) {
                    $query->where('provider_transaction_id', $trxId);
                    if (!empty($payload['reference_id'])) $query->orWhere('external_ref', (string) $payload['reference_id']);
                })->lockForUpdate()->first();
            if (!$payment) {
                DB::table('paymenku_webhook_receipts')->where('provider_event_key', $eventKey)->update([
                    'outcome' => 'quarantined', 'processed_at' => now(), 'updated_at' => now(),
                ]);
                return ['quarantined' => true];
            }

            $participant = $this->state->apply($payment->id, $payload, null, true);
            DB::table('paymenku_webhook_receipts')->where('provider_event_key', $eventKey)->update([
                'payment_id' => $payment->id,
                'outcome' => 'processed',
                'processed_at' => now(),
                'updated_at' => now(),
            ]);
            return ['duplicate' => false, 'payment_id' => $payment->id, 'status' => $participant->payment_status];
        });
    }

    public function reprocessQuarantinedReceipts(Payment $payment): int
    {
        if (!$payment->gateway_credential_id || !$payment->provider_transaction_id) return 0;

        $receipts = DB::table('paymenku_webhook_receipts')
            ->where('credential_id', $payment->gateway_credential_id)
            ->where('trx_id', $payment->provider_transaction_id)
            ->where('outcome', 'quarantined')
            ->orderBy('received_at')
            ->limit(100)
            ->get();
        $processed = 0;
        foreach ($receipts as $receipt) {
            $payload = json_decode((string) $receipt->payload_json, true);
            if (!is_array($payload)) continue;
            $this->state->apply($payment->id, $payload, null, true);
            DB::table('paymenku_webhook_receipts')->where('id', $receipt->id)->where('outcome', 'quarantined')->update([
                'payment_id' => $payment->id,
                'outcome' => 'processed',
                'processed_at' => now(),
                'updated_at' => now(),
            ]);
            $processed++;
        }
        return $processed;
    }

    private function claimGatewayPaymentCreation(string $paymentId): string
    {
        return DB::transaction(function () use ($paymentId) {
            $payment = Payment::withoutGlobalScopes()->whereKey($paymentId)->lockForUpdate()->firstOrFail();
            if ($payment->provider_transaction_id) return 'already_created';
            if ($payment->external_status === 'provider_initiating' && $payment->next_reconcile_at?->isFuture()) return 'busy';

            $payment->update([
                'external_status' => 'provider_initiating',
                'next_reconcile_at' => now()->addMinute(),
            ]);
            DB::table('registration_idempotency_keys')->where('payment_id', $payment->id)->update([
                'status' => 'provider_initiating',
                'updated_at' => now(),
            ]);
            return 'claimed';
        });
    }

    private function integerAmount(mixed $value): ?int
    {
        if ($value === null || $value === '' || !is_numeric($value)) return null;
        $amount = (float) $value;
        if ($amount < 0 || floor($amount) !== $amount) return null;
        return (int) $amount;
    }

    private function ticketReturnUrl(EventParticipant $participant): string
    {
        $baseUrl = rtrim(trim((string) config('services.paymenku.return_url')), '?&');
        $token = trim((string) $participant->qr_token);
        if ($baseUrl === '' || $token === '') {
            throw new \RuntimeException('Return URL tiket Paymenku belum dapat dibuat.');
        }

        if (str_contains($baseUrl, '?')) {
            return $baseUrl.'&token='.rawurlencode($token);
        }
        return $baseUrl.'?token='.rawurlencode($token);
    }

    private function reject(string $message, int $status): never { abort(response()->json(['success' => false, 'message' => $message], $status)); }
}
