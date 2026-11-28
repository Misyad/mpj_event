<?php

namespace App\Modules\Event\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EventApiPermission
{
    public function handle(Request $request, Closure $next, string $requiredPermission): Response
    {
        $actor = $request->attributes->get('event.actor');
        if (!is_array($actor) || ($actor['permission'] ?? null) !== $requiredPermission) {
            return response()->json([
                'success' => false,
                'message' => 'Actor permission does not match this route.',
            ], 403);
        }

        return $next($request);
    }
}
