<?php

namespace App\Modules\Event\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EventPublicAccess
{
    public function handle(Request $request, Closure $next): Response
    {
        $request->attributes->set('event.public_access', true);

        return $next($request);
    }
}
