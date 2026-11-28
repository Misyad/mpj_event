<?php

namespace App\Modules\Event\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class BankAccount extends Model
{
    use HasUuids;

    protected $table = 'bank_accounts';
    protected $keyType = 'string';
    public $incrementing = false;
    public $timestamps = false;

    protected $fillable = [
        'bank_name', 'account_number', 'account_name', 'is_active',
    ];

    protected $casts = [
        'is_active' => 'boolean',
    ];
}
