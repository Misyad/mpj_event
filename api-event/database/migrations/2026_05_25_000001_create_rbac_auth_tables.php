<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('regionals')) {
            Schema::create('regionals', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('name');
                $table->string('code', 80)->unique();
                $table->string('status', 30)->default('active');
                $table->timestamps();
            });
        }

        if (!Schema::hasTable('users')) {
            Schema::create('users', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('full_name');
                $table->string('email')->unique();
                $table->string('password_hash');
                $table->string('status', 30)->default('active');
                $table->dateTime('email_verified_at')->nullable();
                $table->dateTime('last_login_at')->nullable();
                $table->string('whatsapp', 50)->nullable();
                $table->string('institution_name')->nullable();
                $table->string('niam', 50)->nullable();
                $table->timestamps();
            });
        }

        if (!Schema::hasTable('roles')) {
            Schema::create('roles', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('code', 80)->unique();
                $table->string('name');
                $table->text('description')->nullable();
                $table->boolean('is_system')->default(false);
                $table->timestamps();
            });
        }

        if (!Schema::hasTable('permissions')) {
            Schema::create('permissions', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('code', 120)->unique();
                $table->string('name');
                $table->string('module', 80);
                $table->timestamp('created_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('role_permissions')) {
            Schema::create('role_permissions', function (Blueprint $table) {
                $table->string('role_id', 36);
                $table->string('permission_id', 36);
                $table->timestamp('created_at')->useCurrent();
                $table->primary(['role_id', 'permission_id']);
            });
        }

        if (!Schema::hasTable('user_roles')) {
            Schema::create('user_roles', function (Blueprint $table) {
                $table->string('user_id', 36);
                $table->string('role_id', 36);
                $table->timestamp('created_at')->useCurrent();
                $table->primary(['user_id', 'role_id']);
            });
        }

        if (!Schema::hasTable('admin_regional_access')) {
            Schema::create('admin_regional_access', function (Blueprint $table) {
                $table->string('user_id', 36);
                $table->string('regional_id', 36);
                $table->timestamp('created_at')->useCurrent();
                $table->primary(['user_id', 'regional_id']);
            });
        }

        if (!Schema::hasTable('admin_sessions')) {
            Schema::create('admin_sessions', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('user_id', 36)->index();
                $table->string('role_code', 80);
                $table->string('regional_id', 36)->nullable();
                $table->string('refresh_token_hash');
                $table->string('user_agent', 500)->nullable();
                $table->string('ip_address', 80)->nullable();
                $table->dateTime('revoked_at')->nullable();
                $table->dateTime('expires_at');
                $table->timestamp('created_at')->useCurrent();
                $table->dateTime('last_seen_at')->nullable();
            });
        }

        if (!Schema::hasTable('admin_activity_logs')) {
            Schema::create('admin_activity_logs', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('user_id', 36)->nullable()->index();
                $table->string('action', 120)->index();
                $table->string('entity_type', 120)->nullable();
                $table->string('entity_id', 36)->nullable();
                $table->json('metadata')->nullable();
                $table->string('ip_address', 80)->nullable();
                $table->string('user_agent', 500)->nullable();
                $table->timestamp('created_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('admin_login_history')) {
            Schema::create('admin_login_history', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('user_id', 36)->nullable();
                $table->string('email')->index();
                $table->string('role_code', 80)->nullable();
                $table->boolean('success');
                $table->string('failure_reason')->nullable();
                $table->string('ip_address', 80)->nullable();
                $table->string('user_agent', 500)->nullable();
                $table->timestamp('created_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('admin_invitations')) {
            Schema::create('admin_invitations', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('email')->index();
                $table->string('role_id', 36);
                $table->string('regional_id', 36)->nullable();
                $table->string('token_hash');
                $table->dateTime('accepted_at')->nullable();
                $table->dateTime('expires_at');
                $table->string('created_by', 36)->nullable();
                $table->timestamp('created_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('password_reset_tokens')) {
            Schema::create('password_reset_tokens', function (Blueprint $table) {
                $table->string('id', 36)->primary();
                $table->string('user_id', 36)->index();
                $table->string('token_hash');
                $table->dateTime('used_at')->nullable();
                $table->dateTime('expires_at');
                $table->timestamp('created_at')->useCurrent();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('password_reset_tokens');
        Schema::dropIfExists('admin_invitations');
        Schema::dropIfExists('admin_login_history');
        Schema::dropIfExists('admin_activity_logs');
        Schema::dropIfExists('admin_sessions');
        Schema::dropIfExists('admin_regional_access');
        Schema::dropIfExists('user_roles');
        Schema::dropIfExists('role_permissions');
        Schema::dropIfExists('permissions');
        Schema::dropIfExists('roles');
        Schema::dropIfExists('users');
        Schema::dropIfExists('regionals');
    }
};
