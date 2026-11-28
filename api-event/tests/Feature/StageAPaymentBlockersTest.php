<?php

namespace Tests\Feature;

require_once __DIR__.'/../TestCase.php';

use App\Modules\Event\Models\BankAccount;
use App\Modules\Event\Models\Event;
use App\Modules\Event\Models\PaymentGatewayCredential;
use App\Modules\Event\Requests\UpdateEventRequest;
use App\Modules\Event\Resources\EventResource;
use App\Modules\Event\Services\EventService;
use App\Modules\Event\Services\RegistrationService;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Tests\TestCase;

class StageAPaymentBlockersTest extends TestCase
{
    public function test_gateway_create_uses_request_actor_without_type_error(): void
    {
        $credential = $this->credential();

        $event = app(EventService::class)->create($this->eventPayload([
            'is_paid' => true,
            'payment_method' => 'gateway',
            'gateway_provider' => 'paymenku',
            'gateway_config' => ['channel_code' => 'QRIS'],
        ]));

        $this->assertSame($credential->id, $event->gateway_credential_id);
        $this->assertNull($event->bank_account_id);
    }

    public function test_payment_state_transitions_clear_irrelevant_references(): void
    {
        $credential = $this->credential();
        $staleBank = $this->bankAccount();
        $event = $this->event([
            'is_paid' => true,
            'payment_method' => 'gateway',
            'gateway_provider' => 'paymenku',
            'gateway_config' => ['channel_code' => 'QRIS'],
            'gateway_credential_id' => $credential->id,
            'bank_account_id' => $staleBank->id,
        ]);

        $manual = app(EventService::class)->update($event->id, [
            'payment_method' => 'manual',
            'bank_account' => [
                'bank_name' => 'Bank Amanah',
                'account_number' => '99887766',
                'account_name' => 'Panitia Event',
            ],
        ]);

        $this->assertSame('manual', $manual->payment_method);
        $this->assertNull($manual->gateway_provider);
        $this->assertNull($manual->gateway_config);
        $this->assertNull($manual->gateway_credential_id);
        $this->assertNotNull($manual->bank_account_id);

        $gateway = app(EventService::class)->update($event->id, [
            'payment_method' => 'gateway',
            'gateway_provider' => 'paymenku',
            'gateway_config' => ['channel_code' => 'QRIS'],
        ]);

        $this->assertSame('gateway', $gateway->payment_method);
        $this->assertSame($credential->id, $gateway->gateway_credential_id);
        $this->assertNull($gateway->bank_account_id);

        $free = app(EventService::class)->update($event->id, ['is_paid' => false]);

        $this->assertFalse($free->is_paid);
        $this->assertSame('manual', $free->payment_method);
        $this->assertNull($free->gateway_provider);
        $this->assertNull($free->gateway_config);
        $this->assertNull($free->gateway_credential_id);
        $this->assertNull($free->bank_account_id);
    }

    public function test_public_resource_never_projects_stale_bank_for_free_or_gateway_event(): void
    {
        $bank = $this->bankAccount();
        $credential = $this->credential();

        foreach ([
            ['is_paid' => false, 'payment_method' => 'manual'],
            [
                'is_paid' => true,
                'payment_method' => 'gateway',
                'gateway_provider' => 'paymenku',
                'gateway_config' => ['channel_code' => 'QRIS'],
                'gateway_credential_id' => $credential->id,
            ],
        ] as $state) {
            $event = $this->event($state + ['bank_account_id' => $bank->id]);
            $event->setRelation('bankAccount', $bank);
            $event->setRelation('gatewayCredential', $credential);

            $payload = (new EventResource($event))->toArray(Request::create('/event', 'GET'));

            $this->assertNull($payload['bank_account_id']);
            $this->assertNull($payload['bank_account']);
        }
    }

    public function test_gateway_readiness_is_fail_closed_for_provider_channel_and_active_scoped_credential(): void
    {
        $credential = $this->credential();

        $cases = [
            'missing provider' => [
                'event' => ['gateway_provider' => null, 'gateway_config' => ['channel_code' => 'QRIS'], 'gateway_credential_id' => $credential->id],
                'credential' => $credential,
                'ready' => false,
            ],
            'missing channel' => [
                'event' => ['gateway_provider' => 'paymenku', 'gateway_config' => []],
                'credential' => $credential,
                'ready' => false,
            ],
            'missing credential' => [
                'event' => ['gateway_provider' => 'paymenku', 'gateway_config' => ['channel_code' => 'QRIS'], 'gateway_credential_id' => null],
                'credential' => null,
                'ready' => false,
            ],
            'inactive credential' => [
                'event' => ['gateway_provider' => 'paymenku', 'gateway_config' => ['channel_code' => 'QRIS'], 'gateway_credential_id' => $credential->id],
                'credential' => tap($credential->replicate(), function (PaymentGatewayCredential $copy): void {
                    $copy->id = '22222222-2222-4222-8222-222222222222';
                    $copy->owner_key = 'pusat';
                    $copy->is_active = false;
                }),
                'ready' => false,
            ],
            'wrong scope credential' => [
                'event' => ['gateway_provider' => 'paymenku', 'gateway_config' => ['channel_code' => 'QRIS'], 'gateway_credential_id' => $credential->id],
                'credential' => tap($credential->replicate(), function (PaymentGatewayCredential $copy) use ($credential): void {
                    $copy->id = $credential->id;
                    $copy->owner_key = 'regional:other';
                    $copy->is_active = true;
                }),
                'ready' => false,
            ],
            'complete gateway' => [
                'event' => ['gateway_provider' => 'paymenku', 'gateway_config' => ['channel_code' => 'QRIS'], 'gateway_credential_id' => $credential->id],
                'credential' => $credential,
                'ready' => true,
            ],
        ];

        foreach ($cases as $label => $case) {
            $event = $this->event([
                'is_paid' => true,
                'payment_method' => 'gateway',
                ...$case['event'],
            ]);
            $event->setRelation('gatewayCredential', $case['credential']);
            $event->setRelation('bankAccount', null);

            $resource = (new EventResource($event))->toArray(Request::create('/event', 'GET'));

            $this->assertSame($case['ready'], $resource['registration_payment_ready'], $label.' resource');
        }
    }

