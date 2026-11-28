import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

const [compose, apiDockerfile, apiEntrypoint, apiRouter] = await Promise.all([
  source('compose.candidate.yml'),
  source('api-event/Dockerfile'),
  source('api-event/docker/entrypoint.sh'),
  source('api-event/docker/router.php'),
])

assert.match(compose, /^name:\s*mpj-event-candidate$/m)
assert.match(compose, /dockerfile:\s*api-event\/Dockerfile/)
assert.doesNotMatch(compose, /backend\/Dockerfile|mpj-event-stg|:latest|3014|4014/)
assert.match(compose, /image:\s*mpj-event-candidate-api:\$\{CANDIDATE_TAG:\?[^}]+\}/)
assert.match(compose, /image:\s*mpj-event-candidate-app:\$\{CANDIDATE_TAG:\?[^}]+\}/)
assert.match(compose, /PORT:\s*\$\{CANDIDATE_API_PORT:-4024\}/)
assert.match(compose, /PORT:\s*\$\{CANDIDATE_APP_PORT:-3024\}/)
assert.match(compose, /DB_PORT:\s*\$\{CANDIDATE_DB_PORT:-3308\}/)
assert.match(compose, /MPJ_EVENT_API_BASE_URL:\s*http:\/\/127\.0\.0\.1:\$\{CANDIDATE_API_PORT:-4024\}\/api-event\/v1/)
assert.match(compose, /EVENT_API_TOKEN:\s*\$\{EVENT_API_TOKEN:\?[^}]+\}/)
assert.match(compose, /EVENT_API_ACTOR_HMAC_SECRET:\s*\$\{EVENT_API_ACTOR_HMAC_SECRET:\?[^}]+\}/)
assert.match(compose, /network_mode:\s*host/g)
assert.match(compose, /mpj-event-candidate-db-data/)
assert.match(compose, /mpj-event-candidate-api-storage/)

assert.match(apiDockerfile, /^FROM php:8\.[0-9]+-cli-alpine/m)
assert.match(apiDockerfile, /COPY api-event\/composer\.json api-event\/composer\.lock/)
assert.match(apiDockerfile, /COPY api-event \./)
assert.match(apiDockerfile, /docker-php-ext-install[^\n]*mbstring/, 'Laravel image must install the native mbstring extension required by composer.lock')
assert.doesNotMatch(apiDockerfile, /node|backend\/src/)
assert.match(apiDockerfile, /ENTRYPOINT \["\/usr\/local\/bin\/candidate-entrypoint"\]/)

assert.match(apiEntrypoint, /php artisan migrate --force/)
assert.match(apiEntrypoint, /EVENT_API_ACTOR_HMAC_SECRET[^\n]*32/)
assert.match(apiEntrypoint, /php -S "\$\{BIND_HOST:-127\.0\.0\.1\}":"\$\{PORT:-4024\}" -t public docker\/router\.php/)
assert.match(apiRouter, /return false/)
assert.match(apiRouter, /public\/index\.php/)
assert.match(compose, /http:\/\/127\.0\.0\.1:\$\{CANDIDATE_API_PORT:-4024\}\/readyz/)

console.log('candidate packaging contract tests passed')
