---
title: "Browser: Reactive UIs with No Build Step"
tags:
  - browser
  - esm
  - web
  - frontend
  - react
  - reactive
  - no-build
---
# Browser: Reactive UIs with No Build Step

[Tutorial 20](./20-browser-esm.md) showed you can import Luca from esm.sh and use features in the browser. This tutorial goes one step further: **build a complete, reactive front-end application** — the kind with live-updating panels, streaming data, and real state — with **no bundler, no `npm install`, no build step, and no framework lock-in.**

The whole thing rests on three ideas. Learn them once and you can build any UI this way.

## The three ideas

1. **esm.sh means no build.** Any npm package (React, Preact, marked, chart.js…) is importable as a URL. The browser's native ES module loader does the rest. There is no `package.json` for the front-end, no Webpack, no Vite, nothing to compile. You write an `.html` file and serve it.

2. **A Luca feature is a reactive store.** Every feature already has observable state (`this.state.get/set`) and an event bus (`this.emit/.on/.off`). That is *exactly* what a front-end store is. You don't need Redux, Zustand, or Context — the container gives you one for free, and it's the same API you use on the server.

3. **The view subscribes to the store's state.** Every helper emits `stateChange` when its state changes. Whatever renders the DOM — plain JavaScript, React, Preact, Vue — listens for that and re-reads state. The store never knows about the view. That decoupling is the whole pattern.

Everything below is an elaboration of those three ideas.

## Prove the mechanism with plain DOM

Before any framework, here is the entire pattern in ~20 lines. A feature holds state; a render function listens for `stateChange` and repaints. Save as `public/index.html`:

```html
<!DOCTYPE html>
<html>
<body>
  <button id="dec">−</button>
  <span id="value">0</span>
  <button id="inc">+</button>

  <script type="module">
    import container from "https://esm.sh/luca/web"
    const { Feature } = container

    class Counter extends Feature {
      static shortcut = 'features.counter'
      static { Feature.register(this, 'counter') }

      get value() { return this.state.get('value') || 0 }
      bump(by) { this.state.set('value', this.value + by) }   // emits 'stateChange'
    }

    const counter = container.feature('counter')

    // The view: re-read state whenever the store changes.
    const render = () => { document.getElementById('value').textContent = counter.value }
    counter.on('stateChange', render)
    render()

    document.getElementById('inc').onclick = () => counter.bump(1)
    document.getElementById('dec').onclick = () => counter.bump(-1)
  </script>
</body>
</html>
```

Serve it:

```shell
luca serve
```

`luca serve` serves `public/` as static files (and `endpoints/` as an API — more on that below). Open the URL, click the buttons. **No build step ran.** The feature is the store; `stateChange` is the signal; `render` is the subscriber. That is the pattern. React just makes the `render` half nicer.

## Add React from a URL

You do not install React. You import it. Luca ships its React hooks as `luca/react`, and they load from the CDN too. `React.createElement` (aliased to `e`) replaces JSX, so there's no compile step — this is plain JavaScript the browser runs directly.

Put an import map in the page before any module script:

```html
<script type="importmap">
{ "imports": {
  "react": "https://esm.sh/react@18.3.1",
  "react-dom/client": "https://esm.sh/react-dom@18.3.1/client?external=react",
  "luca/web": "https://esm.sh/luca@3.34.1/web",
  "luca/react": "https://esm.sh/luca@3.34.1/react?external=react"
}}
</script>
```

> **The one React footgun:** react-dom and the Luca hooks must use the *same* React instance as your components. `?external=react` makes them resolve `react` through the import map. Without it, each can bring its own React, and you get "Invalid hook call" or a provider that its hooks cannot see.

The counter, now in React. Put `<div id="root"></div>` in the page, and reuse the `Counter` class from above:

```html
<script type="module">
  import React from "react"
  import { createRoot } from "react-dom/client"
  import container from "luca/web"
  import { useStateValue } from "luca/react"

  const e = React.createElement

  // ...the Counter class from the plain-DOM version goes here, unchanged
  const counter = container.feature('counter')

  function CounterApp() {
    const value = useStateValue(counter, 'value') ?? 0   // re-render when 'value' changes
    return e('div', null,
      e('button', { onClick: () => counter.bump(-1) }, '−'),
      e('span', { style: { margin: '0 1rem' } }, value),
      e('button', { onClick: () => counter.bump(1) }, '+'),
    )
  }

  createRoot(document.getElementById('root')).render(e(CounterApp))
</script>
```

