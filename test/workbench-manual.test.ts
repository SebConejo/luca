import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	parseManual, validateManual, manualPages, manualConnections, manualIdOf, parseConnections, pieceSlug, freshProgress, fitProgress,
	manualBrief, followerPrompt, stepPrompt, readReport, activityText, manualFolders, manualCanvasId, manualCanvasSetup,
	RESULT_BUILT, type Manuals, type ManualSession,
} from '../src/workbench/manual'
import { AGIContainer } from '../src/agi/container.server'

const LUCA_ROOT = join(import.meta.dir, '..')
const CLI = join(LUCA_ROOT, 'src/cli/cli.ts')
const SHIPPED = join(LUCA_ROOT, 'apps/desktop/assistants/lucaArchitect/manuals/todo-api.md')
const base = realpathSync(process.env.WORKBENCH_TEST_TMP || tmpdir())
const tempDirs: string[] = []
const cacheHome = mkdtempSync(join(base, 'luca-manual-cache-'))
tempDirs.push(cacheHome)

const TINY = `---
title: A tiny manual
description: Two bricks.
---

# A tiny manual

## Pieces

| Piece | Kind | Slot | Width | What it does |
|---|---|---|---|---|
| base | server | 0,0 | 4 | Holds the rest. |
| top brick | endpoint | 0,1 | 2 | Sits on the base. |
| side | client | 6,0 | 2 | Talks to the base. |

## Step 1: Lay the base

The base goes down first, with \`luca serve\`.

- Adds: base

### Prompt

Make the base.

- one
- two

### Done when

The base answers.

## Step 2: Add the rest

- Adds: top brick, side
- Connects: side -> base (HTTP)

### Prompt

Make the top brick and the side.
`

afterAll(() => {
	for (const d of tempDirs) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
})

