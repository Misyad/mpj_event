import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const migrationPath = path.join(
  root,
  'api-event/database/migrations/2026_11_04_000004_canonicalize_identity_finance_and_rbac.php',
);
const source = fs.readFileSync(migrationPath, 'utf8');

assert.match(
  source,
  /private function alignForeignKeyColumnDefinition\s*\(/,
  'migration must define a helper that aligns a foreign-key column with its referenced ID',
);

for (const metadataField of ['COLUMN_TYPE', 'CHARACTER_SET_NAME', 'COLLATION_NAME']) {
  assert.ok(
    source.includes(metadataField),
    `alignment helper must read ${metadataField} from information_schema`,
  );
}

const replaceStart = source.indexOf('private function replaceForeignKey(');
const replaceEnd = source.indexOf('private function indexExists(', replaceStart);
assert.ok(replaceStart >= 0 && replaceEnd > replaceStart, 'replaceForeignKey method must be extractable');
const replaceBody = source.slice(replaceStart, replaceEnd);

const dropIndex = replaceBody.indexOf('DROP FOREIGN KEY');
const alignIndex = replaceBody.indexOf('alignForeignKeyColumnDefinition');
const addIndex = replaceBody.indexOf('Schema::table');
assert.ok(dropIndex >= 0, 'existing foreign key must be dropped');
assert.ok(
  dropIndex < alignIndex && alignIndex < addIndex,
  'column definition must be aligned after dropping the old FK and before adding the new FK',
);

for (const actorColumn of [
  "'events', 'created_by', 'users'",
  "'payments', 'verified_by', 'users'",
  "'event_finance_transactions', 'created_by', 'users'",
  "'event_finance_transactions', 'updated_by', 'users'",
]) {
  assert.ok(source.includes(actorColumn), `missing canonical actor FK: ${actorColumn}`);
}

console.log('canonical identity migration contract: PASS');
