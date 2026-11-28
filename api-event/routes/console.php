<?php

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;
use App\Modules\Event\Services\PaymenkuService;
use Symfony\Component\Console\Command\Command;

Artisan::command('about:event-api', function () {
    $this->info('MPJ Event API module is installed.');
});

Artisan::command('event:reconcile-paymenku {--limit=100}', function (PaymenkuService $paymenku) {
    $result = $paymenku->reconcileDuePayments(max(1, min(1000, (int) $this->option('limit'))));
    $this->line(json_encode($result, JSON_THROW_ON_ERROR));
    if (!empty($result['disabled'])) return Command::SUCCESS;
    return $result['failed'] > 0 ? Command::FAILURE : Command::SUCCESS;
});

Schedule::command('event:reconcile-paymenku --limit=100')->everyMinute()->withoutOverlapping();

Artisan::command('event:bootstrap-super-admin', function () {
    if (env('MPJ_BOOTSTRAP_SUPER_ADMIN', 'false') !== 'true') {
        $this->line('Super-admin bootstrap is disabled.');
        return Command::SUCCESS;
    }

    $required = [
        'MPJ_BOOTSTRAP_SUPER_ADMIN_ID',
        'MPJ_BOOTSTRAP_SUPER_ADMIN_NAME',
        'MPJ_BOOTSTRAP_SUPER_ADMIN_EMAIL',
        'MPJ_BOOTSTRAP_SUPER_ADMIN_PASSWORD_HASH',
    ];
    $values = [];
    foreach ($required as $name) {
        $values[$name] = trim((string) env($name, ''));
        if ($values[$name] === '') {
            $this->error("Required environment variable {$name} is missing.");
            return Command::FAILURE;
        }
    }

    if (!filter_var($values['MPJ_BOOTSTRAP_SUPER_ADMIN_EMAIL'], FILTER_VALIDATE_EMAIL)) {
        $this->error('MPJ_BOOTSTRAP_SUPER_ADMIN_EMAIL is invalid.');
        return Command::FAILURE;
    }
    if (!preg_match('/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/', $values['MPJ_BOOTSTRAP_SUPER_ADMIN_PASSWORD_HASH'])) {
        $this->error('MPJ_BOOTSTRAP_SUPER_ADMIN_PASSWORD_HASH must use the canonical scrypt format.');
        return Command::FAILURE;
    }
    if (strlen($values['MPJ_BOOTSTRAP_SUPER_ADMIN_ID']) > 36 || strlen($values['MPJ_BOOTSTRAP_SUPER_ADMIN_NAME']) > 255) {
        $this->error('Bootstrap identity fields exceed their schema limits.');
        return Command::FAILURE;
    }

    $lockName = 'mpj-event-bootstrap-super-admin';
    $lock = DB::selectOne('SELECT GET_LOCK(?, 10) AS acquired', [$lockName]);
    if ((int) ($lock->acquired ?? 0) !== 1) {
        $this->error('Could not acquire the bootstrap lock.');
        return Command::FAILURE;
    }

    try {
        $result = DB::transaction(function () use ($values) {
            if (DB::table('system_bootstrap_markers')->where('name', 'super-admin-v1')->lockForUpdate()->exists()) {
                return 'already-complete';
            }

            $email = strtolower($values['MPJ_BOOTSTRAP_SUPER_ADMIN_EMAIL']);
            if (DB::table('users')->where('id', $values['MPJ_BOOTSTRAP_SUPER_ADMIN_ID'])->orWhereRaw('LOWER(email) = ?', [$email])->exists()) {
                throw new RuntimeException('Bootstrap identity collides with an existing user.');
            }
            if (!DB::table('roles')->where('id', 'role-super-admin')->where('code', 'super-admin')->exists()) {
                throw new RuntimeException('Canonical super-admin role is missing.');
            }

            DB::table('users')->insert([
                'id' => $values['MPJ_BOOTSTRAP_SUPER_ADMIN_ID'],
                'full_name' => $values['MPJ_BOOTSTRAP_SUPER_ADMIN_NAME'],
                'email' => $email,
                'password_hash' => $values['MPJ_BOOTSTRAP_SUPER_ADMIN_PASSWORD_HASH'],
                'status' => 'active',
                'email_verified_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('user_roles')->insert([
                'user_id' => $values['MPJ_BOOTSTRAP_SUPER_ADMIN_ID'],
                'role_id' => 'role-super-admin',
            ]);
            DB::table('system_bootstrap_markers')->insert([
                'name' => 'super-admin-v1',
                'completed_at' => now(),
            ]);

            return 'created';
        });
    } finally {
        DB::selectOne('SELECT RELEASE_LOCK(?) AS released', [$lockName]);
    }

    $this->info($result === 'created' ? 'Initial super-admin created.' : 'Super-admin bootstrap already completed.');
    return Command::SUCCESS;
});
