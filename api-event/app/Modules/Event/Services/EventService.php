<?php

namespace App\Modules\Event\Services;

use App\Modules\Event\Helpers\EventUploadHelper;
use App\Modules\Event\Models\BankAccount;
use App\Modules\Event\Models\Event;
use App\Modules\Event\Models\EventCustomField;
use App\Modules\Event\Models\EventParticipant;
use App\Modules\Event\Support\PaymenkuFeature;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;

use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class EventService
{
    public function publicIndex()
    {
        return Event::publicListing()->with(['speaker', 'customFields', 'bankAccount', 'gatewayCredential'])->orderBy('start_date')->get();
    }

    public function publicShow(string $id): Event
    {
        return Event::publicListing()->with(['speaker', 'customFields', 'bankAccount', 'gatewayCredential'])->findOrFail($id);
    }

    public function adminIndex(array $filters): LengthAwarePaginator
    {
        $query = Event::with(['speaker', 'customFields', 'bankAccount', 'gatewayCredential'])->latest('created_at');
        if (!empty($filters['status'])) $query->where('status', $filters['status']);
        if (!empty($filters['q'])) $query->where('title', 'like', '%'.$filters['q'].'%');
        return $query->paginate((int) ($filters['per_page'] ?? 20));
    }

    public function create(array $data): Event
    {
        if (($data['payment_method'] ?? null) === 'gateway') PaymenkuFeature::assertEnabled();

        return DB::transaction(function () use ($data) {
            $actor = request()->attributes->get('event.actor');
            $isRegionalActor = ($actor['role'] ?? null) === 'regional-admin';
            $fields = $data['custom_fields'] ?? [];
            $bankAccount = $data['bank_account'] ?? null;
            unset($data['custom_fields'], $data['bank_account'], $data['scope'], $data['region_id'], $data['created_by']);
            $data['status'] = $isRegionalActor ? 'DRAFT' : ($data['status'] ?? 'PENDING');
            $event = new Event();
            $event->fill($data);
            $event->scope = $isRegionalActor ? 'regional' : 'pusat';
            $event->region_id = $isRegionalActor ? $actor['region_id'] : null;
            $this->persistBankAccount($event, $bankAccount);
            $this->normalizePaymentState($event);
            $this->assertManualBankAccountConfigured($event);
            $event->save();
            $this->replaceCustomFields($event, $fields);
            return $event->fresh(['speaker', 'customFields', 'bankAccount', 'gatewayCredential']);
        });
    }

    public function show(string $id): Event
    {
        return Event::with(['speaker', 'customFields', 'bankAccount', 'gatewayCredential'])->findOrFail($id);
    }

    public function update(string $id, array $data): Event
    {
        if (($data['payment_method'] ?? null) === 'gateway') PaymenkuFeature::assertEnabled();

        return DB::transaction(function () use ($id, $data) {
            $event = Event::findOrFail($id);
            $actor = request()->attributes->get('event.actor');
            if (($actor['role'] ?? null) === 'regional-admin' && !in_array($event->status, ['DRAFT', 'REJECTED'], true)) {
                abort(response()->json([
                    'success' => false,
                    'message' => 'Event regional hanya bisa diedit saat Draft atau Ditolak.',
                ], 422));
            }
            $fields = $data['custom_fields'] ?? null;
            $bankAccount = $data['bank_account'] ?? null;
            unset($data['custom_fields'], $data['bank_account'], $data['scope'], $data['region_id'], $data['created_by']);
            $event->fill(array_filter($data, fn ($value) => $value !== null));
            $this->persistBankAccount($event, $bankAccount);
            $this->normalizePaymentState($event);
            $this->assertManualBankAccountConfigured($event);
            $event->save();
            if (is_array($fields)) $this->replaceCustomFields($event, $fields);
            return $event->fresh(['speaker', 'customFields', 'bankAccount', 'gatewayCredential']);
        });
    }

    private function persistBankAccount(Event $event, ?array $details): void
    {
        if ($details === null || ! $event->is_paid || $event->payment_method !== 'manual') return;

        $attributes = [
            'bank_name' => trim((string) ($details['bank_name'] ?? '')),
            'account_number' => trim((string) ($details['account_number'] ?? '')),
            'account_name' => trim((string) ($details['account_name'] ?? '')),
            'is_active' => true,
        ];
        $account = $event->bank_account_id ? $event->bankAccount()->first() : null;
        if ($account) {
            $account->update($attributes);
        } else {
            $account = BankAccount::create($attributes);
        }
        $event->bankAccount()->associate($account);
    }

    private function assertManualBankAccountConfigured(Event $event): void
    {
        if (! $event->is_paid || $event->payment_method !== 'manual') {
            return;
        }

        $account = $event->bank_account_id ? $event->bankAccount()->first() : null;
        $complete = $account
            && $account->is_active
            && trim((string) $account->bank_name) !== ''
            && trim((string) $account->account_number) !== ''
            && trim((string) $account->account_name) !== '';

        if (! $complete) {
            abort(response()->json([
                'success' => false,
                'message' => 'Rekening transfer aktif dan lengkap wajib diisi untuk event berbayar dengan metode manual.',
            ], 422));
        }
    }

    private function normalizePaymentState(Event $event): void
    {
        if (! $event->is_paid) {
            $event->payment_method = 'manual';
            $event->gateway_provider = null;
            $event->gateway_config = null;
            $event->gateway_credential_id = null;
            $event->bankAccount()->dissociate();
            return;
        }

        if (PaymenkuFeature::enabled() && $event->payment_method === 'gateway') {
            $credential = app(PaymentGatewayCredentialService::class)->forActor();
            $event->gateway_provider = 'paymenku';
            $event->gateway_credential_id = $credential->id;
            $event->bankAccount()->dissociate();
            return;
        }

        if ($event->payment_method === 'manual') {
            $event->gateway_provider = null;
            $event->gateway_config = null;
            $event->gateway_credential_id = null;
        }
    }

    public function delete(string $id): void
    {
        Event::findOrFail($id)->delete();
    }

    public function changeStatus(string $id, string $status, ?string $reason = null): Event
    {
        $event = Event::findOrFail($id);
        $actor = request()->attributes->get('event.actor');
        $isRegionalActor = ($actor['role'] ?? null) === 'regional-admin';
        if ($isRegionalActor && !in_array($event->status, ['DRAFT', 'REJECTED'], true)) {
            abort(response()->json([
                'success' => false,
                'message' => 'Event regional hanya bisa diajukan dari Draft atau Ditolak.',
            ], 422));
        }
        if ($isRegionalActor && $status !== 'PENDING') {
            abort(response()->json([
                'success' => false,
                'message' => 'Admin regional hanya dapat mengajukan event untuk persetujuan.',
            ], 403));
        }
        if (!$isRegionalActor && $status === 'REJECTED' && trim((string) $reason) === '') {
            abort(response()->json([
                'success' => false,
                'message' => 'Alasan penolakan wajib diisi.',
            ], 422));
        }
        $event->update(['status' => $status]);
        return $event->fresh(['speaker', 'customFields', 'bankAccount', 'gatewayCredential']);
    }

    public function closeRegistration(string $id): Event
    {
        $event = Event::findOrFail($id);
        if ($event->status === 'APPROVED') {
            abort(response()->json([
                'success' => false,
                'message' => 'Event yang sudah published tidak bisa diarsipkan oleh regional.',
            ], 422));
        }
        $event->update(['status_pendaftaran' => 'closed']);
        return $event->fresh(['speaker', 'customFields', 'bankAccount', 'gatewayCredential']);
    }

    public function syncCustomFields(string $id, array $fields)
    {
        $event = Event::findOrFail($id);
        $this->replaceCustomFields($event, $fields);
        return $event->customFields()->get();
    }

    public function uploadPoster(string $id, string $contents, string $extension): string
    {
        $event = Event::findOrFail($id);
        $url = EventUploadHelper::storePoster($event->id, $contents, $extension);
        $event->update(['poster_path' => $url]);
        return $url;
    }

    public function participants(string $id, array $filters): LengthAwarePaginator
    {
        $query = Event::findOrFail($id)->participants()->with(['event', 'crew', 'guest', 'payment']);
        if (!empty($filters['payment_status'])) $query->where('payment_status', $filters['payment_status']);
        if (!empty($filters['attendance_status'])) $query->where('attendance_status', $filters['attendance_status']);
        return $query->latest('created_at')->paginate($this->perPage($filters, 50));
    }

    public function allParticipants(array $filters): LengthAwarePaginator
    {
        $query = EventParticipant::with(['event', 'crew', 'guest', 'payment']);
        if (!empty($filters['event_id'])) $query->where('event_id', $filters['event_id']);
        if (!empty($filters['payment_status'])) $query->where('payment_status', $filters['payment_status']);
        if (!empty($filters['attendance_status'])) $query->where('attendance_status', $filters['attendance_status']);
        return $query->latest('created_at')->paginate($this->perPage($filters, 50));
    }

    public function updateParticipant(string $participantId, array $data): EventParticipant
    {
        return DB::transaction(function () use ($participantId, $data) {
            $participant = EventParticipant::with(['crew', 'guest', 'payment'])->findOrFail($participantId);
            $profile = $participant->registration_path === 'NIAM' ? $participant->crew : $participant->guest;

            if ($profile !== null) {
                if (array_key_exists('full_name', $data)) {
                    $profile->full_name = trim((string) $data['full_name']);
                }
                if (array_key_exists('institution_name', $data)) {
                    $field = $participant->registration_path === 'NIAM' ? 'unit' : 'institution_name';
                    $profile->{$field} = trim((string) $data['institution_name']);
                }
                if ($participant->registration_path === 'UMUM' && array_key_exists('whatsapp', $data)) {
                    $profile->whatsapp = trim((string) $data['whatsapp']);
                }
                $profile->save();
            }

            return $participant->fresh(['event', 'crew', 'guest', 'payment']);
        });
    }

    public function stats(string $id): array
    {
        $participants = Event::findOrFail($id)->participants();
        return [
            'total_registered' => (clone $participants)->count(),
            'paid' => (clone $participants)->where('payment_status', 'Paid')->count(),
            'pending_payment' => (clone $participants)->where('payment_status', 'Pending_Approval')->count(),
            'attended' => (clone $participants)->where('attendance_status', 'Attended')->count(),
        ];
    }

    public function exportCsv(string $id): StreamedResponse
    {
        $event = Event::findOrFail($id);
        $rows = $event->participants()->with(['crew', 'guest'])->get();
        return response()->stream(function () use ($rows) {
            $handle = fopen('php://output', 'w');
            fputcsv($handle, ['Nama', 'Jalur', 'Pembayaran', 'Kehadiran', 'QR Token']);
            foreach ($rows as $row) fputcsv($handle, [$row->display_name, $row->registration_path, $row->payment_status, $row->attendance_status, $row->qr_token]);
            fclose($handle);
        }, 200, ['Content-Type' => 'text/csv', 'Content-Disposition' => "attachment; filename=\"peserta-{$event->id}.csv\""]);
    }

    private function perPage(array $filters, int $default): int
    {
        $value = filter_var($filters['per_page'] ?? $default, FILTER_VALIDATE_INT);
        return max(1, min(100, $value === false ? $default : $value));
    }

    private function replaceCustomFields(Event $event, array $fields): void
    {
        $event->customFields()->delete();
        foreach (array_values($fields) as $index => $field) {
            EventCustomField::create([
                'event_id' => $event->id,
                'label' => $field['label'],
                'type' => $field['type'],
                'options' => $field['options'] ?? [],
                'is_required' => $field['is_required'] ?? false,
                'order_num' => $index,
            ]);
        }
    }
}
