<?php

namespace App\Modules\Event\Services;

use App\Modules\Event\Helpers\EventUploadHelper;
use App\Modules\Event\Models\CrewMember;
use App\Modules\Event\Models\Event;
use App\Modules\Event\Models\EventGuest;
use App\Modules\Event\Models\EventParticipant;
use App\Modules\Event\Models\Payment;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class RegistrationService
{
    public function __construct(
        private readonly PaymenkuService $paymenku,
    ) {}

    public function validateNiam(string $niam): array
    {
        $crew = CrewMember::where('niam', $niam)->first();
        if (!$crew) abort(response()->json(['success' => false, 'message' => 'NIAM tidak ditemukan.', 'valid' => false], 404));
        return ['valid' => true, 'crew' => $crew];
    }

    public function register(string $eventId, array $data, ?UploadedFile $idCard = null, ?string $idempotencyKey = null): array
    {
        $result = DB::transaction(function () use ($eventId, $data, $idCard, $idempotencyKey) {
            $event = Event::whereKey($eventId)->lockForUpdate()->with(['bankAccount', 'gatewayCredential'])->firstOrFail();
            $paymentReadiness = app(EventPaymentReadiness::class)->evaluate($event);
            if (! $paymentReadiness['ready']) {
                $this->reject($paymentReadiness['message'], 422, ['event_id' => $event->id]);
            }
            $isGateway = $event->is_paid && $event->payment_method === 'gateway';
            $requestHash = $this->registrationRequestHash($data, $idCard);
            $storedKey = $isGateway && $idempotencyKey ? hash('sha256', $event->id."\n".$idempotencyKey) : null;

            if ($isGateway) {
                if (!$idempotencyKey || strlen($idempotencyKey) < 16 || strlen($idempotencyKey) > 200) {
                    $this->reject('Idempotency-Key minimum 16 karakter wajib untuk pembayaran gateway.', 422);
                }
                $existing = DB::table('registration_idempotency_keys')->where('key_hash', $storedKey)->lockForUpdate()->first();
                if ($existing) {
                    if (!hash_equals((string) $existing->request_hash, $requestHash)) {
                        $this->reject('Idempotency-Key telah digunakan dengan payload berbeda.', 409);
                    }
                    return [
                        'participant' => EventParticipant::with(['event.bankAccount', 'event.gatewayCredential', 'crew', 'guest', 'payment'])->findOrFail($existing->participant_id),
                        'created' => false,
                    ];
                }
            }

            if (in_array($event->status, ['FINISHED', 'COMPLETED'], true)) {
                $this->reject('Event sudah selesai.', 422, ['event_id' => $event->id, 'status' => $event->status]);
            }

            if (!in_array($event->status, ['APPROVED', 'LIVE'], true)) {
                $this->reject('Event tidak menerima pendaftaran saat ini.', 422, ['event_id' => $event->id, 'status' => $event->status]);
            }

            if ($event->status_pendaftaran === 'full') {
                $this->reject('Kuota event sudah penuh.', 422, ['event_id' => $event->id, 'status_pendaftaran' => $event->status_pendaftaran]);
            }

            if ($event->status_pendaftaran !== 'open') {
                $this->reject('Pendaftaran event sedang ditutup.', 422, ['event_id' => $event->id, 'status_pendaftaran' => $event->status_pendaftaran]);
            }

            if ($event->registration_deadline && now()->isAfter($event->registration_deadline)) {
                $this->reject('Masa pendaftaran telah berakhir.', 422, ['event_id' => $event->id, 'deadline' => (string) $event->registration_deadline]);
            }

            $activeParticipantCount = EventParticipant::where('event_id', $event->id)
                ->where('attendance_status', '!=', 'Cancelled')
                ->lockForUpdate()
                ->count();

            if ($event->max_participants !== null && $activeParticipantCount >= $event->max_participants) {
                $event->update(['status_pendaftaran' => 'full', 'current_participants' => $activeParticipantCount]);
                $this->reject('Kuota event sudah penuh.', 422, ['event_id' => $event->id, 'max_participants' => $event->max_participants]);
            }

            $path = $data['registration_path'];
            $basePrice = $path === 'NIAM' ? $event->price_niam : $event->price_public;
            $uniqueAmount = $event->is_paid ? ($isGateway ? $basePrice : $basePrice + random_int(1, 999)) : 0;

            if ($path === 'NIAM') {
                $crew = CrewMember::where('niam', $data['niam'])->first();
                if (!$crew) {
                    $this->reject('NIAM tidak ditemukan.', 404, ['event_id' => $event->id, 'niam' => $data['niam']]);
                }
                if (EventParticipant::where('event_id', $event->id)->where('crew_id', $crew->id)->exists()) {
                    $this->reject('NIAM ini sudah terdaftar di event ini.', 409, ['event_id' => $event->id, 'crew_id' => $crew->id]);
                }
                $guestId = null;
                $crewId = $crew->id;
            } else {
                if (!$event->is_open_for_public) {
                    $this->reject('Event ini tidak terbuka untuk umum.', 422, ['event_id' => $event->id]);
                }

                $guest = EventGuest::firstOrNew(['whatsapp' => $data['whatsapp']]);
                if (!$guest->exists || $guest->full_name !== $data['full_name']) {
                    $guest->full_name = $data['full_name'];
                }
                $guest->email = $data['email'] ?? $guest->email;
                $guest->institution_name = $data['institution_name'] ?? $guest->institution_name;
                if ($idCard) {
                    $guest->id_card_path = EventUploadHelper::storeIdentityPhoto($event->id, $idCard);
                }
                $guest->save();

                if (EventParticipant::where('event_id', $event->id)->where('guest_id', $guest->id)->exists()) {
                    $this->reject('Nomor WhatsApp ini sudah terdaftar.', 409, ['event_id' => $event->id, 'guest_id' => $guest->id]);
                }
                $guestId = $guest->id;
                $crewId = null;
            }

            $participant = EventParticipant::create([
                'event_id' => $event->id,
                'crew_id' => $crewId,
                'guest_id' => $guestId,
                'registration_path' => $path,
                'payment_status' => $event->is_paid ? 'Unpaid' : 'Free',
                'unique_amount' => $uniqueAmount,
                'attendance_status' => 'Registered',
                'qr_token' => $this->generateTicketToken(),
            ]);

            $payment = Payment::create([
                'participant_id' => $participant->id,
                'amount' => $uniqueAmount,
                'status' => $event->is_paid ? 'Unpaid' : 'Paid',
                'verified_at' => $event->is_paid ? null : now(),
                'provider' => $isGateway ? 'paymenku' : null,
                'external_ref' => $isGateway ? (string) Str::uuid() : null,
                'external_status' => $isGateway ? 'created' : null,
            ]);

            if ($isGateway) {
                DB::table('registration_idempotency_keys')->insert([
                    'key_hash' => $storedKey,
                    'event_id' => $event->id,
                    'request_hash' => $requestHash,
                    'participant_id' => $participant->id,
                    'payment_id' => $payment->id,
                    'status' => 'created',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            $newParticipantCount = EventParticipant::where('event_id', $event->id)
                ->where('attendance_status', '!=', 'Cancelled')
                ->count();
            $event->update([
                'current_participants' => $newParticipantCount,
                'status_pendaftaran' => $event->max_participants !== null && $newParticipantCount >= $event->max_participants ? 'full' : $event->status_pendaftaran,
            ]);

            Log::info('event.registration.created', [
                'event_id' => $event->id,
                'participant_id' => $participant->id,
                'registration_path' => $participant->registration_path,
                'payment_status' => $participant->payment_status,
            ]);

            return ['participant' => $participant->fresh(['event.bankAccount', 'event.gatewayCredential', 'crew', 'guest', 'payment']), 'created' => true];
        });

        $participant = $result['participant'];
        $accepted = false;
        if ($participant->payment?->provider === 'paymenku') {
            try {
                $participant = $this->paymenku->createForPayment($participant->payment);
            } catch (\Throwable $error) {
                Log::warning('event.registration.gateway_pending', [
                    'event_id' => $participant->event_id,
                    'participant_id' => $participant->id,
                    'payment_id' => $participant->payment?->id,
                    'error_class' => $error::class,
                ]);
                $participant = $participant->fresh(['event.bankAccount', 'event.gatewayCredential', 'crew', 'guest', 'payment']);
                $accepted = true;
            }
        }
        return ['participant' => $participant, 'accepted' => $accepted];
    }

    public function adminRegister(string $eventId, array $data): EventParticipant
    {
        return DB::transaction(function () use ($eventId, $data) {
            $event = Event::whereKey($eventId)->lockForUpdate()->firstOrFail();
            $path = $data['registration_path'];

            if ($path === 'NIAM') {
                $crew = CrewMember::where('niam', $data['niam'])->first();
                if (!$crew) {
                    $this->reject('NIAM tidak ditemukan.', 404, ['event_id' => $event->id, 'niam' => $data['niam']]);
                }
                if (EventParticipant::where('event_id', $event->id)->where('crew_id', $crew->id)->exists()) {
                    $this->reject('NIAM ini sudah terdaftar di event ini.', 409, ['event_id' => $event->id, 'crew_id' => $crew->id]);
                }
                $crewId = $crew->id;
                $guestId = null;
            } else {
                $guest = EventGuest::firstOrNew(['whatsapp' => $data['whatsapp']]);
                $guest->full_name = $data['full_name'];
                $guest->institution_name = $data['institution_name'] ?? $guest->institution_name;
                $guest->save();
                if (EventParticipant::where('event_id', $event->id)->where('guest_id', $guest->id)->exists()) {
                    $this->reject('Nomor WhatsApp ini sudah terdaftar.', 409, ['event_id' => $event->id, 'guest_id' => $guest->id]);
                }
                $crewId = null;
                $guestId = $guest->id;
            }

            $participant = EventParticipant::create([
                'event_id' => $event->id,
                'crew_id' => $crewId,
                'guest_id' => $guestId,
                'registration_path' => $path,
                'payment_status' => $event->is_paid ? 'Unpaid' : 'Free',
                'unique_amount' => 0,
                'attendance_status' => 'Registered',
                'qr_token' => $this->generateTicketToken(),
            ]);
            Payment::create([
                'participant_id' => $participant->id,
                'amount' => 0,
                'status' => $event->is_paid ? 'Unpaid' : 'Paid',
                'verified_at' => $event->is_paid ? null : now(),
            ]);
            $event->update([
                'current_participants' => EventParticipant::where('event_id', $event->id)
                    ->where('attendance_status', '!=', 'Cancelled')
                    ->count(),
            ]);

            return $participant->fresh(['event.bankAccount', 'event.gatewayCredential', 'crew', 'guest', 'payment']);
        });
    }

    public function ticket(string $token): EventParticipant
    {
        $participant = EventParticipant::where('qr_token', $token)->with(['event.bankAccount', 'event.gatewayCredential', 'crew', 'guest', 'payment'])->first();
        if (!$participant) abort(response()->json(['success' => false, 'message' => 'Tiket tidak ditemukan.'], 404));
        if (!in_array($participant->payment_status, ['Paid', 'Free'], true)) abort(response()->json(['success' => false, 'message' => 'Pembayaran belum dikonfirmasi.', 'status' => $participant->payment_status], 403));
        if ($participant->payment_status === 'Paid' && $participant->payment?->status !== 'Paid') {
            abort(response()->json(['success' => false, 'message' => 'Status pembayaran tidak sinkron.', 'status' => $participant->payment_status], 403));
        }

        return $participant;
    }

    private function generateTicketToken(): string
    {
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $token = 'EVT-'.strtoupper(Str::random(24));
            if (!EventParticipant::where('qr_token', $token)->exists()) return $token;
        }

        return 'EVT-'.strtoupper((string) Str::uuid());
    }

    private function registrationRequestHash(array $data, ?UploadedFile $idCard): string
    {
        $normalize = function (mixed $value) use (&$normalize): mixed {
            if (!is_array($value)) return $value;
            if (!array_is_list($value)) ksort($value);
            return array_map($normalize, $value);
        };
        return hash('sha256', json_encode([
            'data' => $normalize($data),
            'id_card_sha256' => $idCard ? hash_file('sha256', $idCard->getRealPath()) : null,
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }

    private function reject(string $message, int $status, array $context = []): never
    {
        Log::warning('event.registration.rejected', $context + ['message' => $message, 'status' => $status]);
        abort(response()->json([
            'success' => false,
            'message' => $message,
        ], $status));
    }
}
