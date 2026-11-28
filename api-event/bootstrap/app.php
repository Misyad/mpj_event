<?php

use App\Modules\Event\Middleware\EventApiAuth;
use App\Modules\Event\Middleware\EventApiPermission;
use App\Modules\Event\Middleware\EventPublicAccess;
use App\Modules\Event\Middleware\VerifyPaymenkuWebhook;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        then: function () {
            Route::get('/readyz', function () {
                DB::select('SELECT 1');
                foreach (['migrations', 'users', 'roles', 'permissions', 'user_roles', 'admin_sessions', 'role_permissions', 'events', 'event_participants', 'payments', 'event_finance_categories', 'event_finance_transactions', 'event_api_nonces', 'system_bootstrap_markers', 'payment_gateway_credentials', 'paymenku_webhook_receipts', 'registration_idempotency_keys'] as $table) {
                    abort_unless(Schema::hasTable($table), 503, "Missing required table: {$table}");
                }

                return response()->json(['status' => 'ready']);
            });
            Route::middleware('api')
                ->prefix('api-event/v1')
                ->group(base_path('routes/api_event.php'));
        },
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'event.auth' => EventApiAuth::class,
            'event.permission' => EventApiPermission::class,
            'event.public' => EventPublicAccess::class,
            'paymenku.webhook' => VerifyPaymenkuWebhook::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(fn ($request) => $request->is('api-event/*'));
        $exceptions->render(function (\Illuminate\Auth\AuthenticationException $e, $request) {
            if ($request->is('api-event/*')) {
                return response()->json(['success' => false, 'message' => 'Unauthenticated.'], 401);
            }
        });
    })->create();