The feature is unchanged from the plain-DOM version. Only the subscriber changed. **The store has no idea React exists** — which is why you could swap in Preact or Vue without touching it.

## The hooks

| Hook | Use it for |
| --- | --- |
| `useStateValue(helper, key)` | One state value |
| `useContainerState(helper?)` | The whole state. Without an argument, the container's own |
| `useStateVersion(helper?)` | Re-render on any change, when you read through the helper's getters |
| `useEvent(helper, event, handler)` | Domain events, with cleanup |

`useHelperState(helper)` returns `[snapshot, setState]`. Prefer the feature's own methods for changes, so validation and side effects stay in one place. `useContainer()` and `useFeature(name, options)` read the container from a provider, so wrap the app in `<ContainerProvider container={container}>` before you use them. `useFeature` options apply when the feature is created; they are not a reactive setter.

### With a package build

When your application installs Luca and React, the imports are the same and you can write JSX. Install the exact React version Luca depends on (`npm view luca dependencies.react`): another version gives `luca/react` its own copy, and every hook fails with "Invalid hook call".

```tsx skip
import container from 'luca/web'
import { ContainerProvider, useContainerState } from 'luca/react'

function Counter() {
  const state = useContainerState<{ count?: number }>()
  return <button onClick={() => container.state.set('count', (state.count ?? 0) + 1)}>
    {state.count ?? 0}
  </button>
}

export default function App() {
  return <ContainerProvider container={container}><Counter /></ContainerProvider>
}
```

## Scale up: the Api / Store / App layers

A counter fits in one feature. A real app — one that fetches data, holds it, and coordinates actions — is clearest as **three features**, each with one job:

| Layer | Responsibility | Never does |
| --- | --- | --- |
| **Api** | Talk to the backend (`fetch`, websocket, SSE). Returns plain data. | Hold state, know about the UI |
| **Store** | Hold in-memory state. Expose getters and the methods that change it. | Make network calls |
| **App** | Orchestrate: call Api, push results into Store, expose high-level actions (`start()`, `refresh()`). | Render |

```js
class Api extends Feature {
  static shortcut = 'features.api'
  static { Feature.register(this, 'api') }
  get rest() { return this.container.client('rest', { baseURL: '/api' }) }
  async loadTodos() {
    const todos = await this.rest.get('/todos')         // returns parsed JSON directly
    // The client returns failures instead of throwing them, so check what came back.
    if (!Array.isArray(todos)) throw new Error(todos?.message ?? 'Unexpected response from /api/todos')
    return todos
  }
}

class Store extends Feature {
  static shortcut = 'features.store'
  static { Feature.register(this, 'store') }
  get todos() { return this.state.get('todos') || [] }
  setTodos(todos) { this.state.set('todos', todos) }
}

class App extends Feature {
  static shortcut = 'features.app'
  static { Feature.register(this, 'app') }
  get api() { return this.container.feature('api') }
  get store() { return this.container.feature('store') }

  async start() {
    this.state.set('loading', true)
    this.state.set('error', undefined)
    try {
      this.store.setTodos(await this.api.loadTodos())
    } catch (err) {
      this.state.set('error', err.message)
    }
    this.state.set('loading', false)
  }

  // One atomic read for the view — no scattered getters, no stale closures.
  snapshot() {
    return {
      loading: this.state.get('loading'),
      error: this.state.get('error'),
      todos: this.store.todos,
    }
  }
}
```

Features compose through the container (`this.container.feature('api')`) — the same way server-side features depend on each other. The **`snapshot()` idiom** is worth adopting: the component makes one call and reads a single plain object, instead of pulling from several getters that might drift out of sync mid-render.

```js
// import { useStateVersion } from "luca/react"
function TodoApp() {
  const app = container.feature('app')
  const store = container.feature('store')
  useStateVersion(app)                      // subscribe to both
  useStateVersion(store)

  const { loading, error, todos } = app.snapshot()
  if (loading) return e('p', null, 'Loading…')
  if (error) return e('p', { style: { color: 'red' } }, error)
  return e('ul', null, todos.map((t) => e('li', { key: t.id }, t.title)))
}

const app = container.feature('app')
createRoot(document.getElementById('root')).render(e(TodoApp))
app.start()                                 // kick off the initial load
```

