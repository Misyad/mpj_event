<?php

namespace App\Modules\Event\Support;

final class PaymenkuFeature
{
    public static function enabled(): bool
    {
        return filter_var(config('services.paymenku.enabled', false), FILTER_VALIDATE_BOOLEAN);
    }

    public static function assertEnabled(): void
    {
        if (self::enabled()) return;

        abort(response()->json([
            'success' => false,
            'message' => 'Paymenku sedang dinonaktifkan. Gunakan transfer manual.',
        ], 503));
    }
}
