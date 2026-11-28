#!/bin/sh
set -eu

required_vars="APP_KEY DB_HOST DB_DATABASE DB_USERNAME DB_PASSWORD EVENT_API_TOKEN EVENT_API_ACTOR_HMAC_SECRET"
for name in $required_vars; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "Required environment variable $name is missing" >&2
    exit 78
  fi
done

if [ "${#EVENT_API_ACTOR_HMAC_SECRET}" -lt 32 ]; then
  echo "EVENT_API_ACTOR_HMAC_SECRET must be at least 32 bytes" >&2
  exit 78
fi

attempt=0
until php -r '
$dsn = sprintf("mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4", getenv("DB_HOST"), getenv("DB_PORT") ?: "3306", getenv("DB_DATABASE"));
new PDO($dsn, getenv("DB_USERNAME"), getenv("DB_PASSWORD"), [PDO::ATTR_TIMEOUT => 2, PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
'; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 30 ]; then
    echo "Database did not become ready" >&2
    exit 1
  fi
  sleep 2
done

php artisan migrate --force --no-interaction
if [ "${MPJ_BOOTSTRAP_SUPER_ADMIN:-false}" = "true" ]; then
  php artisan event:bootstrap-super-admin --no-interaction
fi
php artisan storage:link --no-interaction >/dev/null 2>&1 || true
exec php -S "${BIND_HOST:-127.0.0.1}":"${PORT:-4024}" -t public docker/router.php
