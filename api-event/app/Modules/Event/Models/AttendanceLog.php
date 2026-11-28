<?php

namespace App\Modules\Event\Models;

use App\Modules\Event\Models\Concerns\HasRegionalActorScope;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AttendanceLog extends Model
{
    use HasRegionalActorScope;

    protected $table = 'event_attendance_logs';

    protected $fillable = [
        'event_id', 'participant_id', 'qr_token', 'scanned_by_name',
        'scanner_device', 'scanned_at', 'success', 'failure_reason',
    ];

    protected $casts = [
        'scanned_at' => 'datetime',
        'success' => 'boolean',
    ];

    public function event(): BelongsTo
    {
        return $this->belongsTo(Event::class, 'event_id');
    }
}
