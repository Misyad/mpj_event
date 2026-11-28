<?php

namespace App\Modules\Event\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PaymentGatewayCredential extends Model
{
    use HasUuids;

    protected $table = 'payment_gateway_credentials';
    protected $keyType = 'string';
    public $incrementing = false;

    protected $fillable = [
        'owner_type', 'owner_key', 'regional_id', 'provider', 'endpoint_key',
        'api_key_encrypted', 'webhook_secret_encrypted', 'api_key_last4',
        'webhook_secret_last4', 'is_active',
    ];

    protected $casts = ['is_active' => 'boolean'];
    protected $hidden = ['api_key_encrypted', 'webhook_secret_encrypted'];

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class, 'gateway_credential_id');
    }
}