describe('manual files', () => {
	it('reads a manual from markdown: pieces from the table, one step per section', async () => {
		const m = await parseManual('tiny', TINY)
		expect(m.title).toBe('A tiny manual')
		expect(m.description).toBe('Two bricks.')
		expect(m.architect).toBe('lucaArchitect')
		expect(m.pieces.map((p) => [p.id, p.kind, p.col, p.row, p.span])).toEqual([['base', 'server', 0, 0, 4], ['top-brick', 'endpoint', 0, 1, 2], ['side', 'client', 6, 0, 2]])
		expect(m.pieces[1]!.label).toBe('top brick')
		expect(m.steps.map((s) => s.title)).toEqual(['Lay the base', 'Add the rest'])
		expect(m.steps[0]!.adds).toEqual(['base'])
		// The caption keeps its code marks; the prompt keeps its markdown.
		expect(m.steps[0]!.caption).toBe('The base goes down first, with `luca serve`.')
		expect(m.steps[0]!.prompt).toBe('Make the base.\n\n- one\n- two')
		expect(m.steps[0]!.done).toBe('The base answers.')
		expect(m.steps[1]!.adds).toEqual(['top-brick', 'side'])
		expect(m.steps[1]!.connects).toEqual([{ from: 'side', to: 'base', label: 'HTTP' }])
	})

	it('reads the manual that ships with lucaArchitect', async () => {
		const m = await parseManual('todo-api', readFileSync(SHIPPED, 'utf8'))
		expect(m.title).toBe('Build a to-do API')
		expect(m.pieces.length).toBe(6)
		expect(m.steps.length).toBe(5)
		for (const s of m.steps) { expect(s.prompt.length).toBeGreaterThan(40); expect(s.done.length).toBeGreaterThan(10); expect(s.caption.length).toBeGreaterThan(10) }
		expect(manualConnections(m)).toEqual([{ from: 'rest-client', to: 'express-server', label: 'HTTP', step: 4 }])
		// The copy never names the principle behind the design, nor a toy brand.
		expect(readFileSync(SHIPPED, 'utf8')).not.toMatch(/lego|safety through constraints/i)
	})

	it('reads the e-mail classifier manual: two of its steps ask the person first', async () => {
		const file = join(LUCA_ROOT, 'apps/desktop/assistants/lucaArchitect/manuals/email-classifier.md')
		const m = await parseManual('email-classifier', readFileSync(file, 'utf8'))
		expect(m.pieces.length).toBe(7)
		expect(m.steps.map((s) => !!s.ask)).toEqual([true, true, false, false, false])
		expect(m.steps[0]!.ask).toContain('Which buckets do you want')
		expect(manualPages(m)[1]!.ask).toBe(m.steps[0]!.ask)
		expect(manualConnections(m).map((c) => [c.from, c.to, c.step])).toEqual([['bucket-docs', 'mail-sorter', 3], ['examples', 'check-command', 4]])
		expect(readFileSync(file, 'utf8')).not.toMatch(/lego|safety through constraints/i)
	})

	it('lists every problem of a manual that does not hold together', async () => {
		const broken = TINY.replace('| side | client | 6,0 | 2 |', '| side | client | 1,1 | 2 |').replace('- Adds: base', '- Adds: base, ghost').replace('- Connects: side -> base (HTTP)', '- Connects: nobody -> base')
		let message = ''
		try { await parseManual('broken', broken) } catch (err: any) { message = err.message }
		expect(message).toContain('manual broken:')
		expect(message).toContain('share cell 1,1')
		expect(message).toContain('step 1 adds a piece that is not in the table: ghost')
		expect(message).toContain('step 2 connects a piece that is not in the table: nobody')
		await expect(parseManual('empty', '# Nothing here\n')).rejects.toThrow(/manual empty/)
		const noSlot = TINY.replace('| base | server | 0,0 | 4 |', '| base | server | | 4 |')
		await expect(parseManual('noslot', noSlot)).rejects.toThrow(/piece base has no slot/)
		const unused = TINY.replace('- Adds: top brick, side', '- Adds: top brick').replace('- Connects: side -> base (HTTP)\n', '')
		await expect(parseManual('unused', unused)).rejects.toThrow(/no step adds the piece side/)
		expect(() => validateManual({ id: 'Bad Id', title: 'x', pieces: [], steps: [] })).toThrow(/manual Bad Id/)
	})

	it('makes the pages: the box, then each step with what is on the model by then', async () => {
		const m = await parseManual('tiny', TINY)
		const pages = manualPages(m)
		expect(pages.map((p) => p.number)).toEqual([0, 1, 2])
		expect(pages[0]).toMatchObject({ title: 'A tiny manual', caption: 'Two bricks.', placed: [], added: [], arrows: [] })
		expect(pages[1]).toMatchObject({ title: 'Lay the base', placed: ['base'], added: ['base'], arrows: [] })
		expect(pages[2]).toMatchObject({ placed: ['base', 'top-brick', 'side'], added: ['top-brick', 'side'], arrows: [0] })
	})

	it('has small pure helpers', () => {
		expect(manualIdOf('manual:todo-api')).toBe('todo-api')
		expect(manualIdOf('manual:Bad Id')).toBeNull()
		expect(manualIdOf('guide:tour')).toBeNull()
		expect(pieceSlug(' `Rate Limit` ')).toBe('rate-limit')
		expect(parseConnections('a -> b (GET /x); c → d')).toEqual([{ from: 'a', to: 'b', label: 'GET /x' }, { from: 'c', to: 'd', label: '' }])
		expect(activityText('writeFile', { path: 'endpoints/todos.ts', content: 'x' })).toBe('writeFile endpoints/todos.ts')
		expect(activityText('listRuns', {})).toBe('listRuns')
		expect(manualCanvasId('todo-api', 'desk-1', () => 'Ab-12cdEF99')).toBe('m-todo-api-ab12cd')
		expect(manualCanvasId('a'.repeat(31), 'x', () => 'zzzzzzzz')).toMatch(/^[a-z0-9][a-z0-9-]{0,47}$/)
		const folders = manualFolders('/p', '/h', '/extra:/more', (...p) => p.join('/'), (dir) => (dir === '/h/.luca/assistants' ? ['lucaArchitect'] : dir === '/p/assistants' ? ['mine'] : []))
		expect(folders).toEqual(['/extra', '/more', '/p/manuals', '/h/.luca/manuals', '/h/.luca/assistants/lucaArchitect/manuals', '/p/assistants/mine/manuals'])
	})

	it('keeps and fits the place', async () => {
		const m = await parseManual('tiny', TINY)
		expect(freshProgress(m)).toEqual({ current: 1, finished: false, statuses: ['pending', 'pending'], viewing: 0 })
		// A build that was running when the host stopped is not built.
		expect(fitProgress({ statuses: ['done', 'building'], viewing: 2 }, m)).toEqual({ current: 2, finished: false, statuses: ['done', 'pending'], viewing: 2 })
		expect(fitProgress({ statuses: ['done', 'done', 'done'], viewing: 9 }, m)).toEqual({ current: 2, finished: true, statuses: ['done', 'done'], viewing: 2 })
		expect(fitProgress({ statuses: ['failed'] }, m)).toEqual({ current: 1, finished: false, statuses: ['failed', 'pending'], viewing: 0 })
	})

	it('tells the follower where it is, and the architect what to build', async () => {
		const m = await parseManual('tiny', TINY)
		const brief = manualBrief(m, { current: 2, finished: false, statuses: ['done', 'pending'], viewing: 1 })
		expect(brief).toContain('**Place: step 2 of 2.**')
		expect(brief).toContain('1. Lay the base [built]')
		expect(brief).toContain('2. Add the rest [next to build] <- you are here')
		expect(brief).toContain('The person is looking at the page of step 1.')
		// The follower never sees the build prompts: it does not build.
		expect(brief).not.toContain('Make the top brick')
		expect(manualBrief(m, { current: 2, finished: true, statuses: ['done', 'done'], viewing: 0 })).toContain('Place: finished')
		expect(followerPrompt(m)).toContain('buildStep')
		expect(followerPrompt(m)).not.toMatch(/lego|safety through constraints/i)

		const prompt = stepPrompt(m, 2, 'use port 5000')
		expect(prompt).toContain('step 2 of 2 of the instruction manual "A tiny manual": Add the rest.')
		expect(prompt).toContain('Make the top brick and the side.')
		expect(prompt).toContain('- top brick (endpoint): Sits on the base.')
		expect(prompt).toContain('Earlier steps already put these in place: base.')
		expect(prompt).toContain('The person following the manual adds: use port 5000')
		expect(prompt).toContain(RESULT_BUILT)
		expect(stepPrompt(m, 1)).not.toContain('Earlier steps')
	})

	it('reads the architect\'s last line', () => {
		expect(readReport('Made endpoints/todos.ts.\n\nRESULT: built')).toEqual({ built: true, reason: '', report: 'Made endpoints/todos.ts.' })
		expect(readReport('Tried.\n`RESULT: blocked: port 4310 is taken`')).toEqual({ built: false, reason: 'port 4310 is taken', report: 'Tried.' })
		expect(readReport('**RESULT: blocked**')).toMatchObject({ built: false, reason: 'the builder said the step is not done' })
		// No line at all: the architect answered, so the step counts as built.
		expect(readReport('All good.')).toEqual({ built: true, reason: '', report: 'All good.' })
	})

	it('has page code that parses and holds no template marks', () => {
		const code = manualCanvasSetup()
		const AsyncFunction = (async () => {}).constructor as any
		expect(() => new AsyncFunction(code)).not.toThrow()
		expect(code).toContain('window.manual')
		expect(code).toContain("emit('manual', { build: true })")
		expect(code).toContain('Go to current step')
		expect(code).toContain('You decide first:')
		expect(code).not.toMatch(/lego/i)
	})
})

