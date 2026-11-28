<?php

namespace App\Modules\Event\Scopes;

use App\Modules\Event\Models\AttendanceLog;
use App\Modules\Event\Models\Event;
use App\Modules\Event\Models\EventParticipant;
use App\Modules\Event\Models\FinanceTransaction;
use App\Modules\Event\Models\Payment;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Scope;
use Illuminate\Support\Facades\DB;

class RegionalActorScope implements Scope
{
    public function apply(Builder $builder, Model $model): void
    {
        if (!app()->bound('request')) {
            return;
        }

        if (request()->attributes->get('event.public_access') === true) {
            return;
        }

        $actor = request()->attributes->get('event.actor');
        if (!is_array($actor) || !in_array($actor['role'] ?? null, ['super-admin', 'regional-admin'], true)) {
            $builder->whereRaw('1 = 0');
            return;
        }

        if (($actor['role'] ?? null) === 'super-admin') {
            return;
        }

        $regionId = $actor['region_id'] ?? null;
        if (!is_string($regionId) || $regionId === '') {
            $builder->whereRaw('1 = 0');
            return;
        }

        if ($model instanceof Event) {
            $builder
                ->where($model->qualifyColumn('scope'), 'regional')
                ->where($model->qualifyColumn('region_id'), $regionId);
            return;
        }

        $eventIds = $this->regionalEventIds($regionId);

        if ($model instanceof EventParticipant || $model instanceof FinanceTransaction || $model instanceof AttendanceLog) {
            $builder->whereIn($model->qualifyColumn('event_id'), $eventIds);
            return;
        }

        if ($model instanceof Payment) {
            $participantIds = DB::table('event_participants')
                ->whereIn('event_id', $eventIds)
                ->pluck('id')
                ->all();
            $builder->whereIn($model->qualifyColumn('participant_id'), $participantIds);
        }
    }

    private function regionalEventIds(string $regionId): array
    {
        return DB::table('events')
            ->where('scope', 'regional')
            ->where('region_id', $regionId)
            ->pluck('id')
            ->all();
    }
}
