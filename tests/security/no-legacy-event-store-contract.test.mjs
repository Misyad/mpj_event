import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const target = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await walk(target))
    else if (entry.name === 'route.ts') files.push(target)
  }
  return files
}

for (const file of await walk(path.join(root, 'app/api'))) {
  const text = await readFile(file, 'utf8')
  assert.doesNotMatch(
    text,
    /@\/lib\/server\/events/,
    `${path.relative(root, file)} must not bypass Laravel through the legacy event store`,
  )
}

console.log('no legacy event store contract tests passed')
