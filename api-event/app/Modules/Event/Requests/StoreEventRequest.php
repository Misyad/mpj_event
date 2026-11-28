<?php

namespace App\Modules\Event\Requests;

use App\Modules\Event\Support\PaymenkuFeature;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

class StoreEventRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'title' => 'required|string|max:500',
            'category' => 'required|in:Pelatihan,Seremonial,Rapat',
            'event_type' => 'nullable|in:Sistem Kelas,Non-Kelas',
            'description' => 'nullable|string',
            'location_name' => 'nullable|string|max:500',
            'location_gmaps' => 'nullable|string|max:500',
            'start_date' => 'required|date',
            'registration_deadline' => 'nullable|date',
            'is_open_for_public' => 'boolean',
            'is_paid' => 'boolean',
            'price_niam' => 'nullable|integer|min:0',
            'price_public' => 'nullable|integer|min:0',
            'max_participants' => 'nullable|integer|min:1',
            'status' => 'nullable|in:DRAFT,PENDING,APPROVED,REJECTED,LIVE,FINISHED,COMPLETED',
            'status_pendaftaran' => 'nullable|in:open,closed,full',
            'payment_method' => 'nullable|in:manual,gateway',
            'gateway_provider' => ['nullable', 'required_if:payment_method,gateway', 'in:paymenku'],
            'gateway_config' => ['nullable', 'array'],
            'gateway_config.channel_code' => ['nullable', 'required_if:payment_method,gateway', 'string', 'max:100'],
            'bank_account' => 'nullable|array',
            'bank_account.bank_name' => 'nullable|string|max:100',
            'bank_account.account_number' => 'nullable|string|max:50',
            'bank_account.account_name' => 'nullable|string|max:200',
            'speaker_id' => 'nullable|string|max:36',
            'custom_fields' => 'nullable|array',
            'custom_fields.*.label' => 'required_with:custom_fields|string|max:255',
            'custom_fields.*.type' => 'required_with:custom_fields|in:short_text,long_text,radio,dropdown,checkbox',
            'custom_fields.*.options' => 'nullable|array',
            'custom_fields.*.is_required' => 'boolean',
        ];
    }

    public function after(): array
    {
        return [function (Validator $validator) {
            if ($this->input('payment_method') === 'gateway' && !PaymenkuFeature::enabled()) {
                $validator->errors()->add('payment_method', 'Paymenku sedang dinonaktifkan. Gunakan transfer manual.');
            }

            $isPaidManual = $this->boolean('is_paid') && $this->input('payment_method', 'manual') === 'manual';
            $bankAccount = $this->input('bank_account', []);
            $hasIncompleteBankAccount = is_array($bankAccount) && $bankAccount !== [] && collect([
                $bankAccount['bank_name'] ?? null,
                $bankAccount['account_number'] ?? null,
                $bankAccount['account_name'] ?? null,
            ])->contains(fn ($value) => trim((string) $value) === '');

            if ($isPaidManual && (!is_array($bankAccount) || $bankAccount === [] || $hasIncompleteBankAccount)) {
                $validator->errors()->add('bank_account', 'Rekening transfer wajib diisi untuk event berbayar dengan metode manual.');
            } elseif ($hasIncompleteBankAccount) {
                $validator->errors()->add('bank_account', 'Data rekening transfer harus diisi lengkap.');
            }
        }];
    }
}