## The backend half: `endpoints/` + `luca serve`

`luca serve` serves your static `public/` **and** file-based routes from `endpoints/` on the *same origin*. Same origin means the browser makes no cross-origin request, so **there's no CORS to configure** — the Api layer just fetches `/api/...`.

```ts
// endpoints/todos.ts  →  GET /api/todos
import type { EndpointContext } from 'luca'

export const path = '/api/todos'

// In memory to keep the example short. ctx.container is the full node
// container, so this could read from container.feature('sqlite') instead.
const todos = [
  { id: 1, title: 'Write the docs' },
  { id: 2, title: 'Run the docs' },
]

// Handlers are (params, ctx). Return a value — it's serialized to JSON.
export async function get(_params: any, _ctx: EndpointContext) {
  return todos
}
```

```shell
luca serve --watch        # hot-reloads endpoints on change
```

Your browser has the *web* container (no `fs`, `git`, `proc`); your endpoints have the *node* container (everything). The REST client is the bridge between them. See [Endpoints](./07-endpoints.md) and [Servers](./06-servers.md) for the full API.

## Live updates

Live data needs nothing new — the transport pushes into the Store, the Store's state changes, the view repaints. Pick the transport that fits:

- **Polling** — simplest. An `App` timer calls `refresh()` every few seconds.
- **WebSocket** — `container.client('websocket', { baseURL: 'ws://localhost:8081', reconnect: true })`, then `await socket.connect()`; `socket.on('message', …)` pushes into the Store. Needs Luca 3.34.1 or newer, see [Tutorial 20](./20-browser-esm.md#websocket-client).
- **Server-Sent Events** — for one-way streams (LLM tokens, build logs). Read `res.body.getReader()` and dispatch each `data:` line into the Store. When parsing SSE by hand, keep the trailing partial line in a buffer across chunks (`buffer = lines.pop()`), or you'll drop events split across a network boundary.

In every case the view code is identical — it only ever knows about the Store's state.

## Gotchas

- **Pin versions; esm.sh caches hard.** Use `https://esm.sh/luca@3.34.1/web`, not bare `luca/web`, for anything you want to be stable. `npm view luca version` prints the current one.
- **One React, one container.** Keep every URL in the import map and import by name everywhere. Two different `luca/web` URLs on one page give you two containers with separate state.
- **A wrong API path can look like a success.** With the SPA fallback on, `GET /api/typo` returns `index.html` with status 200, so the REST client hands you a string of HTML. Check the shape of the response, as `loadTodos()` does.
- **`?dev` while developing.** `https://esm.sh/react@18.3.1?dev` gives readable errors and warnings; drop it in production.
- **Change state with `state.set()`, not in place.** `this.todos.push(todo)` changes the array but notifies nobody. Use `state.set('todos', [...this.todos, todo])`.
- **Web container ≠ node container.** No `fs`/`git`/`proc` in the browser. Anything node-only goes behind an endpoint.
- **SPA routing.** When you serve only `public/` (no explicit `--static-dir`), `luca serve` enables history fallback so client-side routes resolve to `index.html`.

## It's framework-agnostic

Nothing above is React-specific except the hooks and `createElement`. The store is a plain Luca feature. Swap the view layer freely:

- **Vanilla DOM** — the first example; a `render()` function on `stateChange`.
- **Preact** — the same components; import from `https://esm.sh/preact@10/compat` and point `react` at it in the import map.
- **Vue / Svelte / lit** — subscribe their reactivity primitive to the feature's `stateChange` event.

The durable skill is the pattern — *a feature is your reactive store; the view subscribes to its state* — not any one library.

## What's Next

- [Live todo board](https://github.com/soederpop/luca/tree/main/docs/examples/live-todo-board) — a complete app: one backend, REST and WebSocket on one port, and both a single-file page and a React frontend
- [Browser: Import Luca from esm.sh](./20-browser-esm.md) — the feature/state/event basics this builds on
- [Endpoints](./07-endpoints.md) — file-based API routes served by `luca serve`
- [Servers](./06-servers.md) — the Express server, static serving, and CORS options
- [State and Events](./05-state-and-events.md) — the state machine and event bus, in depth
- [Creating Features](./10-creating-features.md) — full feature anatomy (schemas, lifecycle, events)
