<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('events', function (Blueprint $table) {
            if (!Schema::hasColumn('events', 'scope')) {
                $table->string('scope', 20)->default('pusat')->after('status');
            }
            if (!Schema::hasColumn('events', 'region_id')) {
                $table->string('region_id', 128)->nullable()->after('scope');
            }
        });

        Schema::table('events', function (Blueprint $table) {
            $table->index(['scope', 'region_id'], 'events_scope_region_idx');
        });
    }

    public function down(): void
    {
        Schema::table('events', function (Blueprint $table) {
            $table->dropIndex('events_scope_region_idx');
            $table->dropColumn(['region_id', 'scope']);
        });
    }
};
