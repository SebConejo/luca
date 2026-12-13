/**
 * Publishes luca to npm from a clean clone of the v<version> tag.
 *
 * npm packs what is on disk, not what is in git. From a working checkout that
 * means git-ignored files, old builds in dist, and another session's
 * unfinished edits. A clean clone has none of them.
 *
 *   bun run release:npm              publish the version in package.json
 *   bun run release:npm --dry-run    do everything except the upload
 */
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

if (process.argv.includes('--refuse')) {
  console.error('npm publish would ship files from this checkout that are not in git. Use: bun run release:npm')
  process.exit(1)
}

const dryRun = process.argv.includes('--dry-run')
const root = join(import.meta.dir, '..')
const env = { ...process.env, LUCA_SUBPROCESS: String(process.pid) }

function run(cmd: string[], cwd: string, show = false): string {
  const result = Bun.spawnSync({ cmd, cwd, env, stdin: 'inherit', stdout: show ? 'inherit' : 'pipe', stderr: show ? 'inherit' : 'pipe' })
  if (result.exitCode !== 0) throw new Error(`${cmd.join(' ')} failed (${result.exitCode})\n${result.stderr?.toString() ?? ''}`)
  return result.stdout?.toString().trim() ?? ''
}

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const tag = `v${version}`
const work = mkdtempSync(join(tmpdir(), 'luca-publish-'))

try {
  const remote = run(['git', 'remote', 'get-url', 'origin'], root)
  if (!run(['git', 'ls-remote', '--tags', 'origin', `refs/tags/${tag}`], root)) throw new Error(`${tag} is not on origin. Push the tag first.`)
  if (!dryRun && Bun.spawnSync({ cmd: ['npm', 'view', `luca@${version}`, 'version'], cwd: work, env }).exitCode === 0) throw new Error(`luca@${version} is already on npm.`)

  const clone = join(work, 'luca')
  console.log(`Cloning ${tag}`)
  run(['git', '-c', 'advice.detachedHead=false', 'clone', '--quiet', '--depth', '1', '--branch', tag, remote, clone], work)
  run(['bun', 'install', '--frozen-lockfile'], clone)

  console.log('Building and packing')
  run(['npm', 'pack', '--pack-destination', work], clone)
  const tarball = join(work, `luca-${version}.tgz`)

  console.log('Checking it, and installing it in an empty project')
  console.log(`${tag}: ${run(['bun', 'run', 'scripts/verify-package.ts', tarball], clone)}`)
  if (dryRun) console.log('Dry run: nothing was uploaded.')
  else run(['npm', 'publish', tarball], work, true)
} catch (err: any) {
  console.error(err?.message ?? err)
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