/** A project folder with a manual, and a container on it whose history goes to a temp cache. */
function project(): { dir: string; container: any } {
	const dir = mkdtempSync(join(base, 'luca-manual-'))
	tempDirs.push(dir)
	writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'wb-manual-project', version: '0.0.0' }))
	mkdirSync(join(dir, 'manuals'), { recursive: true })
	writeFileSync(join(dir, 'manuals', 'tiny.md'), TINY)
	writeFileSync(join(dir, 'manuals', 'broken.md'), '# No pieces\n')
	const container: any = new AGIContainer({ cwd: dir })
	return { dir, container }
}

/** A stand-in architect: it answers each step from `answers`, and records what it was asked. */
function fakeArchitect(container: any, answers: Array<string | Error>) {
	const asked: string[] = []
	const threads: string[] = []
	let made = 0
	container.feature('assistantsManager').register('lucaArchitect', (options: any) => {
		made++
		const a: any = container.feature('assistant', { ...options, name: 'lucaArchitect', systemPrompt: 'stand-in' })
		a.start = async () => a
		const resume = a.resumeThread.bind(a)
		a.resumeThread = (thread: string) => { threads.push(thread); return resume(thread) }
		a.ask = async (q: string) => {
			asked.push(q)
			a.emit('toolCall', 'writeFile', { path: 'endpoints/x.ts' }, 'c1')
			const next = answers.shift() ?? `ok\n${RESULT_BUILT}`
			if (next instanceof Error) throw next
			return next
		}
		return a
	})
	return { asked, threads, made: () => made }
}

