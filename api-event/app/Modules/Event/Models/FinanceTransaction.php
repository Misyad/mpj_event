<?php

namespace App\Modules\Event\Models;

use App\Modules\Event\Models\Concerns\HasRegionalActorScope;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FinanceTransaction extends Model
{
    use HasRegionalActorScope, HasUuids;

    protected $table = 'event_finance_transactions';
    protected $keyType = 'string';
    public $incrementing = false;

    protected $fillable = [
        'event_id', 'type', 'source', 'category_id', 'title', 'description', 'amount',
        'status', 'transaction_date', 'participant_id', 'payment_id',
        'proof_path', 'created_by', 'updated_by',
    ];

    protected $casts = [
        'amount' => 'integer',
        'transaction_date' => 'datetime',
    ];

    public function event(): BelongsTo
    {
        return $this->belongsTo(Event::class, 'event_id');
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(FinanceCategory::class, 'category_id');
    }
}
