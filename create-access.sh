#!/bin/sh
set -eu
cd /opt/mpj-event-staging
set -a
. ./.env
set +a
TEST_PASSWORD=$(while IFS='=' read -r key value; do [ "$key" = password ] && printf '%s' "$value" && break; done < .test-access)
[ -n "$TEST_PASSWORD" ]
HASH=$(docker exec -e PASSWORD="$TEST_PASSWORD" mpj-event-stg-app node -e 'const {randomBytes,scryptSync}=require("crypto"); const p=process.env.PASSWORD; const s=randomBytes(16).toString("hex"); process.stdout.write(`scrypt:${s}:${scryptSync(p,s,64).toString("hex")}`)')
docker exec -i mpj-event-stg-db mariadb -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" <<SQL
INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at)
VALUES ('user-regional-jatim-staging', 'QA Regional Jatim Staging', 'qa.regional.jatim.stg@mpj.local', '$HASH', 'active', NOW())
ON DUPLICATE KEY UPDATE full_name=VALUES(full_name), password_hash=VALUES(password_hash), status='active', email_verified_at=NOW();
DELETE ur FROM user_roles ur WHERE ur.user_id='user-regional-jatim-staging';
INSERT INTO user_roles (user_id, role_id)
SELECT 'user-regional-jatim-staging', id FROM roles WHERE code='regional-admin';
DELETE FROM admin_regional_access WHERE user_id='user-regional-jatim-staging';
INSERT INTO admin_regional_access (user_id, regional_id) VALUES ('user-regional-jatim-staging','regional-jatim');
SELECT u.id,u.email,u.status,r.code AS role,a.regional_id
FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
LEFT JOIN admin_regional_access a ON a.user_id=u.id
WHERE u.id='user-regional-jatim-staging';
SQL
