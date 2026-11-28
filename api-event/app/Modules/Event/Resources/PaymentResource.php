<?php

namespace App\Modules\Event\Resources;

use App\Modules\Event\Support\PaymenkuFeature;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class PaymentResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $paymenkuEnabled = PaymenkuFeature::enabled();

        return [
            'id' => $this->id,
            'participant_id' => $this->participant_id,
            'amount' => (int) $this->amount,
            'status' => $this->status,
            'provider' => $paymenkuEnabled ? $this->provider : null,
            'reference_id' => $paymenkuEnabled ? $this->external_ref : null,
            'provider_transaction_id' => $paymenkuEnabled ? $this->provider_transaction_id : null,
            'external_status' => $paymenkuEnabled ? $this->external_status : null,
            'channel_code' => $paymenkuEnabled ? $this->channel_code : null,
            'checkout_url' => $paymenkuEnabled ? $this->checkout_url : null,
            'payment_info' => $paymenkuEnabled ? $this->payment_info : null,
            'qr_url' => $paymenkuEnabled ? data_get($this->payment_info, 'qr_url') : null,
            'provider_amount' => $paymenkuEnabled ? $this->provider_amount : null,
            'expires_at' => $paymenkuEnabled ? optional($this->expires_at)->toISOString() : null,
            'paid_at' => optional($this->paid_at)->toISOString(),
            'proof_path' => $this->proof_path,
            'proof_url' => $this->proof_path ? url('/api-event/v1/event/admin/payments/'.$this->participant_id.'/proof') : null,
            'preview_url' => $this->proof_path ? url('/api-event/v1/event/admin/payments/'.$this->participant_id.'/proof') : null,
            'submitted_at' => optional($this->submitted_at)->toISOString(),
            'verified_by' => $this->verified_by,
            'verified_at' => optional($this->verified_at)->toISOString(),
            'rejection_reason' => $this->rejection_reason,
        ];
    }
}