describe('following a manual', () => {
	const saved = { xdg: process.env.XDG_CACHE_HOME, manuals: process.env.LUCA_WORKBENCH_MANUALS }
	beforeAll(() => {
		process.env.XDG_CACHE_HOME = cacheHome
		process.env.LUCA_WORKBENCH_MANUALS = ''
		// The features register when the workbench module loads.
		require('../src/workbench/manual')
	})
	afterAll(() => {
		if (saved.xdg === undefined) delete process.env.XDG_CACHE_HOME; else process.env.XDG_CACHE_HOME = saved.xdg
		if (saved.manuals === undefined) delete process.env.LUCA_WORKBENCH_MANUALS; else process.env.LUCA_WORKBENCH_MANUALS = saved.manuals
	})

	it('lists the manuals on disk and makes each an assistant', async () => {
		const { container } = project()
		const manuals = container.feature('manuals') as Manuals
		await manuals.refresh()
		const mine = manuals.list().find((m) => m.id === 'tiny')!
		expect(mine).toMatchObject({ assistant: 'manual:tiny', title: 'A tiny manual', steps: 2, pieces: 3 })
		expect(manuals.errors.some((e) => e.file.endsWith('broken.md'))).toBe(true)
		expect(manuals.owns('manual:tiny')).toBe(true)
		expect(manuals.owns('manual:broken')).toBe(false)
		expect(manuals.owns('lucaArchitect')).toBe(false)
		expect(manuals.toolsFor('lucaArchitect', 'c1')).toBeNull()

		const manager = container.feature('assistantsManager')
		expect(manager.list().some((e: any) => e.name === 'manual:tiny' && e.source === 'registered')).toBe(true)
		const follower: any = manager.create('manual:tiny', { cached: false })
		expect(follower.name).toBe('manual:tiny')
		expect(String(follower.options.systemPrompt)).toContain('instruction manual "A tiny manual"')
		const rows: any[] = manuals.decorate([{ name: 'manual:tiny', description: '' }, { name: 'other', description: 'x' }])
		expect(rows[0].description).toBe('Instruction manual: A tiny manual. 2 steps, built by lucaArchitect.')
		expect(rows[1].description).toBe('x')
	})

	it('builds step by step through the architect and keeps the place', async () => {
		const { container } = project()
		const manuals = container.feature('manuals') as Manuals
		await manuals.refresh()
		const architect = fakeArchitect(container, [`Made the base.\n${RESULT_BUILT}`, 'Could not.\nRESULT: blocked: the port is taken', `Made the rest.\n${RESULT_BUILT}`])
		const started: any[] = []
		manuals.on('architectStarted', (a: any, where: any) => started.push(where))
		const session = manuals.session('tiny', 'conv-1') as ManualSession
		const events: any[] = []
		session.on('stepStarted', (e: any) => events.push(['started', e.number]))
		session.on('stepFinished', (e: any) => events.push(['finished', e.number, e.built, e.reason]))

		let status: any = await session.manualStatus()
		expect(status).toMatchObject({ ok: true, steps: 2, current: { number: 1, title: 'Lay the base' }, finished: false, viewing: 0 })

		const first: any = await session.buildStep({ note: 'use port 5000' })
		expect(first).toMatchObject({ ok: true, built: true, step: { number: 1, of: 2, title: 'Lay the base' }, report: 'Made the base.', next: { number: 2, title: 'Add the rest' }, finished: false })
		expect(architect.asked[0]).toContain('step 1 of 2')
		expect(architect.asked[0]).toContain('use port 5000')
		expect(session.state.get('statuses')).toEqual(['done', 'pending'])
		expect(session.state.get('current')).toBe(2)
		expect(session.state.get('activity')).toBe('')
		// One architect, with a conversation of its own for the whole manual.
		expect(started).toEqual([{ manual: 'tiny', conversation: 'conv-1' }])
		expect(architect.threads[0]).toMatch(/^lucaArchitect:[^:]+:manual-tiny-conv-1$/)

		// A step the architect could not build stays the current one.
		const second: any = await session.buildStep({})
		expect(second).toMatchObject({ ok: false, built: false, error: 'the port is taken', report: 'Could not.' })
		expect(session.state.get('statuses')).toEqual(['done', 'failed'])
		expect(session.state.get('current')).toBe(2)

		const third: any = await session.buildStep({})
		expect(third).toMatchObject({ ok: true, built: true, finished: true, next: null })
		expect(session.state.get('finished')).toBe(true)
		expect(architect.made()).toBe(1)
		expect(events).toEqual([['started', 1], ['finished', 1, true, ''], ['started', 2], ['finished', 2, false, 'the port is taken'], ['started', 2], ['finished', 2, true, '']])
		expect(await session.buildStep({})).toMatchObject({ ok: false, finished: true })

		status = await session.manualStatus()
		expect(status.current).toBeNull()
		expect(status.list.map((s: any) => [s.number, s.status, s.report])).toEqual([[1, 'done', 'Made the base.'], [2, 'done', 'Made the rest.']])

		// Going back makes that step and the later ones not built, and turns the booklet there.
		expect(await session.goToStep({ step: 9 })).toMatchObject({ ok: false })
		expect(await session.goToStep({ step: 1 })).toMatchObject({ ok: true, current: { number: 1 } })
		expect(session.state.get('statuses')).toEqual(['pending', 'pending'])
		expect(session.state.get('viewing')).toBe(1)
		expect(session.state.get('finished')).toBe(false)
	})

	it('a step that asks first builds only with the person\'s answer, and later steps get it too', async () => {
		const { dir, container } = project()
		writeFileSync(join(dir, 'manuals', 'asking.md'), TINY.replace('### Prompt\n\nMake the base.', '### You decide\n\nWhich color is the base? If unsure: **red**.\n\n### Prompt\n\nMake the base.'))
		const manuals = container.feature('manuals') as Manuals
		await manuals.refresh()
		expect(manuals.find('asking')!.steps[0]!.ask).toBe('Which color is the base? If unsure: **red**.')
		const architect = fakeArchitect(container, [])
		const session = manuals.session('asking', 'conv-ask')
		const follower: any = container.feature('assistantsManager').create('manual:asking', { cached: false })
		follower.use(manuals.toolsFor('manual:asking', 'conv-ask')!)
		await session.ready()
		await new Promise((r) => setTimeout(r, 20))
		expect(follower.systemPromptExtensions.manual).toContain('Ask first (pass the answer to buildStep as `answer`): Which color is the base?')

		// No answer: nothing is built, nothing fails.
		const refused: any = await session.buildStep({})
		expect(refused).toMatchObject({ ok: false, needsAnswer: true, ask: 'Which color is the base? If unsure: **red**.' })
		expect(architect.asked.length).toBe(0)
		expect(session.state.get('statuses')).toEqual(['pending', 'pending'])

		const built: any = await session.buildStep({ answer: 'Blue, please.' })
		expect(built.ok).toBe(true)
		expect(architect.asked[0]).toContain('The person following the manual decided this, for this step. Use it as given:\n\nBlue, please.')
		expect(follower.systemPromptExtensions.manual).toContain('The person decided: Blue, please.')
		expect((await session.manualStatus() as any).list[0]).toMatchObject({ ask: 'Which color is the base? If unsure: **red**.', answer: 'Blue, please.' })

		// The next step does not ask, and still hears what was decided.
		await session.buildStep({})
		expect(architect.asked[1]).toContain('What the person decided in earlier steps:\n\nStep 1 (Lay the base): Blue, please.')

		// A step built again keeps the answer; a new one replaces it. It is saved with the place.
		await session.goToStep({ step: 1 })
		await session.buildStep({})
		expect(architect.asked[2]).toContain('Blue, please.')
		await session.goToStep({ step: 1 })
		await session.buildStep({ answer: 'Green.' })
		expect(architect.asked[3]).toContain('Green.')
		expect(architect.asked[3]).not.toContain('Blue, please.')
		await session.saved()
		const again: any = new AGIContainer({ cwd: dir })
		const manualsAgain = again.feature('manuals') as Manuals
		await manualsAgain.refresh()
		const back = manualsAgain.session('asking', 'conv-ask')
		await back.ready()
		expect(back.state.get('answers')).toEqual(['Green.', ''])
	})

	it('saves the place with the conversation and reads it again', async () => {
		const { dir, container } = project()
		const manuals = container.feature('manuals') as Manuals
		await manuals.refresh()
		fakeArchitect(container, [])
		const session = manuals.session('tiny', 'conv-keep')
		await session.buildStep({})
		session.fromPage({ viewing: 2 })
		await session.saved()

		const again: any = new AGIContainer({ cwd: dir })
		const manualsAgain = again.feature('manuals') as Manuals
		await manualsAgain.refresh()
		const back = manualsAgain.session('tiny', 'conv-keep')
		expect(await back.manualStatus()).toMatchObject({ current: { number: 2 }, viewing: 2 })
		expect(back.state.get('statuses')).toEqual(['done', 'pending'])
		// Another conversation of the same manual starts from the box.
		expect(await manualsAgain.session('tiny', 'conv-other').manualStatus()).toMatchObject({ current: { number: 1 }, viewing: 0 })
	})

	it('a failure or a stop leaves the step to build again', async () => {
		const { container } = project()
		const manuals = container.feature('manuals') as Manuals
		await manuals.refresh()
		fakeArchitect(container, [new Error('the model did not answer'), Object.assign(new Error('aborted'), { name: 'ConversationAbortError' })])
		const session = manuals.session('tiny', 'conv-fail')
		expect(await session.buildStep({})).toMatchObject({ ok: false, built: false, error: 'the model did not answer' })
		expect(session.state.get('statuses')).toEqual(['failed', 'pending'])
		// A stop is not a failure.
		expect(await session.buildStep({})).toMatchObject({ ok: false, stopped: true })
		expect(session.state.get('statuses')).toEqual(['pending', 'pending'])
		expect(session.stop()).toBe(false)
		expect(manuals.stop('manual:tiny', 'conv-fail')).toBe(false)
		expect(manuals.stop('lucaArchitect', 'conv-fail')).toBe(false)
	})

	it('says so when the architect is not installed', async () => {
		const { container } = project()
		const manuals = container.feature('manuals') as Manuals
		await manuals.refresh()
		const manager = container.feature('assistantsManager')
		await manager.discover()
		if (manager.list().some((e: any) => e.name === 'lucaArchitect')) return // This machine has it installed.
		const answer: any = await manuals.session('tiny', 'conv-none').buildStep({})
		expect(answer.ok).toBe(false)
		expect(answer.error).toContain('lucaArchitect is not installed')
	})

	it('makes an assistant the follower: tools, and the booklet in its prompt, kept current', async () => {
		const { container } = project()
		const manuals = container.feature('manuals') as Manuals
		await manuals.refresh()
		fakeArchitect(container, [])
		const follower: any = container.feature('assistantsManager').create('manual:tiny', { cached: false })
		const bundle = manuals.toolsFor('manual:tiny', 'conv-follow')!
		expect(Object.keys(bundle.schemas).sort()).toEqual(['buildStep', 'goToStep', 'manualStatus', 'turnToPage'])
		follower.use(bundle)
		const session = manuals.session('tiny', 'conv-follow')
		await session.ready()
		await new Promise((r) => setTimeout(r, 20))
		expect(Object.keys(follower.tools).sort()).toEqual(['buildStep', 'goToStep', 'manualStatus', 'turnToPage'])
		expect(follower.systemPromptExtensions.manual).toContain('1. Lay the base [next to build] <- you are here')
		const built: any = await (bundle.handlers as any).buildStep({})
		expect(built.ok).toBe(true)
		expect(follower.systemPromptExtensions.manual).toContain('1. Lay the base [built]')
		expect(follower.systemPromptExtensions.manual).toContain('2. Add the rest [next to build] <- you are here')
		await (bundle.handlers as any).turnToPage({ page: 1 })
		expect(session.state.get('viewing')).toBe(1)
		expect(follower.systemPromptExtensions.manual).toContain('looking at the page of step 1')
	})

	it('turns the build button into a message for the chat', async () => {
		const { container } = project()
		const manuals = container.feature('manuals') as Manuals
		await manuals.refresh()
		fakeArchitect(container, [new Error('no')])
		const session = manuals.session('tiny', 'conv-button')
		await session.ready()
		const asks: any[] = []
		manuals.on('buildRequested', (ask: any) => asks.push(ask))
		const turns: number[] = []
		session.on('pageTurned', (page: number) => turns.push(page))
		session.fromPage({ viewing: 1 })
		session.fromPage({ viewing: 1 })
		session.fromPage({ viewing: 99 })
		expect(turns).toEqual([1, 2])
		session.fromPage({ build: true })
		expect(asks).toEqual([{ assistant: 'manual:tiny', conversation: 'conv-button', step: 1, text: 'Build step 1: Lay the base' }])
		await session.buildStep({})
		session.fromPage({ build: true })
		expect(asks[1].text).toBe('Try step 1 again: Lay the base')
		session.fromPage(null)
		session.fromPage('junk')
		expect(asks.length).toBe(2)
	})
})

