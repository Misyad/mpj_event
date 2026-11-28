<?php

namespace Tests;

use Illuminate\Contracts\Console\Kernel;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;

abstract class TestCase extends BaseTestCase
{
    public function createApplication()
    {
        $app = require __DIR__.'/../bootstrap/app.php';
        $app->make(Kernel::class)->bootstrap();
        $app['config']->set('database.default', 'sqlite');
        $app['config']->set('database.connections.sqlite', [
            'driver' => 'sqlite',
            'database' => ':memory:',
            'prefix' => '',
            'foreign_key_constraints' => true,
        ]);
        $app['config']->set('services.paymenku.enabled', true);

        return $app;
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->createPaymentSchema();
        $this->setActor([
            'role' => 'super-admin',
            'region_id' => null,
        ]);
    }

    protected function setActor(array $actor): void
    {
        $request = Request::create('/stage-a-test', 'GET');
        $request->attributes->set('event.actor', $actor);
        $this->app->instance('request', $request);
    }

    private function createPaymentSchema(): void
    {
        Schema::create('speakers', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('nama_lengkap')->nullable();
            $table->timestamps();
        });

        Schema::create('bank_accounts', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('bank_name');
            $table->string('account_number');
            $table->string('account_name');
            $table->boolean('is_active')->default(true);
            $table->timestamp('created_at')->nullable();
        });

        Schema::create('payment_gateway_credentials', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('owner_type');
            $table->string('owner_key');
            $table->uuid('regional_id')->nullable();
            $table->string('provider')->default('paymenku');
            $table->uuid('endpoint_key');
            $table->text('api_key_encrypted');
            $table->text('webhook_secret_encrypted');
            $table->string('api_key_last4')->nullable();
            $table->string('webhook_secret_last4')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('events', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('title');
            $table->string('category');
            $table->string('event_type')->default('Non-Kelas');
            $table->string('poster_path')->nullable();
            $table->text('description')->nullable();
            $table->string('location_name')->nullable();
            $table->string('location_gmaps')->nullable();
            $table->dateTime('start_date');
            $table->dateTime('registration_deadline')->nullable();
            $table->boolean('is_open_for_public')->default(true);
            $table->boolean('is_paid')->default(false);
            $table->unsignedInteger('price_niam')->default(0);
            $table->unsignedInteger('price_public')->default(0);
            $table->unsignedInteger('max_participants')->nullable();
            $table->unsignedInteger('current_participants')->default(0);
            $table->string('status_pendaftaran')->default('open');
            $table->string('status')->default('DRAFT');
            $table->string('scope')->default('pusat');
            $table->uuid('region_id')->nullable();
            $table->string('payment_method')->default('manual');
            $table->string('gateway_provider')->nullable();
            $table->json('gateway_config')->nullable();
            $table->uuid('gateway_credential_id')->nullable();
            $table->uuid('bank_account_id')->nullable();
            $table->uuid('speaker_id')->nullable();
            $table->string('gdrive_lpj')->nullable();
            $table->uuid('created_by')->nullable();
            $table->timestamps();
        });

        Schema::create('event_custom_fields', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('event_id');
            $table->string('label');
            $table->string('type');
            $table->json('options')->nullable();
            $table->boolean('is_required')->default(false);
            $table->integer('order_num')->default(0);
            $table->timestamp('created_at')->nullable();
        });
    }
}
