---
title: "Browser: Import Luca from esm.sh"
tags:
  - browser
  - esm
  - web
  - quickstart
  - cdn
---
# Browser: Import Luca from esm.sh

You can use Luca in any browser environment — no bundler, no build step. Import it from [esm.sh](https://esm.sh) and you get the singleton container on `window.luca`, ready to go. All the same APIs apply.

## Basic Setup

```html
<script type="module">
  import "https://esm.sh/luca/web"

  const container = window.luca
  console.log(container.uuid) // unique container ID
  console.log(container.features.available) // ['assetLoader', 'speech', 'voice', 'vault', 'vm', ...]
</script>
```

The import triggers module evaluation, which creates the `WebContainer` singleton and attaches it to `window.luca`. That's it.

**One container per page load.** Each tab has its own container, and a reload makes a new one with a new `uuid` and empty state. Everything on the page that imports the same URL shares it.

If you prefer a named import:

```html
<script type="module">
  import container from "https://esm.sh/luca/web"
  // container === window.luca
</script>
```

## Using Features

Once you have the container, features work exactly like they do on the server — lazy-loaded via `container.feature()`.

```html
<script type="module">
  import "https://esm.sh/luca/web"
  const { luca: container } = window

  // Load a script from a CDN
  const assetLoader = container.feature('assetLoader')
  await assetLoader.loadScript('https://cdn.jsdelivr.net/npm/chart.js')

  // Load a stylesheet (a static method on the class)
  await assetLoader.constructor.loadStylesheet('https://cdn.jsdelivr.net/npm/water.css@2/out/water.css')

  // Text-to-speech
  const speech = container.feature('speech')
  speech.say('Hello from Luca')

  // Voice recognition. Throws in browsers without webkitSpeechRecognition (Firefox).
  const voice = container.feature('voice')
  voice.on('result', ({ finalTranscript }) => console.log('Heard:', finalTranscript))
  voice.start()
</script>
```

## State and Events

The container is a state machine and event bus. This works identically to the server.

```html
<script type="module">
  import container from "https://esm.sh/luca/web"

  // The listener receives the whole current state
  container.on('stateChange', (state) => {
    console.log('State is now:', state)
  })
  container.state.set('ready', true)

  // Feature-level state and events
  const voice = container.feature('voice')
  voice.on('stateChange', (state) => {
    document.getElementById('status').textContent = state.listening ? 'Listening...' : 'Idle'
  })
</script>
```

## REST Client

Make HTTP requests with the built-in REST client. Methods return parsed JSON directly.

```html
<script type="module">
  import container from "https://esm.sh/luca/web"

  const api = container.client('rest', { baseURL: 'https://jsonplaceholder.typicode.com' })
  const posts = await api.get('/posts')
  console.log(posts) // array of post objects, not a Response wrapper
</script>
```

Failed requests are **returned, not thrown**, so `try/catch` does not see them. Check the shape of what you get back.

## WebSocket Client

Connect to a Luca WebSocket server (`container.server('websocket', { json: true })`). It is the same client you use in node:

```html
<script type="module">
  import container from "https://esm.sh/luca/web"

  const socket = container.client('websocket', {
    baseURL: 'ws://localhost:3000',
    reconnect: true,
  })
  socket.on('message', (data) => console.log('Received:', data))
  await socket.connect()
  await socket.send({ type: 'hello' })

  // ask() waits for the server's handler to call message.reply(...)
  const user = await socket.ask('getUser', { id: 42 })
</script>
```

**This needs Luca newer than 3.34.0.** In 3.34.0 and older, the browser client ignored `reconnect` and sent `{ id, data: { type: 'hello' } }` instead of `{ type: 'hello' }`. A server that must accept old pages has to unwrap `data`.

## Extending: Custom Features

The container exposes the `Feature` class directly, so you can create your own features without any additional imports.

```html
<script type="module">
  import container from "https://esm.sh/luca/web"

  const { Feature } = container

  class Theme extends Feature {
    static shortcut = 'features.theme'
    static { Feature.register(this, 'theme') }

    get current() {
      return this.state.get('mode') || 'light'
    }

    toggle() {
      const next = this.current === 'light' ? 'dark' : 'light'
      this.state.set('mode', next)
      document.documentElement.setAttribute('data-theme', next)
      this.emit('themeChanged', { mode: next })
    }
  }

  const theme = container.feature('theme')
  theme.on('themeChanged', ({ mode }) => console.log('Theme:', mode))
  theme.toggle() // => Theme: dark
</script>
```

## Utilities

The container's built-in utilities are available in the browser too.

```html
<script type="module">
  import container from "https://esm.sh/luca/web"

  // UUID generation
  const id = container.utils.uuid()

  // Lodash helpers
  const { groupBy, keyBy, pick } = container.utils.lodash

  // String utilities
  const { camelCase, kebabCase } = container.utils.stringUtils
</script>
```

## Full Example: A Minimal App

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Luca Browser Demo</title>
</head>
<body>
  <h1>Luca Browser Demo</h1>
  <button id="speak">Speak</button>
  <button id="theme">Toggle Theme</button>
  <pre id="output"></pre>

  <script type="module">
    import container from "https://esm.sh/luca/web"

    const log = (msg) => {
      document.getElementById('output').textContent += msg + '\n'
    }

    // Load a stylesheet
    const assets = container.feature('assetLoader')
    await assets.constructor.loadStylesheet('https://cdn.jsdelivr.net/npm/water.css@2/out/water.css')

    // Custom feature
    const { Feature } = container

    class Theme extends Feature {
      static shortcut = 'features.theme'
      static { Feature.register(this, 'theme') }

      toggle() {
        const next = (this.state.get('mode') || 'light') === 'light' ? 'dark' : 'light'
        this.state.set('mode', next)
        document.documentElement.style.colorScheme = next
        this.emit('themeChanged', { mode: next })
      }
    }

    const theme = container.feature('theme')
    theme.on('themeChanged', ({ mode }) => log(`Theme: ${mode}`))

    // Speech
    const speech = container.feature('speech')

    document.getElementById('speak').onclick = () => speech.say('Hello from Luca')
    document.getElementById('theme').onclick = () => theme.toggle()

    log(`Container ID: ${container.uuid}`)
    log(`Features: ${container.features.available.join(', ')}`)
  </script>
</body>
</html>
```

Save this as an HTML file, open it in a browser, and everything works — no npm, no bundler, no build step.

## Gotchas

- **`/web` is a prebuilt bundle.** The `luca/web` entry ships as a self-contained ESM artifact (`dist/browser.mjs`) with zod compiled in — esm.sh serves it as-is, so you don't need (and shouldn't add) `?bundle`. Versions up to 3.16.x pointed at raw TypeScript source that esm.sh compiled on the fly, which broke intermittently — pin a newer version if you hit `Class extends value undefined` or `z.looseObject is not a function`.
- **Skip 3.34.0.** Its npm package has no web build, so `https://esm.sh/luca@3.34.0/web` is an empty module and `container` is `null`.
- **esm.sh caches aggressively.** Pin a version if you need stability: `https://esm.sh/luca@3.33.0/web`
- **Browser features only.** The web container doesn't include node-specific features like `fs`, `git`, `proc`, or `docker`. If you need server features, run Luca on the server and connect via the REST or WebSocket clients.
- **Use one URL for the runtime.** The browser treats `https://esm.sh/luca/web` and `https://esm.sh/luca@3.33.0/web` as two modules, so a page that imports both gets two containers, and the last one to load takes `window.luca`. Put the URL in one import map.
- **`window.luca` is the singleton.** Don't call `createContainer()` — it just warns and returns the same instance. If you need isolation, use `container.subcontainer()`.
- **CORS applies.** REST client requests from the browser are subject to browser CORS rules. Your API must send the right headers.

## What's Next

- [State and Events](./05-state-and-events.md) — deep dive into the state machine and event bus (works identically in the browser)
- [Creating Features](./10-creating-features.md) — full anatomy of a feature with schemas, state, and events
- [Clients](./09-clients.md) — REST and WebSocket client APIs