// --- A real host ---

type Proc = ReturnType<typeof Bun.spawn>
interface Running { proc: Proc; port: number; token: string; base: string }

async function readFirstLine(proc: Proc, timeoutMs = 60000): Promise<string> {
	const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader()
	const dec = new TextDecoder()
	let buf = ''
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		const r = await Promise.race([reader.read(), new Promise<null>((res) => setTimeout(() => res(null), Math.max(1, deadline - Date.now())))])
		if (r === null || r.done) break
		buf += dec.decode(r.value)
		const i = buf.indexOf('\n')
		if (i >= 0) { reader.releaseLock(); return buf.slice(0, i) }
	}
	throw new Error('no first line on stdout; got: ' + JSON.stringify(buf))
}

const STUB_CLI = `export async function main(container: any) {
  const providers = container.feature('modelProviders')
  providers.registerLocal('stub', 'http://127.0.0.1:9/v1', 'stub-model')
}
`

function hostProject(): string {
	const dir = mkdtempSync(join(base, 'luca-manual-host-'))
	tempDirs.push(dir)
	writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'wb-manual-host', version: '0.0.0' }))
	mkdirSync(join(dir, 'manuals'), { recursive: true })
	writeFileSync(join(dir, 'manuals', 'tiny.md'), TINY)
	// Every assistant here, the manual's too, runs on a model that is not there: no real model is ever called.
	mkdirSync(join(dir, 'assistants', 'helper'), { recursive: true })
	writeFileSync(join(dir, 'assistants', 'helper', 'CORE.md'), '---\nprovider: stub\nmodel: stub-model\n---\n\nYou help.\n')
	writeFileSync(join(dir, 'assistants', 'options.yml'), 'defaults:\n  provider: stub\n  model: stub-model\n')
	writeFileSync(join(dir, 'luca.cli.ts'), STUB_CLI)
	return dir
}

