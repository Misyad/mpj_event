<?php

namespace App\Modules\Event\Resources;

use App\Modules\Event\Services\EventPaymentReadiness;
use App\Modules\Event\Support\PaymenkuFeature;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class EventResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $paymenkuEnabled = PaymenkuFeature::enabled();
        $paymentMethod = $paymenkuEnabled ? $this->payment_method : 'manual';
        $paymentReadiness = app(EventPaymentReadiness::class)->evaluate($this->resource);
        $registrationPaymentReady = $paymentReadiness['ready'];
        $registrationPaymentMessage = $paymentReadiness['message'];
        $projectsBankAccount = $this->is_paid
            && $this->payment_method === 'manual'
            && $this->relationLoaded('bankAccount')
            && $this->bankAccount;

        return [
            'id' => $this->id,
            'title' => $this->title,
            'category' => $this->category,
            'event_type' => $this->event_type,
            'poster_path' => $this->poster_path,
            'description' => $this->description,
            'location_name' => $this->location_name,
            'location_gmaps' => $this->location_gmaps,
            'start_date' => optional($this->start_date)->toISOString(),
            'registration_deadline' => optional($this->registration_deadline)->toISOString(),
            'is_open_for_public' => (bool) $this->is_open_for_public,
            'is_paid' => (bool) $this->is_paid,
            'price_niam' => (int) $this->price_niam,
            'price_public' => (int) $this->price_public,
            'max_participants' => $this->max_participants,
            'current_participants' => (int) $this->current_participants,
            'status_pendaftaran' => $this->status_pendaftaran,
            'status' => $this->status,
            'scope' => $this->scope,
            'region_id' => $this->region_id,
            'payment_method' => $paymentMethod,
            'registration_payment_ready' => $registrationPaymentReady,
            'registration_payment_message' => $registrationPaymentMessage,
            'gateway_provider' => $paymenkuEnabled && $paymentMethod === 'gateway' ? $this->gateway_provider : null,
            'gateway_config' => $paymenkuEnabled && $paymentMethod === 'gateway' ? $this->gateway_config : null,
            'bank_account_id' => $projectsBankAccount ? $this->bank_account_id : null,
            'bank_account' => $projectsBankAccount ? [
                'bank_name' => $this->bankAccount->bank_name,
                'account_number' => $this->bankAccount->account_number,
                'account_name' => $this->bankAccount->account_name,
            ] : null,
            'speaker' => new SpeakerResource($this->whenLoaded('speaker')),
            'custom_fields' => CustomFieldResource::collection($this->whenLoaded('customFields')),
            'created_at' => optional($this->created_at)->toISOString(),
            'updated_at' => optional($this->updated_at)->toISOString(),
        ];
    }
}
