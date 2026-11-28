<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::statement("ALTER TABLE events MODIFY status ENUM('DRAFT','PENDING','APPROVED','REJECTED','LIVE','FINISHED','COMPLETED') NOT NULL DEFAULT 'DRAFT'");
    }

    public function down(): void
    {
        DB::table('events')->where('status', 'REJECTED')->update(['status' => 'DRAFT']);
        DB::statement("ALTER TABLE events MODIFY status ENUM('DRAFT','PENDING','APPROVED','LIVE','FINISHED','COMPLETED') NOT NULL DEFAULT 'DRAFT'");
    }
};
