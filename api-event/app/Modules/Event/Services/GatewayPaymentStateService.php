<?php

namespace App\Modules\Event\Services;

use App\Modules\Event\Models\EventParticipant;
use App\Modules\Event\Models\FinanceCategory;
use App\Modules\Event\Models\FinanceTransaction;
use App\Modules\Event\Models\Payment;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class GatewayPaymentStateService
{
    public function apply(string $paymentId, array $payload, ?string $actorId = null, bool $trustedWebhook = false): EventParticipant
    {
        return DB::transaction(function () use ($paymentId, $payload, $actorId, $trustedWebhook) {
            $paymentQuery = $trustedWebhook ? Payment::withoutGlobalScopes() : Payment::query();
            $payment = $paymentQuery->whereKey($paymentId)->lockForUpdate()->firstOrFail();
            $participantQuery = $trustedWebhook ? EventParticipant::withoutGlobalScopes() : EventParticipant::query();
            $participant = $participantQuery->whereKey($payment->participant_id)->lockForUpdate()->firstOrFail();
            $trxId = trim((string) ($payload['trx_id'] ?? $payload['provider_transaction_id'] ?? ''));
            $reference = trim((string) ($payload['reference_id'] ?? ''));
            $externalStatus = strtolower(trim((string) ($payload['status'] ?? '')));

            if ($reference !== '' && $reference !== $payment->external_ref) $this->reject('Reference pembayaran tidak cocok.', 409);
            if ($payment->provider_transaction_id && $trxId !== '' && $trxId !== $payment->provider_transaction_id) $this->reject('Transaksi provider tidak cocok.', 409);
            if ($trxId === '') $this->reject('trx_id wajib tersedia.', 422);

            $providerAmount = $this->integerAmount($payload['amount'] ?? null);
            $receivedAmount = $this->integerAmount($payload['amount_received'] ?? $payload['amount'] ?? null);
            if ($payment->provider_amount !== null && $providerAmount !== null && $providerAmount !== (int) $payment->provider_amount) $this->reject('Nominal provider tidak cocok.', 409);
            if ($receivedAmount !== null && $receivedAmount < (int) $payment->amount) $this->reject('Nominal pembayaran kurang dari tagihan canonical.', 409);

            $normalized = match ($externalStatus) {
                'paid', 'success', 'settlement' => 'paid',
                'pending' => 'pending',
                'expired' => 'expired',
                'cancelled', 'canceled' => 'cancelled',
                'failed' => 'failed',
                default => 'unknown',
            };
            if ($normalized === 'unknown') $this->reject('Status provider tidak dikenal.', 422);
            if ($normalized === 'paid' && $providerAmount === null && $receivedAmount === null) {
                $this->reject('Nominal pembayaran wajib tersedia untuk status paid.', 422);
            }

            $payment->provider_transaction_id ??= $trxId;
            $payment->last_synced_at = now();
            $payment->last_gateway_error = null;

            if ($payment->status === 'Paid') {
                $payment->next_reconcile_at = null;
                $payment->save();
                return $participant->fresh(['event', 'crew', 'guest', 'payment']);
            }

            $payment->external_status = $externalStatus;

            if ($normalized === 'paid') {
                if ($participant->attendance_status === 'Cancelled') $this->reject('Peserta telah dibatalkan.', 409);
                $payment->status = 'Paid';
                $payment->paid_at = $this->parsePaidAt($payload['paid_at'] ?? null);
                $payment->next_reconcile_at = null;
                $payment->verified_at = now();
                $payment->verified_by = $actorId;
                $participant->payment_status = 'Paid';
                $participant->save();
                $financeQuery = $trustedWebhook ? FinanceTransaction::withoutGlobalScopes() : FinanceTransaction::query();
                $financeQuery->updateOrCreate(
                    ['payment_id' => $payment->id],
                    [
                        'event_id' => $participant->event_id,
                        'type' => 'income',
                        'source' => 'payment',
                        'category_id' => $this->incomeCategoryId(),
                        'title' => 'Pembayaran pendaftaran event',
                        'description' => 'Pendapatan pembayaran peserta '.$participant->id,
                        'amount' => $payment->amount,
                        'status' => 'posted',
                        'transaction_date' => now(),
                        'participant_id' => $participant->id,
                        'created_by' => $actorId,
                        'updated_by' => $actorId,
                    ]
                );
            } else {
                $payment->status = match ($normalized) {
                    'expired' => 'Expired',
                    'cancelled' => 'Rejected',
                    'failed' => 'Failed',
                    default => 'Unpaid',
                };
                $payment->next_reconcile_at = $normalized === 'pending' ? now()->addMinutes(5) : null;
            }
            $payment->save();
            return $participant->fresh(['event', 'crew', 'guest', 'payment']);
        });
    }

    private function integerAmount(mixed $value): ?int
    {
        if ($value === null || $value === '') return null;
        if (!is_numeric($value) || (float) $value < 0 || floor((float) $value) !== (float) $value) $this->reject('Nominal provider tidak valid.', 422);
        return (int) $value;
    }

    private function parsePaidAt(mixed $value): Carbon
    {
        if ($value === null || $value === '') return now();
        if (!is_string($value)) $this->reject('paid_at provider tidak valid.', 422);

        try {
            return Carbon::parse($value);
        } catch (\Throwable) {
            $this->reject('paid_at provider tidak valid.', 422);
        }
    }

    private function incomeCategoryId(): string
    {
        $id = FinanceCategory::query()->where('type', 'income')->where('is_active', true)->orderByRaw("CASE WHEN id = 'finance-category-income-other' THEN 0 ELSE 1 END")->value('id');
        if (!$id) $this->reject('Kategori finance income belum tersedia.', 503);
        return (string) $id;
    }

    private function reject(string $message, int $status): never { abort(response()->json(['success' => false, 'message' => $message], $status)); }
}
