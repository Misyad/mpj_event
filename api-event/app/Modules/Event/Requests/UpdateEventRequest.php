<?php

namespace App\Modules\Event\Requests;

use App\Modules\Event\Models\Event;
use App\Modules\Event\Support\PaymenkuFeature;
use Illuminate\Validation\Validator;

class UpdateEventRequest extends StoreEventRequest
{
    public function rules(): array
    {
        return collect(parent::rules())
            ->map(fn ($rule) => is_string($rule)
                ? 'sometimes|'.$rule
                : array_merge(['sometimes'], $rule))
            ->all();
    }

    public function after(): array
    {
        return [
            function (Validator $validator): void {
                $event = Event::with('bankAccount')->find($this->route('id'));
                if (! $event) {
                    return;
                }

                $isPaid = $this->exists('is_paid')
                    ? $this->boolean('is_paid')
                    : (bool) $event->is_paid;
                $paymentMethod = $this->exists('payment_method')
                    ? $this->input('payment_method')
                    : $event->payment_method;

                if (! $isPaid) {
                    return;
                }

                if ($paymentMethod === 'manual') {
                    if ($this->exists('bank_account')) {
                        $account = $this->input('bank_account');
                        $complete = is_array($account) && collect([
                            $account['bank_name'] ?? null,
                            $account['account_number'] ?? null,
                            $account['account_name'] ?? null,
                        ])->every(fn ($value) => trim((string) $value) !== '');
                    } else {
                        $account = $event->bankAccount;
                        $complete = $account
                            && $account->is_active
                            && trim((string) $account->bank_name) !== ''
                            && trim((string) $account->account_number) !== ''
                            && trim((string) $account->account_name) !== '';
                    }

                    if (! $complete) {
                        $validator->errors()->add(
                            'bank_account',
                            'Rekening transfer aktif dan lengkap wajib diisi untuk event berbayar dengan metode manual.'
                        );
                    }

                    return;
                }

                if ($paymentMethod !== 'gateway') {
                    return;
                }

                if ($this->exists('payment_method') && ! PaymenkuFeature::enabled()) {
                    $validator->errors()->add('payment_method', 'Paymenku sedang dinonaktifkan. Gunakan transfer manual.');
                }

                $provider = $this->exists('gateway_provider')
                    ? $this->input('gateway_provider')
                    : $event->gateway_provider;
                if ($provider !== 'paymenku') {
                    $validator->errors()->add('gateway_provider', 'Provider gateway Paymenku wajib dipilih.');
                }

                $config = $this->exists('gateway_config')
                    ? $this->input('gateway_config')
                    : $event->gateway_config;
                $channelCode = is_array($config)
                    ? trim((string) ($config['channel_code'] ?? $config['channelCode'] ?? ''))
                    : '';
                if ($channelCode === '') {
                    $validator->errors()->add('gateway_config.channel_code', 'Channel Paymenku wajib dipilih.');
                }
            },
        ];
    }
}
