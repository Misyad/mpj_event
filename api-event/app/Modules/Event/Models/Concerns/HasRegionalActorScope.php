<?php

namespace App\Modules\Event\Models\Concerns;

use App\Modules\Event\Scopes\RegionalActorScope;

trait HasRegionalActorScope
{
    protected static function bootHasRegionalActorScope(): void
    {
        static::addGlobalScope(new RegionalActorScope());
    }
}
