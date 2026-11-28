#!/bin/sh
set -eu
cd /opt/mpj-event-staging
set -a
. ./.env
set +a
TEST_PASSWORD=$(while IFS='=' read -r key value; do [ "$key" = password ] && printf '%s' "$value" && break; done < .test-access)
BASE=http://127.0.0.1:3014
JAR=$(mktemp)
BODY=$(mktemp)
trap 'rm -f "$JAR" "$BODY"' EXIT

check_code() {
  expected=$1; actual=$2; label=$3
  if [ "$actual" != "$expected" ]; then
    printf 'FAIL %s expected=%s actual=%s body=' "$label" "$expected" "$actual"
    tr '\n' ' ' < "$BODY" | cut -c1-500
    printf '\n'
    exit 1
  fi
  printf 'PASS %s http=%s\n' "$label" "$actual"
}

code=$(curl -sS -o "$BODY" -w '%{http_code}' "$BASE/api/health/db")
check_code 200 "$code" health_db

docker exec -i mpj-event-stg-db mariadb -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" <<'SQL'
INSERT INTO mpj_event_events (
 id,title,category,poster_url,start_date,is_open_for_public,is_paid,price_niam,price_public,status,
 max_participants,current_participants,status_pendaftaran,scope,region_id,is_published,is_public
) VALUES
 ('stg-event-jatim','STG Event Jatim','Pelatihan','https://example.invalid/jatim.jpg','2026-12-01 09:00:00',1,0,0,0,'draft',50,0,'open','regional','regional-jatim',0,1),
 ('stg-event-jabar','STG Event Jabar','Pelatihan','https://example.invalid/jabar.jpg','2026-12-02 09:00:00',1,0,0,0,'draft',50,0,'open','regional','regional-jabar',0,1)
ON DUPLICATE KEY UPDATE title=VALUES(title),status='draft',scope=VALUES(scope),region_id=VALUES(region_id),is_published=0;
SQL

code=$(curl -sS -D /tmp/mpj-stg-login.headers -c "$JAR" -o "$BODY" -w '%{http_code}' \
  -H 'content-type: application/json' \
  --data "{\"email\":\"qa.regional.jatim.stg@mpj.local\",\"password\":\"$TEST_PASSWORD\",\"role\":\"regional-admin\"}" \
  "$BASE/api/auth/login")
check_code 200 "$code" login_regional
node -e 'const fs=require("fs");const x=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));if(!x.ok||x.role!=="regional-admin")process.exit(1)' "$BODY"
grep -qi '^set-cookie: mpj_regional_admin_token=' /tmp/mpj-stg-login.headers
if grep -qi '^set-cookie: mpj_regional_admin_token=.*HttpOnly' /tmp/mpj-stg-login.headers; then echo 'PASS auth_cookie_httponly'; else echo 'FAIL auth_cookie_httponly'; exit 1; fi

code=$(curl -sS -b "$JAR" -o "$BODY" -w '%{http_code}' "$BASE/api/regional/events")
check_code 200 "$code" regional_list_own
node -e 'const fs=require("fs");const x=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const d=x.data||[];if(!d.some(e=>e.id==="stg-event-jatim")||d.some(e=>e.id==="stg-event-jabar"))process.exit(1)' "$BODY"
echo 'PASS regional_list_filtered'

code=$(curl -sS -b "$JAR" -o "$BODY" -w '%{http_code}' "$BASE/api/regional/events?regional_id=regional-jabar")
check_code 403 "$code" cross_region_query_denied

code=$(curl -sS -b "$JAR" -o "$BODY" -w '%{http_code}' -X PATCH -H 'content-type: application/json' \
  --data '{"title":"ILLEGAL CROSS REGION CHANGE"}' "$BASE/api/regional/events/stg-event-jabar")
check_code 403 "$code" cross_region_mutation_denied

jabar_title=$(docker exec mpj-event-stg-db mariadb -N -B -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" -e "SELECT title FROM mpj_event_events WHERE id='stg-event-jabar'")
[ "$jabar_title" = 'STG Event Jabar' ] && echo 'PASS cross_region_data_unchanged' || { echo "FAIL cross_region_data_unchanged title=$jabar_title"; exit 1; }

prod_objects=$(docker exec mpj-event-stg-db mariadb -N -B -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" -e "SELECT COUNT(*) FROM users WHERE email NOT LIKE '%@mpj.local';")
[ "$prod_objects" = 0 ] && echo 'PASS no_nonlocal_user_data' || { echo "FAIL no_nonlocal_user_data count=$prod_objects"; exit 1; }
