# Luca Project

This project uses Luca. One `luca` binary gives every script, command, server, and assistant the same `container`: an object that holds business logic, named helpers, observable state, and events. Keep UI and command handlers as thin adapters over that container.

## Use Luca first

Luca exists to cut supply-chain risk. Every npm or pip package a project installs is third-party code that can change under it. The binary ships a curated set of capabilities instead: files, processes, HTTP, SQLite, YAML, git, search, servers, model clients, and more.

- Do the work with Luca before you reach for Python, `npm install`, or a tool that is not installed. `luca eval` and `luca run` cover most one-off scripting.
- Use container capabilities instead of Node builtins or utility packages: `container.feature('fs')`, `container.feature('proc')`, `container.paths`, and `container.utils`.
- If a capability is missing, say so before you add a dependency.

## Build new things as helpers

Features, clients and servers are the categories every app has, and their names are generic on purpose. A helper gives an object observable state, events and introspection, plus the methods you expect from its category: a server starts and stops, a client connects, a feature can be enabled.

- When new code has identity, state, events or tools, or something else will consume it, write it as a helper in `features/`, `clients/` or `servers/`. Ask "why would this not be a helper".
- A helper is a consistent face on work of any shape. Routes, sockets, caches and processes can all sit inside one.
- Do not rebuild what a helper has. Use `container.feature(name, options)` for one cached instance per unique options, not a map keyed by id. Use events, not listener arrays. Use state, not private fields that others must read. Use `toTools()` and `assistant.use(helper)`, not hand-made tool lists.
- Reach other helpers through `this.container`. A need for a shared server or store is wiring. It is not a reason to write a standalone class.
- A helper works with assistants, `luca describe`, UIs and scripts with no extra code. A standalone class works only where you wire it.
- Do not copy code in this project that deviates from this. Say that it deviates.
- If a helper is the wrong fit, say why before you build something else.

## Rules

- Use Bun: `bun run` for scripts and `bun test` for tests.
- `paths.join()` prepends the project cwd, even to an absolute path. Use `paths.resolve()` for absolute bases.
- Each `luca <command>` is a separate process. Keep shared state in `container.store(name)` and change it with `update()`.
- Verify the requested behavior with Bun tests or a focused runtime check before you report the work as done.

## How code runs

The `luca` CLI loads project TypeScript through its own VM. `container` is in scope, and imports of `luca` and `zod` resolve to the copies inside the binary, so a project needs no `node_modules`. The same file run directly with Bun can resolve modules and globals differently.

- `luca eval "expression"` runs code with the container in scope and prints the last expression. Top-level `await` works. It takes code, not a file path: a file runs with `luca run`.
- `luca run script.ts` runs a script, then calls its `default` or `main` export with the context, not the container: `export default async function main({ container }) {}`. `container` is also a global in the script. `luca run doc.md` runs the code fences of a markdown file in order.
- `luca prompt file.md` sends a prompt file to an assistant, Claude Code, Codex, or Hermes. Its code fences stay literal text unless the file or the caller sets an eval mode.
- `luca <command> --help` shows usage. `luca` alone lists every command.

## Working here as a coding agent

These save the most turns:

- `luca scaffold <type> <name>` writes a kebab-case file whatever case the name has: `luca scaffold feature filingClerk` writes `features/filing-clerk.ts`, registered as `filingClerk`. It prints the path. Edit that file; do not make a second one.
- `luca describe <yourHelper>` reads the JSDoc of this project's own helpers from their source. Run it after you write a helper to see what another agent will see. `luca introspect` writes the same data to `features/introspection.generated.ts` for commit.
- For a check longer than one line, write a script and run it with `luca run check.ts`. Print results with `JSON.stringify`, so you see the data and not the methods of an object.
- In the shell, run one command per call. Chains with `&&` or `;`, shell variables and heredocs are often refused.
- Change files with your edit and write tools only. Never patch a file with a `python3`, `sed` or heredoc script: when the shell refuses that call, the edit is lost and no error tells you so.
- To read JSON output or list a folder, use `luca eval` with `container.feature('fs')` (`readJsonAsync`, `walkAsync`), not Python.
- A server you start for a check must stop before the step ends. Start it in the background with your own tool for that, and stop it the same way.

## Learn only what the task needs

Read [.claude/skills/luca-framework/SKILL.md](.claude/skills/luca-framework/SKILL.md) for the execution contract, task-to-example routes, and development workflow. Framework detail lives there, not in this file. The tutorials named below are in `.claude/skills/luca-framework/references/tutorials/`.

- Find a capability: `luca describe --query "what I need to do" --limit 4`.
- Inspect a helper or one member: `luca describe fs`, `luca describe fs.readFile`.
- Before creating a helper, look for an existing composition; then use `luca scaffold <type> --tutorial`.

## Project layout and portability

`commands/` contains CLI actions; `features/`, `clients/`, and `servers/` contain helpers; `selectors/` contains cached queries; `endpoints/` contains HTTP routes; `public/` supplies static web assets.

Write helpers so they depend only on the container. A file from `features/` or `commands/` then works when you copy it into another Luca project.

