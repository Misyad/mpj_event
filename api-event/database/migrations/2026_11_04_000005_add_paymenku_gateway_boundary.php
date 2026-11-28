<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('payment_gateway_credentials')) {
            Schema::create('payment_gateway_credentials', function (Blueprint $table) {
                $table->char('id', 36)->primary();
                $table->string('owner_type', 20);
                $table->string('owner_key', 100);
                $table->char('regional_id', 36)->nullable();
                $table->string('provider', 50)->default('paymenku');
                $table->char('endpoint_key', 36)->unique();
                $table->text('api_key_encrypted');
                $table->text('webhook_secret_encrypted');
                $table->string('api_key_last4', 12)->nullable();
                $table->string('webhook_secret_last4', 12)->nullable();
                $table->boolean('is_active')->default(true);
                $table->timestamps();
                $table->unique(['provider', 'owner_key'], 'gateway_provider_owner_unique');
                $table->index('regional_id');
            });
        } else {
            $duplicates = DB::table('payment_gateway_credentials')
                ->select('owner_type', 'regional_id', 'provider', DB::raw('COUNT(*) AS aggregate'))
                ->groupBy('owner_type', 'regional_id', 'provider')
                ->havingRaw('COUNT(*) > 1')
                ->exists();
            if ($duplicates) {
                throw new RuntimeException('Credential gateway legacy duplikat; konsolidasikan sebelum migrasi canonical.');
            }

            Schema::table('payment_gateway_credentials', function (Blueprint $table) {
                if (!Schema::hasColumn('payment_gateway_credentials', 'owner_key')) {
                    $table->string('owner_key', 100)->nullable()->after('owner_type');
                }
                if (!Schema::hasColumn('payment_gateway_credentials', 'endpoint_key')) {
                    $table->char('endpoint_key', 36)->nullable()->after('provider');
                }
            });

            DB::table('payment_gateway_credentials')->orderBy('id')->get()->each(function ($row) {
                DB::table('payment_gateway_credentials')->where('id', $row->id)->update([
                    'owner_key' => $row->owner_type === 'regional'
                        ? 'regional:'.(string) $row->regional_id
                        : 'pusat',
                    'endpoint_key' => $row->endpoint_key ?: (string) Str::uuid(),
                ]);
            });

            Schema::table('payment_gateway_credentials', function (Blueprint $table) {
                $table->unique(['provider', 'owner_key'], 'gateway_provider_owner_unique');
                $table->unique('endpoint_key', 'gateway_endpoint_key_unique');
            });
        }

        Schema::table('events', function (Blueprint $table) {
            if (!Schema::hasColumn('events', 'gateway_credential_id')) {
                $table->char('gateway_credential_id', 36)->nullable()->after('gateway_config');
                $table->foreign('gateway_credential_id')->references('id')->on('payment_gateway_credentials')->nullOnDelete();
            }
        });

        Schema::table('event_guests', function (Blueprint $table) {
            if (!Schema::hasColumn('event_guests', 'email')) {
                $table->string('email')->nullable()->after('full_name');
            }
        });

        Schema::table('payments', function (Blueprint $table) {
            if (!Schema::hasColumn('payments', 'provider')) $table->string('provider', 50)->nullable()->after('status');
            if (!Schema::hasColumn('payments', 'gateway_credential_id')) $table->char('gateway_credential_id', 36)->nullable()->after('provider');
            if (!Schema::hasColumn('payments', 'external_ref')) $table->char('external_ref', 36)->nullable()->after('gateway_credential_id');
            if (!Schema::hasColumn('payments', 'provider_transaction_id')) $table->string('provider_transaction_id', 100)->nullable()->after('external_ref');
            if (!Schema::hasColumn('payments', 'external_status')) $table->string('external_status', 50)->nullable()->after('provider_transaction_id');
            if (!Schema::hasColumn('payments', 'channel_code')) $table->string('channel_code', 100)->nullable()->after('external_status');
            if (!Schema::hasColumn('payments', 'checkout_url')) $table->text('checkout_url')->nullable()->after('channel_code');
            if (!Schema::hasColumn('payments', 'payment_info')) $table->json('payment_info')->nullable()->after('checkout_url');
            if (!Schema::hasColumn('payments', 'provider_amount')) $table->unsignedBigInteger('provider_amount')->nullable()->after('amount');
            if (!Schema::hasColumn('payments', 'expires_at')) $table->dateTime('expires_at')->nullable();
            if (!Schema::hasColumn('payments', 'paid_at')) $table->dateTime('paid_at')->nullable();
            if (!Schema::hasColumn('payments', 'last_synced_at')) $table->dateTime('last_synced_at')->nullable();
            if (!Schema::hasColumn('payments', 'next_reconcile_at')) $table->dateTime('next_reconcile_at')->nullable();
            if (!Schema::hasColumn('payments', 'reconcile_attempts')) $table->unsignedInteger('reconcile_attempts')->default(0);
            if (!Schema::hasColumn('payments', 'last_gateway_error')) $table->string('last_gateway_error', 500)->nullable();
        });
        Schema::table('payments', function (Blueprint $table) {
            $table->unique(['external_ref'], 'payments_external_ref_unique');
            $table->unique(['provider', 'provider_transaction_id'], 'payments_provider_transaction_unique');
            $table->index(['provider', 'external_status'], 'payments_provider_status_index');
            $table->foreign('gateway_credential_id')->references('id')->on('payment_gateway_credentials')->nullOnDelete();
        });

        if (!Schema::hasTable('paymenku_webhook_receipts')) {
            Schema::create('paymenku_webhook_receipts', function (Blueprint $table) {
                $table->char('id', 36)->primary();
                $table->char('credential_id', 36);
                $table->char('payment_id', 36)->nullable();
                $table->string('provider_event_key', 64);
                $table->string('payload_sha256', 64);
                $table->string('event', 100);
                $table->string('trx_id', 100);
                $table->string('external_status', 50);
                $table->string('outcome', 50)->default('received');
                $table->timestamp('received_at')->useCurrent();
                $table->timestamp('processed_at')->nullable();
                $table->timestamps();
                $table->unique(['provider_event_key'], 'paymenku_receipt_event_unique');
                $table->foreign('credential_id')->references('id')->on('payment_gateway_credentials')->cascadeOnDelete();
                $table->foreign('payment_id')->references('id')->on('payments')->nullOnDelete();
                $table->index(['trx_id', 'external_status']);
            });
        }

        if (!Schema::hasTable('registration_idempotency_keys')) {
            Schema::create('registration_idempotency_keys', function (Blueprint $table) {
                $table->string('key_hash', 64)->primary();
                $table->char('event_id', 36);
                $table->string('request_hash', 64);
                $table->char('participant_id', 36)->nullable();
                $table->char('payment_id', 36)->nullable();
                $table->string('status', 30)->default('processing');
                $table->timestamps();
                $table->foreign('event_id')->references('id')->on('events')->cascadeOnDelete();
                $table->foreign('participant_id')->references('id')->on('event_participants')->nullOnDelete();
                $table->foreign('payment_id')->references('id')->on('payments')->nullOnDelete();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('registration_idempotency_keys');
        Schema::dropIfExists('paymenku_webhook_receipts');
        Schema::table('payments', function (Blueprint $table) {
            $table->dropForeign(['gateway_credential_id']);
            $table->dropUnique('payments_external_ref_unique');
            $table->dropUnique('payments_provider_transaction_unique');
            $table->dropIndex('payments_provider_status_index');
            $table->dropColumn([
                'provider', 'gateway_credential_id', 'external_ref', 'provider_transaction_id',
                'external_status', 'channel_code', 'checkout_url', 'payment_info', 'provider_amount',
                'expires_at', 'paid_at', 'last_synced_at', 'next_reconcile_at',
                'reconcile_attempts', 'last_gateway_error',
            ]);
        });
        Schema::table('event_guests', fn (Blueprint $table) => $table->dropColumn('email'));
        Schema::table('events', function (Blueprint $table) {
            $table->dropForeign(['gateway_credential_id']);
            $table->dropColumn('gateway_credential_id');
        });
    }
};