    public function test_manual_readiness_requires_active_complete_bank_account(): void
    {
        $event = $this->event(['is_paid' => true, 'payment_method' => 'manual']);
        $event->setRelation('bankAccount', null);
        $event->setRelation('gatewayCredential', null);

        $missing = (new EventResource($event))->toArray(Request::create('/event', 'GET'));
        $this->assertFalse($missing['registration_payment_ready']);

        $bank = $this->bankAccount();
        $event->bank_account_id = $bank->id;
        $event->setRelation('bankAccount', $bank);

        $configured = (new EventResource($event))->toArray(Request::create('/event', 'GET'));
        $this->assertTrue($configured['registration_payment_ready']);

        $bank->is_active = false;
        $bank->save();
        $event->setRelation('bankAccount', $bank);
        $inactive = (new EventResource($event))->toArray(Request::create('/event', 'GET'));
        $this->assertFalse($inactive['registration_payment_ready']);

        try {
            app(RegistrationService::class)->register($event->id, []);
            $this->fail('Registrasi manual dengan rekening nonaktif wajib ditolak.');
        } catch (HttpResponseException $error) {
            $response = $error->getResponse();
            $payload = json_decode((string) $response->getContent(), true, flags: JSON_THROW_ON_ERROR);

            $this->assertSame(422, $response->getStatusCode());
            $this->assertSame($inactive['registration_payment_message'], $payload['message']);
        }
    }

    public function test_partial_update_validation_uses_effective_event_state(): void
    {
        $bank = $this->bankAccount();
        $manual = $this->event([
            'is_paid' => true,
            'payment_method' => 'manual',
            'bank_account_id' => $bank->id,
        ]);
        $manualValidator = $this->updateValidator($manual, ['title' => 'Judul Baru']);
        $this->assertFalse($manualValidator->fails());

        $credential = $this->credential();
        $gateway = $this->event([
            'is_paid' => true,
            'payment_method' => 'gateway',
            'gateway_provider' => 'paymenku',
            'gateway_config' => ['channel_code' => 'QRIS'],
            'gateway_credential_id' => $credential->id,
        ]);
        $gatewayValidator = $this->updateValidator($gateway, ['gateway_config' => []]);
        $this->assertTrue($gatewayValidator->fails());
        $this->assertArrayHasKey('gateway_config.channel_code', $gatewayValidator->errors()->toArray());
    }

    private function updateValidator(Event $event, array $payload)
    {
        $request = UpdateEventRequest::create('/event/admin/'.$event->id, 'PUT', $payload);
        $route = new Route('PUT', '/event/admin/{id}', fn () => null);
        $route->bind($request);
        $route->setParameter('id', $event->id);
        $request->setRouteResolver(fn () => $route);
        $request->setContainer($this->app);

        $validator = Validator::make($payload, $request->rules());
        foreach ($request->after() as $callback) {
            $validator->after($callback);
        }

        return $validator;
    }

    private function eventPayload(array $overrides = []): array
    {
        return array_replace([
            'title' => 'Tahap A Payment Test',
            'category' => 'Pelatihan',
            'event_type' => 'Non-Kelas',
            'start_date' => '2026-12-01 09:00:00',
            'is_paid' => false,
            'payment_method' => 'manual',
            'custom_fields' => [],
        ], $overrides);
    }

    private function event(array $overrides = []): Event
    {
        $attributes = array_replace($this->eventPayload(), [
            'id' => (string) Str::uuid(),
            'scope' => 'pusat',
            'region_id' => null,
            'status' => 'DRAFT',
            'status_pendaftaran' => 'open',
        ], $overrides);
        unset($attributes['custom_fields']);

        $event = new Event();
        $event->forceFill($attributes);
        $event->save();

        return $event->fresh();
    }

    private function bankAccount(): BankAccount
    {
        return BankAccount::create([
            'bank_name' => 'Bank Lama',
            'account_number' => '1234567890',
            'account_name' => 'Panitia Lama',
            'is_active' => true,
        ]);
    }

    private function credential(): PaymentGatewayCredential
    {
        return PaymentGatewayCredential::create([
            'owner_type' => 'pusat',
            'owner_key' => 'pusat',
            'provider' => 'paymenku',
            'endpoint_key' => (string) Str::uuid(),
            'api_key_encrypted' => 'not-read-in-stage-a-test',
            'webhook_secret_encrypted' => 'not-read-in-stage-a-test',
            'is_active' => true,
        ]);
    }
}