A folder with this layout is also a plugin. Put or symlink it at `~/.luca/plugins/<name>` and list the name in `LUCA_PLUGINS` in `.env`. An optional `luca.plugin.ts` exports `attach(container, { pluginDir })` for assets outside the standard folders.

## Startup and command lookup

Every `luca <command>` run does these steps in order:

1. Runs `main(container)` from `~/.luca/luca.cli.ts`, if that file exists.
2. Loads the plugins named in `LUCA_PLUGINS`.
3. Runs `main(container)` from this project's `luca.cli.ts`.
4. Discovers this project's `commands/`, `features/`, `clients/`, `servers/`, `endpoints/`, and `selectors/`.
5. Discovers `~/.luca/commands`, `features`, `clients`, `servers`, and `selectors`.
6. Runs the named command. A file name instead of a command runs as `luca run <file>`.

So a command or helper can come from the binary, a plugin, this project, or `~/.luca`. When this project does not define one that works, look in those places. `luca` alone lists commands grouped by source.

`luca.cli.ts` is the project's startup hook. `main()` runs before every command, server, and assistant, so put setup there that all of them need: create database tables, register model providers or extra assistant folders, load a plugin, add names to the `luca eval` scope with `container.addContext()`. It runs on every invocation, so keep it fast. Code that embeds Luca as a package gets none of these steps and must call `container.helpers.discoverAll()` itself.

## Serving HTTP

`luca serve` starts an Express server, mounts each file in `endpoints/` as a route, and serves `public/`. An endpoint file exports a `path`, handlers named for HTTP methods (`get`, `post`, `export { del as delete }` for DELETE), and optional zod schemas (`getSchema`, `postSchema`) that validate requests and feed the OpenAPI spec. `--watch` reloads handlers on change. See `07-endpoints.md`.

Use `luca serve --setup <file>` when the server needs more than routes and static files, but `serve` should still own the port, endpoints, and static files. Typical cases: auth or other middleware, a WebSocket server beside Express, shared handles for endpoints. The module can export `before(app, server)` (ahead of CORS and static files), `middleware` (mounted before endpoints), `create(app, server)`, `beforeStart(options, server)`, and a default function that gets the server after endpoints mount. See `25-express-websocket-sidecar.md`. Write a custom server command only when `--setup` cannot do the job.

## Assistants and model routing

`assistants/<name>/CORE.md` is an assistant's system prompt, with optional `tools.ts` and `hooks.ts`. `luca chat <name>` runs it. See `12-assistants.md`.

`assistants/options.yml` changes assistants without editing them. Later layers win: CORE.md frontmatter, then `defaults:` (every assistant), then `<name>:` (one assistant), then options passed in code, then `beforeAssistantCreated()` in `assistants/hooks.ts`. The file can also hide an assistant with `disabled` and carry your own settings under `config:`. Unknown top-level keys are dropped with a warning.

If this project pulls assistants from a plugin or from `~/.luca/assistants`, set their options for this project alone under `<name>:` in the same file. `preloadDocs` is a good way to inject project context: list this project's docs under `lucaArchitect:`, for example, and the Luca Desktop assistant reads them in every conversation here. Those paths resolve against the project root.

An assistant names its model provider with `provider:`. Provider profiles come from built-in presets (`openai`, `anthropic`, `local`, `ollama`, `lmstudio`), then `~/.luca/model-providers.yml`, then the `providers:` section of `assistants/options.yml`, then code in `luca.cli.ts`. The later source wins. With no provider set, Luca picks in this order:

1. `LUCA_DEFAULT_PROVIDER`
2. `default:` in those two files
3. `openai`, if `OPENAI_API_KEY` is set
4. `local`, if `luca setup` installed a model
5. `anthropic`, if `ANTHROPIC_API_KEY` is set
6. the first custom profile whose auth is satisfied

Keep unused keys commented out in `.env`: a placeholder key still selects that provider, and then every call fails auth. `luca describe modelProviders` has the full contract.

## docs/ is a database

`docs/` is a contentbase collection: markdown files with YAML frontmatter. Each file is a record of a model from `docs/models.ts`, which gives the model a folder prefix and a zod schema for the frontmatter. `container.docs` loads, validates, and queries the records.

Adopt it when the project needs records that people and agents both read and edit: plans, tasks, notes, specs, content. The records stay plain text in git, and the schema keeps them consistent. Learn it from `docs/README.md`, `luca describe contentDb`, `11-contentbase.md`, and `24-state-in-markdown.md`.

## Luca Desktop

Some users work in Luca Desktop, a keyboard-first app for a Luca project. Any page this project serves can open there as a tile. Load `/_luca/desktop/kit.css` and `/_luca/desktop/kit.js` in a page built for those users so it takes the app's theme and keys. See `31-luca-desktop-pages.md`.

## This file

Project conventions belong here. `CLAUDE.md` only imports this file, so every coding agent reads the same instructions. After a Luca upgrade, `luca bootstrap --update-skill` replaces the whole skill folder and does not change this file. Keep nothing of your own inside the skill folder.

## Git strategy

Roll on main. Commit only your changes, with messages explaining why.
