<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('paymenku_webhook_receipts') && !Schema::hasColumn('paymenku_webhook_receipts', 'payload_json')) {
            Schema::table('paymenku_webhook_receipts', function (Blueprint $table) {
                $table->json('payload_json')->nullable()->after('payload_sha256');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('paymenku_webhook_receipts') && Schema::hasColumn('paymenku_webhook_receipts', 'payload_json')) {
            Schema::table('paymenku_webhook_receipts', fn (Blueprint $table) => $table->dropColumn('payload_json'));
        }
    }
};