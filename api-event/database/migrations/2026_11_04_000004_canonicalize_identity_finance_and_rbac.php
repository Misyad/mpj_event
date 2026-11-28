<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const PERMISSIONS = [
        '*',
        'participants.read',
        'participants.create',
        'participants.update',
        'participants.verify',
        'events.read',
        'events.create',
        'events.update',
        'events.delete',
        'finance.read',
        'finance.manage',
        'master-data.read',
        'master-data.write',
        'regional.manage',
        'analytics.read',
        'competition.verify',
        'competition.score',
        'payment-gateway.read',
        'payment-gateway.manage',
        'settings.read',
        'settings.manage',
    ];

    private const REGIONAL_PERMISSIONS = [
        'participants.read',
        'participants.create',
        'participants.update',
        'participants.verify',
        'events.read',
        'events.create',
        'events.update',
        'events.delete',
        'finance.read',
        'finance.manage',
        'master-data.read',
        'master-data.write',
        'analytics.read',
        'competition.verify',
        'competition.score',
        'payment-gateway.read',
        'payment-gateway.manage',
    ];

    public function up(): void
    {
        $this->createBootstrapMarkers();
        $this->seedRbac();
        $this->migrateLegacyAdminUsers();
        $this->canonicalizeActorForeignKeys();
        $this->canonicalizeFinance();
    }

    private function createBootstrapMarkers(): void
    {
        if (!Schema::hasTable('system_bootstrap_markers')) {
            Schema::create('system_bootstrap_markers', function (Blueprint $table) {
                $table->string('name', 100)->primary();
                $table->timestamp('completed_at')->useCurrent();
            });
        }
    }

    private function seedRbac(): void
    {
        $roles = [
            ['id' => 'role-super-admin', 'code' => 'super-admin', 'name' => 'Super Admin', 'description' => 'Full access seluruh sistem', 'is_system' => true],
            ['id' => 'role-regional-admin', 'code' => 'regional-admin', 'name' => 'Admin Regional', 'description' => 'Akses operasional scoped regional', 'is_system' => true],
            ['id' => 'role-user', 'code' => 'user', 'name' => 'User Publik', 'description' => 'Akses peserta publik', 'is_system' => true],
        ];
        DB::table('roles')->upsert($roles, ['id'], ['code', 'name', 'description', 'is_system']);

        foreach (self::PERMISSIONS as $code) {
            $id = 'permission-'.preg_replace('/[^a-z0-9]+/i', '-', $code);
            DB::table('permissions')->upsert([[
                'id' => $id,
                'code' => $code,
                'name' => $code,
                'module' => $code === '*' ? 'system' : explode('.', $code, 2)[0],
            ]], ['id'], ['code', 'name', 'module']);
        }

        $this->grantPermissions('role-super-admin', ['*']);
        $this->grantPermissions('role-regional-admin', self::REGIONAL_PERMISSIONS);
    }

    private function grantPermissions(string $roleId, array $codes): void
    {
        $ids = DB::table('permissions')->whereIn('code', $codes)->pluck('id');
        foreach ($ids as $permissionId) {
            DB::table('role_permissions')->insertOrIgnore([
                'role_id' => $roleId,
                'permission_id' => $permissionId,
            ]);
        }
    }

    private function migrateLegacyAdminUsers(): void
    {
        if (!Schema::hasTable('admin_users')) {
            return;
        }

        foreach (DB::table('admin_users')->orderBy('id')->get() as $legacy) {
            $byId = DB::table('users')->where('id', $legacy->id)->first();
            $byEmail = DB::table('users')->whereRaw('LOWER(email) = ?', [strtolower((string) $legacy->email)])->first();
            if ($byId !== null && $byEmail !== null && $byId->id !== $byEmail->id) {
                throw new RuntimeException('Legacy admin identity collision must be resolved before migration.');
            }

            $canonicalId = $byId->id ?? $byEmail->id ?? (string) $legacy->id;
            if ($byId === null && $byEmail === null) {
                $hash = (string) ($legacy->password_hash ?? '');
                $supportedHash = preg_match('/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/', $hash) === 1;
                DB::table('users')->insert([
                    'id' => $canonicalId,
                    'full_name' => (string) $legacy->full_name,
                    'email' => strtolower((string) $legacy->email),
                    'password_hash' => $supportedHash ? $hash : 'legacy-disabled:'.hash('sha256', (string) $legacy->id),
                    'status' => $supportedHash && (bool) $legacy->is_active ? 'active' : 'inactive',
                    'created_at' => $legacy->created_at ?? now(),
                    'updated_at' => $legacy->updated_at ?? now(),
                ]);
            }

            if ((string) $legacy->id !== (string) $canonicalId) {
                DB::table('events')->where('created_by', $legacy->id)->update(['created_by' => $canonicalId]);
                DB::table('payments')->where('verified_by', $legacy->id)->update(['verified_by' => $canonicalId]);
            }

            if (($legacy->role ?? null) === 'super_admin') {
                DB::table('user_roles')->insertOrIgnore([
                    'user_id' => $canonicalId,
                    'role_id' => 'role-super-admin',
                ]);
            }
        }
    }

    private function canonicalizeActorForeignKeys(): void
    {
        $this->replaceForeignKey('events', 'created_by', 'users', 'events_created_by_foreign');
        $this->replaceForeignKey('payments', 'verified_by', 'users', 'payments_verified_by_foreign');
    }

    private function canonicalizeFinance(): void
    {
        if (!Schema::hasTable('event_finance_categories')) {
            Schema::create('event_finance_categories', function (Blueprint $table) {
                $table->char('id', 36)->primary();
                $table->string('name', 120);
                $table->enum('type', ['income', 'expense']);
                $table->boolean('is_active')->default(true);
                $table->timestamps();
                $table->unique(['name', 'type']);
                $table->index(['type', 'is_active']);
            });
        }

        DB::table('event_finance_categories')->upsert([
            ['id' => 'finance-category-income-other', 'name' => 'Lainnya', 'type' => 'income', 'is_active' => true],
            ['id' => 'finance-category-expense-other', 'name' => 'Lainnya', 'type' => 'expense', 'is_active' => true],
        ], ['id'], ['name', 'type', 'is_active']);

        if (!Schema::hasColumn('event_finance_transactions', 'category_id')) {
            Schema::table('event_finance_transactions', fn (Blueprint $table) => $table->char('category_id', 36)->nullable()->after('source'));
        }
        if (!Schema::hasColumn('event_finance_transactions', 'proof_path')) {
            Schema::table('event_finance_transactions', fn (Blueprint $table) => $table->string('proof_path', 500)->nullable()->after('payment_id'));
        }
        foreach (['created_by', 'updated_by'] as $column) {
            $legacyColumn = $column.'_legacy';
            if (!Schema::hasColumn('event_finance_transactions', $legacyColumn)) {
                Schema::table('event_finance_transactions', fn (Blueprint $table) => $table->string($legacyColumn, 128)->nullable()->after($column));
            }
            DB::statement("UPDATE event_finance_transactions t LEFT JOIN users u ON u.id = t.{$column} SET t.{$legacyColumn} = t.{$column}, t.{$column} = NULL WHERE t.{$column} IS NOT NULL AND u.id IS NULL");
        }

        DB::table('event_finance_transactions')
            ->whereNull('category_id')
            ->where('type', 'income')
            ->update(['category_id' => 'finance-category-income-other']);
        DB::table('event_finance_transactions')
            ->whereNull('category_id')
            ->where('type', 'expense')
            ->update(['category_id' => 'finance-category-expense-other']);

        $duplicatePayment = DB::table('event_finance_transactions')
            ->select('payment_id')
            ->whereNotNull('payment_id')
            ->groupBy('payment_id')
            ->havingRaw('COUNT(*) > 1')
            ->first();
        if ($duplicatePayment !== null) {
            throw new RuntimeException('Duplicate payment ledger rows must be reconciled before migration.');
        }

        DB::statement('ALTER TABLE event_finance_transactions MODIFY category_id CHAR(36) NOT NULL');
        $this->replaceForeignKey('event_finance_transactions', 'category_id', 'event_finance_categories', 'event_finance_transactions_category_id_foreign', false);
        $this->replaceForeignKey('event_finance_transactions', 'created_by', 'users', 'event_finance_transactions_created_by_foreign');
        $this->replaceForeignKey('event_finance_transactions', 'updated_by', 'users', 'event_finance_transactions_updated_by_foreign');

        if (!$this->indexExists('event_finance_transactions', 'event_finance_transactions_payment_id_unique')) {
            Schema::table('event_finance_transactions', fn (Blueprint $table) => $table->unique(['payment_id']));
        }
    }

    private function replaceForeignKey(string $table, string $column, string $referencedTable, string $expectedName, bool $nullOnDelete = true): void
    {
        $existing = DB::table('information_schema.KEY_COLUMN_USAGE')
            ->where('TABLE_SCHEMA', DB::raw('DATABASE()'))
            ->where('TABLE_NAME', $table)
            ->where('COLUMN_NAME', $column)
            ->whereNotNull('REFERENCED_TABLE_NAME')
            ->value('CONSTRAINT_NAME');
        if ($existing !== null) {
            DB::statement(sprintf('ALTER TABLE `%s` DROP FOREIGN KEY `%s`', $table, $existing));
        }

        $this->alignForeignKeyColumnDefinition($table, $column, $referencedTable, 'id');

        Schema::table($table, function (Blueprint $blueprint) use ($column, $referencedTable, $expectedName, $nullOnDelete) {
            $foreign = $blueprint->foreign($column, $expectedName)->references('id')->on($referencedTable);
            $nullOnDelete ? $foreign->nullOnDelete() : $foreign->restrictOnDelete();
        });
    }

    private function alignForeignKeyColumnDefinition(
        string $table,
        string $column,
        string $referencedTable,
        string $referencedColumn,
    ): void {
        $source = DB::table('information_schema.COLUMNS')
            ->where('TABLE_SCHEMA', DB::raw('DATABASE()'))
            ->where('TABLE_NAME', $table)
            ->where('COLUMN_NAME', $column)
            ->first(['IS_NULLABLE']);
        $target = DB::table('information_schema.COLUMNS')
            ->where('TABLE_SCHEMA', DB::raw('DATABASE()'))
            ->where('TABLE_NAME', $referencedTable)
            ->where('COLUMN_NAME', $referencedColumn)
            ->first(['COLUMN_TYPE', 'CHARACTER_SET_NAME', 'COLLATION_NAME']);

        if ($source === null || $target === null) {
            throw new RuntimeException("Cannot align missing foreign-key columns {$table}.{$column} and {$referencedTable}.{$referencedColumn}.");
        }

        $definition = (string) $target->COLUMN_TYPE;
        if ($target->CHARACTER_SET_NAME !== null) {
            $definition .= ' CHARACTER SET '.$target->CHARACTER_SET_NAME;
        }
        if ($target->COLLATION_NAME !== null) {
            $definition .= ' COLLATE '.$target->COLLATION_NAME;
        }
        $definition .= $source->IS_NULLABLE === 'YES' ? ' NULL' : ' NOT NULL';

        DB::statement(sprintf(
            'ALTER TABLE `%s` MODIFY `%s` %s',
            $table,
            $column,
            $definition,
        ));
    }

    private function indexExists(string $table, string $index): bool
    {
        return DB::table('information_schema.STATISTICS')
            ->where('TABLE_SCHEMA', DB::raw('DATABASE()'))
            ->where('TABLE_NAME', $table)
            ->where('INDEX_NAME', $index)
            ->exists();
    }

    public function down(): void
    {
        if (Schema::hasTable('admin_users')) {
            $this->replaceForeignKey('events', 'created_by', 'admin_users', 'events_created_by_foreign');
            $this->replaceForeignKey('payments', 'verified_by', 'admin_users', 'payments_verified_by_foreign');
        }
        Schema::dropIfExists('system_bootstrap_markers');
    }
};
