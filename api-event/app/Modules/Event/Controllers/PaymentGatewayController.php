<?php

namespace App\Modules\Event\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Event\Helpers\EventApiResponse;
use App\Modules\Event\Services\PaymenkuService;
use App\Modules\Event\Services\PaymentGatewayCredentialService;
use App\Modules\Event\Support\PaymenkuFeature;
use Illuminate\Http\Request;

class PaymentGatewayController extends Controller
{
    public function __construct(
        private readonly PaymentGatewayCredentialService $credentials,
        private readonly PaymenkuService $paymenku,
    ) {}

    public function status() { return EventApiResponse::success(['enabled' => PaymenkuFeature::enabled()]); }

    public function channels() { return EventApiResponse::success($this->paymenku->channels()); }

    public function show()
    {
        $actor = request()->attributes->get('event.actor', []);
        if (($actor['role'] ?? null) === 'super-admin') {
            return EventApiResponse::success($this->credentials->summaries());
        }
        return EventApiResponse::success(['credential' => $this->credentials->summaryForActor()]);
    }

    public function upsert(Request $request)
    {
        $validated = $request->validate([
            'apiKey' => ['nullable', 'string', 'max:4096'],
            'api_key' => ['nullable', 'string', 'max:4096'],
            'webhookSecret' => ['nullable', 'string', 'min:32', 'max:4096'],
            'webhook_secret' => ['nullable', 'string', 'min:32', 'max:4096'],
            'isActive' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
        ]);
        $this->credentials->upsertForActor($validated);
        $actor = $request->attributes->get('event.actor', []);
        $data = ($actor['role'] ?? null) === 'super-admin'
            ? $this->credentials->summaries()
            : ['credential' => $this->credentials->summaryForActor()];
        return EventApiResponse::success($data);
    }

    public function reconcile(string $paymentId)
    {
        return EventApiResponse::success($this->paymenku->reconcile($paymentId), 'Status pembayaran disinkronkan.');
    }
}
