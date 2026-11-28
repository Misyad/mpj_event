<?php

namespace App\Modules\Event\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Event\Helpers\EventApiResponse;
use App\Modules\Event\Requests\RegisterEventRequest;
use App\Modules\Event\Resources\ParticipantResource;
use App\Modules\Event\Services\RegistrationService;

class RegistrationController extends Controller
{
    public function __construct(private readonly RegistrationService $registration) {}

    public function validateNiam(string $niam) { return response()->json($this->registration->validateNiam($niam)); }
    public function register(RegisterEventRequest $request, string $id)
    {
        $result = $this->registration->register(
            $id,
            $request->validated(),
            $request->file('id_card'),
            $request->header('Idempotency-Key'),
        );

        return EventApiResponse::success(
            new ParticipantResource($result['participant']),
            $result['accepted'] ? 'Pendaftaran tersimpan; transaksi gateway sedang direkonsiliasi.' : 'Pendaftaran berhasil.',
            $result['accepted'] ? 202 : 201,
        );
    }
    public function adminRegister(RegisterEventRequest $request, string $id) { return EventApiResponse::success(new ParticipantResource($this->registration->adminRegister($id, $request->validated())), 'Peserta ditambahkan.', 201); }
    public function ticket(string $token) { return EventApiResponse::success(new ParticipantResource($this->registration->ticket($token))); }
}
