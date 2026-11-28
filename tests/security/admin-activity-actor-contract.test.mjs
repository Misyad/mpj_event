import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const source = (relativePath) => readFile(path.join(root, relativePath), 'utf8')

async function routeFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(entries.map(async (entry) => {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) return routeFiles(absolute)
    return entry.isFile() && entry.name === 'route.ts' ? [absolute] : []
  }))
  return nested.flat()
}

const rbac = await source('lib/server/rbac.ts')
const recordStart = rbac.indexOf('export async function recordAdminActivity(')
const recordEnd = rbac.indexOf('\nexport async function getEntityActivityLogs', recordStart)
assert.ok(recordStart >= 0 && recordEnd > recordStart, 'recordAdminActivity helper must exist')
const recordHelper = rbac.slice(recordStart, recordEnd)

assert.match(recordHelper, /actor:\s*AdminSession[\s\S]*request:\s*NextRequest/, 'audit helper must receive the already-authorized actor before request')
assert.doesNotMatch(recordHelper, /requireAdminPermission\(/, 'audit helper must not authorize again after the domain mutation')

for (const absolute of await routeFiles(path.join(root, 'app/api'))) {
  const route = await readFile(absolute, 'utf8')
  assert.doesNotMatch(
    route,
    /recordAdminActivity\(request\s*,/,
    `${path.relative(root, absolute)} must pass its validated actor into recordAdminActivity`,
  )
}
