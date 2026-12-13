# Live todo board

One Luca backend and two frontends. Open both pages and change a todo in one: the other follows.

- `features/todoBoard.ts` holds the todos. It saves them in sqlite and emits `changed`. It knows nothing about HTTP.
- `endpoints/` is the REST API. Each handler is one call to the feature.
- `luca.serve.ts` adds a WebSocket at `/live`, on the same port, and pushes the list when the feature emits `changed`.
- `public/index.html` is the whole first frontend: one file, `luca/web` from a CDN, plain DOM, no build.
- `react/` is the second frontend: the same store with types, and the `luca/react` hooks.

## Run it

The single-file page needs only the `luca` binary:

```sh
cd docs/examples/live-todo-board
luca serve
```

Open http://localhost:3000 in two tabs.

The React page needs a build, once, and again after you change it:

```sh
bun install
bun run build
luca serve
```

Open http://localhost:3000/react/.

## How the two sides talk

```
 page                                     luca serve
 ────                                     ──────────
 store.add(title) ── POST /api/todos ──▶  endpoint ──▶ todoBoard.add()
                                                           │ emits 'changed'
 store.state.todos ◀── WebSocket /live ── luca.serve.ts ◀──┘
   │ state changes                        (to every page)
   ▼
 the view renders
```

A container runs on each side. The server's container lives as long as the process, so every request and every page shares one `todoBoard`. The browser's container lives as long as the page: each tab has its own, and a reload starts a new one. Nothing is shared between them except the messages above.

## Choices worth copying

- **Writes go over REST, and pushes come over the WebSocket.** A write gets a status code and an error you can show. The push then updates every page the same way, the one that wrote included.
- **The push is the whole list.** It costs more bytes than a diff, but a page that was offline is correct after one message. Send diffs only when the list is too big for this.
- **The server sends the list on connect.** So a reconnect needs no special code.
- **The store has no view code.** That is why the same class works with plain DOM and with React.
- **Text being typed stays in the form.** It is not shared state. A failed save keeps it.

## Know before you deploy

- There is no login. Anyone who can reach the port can change the list. `luca serve` listens on every network interface unless you pass `--host 127.0.0.1`.
- Keep `react` and `react-dom` at the exact version Luca depends on (19.2.4). Another version installs a second React, and every hook fails with "Invalid hook call".
- Use Luca 3.34.1 or newer. In older versions the browser client does not reconnect by itself, and 3.34.0 has no web build on npm.

`test/live-todo-board.test.ts` runs this folder with both pages open in a headless browser.
