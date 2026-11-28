import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)

async function routeFiles(directory) {
  const entries = await readdir(new URL(directory, root), { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const path = `${directory}${entry.name}`
    if (entry.isDirectory()) files.push(...await routeFiles(`${path}/`))
    if (entry.isFile() && entry.name === 'route.ts') files.push(path)
  }
  return files
}

const files = await routeFiles('app/api/regional/')
assert.ok(files.length > 0, 'route regional tidak ditemukan')

for (const path of files) {
  const text = await readFile(new URL(path, root), 'utf8')
  const laravelBacked = /@\/lib\/api-event\//.test(text)
  const explicitlyDisabled = /status:\s*(?:403|410)/.test(text)

  assert.ok(laravelBacked || explicitlyDisabled, `${path}: route harus Laravel-only atau fail-closed 403/410`)
  assert.doesNotMatch(text, /@\/lib\/server\/events/, `${path}: legacy DB event dilarang`)

  if (laravelBacked) {
    const calls = text.match(/requireAdminPermission\([^\n]+/g) ?? []
    assert.ok(calls.length > 0, `${path}: guard permission tidak ditemukan`)
    for (const call of calls) {
      assert.match(call, /\{\s*regionalScopedApi:\s*true\s*\}/, `${path}: regional scoped API flag wajib`)
    }
  }
}

const rbac = await readFile(new URL('lib/server/rbac.ts', root), 'utf8')
assert.match(rbac, /session\.role === AUTH_ROLES\.regionalAdmin && options\.regionalScopedApi !== true/)

console.log('regional BFF contract tests passed')
