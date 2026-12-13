/**
 * Refuses a packed tarball that would not work once it is on npm: a missing
 * entry file, something that must not ship, or an install that cannot start.
 * Both `luca release` and `bun run release:npm` run it before they publish.
 *
 *   bun run scripts/verify-package.ts <tarball>
 */
import { checkPackage, type PackedFile } from './lib/check-package.ts'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'

const env = { ...process.env, LUCA_SUBPROCESS: String(process.pid) }

function run(cmd: string[], cwd: string) {
  const result = Bun.spawnSync({ cmd, cwd, env, stdout: 'pipe', stderr: 'pipe' })
  if (result.exitCode !== 0) throw new Error(`${cmd.join(' ')} failed (${result.exitCode})\n${result.stderr.toString()}`)
}

const tarball = resolve(process.argv[2] ?? '')
const work = mkdtempSync(join(tmpdir(), 'luca-verify-'))

try {
  run(['tar', '-xzf', tarball, '-C', work], work)
  const packed = join(work, 'package')
  const files: PackedFile[] = []
  for await (const path of new Bun.Glob('**/*').scan({ cwd: packed, dot: true, onlyFiles: true })) {
    const file = Bun.file(join(packed, path))
    files.push({ path, size: file.size, text: /\.(ts|tsx|js|mjs|json|md|sh|py|toml|lock|html|map|css)$/.test(path) ? await file.text() : undefined })
  }
  const problems = checkPackage(JSON.parse(readFileSync(join(packed, 'package.json'), 'utf8')), files)
  if (problems.length) throw new Error(`${problems.length} problem(s) in the package:\n${problems.slice(0, 40).map((p) => `  ${p}`).join('\n')}`)

  const consumer = join(work, 'consumer')
  await Bun.write(join(consumer, 'package.json'), '{"name":"consumer","type":"module"}')
  run(['bun', 'add', tarball], consumer)
  await Bun.write(join(consumer, 'check.ts'), `for (const id of ['luca','luca/agi','luca/schemas','luca/container','luca/client','luca/server','luca/feature','luca/introspection','luca/web/desktop','luca/worker']) await import(id)\nconst { default: c } = await import('luca')\nif (c.features.available.length < 20) throw new Error('too few features: ' + c.features.available.length)\nprocess.exit(0)\n`)
  run(['bun', 'check.ts'], consumer)
  run(['bun', 'node_modules/.bin/luca', 'describe', 'proc'], consumer)

  console.log(`${files.length} files, ${(files.reduce((sum, f) => sum + f.size, 0) / 1e6).toFixed(1)} MB unpacked, all checks passed`)
} catch (err: any) {
  console.error(err?.message ?? err)
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