async function start(cwd: string): Promise<Running> {
	const env = { ...process.env, XDG_CACHE_HOME: cacheHome, LUCA_HOME: join(cacheHome, 'luca-home'), LUCA_WORKBENCH_MANUALS: '', LUCA_WORKBENCH_GUIDES: '' }
	delete (env as any).LUCA_PLUGINS
	const proc = Bun.spawn(['bun', 'run', CLI, 'workbench'], { cwd, stdin: 'pipe', stdout: 'pipe', stderr: 'inherit', env })
	const info = JSON.parse(await readFirstLine(proc))
	return { proc, port: info.port, token: info.token, base: `http://127.0.0.1:${info.port}` }
}

const api = (wb: Running) => {
	const headers = { Authorization: `Bearer ${wb.token}`, 'content-type': 'application/json' }
	return {
		get: (path: string) => fetch(wb.base + path, { headers }),
		post: (path: string, body: any = {}) => fetch(wb.base + path, { method: 'POST', headers, body: JSON.stringify(body) }),
	}
}

async function frames(wb: Running) {
	const list: any[] = []
	const ws = new WebSocket(`ws://127.0.0.1:${wb.port}/ws?token=${wb.token}`)
	ws.onmessage = (e) => { try { list.push(JSON.parse(String(e.data))) } catch {} }
	await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('socket failed')) })
	return { ws, list }
}

