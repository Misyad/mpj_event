<?php

namespace App\Modules\Event\Models;

use App\Modules\Event\Models\Concerns\HasRegionalActorScope;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Payment extends Model
{
    use HasRegionalActorScope, HasUuids;

    protected $table = 'payments';
    protected $keyType = 'string';
    public $incrementing = false;

    protected $fillable = [
        'participant_id', 'amount', 'status', 'proof_path', 'submitted_at',
        'verified_by', 'verified_at', 'rejection_reason',
        'provider', 'gateway_credential_id', 'external_ref', 'provider_transaction_id',
        'external_status', 'channel_code', 'checkout_url', 'payment_info', 'provider_amount',
        'expires_at', 'paid_at', 'last_synced_at', 'next_reconcile_at',
        'reconcile_attempts', 'last_gateway_error',
    ];

    protected $casts = [
        'amount' => 'integer',
        'provider_amount' => 'integer',
        'payment_info' => 'array',
        'submitted_at' => 'datetime',
        'verified_at' => 'datetime',
        'expires_at' => 'datetime',
        'paid_at' => 'datetime',
        'last_synced_at' => 'datetime',
        'next_reconcile_at' => 'datetime',
    ];

    public function participant(): BelongsTo
    {
        return $this->belongsTo(EventParticipant::class, 'participant_id');
    }
}
