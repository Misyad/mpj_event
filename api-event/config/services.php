<?php

return [
    'paymenku' => [
        'enabled' => env('PAYMENKU_ENABLED', false),
        'base_url' => env('PAYMENKU_API_BASE_URL'),
        'credential_encryption_key' => env('PAYMENT_CREDENTIAL_ENCRYPTION_KEY'),
        'return_url' => env('PAYMENKU_RETURN_URL'),
        'webhook_max_age_seconds' => (int) env('PAYMENKU_WEBHOOK_MAX_AGE_SECONDS', 300),
        'timeout_seconds' => (int) env('PAYMENKU_TIMEOUT_SECONDS', 10),
    ],
];
