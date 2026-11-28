<?php

use App\Modules\Event\Controllers\AttendanceController;
use App\Modules\Event\Controllers\EventController;
use App\Modules\Event\Controllers\FinanceController;
use App\Modules\Event\Controllers\PaymentController;
use App\Modules\Event\Controllers\PaymentGatewayController;
use App\Modules\Event\Controllers\PaymenkuWebhookController;
use App\Modules\Event\Controllers\RegistrationController;
use Illuminate\Support\Facades\Route;

Route::post('/paymenku/webhook/{endpointKey}', [PaymenkuWebhookController::class, 'handle'])
    ->middleware('paymenku.webhook');

Route::middleware('event.public')->prefix('event')->group(function () {
    Route::get('/', [EventController::class, 'index']);
    Route::get('/niam/validate/{niam}', [RegistrationController::class, 'validateNiam']);
    Route::get('/ticket/{token}', [RegistrationController::class, 'ticket']);
    Route::post('/{id}/register', [RegistrationController::class, 'register']);
    Route::post('/payment/proof/{qrToken}', [PaymentController::class, 'uploadProof']);
    Route::get('/{id}', [EventController::class, 'show']);
});

Route::middleware('event.auth')->prefix('event')->group(function () {
    Route::get('/payment-gateway/status', [PaymentGatewayController::class, 'status'])->middleware('event.permission:events.create');
    Route::get('/payment-gateway/channels', [PaymentGatewayController::class, 'channels'])->middleware('event.permission:events.create');
    Route::get('/payment-gateway/credentials', [PaymentGatewayController::class, 'show'])->middleware('event.permission:payment-gateway.read');
    Route::put('/payment-gateway/credentials', [PaymentGatewayController::class, 'upsert'])->middleware('event.permission:payment-gateway.manage');
    Route::post('/payment-gateway/{paymentId}/status', [PaymentGatewayController::class, 'reconcile'])->middleware('event.permission:participants.verify');
    Route::get('/admin/list', [EventController::class, 'adminIndex'])->middleware('event.permission:events.read');
    Route::get('/admin/participants', [EventController::class, 'allParticipants'])->middleware('event.permission:participants.read');
    Route::post('/admin', [EventController::class, 'store'])->middleware('event.permission:events.create');
    Route::get('/admin/{id}', [EventController::class, 'adminShow'])->middleware('event.permission:events.read');
    Route::put('/admin/{id}', [EventController::class, 'update'])->middleware('event.permission:events.update');
    Route::delete('/admin/{id}', [EventController::class, 'destroy'])->middleware('event.permission:events.delete');
    Route::patch('/admin/{id}/status', [EventController::class, 'changeStatus'])->middleware('event.permission:events.update');
    Route::post('/admin/{id}/close-registration', [EventController::class, 'closeRegistration'])->middleware('event.permission:events.update');
    Route::post('/admin/{id}/custom-fields', [EventController::class, 'syncCustomFields'])->middleware('event.permission:events.update');
    Route::post('/admin/{id}/poster', [EventController::class, 'uploadPoster'])->middleware('event.permission:events.update');
    Route::get('/admin/{id}/participants', [EventController::class, 'participants'])->middleware('event.permission:participants.read');
    Route::post('/admin/{id}/participants', [RegistrationController::class, 'adminRegister'])->middleware('event.permission:participants.create');
    Route::get('/admin/{id}/stats', [EventController::class, 'stats'])->middleware('event.permission:events.read');
    Route::get('/admin/{id}/export-csv', [EventController::class, 'exportCsv'])->middleware('event.permission:participants.read');
    Route::get('/admin/payments/{participantId}/proof', [PaymentController::class, 'proofPreview'])->middleware('event.permission:participants.read');
    Route::post('/admin/payments/{participantId}/approve', [PaymentController::class, 'approve'])->middleware('event.permission:participants.verify');
    Route::post('/admin/payments/{participantId}/reject', [PaymentController::class, 'reject'])->middleware('event.permission:participants.verify');
    Route::put('/admin/participants/{participantId}', [EventController::class, 'updateParticipant'])->middleware('event.permission:participants.update');
    Route::post('/payment/{paymentId}/approve', [PaymentController::class, 'approvePayment'])->middleware('event.permission:participants.verify');
    Route::post('/payment/{paymentId}/reject', [PaymentController::class, 'rejectPayment'])->middleware('event.permission:participants.verify');
    Route::post('/admin/participants/{participantId}/cancel', [AttendanceController::class, 'cancel'])->middleware('event.permission:participants.verify');
    Route::get('/payment/{paymentId}', [PaymentController::class, 'detail'])->middleware('event.permission:participants.read');
    Route::post('/attendance/check-in', [AttendanceController::class, 'checkIn'])->middleware('event.permission:participants.verify');
    Route::get('/attendance/{eventId}/log', [AttendanceController::class, 'log'])->middleware('event.permission:participants.read');
    Route::get('/attendance/verify/{token}', [AttendanceController::class, 'verify'])->middleware('event.permission:participants.read');
    Route::get('/finance/summary', [FinanceController::class, 'summary'])->middleware('event.permission:finance.read');
    Route::get('/finance/categories', [FinanceController::class, 'categories'])->middleware('event.permission:finance.read');
    Route::get('/finance/recap', [FinanceController::class, 'recap'])->middleware('event.permission:finance.read');
    Route::get('/finance/export', [FinanceController::class, 'export'])->middleware('event.permission:finance.read');
    Route::get('/{eventId}/finance/transactions', [FinanceController::class, 'transactions'])->middleware('event.permission:finance.read');
    Route::post('/{eventId}/finance/transactions', [FinanceController::class, 'store'])->middleware('event.permission:finance.manage');
    Route::put('/{eventId}/finance/transactions/{transactionId}', [FinanceController::class, 'update'])->middleware('event.permission:finance.manage');
    Route::post('/{eventId}/finance/transactions/{transactionId}/void', [FinanceController::class, 'void'])->middleware('event.permission:finance.manage');
});
