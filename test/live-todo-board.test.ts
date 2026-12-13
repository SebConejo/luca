import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NodeContainer } from '../src/node/container'

// docs/examples/live-todo-board is the app the docs and skills point at. This
// runs it as a reader would: a copy of the folder, `luca serve`, and both
// frontends open at once in a headless WebKit page.

const REPO = join(import.meta.dir, '..')
const CDN_RUNTIME = /https:\/\/esm\.sh\/luca@[\d.]+\/web/

describe('docs/examples/live-todo-board', () => {
  const dir = mkdtempSync(join(tmpdir(), 'live-todo-board-'))
  const views: Bun.WebView[] = []
  let server: Bun.Subprocess | undefined
  let port: number
  let api: any

  function run(...cmd: string[]) {
    const { exitCode, stdout, stderr } = Bun.spawnSync(cmd, { cwd: cmd.includes('scripts/build-web.ts') ? REPO : dir })
    if (exitCode !== 0) throw new Error(`${cmd.join(' ')} failed\n${stdout}${stderr}`)
  }

  async function serve() {
    server = Bun.spawn(['bun', 'run', join(REPO, 'src/cli/cli.ts'), 'serve', '--port', String(port), '--no-open'], {
      cwd: dir, stdout: 'ignore', stderr: 'inherit',
    })
    await until(() => fetch(`http://localhost:${port}/api/todos`).then((r) => r.ok, () => false), 'the server to answer')
  }

  async function until(check: () => unknown, what: string, timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await check()) return
      await Bun.sleep(50)
    }
    throw new Error(`Timed out waiting for ${what}`)
  }

  async function open(path: string) {
    const view = new Bun.WebView()
    views.push(view)
    await view.navigate(`http://localhost:${port}${path}`)
    const page = {
      view,
      status: () => view.evaluate(`document.getElementById('status')?.textContent`),
      error: () => view.evaluate(`document.getElementById('error')?.textContent`),
      todos: () => view.evaluate(`[...document.querySelectorAll('#todos li')].map((li) => (li.querySelector('input').checked ? '[x] ' : '[ ] ') + li.querySelector('span').textContent)`),
      shows: (todos: string[]) => until(async () => Bun.deepEquals(await page.todos(), todos), `${path} to show ${JSON.stringify(todos)}`),
      is: (status: string) => until(async () => await page.status() === status, `${path} to be ${status}`),
      add: async (title: string) => {
        await view.click('#title')
        await view.type(title)
        await view.press('Enter')
      },
    }
    return page
  }

  beforeAll(async () => {
    cpSync(join(REPO, 'docs/examples/live-todo-board'), dir, {
      recursive: true,
      filter: (path) => !/live-todo-board\/(node_modules|data|public\/react)$/.test(path),
    })

    // What `bun install` would give the reader, from this checkout.
    run('bun', 'run', 'scripts/build-web.ts')
    mkdirSync(join(dir, 'node_modules/@types'), { recursive: true })
    symlinkSync(REPO, join(dir, 'node_modules/luca'))
    for (const name of ['react', 'react-dom', 'zod', '@types/react', '@types/react-dom']) {
      symlinkSync(join(REPO, 'node_modules', name), join(dir, 'node_modules', name))
    }
    run('bun', 'run', 'build')

    // The same runtime for the CDN page: no network, and the code under test.
    const page = join(dir, 'public/index.html')
    const html = readFileSync(page, 'utf8')
    expect(html).toMatch(CDN_RUNTIME)
    writeFileSync(page, html.replace(CDN_RUNTIME, '/luca-web.mjs'))
    cpSync(join(REPO, 'dist/browser.mjs'), join(dir, 'public/luca-web.mjs'))

    const container = new NodeContainer()
    port = await container.feature('networking').findOpenPort(19920)
    api = container.client('rest', { baseURL: `http://localhost:${port}/api` })
    await serve()
  }, 60000)

  afterAll(async () => {
    for (const view of views) view.close()
    server?.kill()
    await server?.exited
    rmSync(dir, { recursive: true, force: true })
  })

  it('asks for the React that luca installs, so an app gets one copy', async () => {
    // The links above share one React, so only the versions show a mismatch.
    const { dependencies } = await Bun.file(join(dir, 'package.json')).json()
    const luca = await Bun.file(join(REPO, 'package.json')).json()
    expect(dependencies.react).toBe(luca.dependencies.react)
    expect(dependencies['react-dom']).toBe(luca.dependencies['react-dom'])
  })

  it('typechecks', () => {
    run(join(REPO, 'node_modules/.bin/tsc'))
  }, 60000)

  it('answers bad requests with 400 and 404', async () => {
    expect((await api.post('/todos', { title: '   ' })).status).toBe(400)
    expect((await api.patch('/todos/999', { done: true })).status).toBe(404)
    expect((await api.delete('/todos/999')).status).toBe(404)
    expect(await api.get('/todos')).toEqual([])
  })

  it('keeps both frontends in sync, and recovers when the server restarts', async () => {
    const plain = await open('/')
    const react = await open('/react/')
    await plain.is('Live')
    await react.is('Live')

    await plain.add('From the single file')
    await react.shows(['[ ] From the single file'])
    await react.add('From React')
    await plain.shows(['[ ] From the single file', '[ ] From React'])

    await react.view.click('#todos li:first-child input')
    await plain.shows(['[x] From the single file', '[ ] From React'])

    // A push must not rebuild the row a keyboard user is on.
    await plain.view.evaluate(`document.querySelector('#todos li:last-child button').focus()`)
    await api.post('/todos', { title: 'From a script' })
    await plain.shows(['[x] From the single file', '[ ] From React', '[ ] From a script'])
    expect(await plain.view.evaluate(`document.activeElement.getAttribute('aria-label')`)).toBe('Remove From React')

    await plain.view.click('#todos li:first-child button')
    await react.shows(['[ ] From React', '[ ] From a script'])

    server!.kill()
    await server!.exited
    await plain.is('Offline')
    await react.is('Offline')

    // A failed save says so and keeps what was typed.
    await plain.add('Typed while offline')
    await until(async () => await plain.error(), 'an error message')
    expect(await plain.view.evaluate(`document.getElementById('title').value`)).toBe('Typed while offline')

    // The pages reconnect on their own, and the todos were saved.
    await serve()
    await api.post('/todos', { title: 'After the restart' })
    for (const page of [plain, react]) {
      await page.is('Live')
      await page.shows(['[ ] From React', '[ ] From a script', '[ ] After the restart'])
    }
  }, 90000)
})
