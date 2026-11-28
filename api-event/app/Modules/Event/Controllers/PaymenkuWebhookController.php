<?php

namespace App\Modules\Event\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Event\Services\PaymenkuService;
use Illuminate\Http\Request;
use JsonException;

class PaymenkuWebhookController extends Controller
{
    public function __construct(private readonly PaymenkuService $paymenku) {}

    public function handle(Request $request)
    {
        $rawBody = (string) $request->attributes->get('paymenku.raw_body', '');
        try {
            $payload = json_decode($rawBody, true, 32, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return response()->json(['success' => false, 'message' => 'JSON webhook tidak valid.'], 400);
        }
        if (!is_array($payload)) return response()->json(['success' => false, 'message' => 'Payload webhook tidak valid.'], 400);
        $result = $this->paymenku->webhook($request->attributes->get('paymenku.credential'), $rawBody, $payload);
        return response()->json(['success' => true, 'data' => $result], !empty($result['quarantined']) ? 202 : 200);
    }
}
