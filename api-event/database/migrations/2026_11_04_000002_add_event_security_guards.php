<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('event_api_nonces', function (Blueprint $table) {
            $table->uuid('nonce')->primary();
            $table->unsignedBigInteger('actor_timestamp');
            $table->dateTime('expires_at')->index();
            $table->timestamp('created_at')->useCurrent();
        });

        DB::statement("ALTER TABLE events ADD CONSTRAINT events_scope_region_ck CHECK ((scope = 'pusat' AND region_id IS NULL) OR (scope = 'regional' AND region_id IS NOT NULL AND region_id <> ''))");
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE events DROP CONSTRAINT events_scope_region_ck');
        Schema::dropIfExists('event_api_nonces');
    }
};
