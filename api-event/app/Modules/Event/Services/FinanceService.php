<?php

namespace App\Modules\Event\Services;

use App\Modules\Event\Models\Event;
use App\Modules\Event\Models\FinanceCategory;
use App\Modules\Event\Models\FinanceTransaction;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class FinanceService
{
    public function summary(?string $eventId = null): array
    {
        $query = FinanceTransaction::where('status', 'posted');
        if ($eventId) {
            Event::findOrFail($eventId);
            $query->where('event_id', $eventId);
        }
        $income = (clone $query)->where('type', 'income')->sum('amount');
        $expense = (clone $query)->where('type', 'expense')->sum('amount');
        return ['income' => (int) $income, 'expense' => (int) $expense, 'balance' => (int) $income - (int) $expense];
    }

    public function categories(): array
    {
        return FinanceCategory::query()
            ->where('is_active', true)
            ->orderBy('type')
            ->orderBy('name')
            ->get(['id', 'name', 'type'])
            ->toArray();
    }

    public function recap(): array
    {
        return Event::query()->get()->map(fn ($event) => [
            'event' => [
                'id' => $event->id,
                'title' => $event->title,
                'scope' => $event->scope,
                'region_id' => $event->region_id,
            ],
            'finance' => $this->summary($event->id),
        ])->values()->all();
    }

    public function transactions(string $eventId)
    {
        Event::findOrFail($eventId);
        return FinanceTransaction::with('category')
            ->where('event_id', $eventId)
            ->latest('transaction_date')
            ->paginate(50);
    }

    public function create(string $eventId, array $data): FinanceTransaction
    {
        Event::findOrFail($eventId);
        $actor = request()->attributes->get('event.actor');
        $this->assertCategoryMatchesType($data['category_id'], $data['type']);

        return DB::transaction(function () use ($eventId, $data, $actor) {
            return FinanceTransaction::create($data + [
                'event_id' => $eventId,
                'source' => 'manual',
                'status' => 'posted',
                'created_by' => $actor['sub'],
                'updated_by' => $actor['sub'],
            ])->load('category');
        });
    }

    public function update(string $eventId, string $transactionId, array $data): FinanceTransaction
    {
        $actor = request()->attributes->get('event.actor');
        return DB::transaction(function () use ($eventId, $transactionId, $data, $actor) {
            $transaction = FinanceTransaction::where('event_id', $eventId)
                ->where('id', $transactionId)
                ->lockForUpdate()
                ->firstOrFail();
            if ($transaction->source !== 'manual') {
                abort(response()->json(['message' => 'Transaksi payment tidak bisa diedit manual.'], 422));
            }
            if ($transaction->status !== 'posted') {
                abort(response()->json(['message' => 'Transaksi void tidak bisa diedit.'], 422));
            }
            $this->assertCategoryMatchesType($data['category_id'], $data['type']);
            $transaction->update($data + ['updated_by' => $actor['sub']]);
            return $transaction->fresh(['category']);
        });
    }

    public function void(string $eventId, string $transactionId): void
    {
        $actor = request()->attributes->get('event.actor');
        DB::transaction(function () use ($eventId, $transactionId, $actor) {
            $transaction = FinanceTransaction::where('event_id', $eventId)
                ->where('id', $transactionId)
                ->lockForUpdate()
                ->firstOrFail();
            if ($transaction->source !== 'manual') {
                abort(response()->json(['message' => 'Transaksi payment tidak bisa di-void manual.'], 422));
            }
            if ($transaction->status === 'void') {
                return;
            }
            $transaction->update(['status' => 'void', 'updated_by' => $actor['sub']]);
        });
    }

    private function assertCategoryMatchesType(string $categoryId, string $type): void
    {
        $exists = FinanceCategory::query()
            ->where('id', $categoryId)
            ->where('type', $type)
            ->where('is_active', true)
            ->exists();
        if (!$exists) {
            abort(response()->json(['message' => 'Kategori transaksi tidak valid untuk tipe yang dipilih.'], 422));
        }
    }

    public function export(?string $eventId = null): StreamedResponse
    {
        $query = FinanceTransaction::with('category')->where('status', 'posted')->latest('transaction_date');
        if ($eventId) {
            Event::findOrFail($eventId);
            $query->where('event_id', $eventId);
        }
        $rows = $query->get();
        return response()->stream(function () use ($rows) {
            $handle = fopen('php://output', 'w');
            fputcsv($handle, ['Tanggal', 'Event ID', 'Tipe', 'Kategori', 'Sumber', 'Judul', 'Nominal']);
            foreach ($rows as $row) {
                fputcsv($handle, [$row->transaction_date, $row->event_id, $row->type, $row->category?->name, $row->source, $row->title, $row->amount]);
            }
            fclose($handle);
        }, 200, ['Content-Type' => 'text/csv', 'Content-Disposition' => 'attachment; filename="event-finance.csv"']);
    }
}