/** A stand-in for the canvas page: evals succeed, and it can press a button. */
async function fakePage(wb: Running, id: string, key: string) {
	const got: any[] = []
	const ws = new WebSocket(`ws://127.0.0.1:${wb.port}/canvas/${id}/link?key=${key}`)
	ws.onmessage = (e) => {
		const msg = JSON.parse(String(e.data))
		got.push(msg)
		if (msg.type === 'eval') ws.send(JSON.stringify({ type: 'result', requestId: msg.requestId, ok: true, value: true }))
	}
	await new Promise<void>((resolve, reject) => { ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('link failed')) })
	ws.send(JSON.stringify({ type: 'hello', width: 800, height: 600, fresh: true }))
	return { ws, got, press: (data: any) => ws.send(JSON.stringify({ type: 'event', name: 'manual', data })) }
}

async function until(check: () => boolean, ms = 20000) {
	const deadline = Date.now() + ms
	while (Date.now() < deadline) { if (check()) return; await new Promise((r) => setTimeout(r, 25)) }
	throw new Error('timed out waiting')
}

describe('workbench manuals', () => {
	let wb: Running

	beforeAll(async () => { wb = await start(hostProject()) }, 90_000)
	afterAll(() => { try { wb?.proc.kill() } catch {} })

	it('lists manuals, and each as a recipe', async () => {
		const view = await (await api(wb).get('/manuals')).json()
		expect(view.manuals.find((m: any) => m.id === 'tiny')).toMatchObject({ assistant: 'manual:tiny', title: 'A tiny manual', steps: 2 })
		const one = await (await api(wb).get('/manuals/tiny?conversationId=c0')).json()
		expect(one.manual.steps.length).toBe(2)
		expect(one.place).toMatchObject({ ok: true, current: { number: 1 } })
		expect((await api(wb).get('/manuals/none')).status).toBe(404)
		// A manual runs on an assistant, but the assistants list does not show it: recipes do.
		const assistants = (await (await api(wb).get('/assistants')).json()).assistants
		expect(assistants.some((a: any) => String(a.name).startsWith('manual:'))).toBe(false)
		expect(assistants.some((a: any) => a.name === 'helper')).toBe(true)
		const recipes = await (await api(wb).get('/recipes')).json()
		expect(recipes.recipes.find((r: any) => r.id === 'tiny')).toMatchObject({ assistant: 'manual:tiny', title: 'A tiny manual', steps: 2, started: [] })
	})

	it('opens a manual as a chat with its booklet on a canvas, and the build button is a message', async () => {
		const { ws, list } = await frames(wb)
		const opened = await (await api(wb).post('/chat/open', { assistant: 'manual:tiny', conversationId: 'new' })).json()
		expect(opened.ok).toBe(true)
		expect(opened.assistant).toBe('manual:tiny')
		const conversationId = opened.conversationId
		// The app is asked to show the booklet beside this chat.
		await until(() => list.some((f) => f.type === 'canvas-open' && f.conversationId === conversationId))
		const canvasId = list.find((f) => f.type === 'canvas-open' && f.conversationId === conversationId).id
		expect(canvasId).toMatch(/^m-tiny-[a-z0-9]+$/)
		expect(list.find((f) => f.type === 'canvas-open' && f.id === canvasId).text).toBe('A tiny manual')

		const view = await (await api(wb).get(`/canvases/${canvasId}`)).json()
		const page = await fakePage(wb, canvasId, new URL(view.url).searchParams.get('key')!)
		// The page gets the page code, then the manual and the place.
		// The page code names window.manual.show( too, so find the call by what it shows.
		const showing = (m: any) => m.type === 'eval' && m.code.includes('window.manual.show(') && m.code.includes('Lay the base')
		await until(() => page.got.some(showing))
		const shown = page.got.filter(showing).pop()
		expect(shown.code).toMatch(/current: 1, finished: false/)
		expect(page.got.some((m) => m.type === 'eval' && m.code.includes('if (!window.manual)'))).toBe(true)
		expect(view.evals).toBe(0) // nothing kept in the canvas log

		// The reader pages ahead: the host keeps it, and the place stays.
		page.press({ viewing: 2 })
		await until(() => false, 150).catch(() => {})
		const place = (await (await api(wb).get(`/manuals/tiny?conversationId=${conversationId}`)).json()).place
		expect(place).toMatchObject({ viewing: 2, current: { number: 1 } })

		// The build button sends the step to the chat as the person's message.
		page.press({ build: true })
		await until(() => list.some((f) => f.type === 'chat-start' && f.conversationId === conversationId))
		expect(list.find((f) => f.type === 'chat-start' && f.conversationId === conversationId).text).toBe('Build step 1: Lay the base')
		await until(() => list.some((f) => (f.type === 'chat-done' || f.type === 'chat-error') && f.conversationId === conversationId), 60000)
		ws.close()
		page.ws.close()
	}, 90_000)
})
