import type { ExpressServer } from 'luca'

/**
 * `luca serve` loads this file on its own. The default export runs after the
 * endpoints mount and before the server listens.
 *
 * It connects the board to a WebSocket on the same port as the pages and the
 * API, so a page needs no second port and no CORS.
 */
export default async function setup(server: ExpressServer) {
  const container = server.container as any

  // Same name and options, same instance: the endpoints get this board too.
  const board = container.feature('todoBoard')
  await board.open()

  const live = container.server('websocket', { server, path: '/live' })

  // Send the whole list, not a diff. A page that missed messages while it was
  // offline is correct again as soon as it reconnects.
  live.on('connection', (socket: any) => live.send(socket, { type: 'todos', todos: board.todos }))
  board.on('changed', (todos: any) => live.broadcast({ type: 'todos', todos }))

  await live.start()
}
