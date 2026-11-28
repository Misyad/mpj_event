<?php

declare(strict_types=1);

$base = rtrim(getenv('TEST_API_BASE') ?: 'http://127.0.0.1:4024/api-event/v1', '/');
$token = (string) getenv('EVENT_API_TOKEN');
$secret = (string) getenv('EVENT_API_ACTOR_HMAC_SECRET');
$prefix = 'SECURITY-TEST-'.gmdate('YmdHis').'-';
$failures = [];
$passes = 0;

if ($token === '' || $secret === '') {
    fwrite(STDERR, "EVENT_API_TOKEN and EVENT_API_ACTOR_HMAC_SECRET are required.\n");
    exit(2);
}

$pdo = new PDO(
    sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', getenv('DB_HOST'), getenv('DB_PORT') ?: '3306', getenv('DB_DATABASE')),
    (string) getenv('DB_USERNAME'),
    (string) getenv('DB_PASSWORD'),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC],
);

function base64url(string $value): string
{
    return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
}

function actorHeaders(array $actor, string $method, string $path, string $token, string $secret, ?int $timestamp = null): array
{
    $encoded = base64url(json_encode($actor, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    $time = (string) ($timestamp ?? time());
    $canonical = implode("\n", [$time, strtoupper($method), $path, $encoded]);

    return [
        'Authorization' => 'Bearer '.$token,
        'X-MPJ-Actor' => $encoded,
        'X-MPJ-Actor-Timestamp' => $time,
        'X-MPJ-Actor-Signature' => hash_hmac('sha256', $canonical, $secret),
    ];
}

function request(string $base, string $method, string $path, array $headers = [], ?array $body = null): array
{
    $lines = ['Accept: application/json'];
    foreach ($headers as $name => $value) $lines[] = $name.': '.$value;
    $payload = null;
    if ($body !== null) {
        $payload = json_encode($body, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $lines[] = 'Content-Type: application/json';
    }
    $context = stream_context_create(['http' => [
        'method' => strtoupper($method),
        'header' => implode("\r\n", $lines),
        'content' => $payload ?? '',
        'ignore_errors' => true,
        'timeout' => 10,
    ]]);
    $raw = file_get_contents($base.$path, false, $context);
    $status = 0;
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('/^HTTP\/\S+\s+(\d{3})/', $line, $match)) $status = (int) $match[1];
    }
    $decoded = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
    return ['status' => $status, 'body' => $decoded, 'raw' => is_string($raw) ? $raw : ''];
}

function check(bool $condition, string $name, string $detail = ''): void
{
    global $failures, $passes;
    if ($condition) {
        $passes++;
        echo "PASS {$name}\n";
        return;
    }
    $failures[] = $name.($detail !== '' ? ': '.$detail : '');
    echo "FAIL {$name}".($detail !== '' ? " ({$detail})" : '')."\n";
}

function snapshot(PDO $pdo): string
{
    $tables = [
        'events' => 'id',
        'event_participants' => 'id',
        'payments' => 'id',
        'event_finance_transactions' => 'id',
        'event_attendance_logs' => 'id',
    ];
    $state = [];
    foreach ($tables as $table => $key) {
        $state[$table] = $pdo->query("SELECT * FROM `{$table}` ORDER BY `{$key}`")->fetchAll();
    }
    return hash('sha256', json_encode($state, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
}

function denyWithoutMutation(PDO $pdo, string $label, callable $call, int $expectedStatus): void
{
    $before = snapshot($pdo);
    $response = $call();
    $after = snapshot($pdo);
    check(
        $response['status'] === $expectedStatus,
        $label.' status',
        'expected='.$expectedStatus.' actual='.$response['status'].' body='.json_encode($response['body']),
    );
    check($before === $after, $label.' zero-mutation');
}

function payload(string $title, array $extra = []): array
{
    return $extra + [
        'title' => $title,
        'category' => 'Rapat',
        'event_type' => 'Non-Kelas',
        'start_date' => '2030-01-01 09:00:00',
        'is_open_for_public' => false,
        'is_paid' => false,
        'status' => 'DRAFT',
    ];
}

function cleanup(PDO $pdo, string $prefix): void
{
    $eventA = 'a1111111-1111-4111-8111-111111111111';
    $eventB = 'b2222222-2222-4222-8222-222222222222';
    $participantA = 'a3333333-3333-4333-8333-333333333333';
    $participantB = 'b4444444-4444-4444-8444-444444444444';

    $statement = $pdo->prepare('DELETE FROM event_attendance_logs WHERE event_id IN (?, ?) OR participant_id IN (?, ?) OR qr_token IN (?, ?)');
    $statement->execute([$eventA, $eventB, $participantA, $participantB, 'SEC-A-TICKET', 'SEC-B-TICKET']);
    $statement = $pdo->prepare('DELETE FROM event_finance_transactions WHERE event_id IN (?, ?) OR id IN (?, ?) OR title LIKE ?');
    $statement->execute([$eventA, $eventB, 'a7777777-7777-4777-8777-777777777777', 'b8888888-8888-4888-8888-888888888888', $prefix.'%']);
    $statement = $pdo->prepare('DELETE FROM payments WHERE participant_id IN (?, ?) OR id IN (?, ?)');
    $statement->execute([$participantA, $participantB, 'a5555555-5555-4555-8555-555555555555', 'b6666666-6666-4666-8666-666666666666']);
    $statement = $pdo->prepare('DELETE FROM event_participants WHERE event_id IN (?, ?) OR id IN (?, ?)');
    $statement->execute([$eventA, $eventB, $participantA, $participantB]);
    $statement = $pdo->prepare('DELETE FROM events WHERE title LIKE ? OR id IN (?, ?)');
    $statement->execute([$prefix.'%', $eventA, $eventB]);
}

register_shutdown_function(static function () use ($pdo, $prefix): void {
    try {
        cleanup($pdo, $prefix);
    } catch (Throwable $error) {
        fwrite(STDERR, "Fixture cleanup failed: {$error->getMessage()}\n");
    }
});

cleanup($pdo, $prefix);
$adminList = '/api-event/v1/event/admin/list';
$regionalA = ['v' => 1, 'sub' => 'security-admin-a', 'role' => 'regional-admin', 'region_id' => 'region-a'];
$regionalB = ['v' => 1, 'sub' => 'security-admin-b', 'role' => 'regional-admin', 'region_id' => 'region-b'];
$super = ['v' => 1, 'sub' => 'security-super', 'role' => 'super-admin', 'region_id' => null];

$response = request($base, 'GET', '/event');
check($response['status'] === 200, 'public route remains public', 'actual='.$response['status']);
$response = request($base, 'GET', '/event/admin/list');
check($response['status'] === 401, 'missing service token rejected', 'actual='.$response['status']);
$response = request($base, 'GET', '/event/admin/list', ['Authorization' => 'Bearer '.$token]);
check($response['status'] === 401, 'missing actor rejected', 'actual='.$response['status']);
$response = request($base, 'GET', '/event/admin/list', [
    'Authorization' => 'Bearer '.$token,
    'X-MPJ-Actor' => base64url(json_encode($regionalA, JSON_THROW_ON_ERROR)),
    'X-MPJ-Actor-Timestamp' => (string) time(),
    'X-MPJ-Actor-Signature' => str_repeat('0', 64),
]);
check($response['status'] === 401, 'forged actor rejected', 'actual='.$response['status']);
$response = request($base, 'GET', '/event/admin/list', actorHeaders($regionalA, 'GET', $adminList, $token, $secret, time() - 300));
check($response['status'] === 401, 'stale actor rejected', 'actual='.$response['status']);
$response = request($base, 'GET', '/event/admin/list', actorHeaders($regionalA, 'GET', $adminList, $token, $secret, time() + 300));
check($response['status'] === 401, 'future actor rejected', 'actual='.$response['status']);
$response = request($base, 'GET', '/event/admin/list', actorHeaders(['v' => 1, 'sub' => 'x', 'role' => 'user', 'region_id' => null], 'GET', $adminList, $token, $secret));
check($response['status'] === 403, 'unsupported actor rejected', 'actual='.$response['status']);
$response = request($base, 'GET', '/event/admin/list', actorHeaders(['v' => 1, 'sub' => 'x', 'role' => 'regional-admin', 'region_id' => null], 'GET', $adminList, $token, $secret));
check($response['status'] === 403, 'regional actor without region rejected', 'actual='.$response['status']);
$response = request($base, 'GET', '/event/admin/list', actorHeaders($regionalA, 'POST', $adminList, $token, $secret));
check($response['status'] === 401, 'method-bound signature enforced', 'actual='.$response['status']);

denyWithoutMutation($pdo, 'missing actor create', fn () => request(
    $base, 'POST', '/event/admin', ['Authorization' => 'Bearer '.$token], payload($prefix.'MISSING-ACTOR')
), 401);
cleanup($pdo, $prefix);

denyWithoutMutation($pdo, 'forged actor create', fn () => request($base, 'POST', '/event/admin', [
    'Authorization' => 'Bearer '.$token,
    'X-MPJ-Actor' => base64url(json_encode($regionalA, JSON_THROW_ON_ERROR)),
    'X-MPJ-Actor-Timestamp' => (string) time(),
    'X-MPJ-Actor-Signature' => str_repeat('f', 64),
], payload($prefix.'FORGED-ACTOR')), 401);
cleanup($pdo, $prefix);

$columns = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'events'")->fetchAll(PDO::FETCH_COLUMN);
$hasRegionalSchema = in_array('scope', $columns, true) && in_array('region_id', $columns, true);
check($hasRegionalSchema, 'regional schema exists');

if ($hasRegionalSchema) {
    $pdo->exec("INSERT INTO events (id,title,category,event_type,start_date,status,scope,region_id) VALUES
        ('a1111111-1111-4111-8111-111111111111','{$prefix}REGION-A','Rapat','Non-Kelas','2030-01-01 09:00:00','DRAFT','regional','region-a'),
        ('b2222222-2222-4222-8222-222222222222','{$prefix}REGION-B','Rapat','Non-Kelas','2030-01-01 09:00:00','DRAFT','regional','region-b')");
    $pdo->exec("INSERT INTO event_participants (id,event_id,registration_path,payment_status,unique_amount,attendance_status,qr_token) VALUES
        ('a3333333-3333-4333-8333-333333333333','a1111111-1111-4111-8111-111111111111','UMUM','Paid',100,'Registered','SEC-A-TICKET'),
        ('b4444444-4444-4444-8444-444444444444','b2222222-2222-4222-8222-222222222222','UMUM','Paid',100,'Registered','SEC-B-TICKET')");
    $pdo->exec("INSERT INTO payments (id,participant_id,amount,status,proof_path) VALUES
        ('a5555555-5555-4555-8555-555555555555','a3333333-3333-4333-8333-333333333333',100,'Pending_Approval','security-a.png'),
        ('b6666666-6666-4666-8666-666666666666','b4444444-4444-4444-8444-444444444444',100,'Pending_Approval','security-b.png')");
    $incomeCategory = $pdo->query("SELECT id FROM event_finance_categories WHERE type = 'income' AND is_active = 1 ORDER BY id LIMIT 1")->fetchColumn();
    if (!is_string($incomeCategory) || $incomeCategory === '') {
        throw new RuntimeException('Active income finance category fixture is required.');
    }
    $financeInsert = $pdo->prepare("INSERT INTO event_finance_transactions (id,event_id,type,source,category_id,title,amount,status,transaction_date) VALUES
        ('a7777777-7777-4777-8777-777777777777','a1111111-1111-4111-8111-111111111111','income','manual',?,'A',10,'posted','2030-01-01'),
        ('b8888888-8888-4888-8888-888888888888','b2222222-2222-4222-8222-222222222222','income','manual',?,'B',20,'posted','2030-01-01')");
    $financeInsert->execute([$incomeCategory, $incomeCategory]);

    $headersA = actorHeaders($regionalA, 'GET', $adminList, $token, $secret);
    $response = request($base, 'GET', '/event/admin/list', $headersA);
    $items = $response['body']['data'] ?? [];
    check($response['status'] === 200 && count($items) === 1 && ($items[0]['region_id'] ?? null) === 'region-a', 'regional list isolated');

    $crossReadPath = '/api-event/v1/event/admin/b2222222-2222-4222-8222-222222222222';
    $response = request($base, 'GET', '/event/admin/b2222222-2222-4222-8222-222222222222', actorHeaders($regionalA, 'GET', $crossReadPath, $token, $secret));
    check($response['status'] === 404, 'cross-region event read hidden', 'actual='.$response['status']);

    $crossUpdatePath = '/api-event/v1/event/admin/b2222222-2222-4222-8222-222222222222';
    denyWithoutMutation($pdo, 'cross-region event update', fn () => request($base, 'PUT', '/event/admin/b2222222-2222-4222-8222-222222222222', actorHeaders($regionalA, 'PUT', $crossUpdatePath, $token, $secret), ['title' => $prefix.'BREACH']), 404);

    $crossStatusPath = '/api-event/v1/event/admin/b2222222-2222-4222-8222-222222222222/status';
    denyWithoutMutation($pdo, 'cross-region event status', fn () => request($base, 'PATCH', '/event/admin/b2222222-2222-4222-8222-222222222222/status', actorHeaders($regionalA, 'PATCH', $crossStatusPath, $token, $secret), ['status' => 'LIVE']), 404);

    denyWithoutMutation($pdo, 'cross-region event delete', fn () => request($base, 'DELETE', '/event/admin/b2222222-2222-4222-8222-222222222222', actorHeaders($regionalA, 'DELETE', $crossUpdatePath, $token, $secret)), 404);

    $participantsPath = '/api-event/v1/event/admin/b2222222-2222-4222-8222-222222222222/participants';
    $response = request($base, 'GET', '/event/admin/b2222222-2222-4222-8222-222222222222/participants', actorHeaders($regionalA, 'GET', $participantsPath, $token, $secret));
    check($response['status'] === 404, 'cross-region participants read hidden', 'actual='.$response['status']);

    $statsPath = '/api-event/v1/event/admin/b2222222-2222-4222-8222-222222222222/stats';
    $response = request($base, 'GET', '/event/admin/b2222222-2222-4222-8222-222222222222/stats', actorHeaders($regionalA, 'GET', $statsPath, $token, $secret));
    check($response['status'] === 404, 'cross-region stats hidden', 'actual='.$response['status']);

    $cancelPath = '/api-event/v1/event/admin/participants/b4444444-4444-4444-8444-444444444444/cancel';
    denyWithoutMutation($pdo, 'cross-region participant cancel', fn () => request($base, 'POST', '/event/admin/participants/b4444444-4444-4444-8444-444444444444/cancel', actorHeaders($regionalA, 'POST', $cancelPath, $token, $secret)), 404);

    $paymentPath = '/api-event/v1/event/payment/b6666666-6666-4666-8666-666666666666/approve';
    denyWithoutMutation($pdo, 'cross-region payment approval', fn () => request($base, 'POST', '/event/payment/b6666666-6666-4666-8666-666666666666/approve', actorHeaders($regionalA, 'POST', $paymentPath, $token, $secret)), 404);

    $checkInPath = '/api-event/v1/event/attendance/check-in';
    denyWithoutMutation($pdo, 'cross-region attendance check-in', fn () => request($base, 'POST', '/event/attendance/check-in', actorHeaders($regionalA, 'POST', $checkInPath, $token, $secret), ['qr_token' => 'SEC-B-TICKET']), 404);

    $financePath = '/api-event/v1/event/b2222222-2222-4222-8222-222222222222/finance/transactions';
    $response = request($base, 'GET', '/event/b2222222-2222-4222-8222-222222222222/finance/transactions', actorHeaders($regionalA, 'GET', $financePath, $token, $secret));
    check($response['status'] === 404, 'cross-region finance read hidden', 'actual='.$response['status']);

    denyWithoutMutation($pdo, 'cross-region finance create', fn () => request($base, 'POST', '/event/b2222222-2222-4222-8222-222222222222/finance/transactions', actorHeaders($regionalA, 'POST', $financePath, $token, $secret), [
        'type' => 'income',
        'title' => $prefix.'BREACH-FINANCE',
        'amount' => 999,
        'transaction_date' => '2030-01-01',
    ]), 404);

    $financeUpdatePath = '/api-event/v1/event/b2222222-2222-4222-8222-222222222222/finance/transactions/b8888888-8888-4888-8888-888888888888';
    denyWithoutMutation($pdo, 'cross-region finance update', fn () => request($base, 'PUT', '/event/b2222222-2222-4222-8222-222222222222/finance/transactions/b8888888-8888-4888-8888-888888888888', actorHeaders($regionalA, 'PUT', $financeUpdatePath, $token, $secret), [
        'type' => 'income',
        'title' => $prefix.'BREACH-FINANCE',
        'amount' => 999,
        'transaction_date' => '2030-01-01',
    ]), 404);

    $financeVoidPath = $financeUpdatePath.'/void';
    denyWithoutMutation($pdo, 'cross-region finance void', fn () => request($base, 'POST', '/event/b2222222-2222-4222-8222-222222222222/finance/transactions/b8888888-8888-4888-8888-888888888888/void', actorHeaders($regionalA, 'POST', $financeVoidPath, $token, $secret)), 404);

    $attendanceLogPath = '/api-event/v1/event/attendance/b2222222-2222-4222-8222-222222222222/log';
    $response = request($base, 'GET', '/event/attendance/b2222222-2222-4222-8222-222222222222/log', actorHeaders($regionalA, 'GET', $attendanceLogPath, $token, $secret));
    check($response['status'] === 404, 'cross-region attendance log hidden', 'actual='.$response['status']);

    $financeSummaryCanonical = '/api-event/v1/event/finance/summary';
    $response = request($base, 'GET', '/event/finance/summary?event_id=b2222222-2222-4222-8222-222222222222', actorHeaders($regionalA, 'GET', $financeSummaryCanonical, $token, $secret));
    check($response['status'] === 404, 'cross-region finance summary hidden', 'actual='.$response['status']);

    $response = request($base, 'GET', '/event/finance/summary', actorHeaders($regionalA, 'GET', $financeSummaryCanonical, $token, $secret));
    $summary = $response['body']['data'] ?? [];
    check($response['status'] === 200 && ($summary['income'] ?? null) === 10, 'regional finance aggregate isolated', 'status='.$response['status'].' body='.json_encode($response['body']));

    $recapPath = '/api-event/v1/event/finance/recap';
    $response = request($base, 'GET', '/event/finance/recap', actorHeaders($regionalA, 'GET', $recapPath, $token, $secret));
    $recap = $response['body']['data'] ?? [];
    check($response['status'] === 200 && count($recap) === 1 && (($recap[0]['event']['id'] ?? null) === 'a1111111-1111-4111-8111-111111111111'), 'regional finance recap isolated', 'status='.$response['status'].' body='.json_encode($response['body']));

    $createPath = '/api-event/v1/event/admin';
    $response = request($base, 'POST', '/event/admin', actorHeaders($regionalA, 'POST', $createPath, $token, $secret), payload($prefix.'DERIVED', ['scope' => 'pusat', 'region_id' => 'region-b']));
    $created = $response['body']['data'] ?? [];
    check($response['status'] === 201 && ($created['scope'] ?? null) === 'regional' && ($created['region_id'] ?? null) === 'region-a', 'create derives signed actor region');
    if (!empty($created['id'])) {
        $path = '/api-event/v1/event/admin/'.rawurlencode((string) $created['id']);
        $responseB = request($base, 'GET', '/event/admin/'.rawurlencode((string) $created['id']), actorHeaders($regionalB, 'GET', $path, $token, $secret));
        check($responseB['status'] === 404, 'other region cannot read created event', 'actual='.$responseB['status']);
    }

    $response = request($base, 'GET', '/event/admin/list', actorHeaders($super, 'GET', $adminList, $token, $secret));
    check($response['status'] === 200 && count($response['body']['data'] ?? []) >= 3, 'super-admin global view');
}

cleanup($pdo, $prefix);
$fixtureCount = (int) $pdo->query("SELECT COUNT(*) FROM events WHERE title LIKE ".$pdo->quote($prefix.'%')." OR id IN ('a1111111-1111-4111-8111-111111111111','b2222222-2222-4222-8222-222222222222')")->fetchColumn();
check($fixtureCount === 0, 'cleanup completed', 'remaining='.$fixtureCount);
echo "SUMMARY pass={$passes} fail=".count($failures)."\n";
foreach ($failures as $failure) echo " - {$failure}\n";
exit($failures === [] ? 0 : 1);
