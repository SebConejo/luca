import container from 'luca/web'
import type { FeatureState } from 'luca/feature'

export type Todo = { id: number; title: string; done: boolean }

type TodoStoreState = FeatureState & {
  todos?: Todo[]
  isLive?: boolean
  error?: string
}

// Gives container.feature('todoStore') and useFeature('todoStore') their type.
declare module 'luca' {
  interface AvailableFeatures {
    todoStore: typeof TodoStore
  }
}

const { Feature } = container

/**
 * The browser's copy of the board. It loads and saves over REST, and takes
 * pushes from the WebSocket. It has no React code: public/index.html has the
 * same class without types, with a plain DOM view.
 */
export class TodoStore extends Feature<TodoStoreState> {
  static { Feature.register(this, 'todoStore') }

  get todos() { return this.state.get('todos') || [] }
  get isLive() { return !!this.state.get('isLive') }
  get error() { return this.state.get('error') }
  private get api() { return container.client('rest', { baseURL: '/api' }) }

  async start() {
    await this.load()

    const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
    const live = container.client('websocket', { baseURL: `${scheme}://${location.host}/live`, reconnect: true })
    live.on('open', () => this.state.set('isLive', true))
    live.on('close', () => this.state.set('isLive', false))
    live.on('message', (message: { type?: string; todos?: Todo[] }) => {
      if (message.type === 'todos') this.state.set('todos', message.todos)
    })
    live.connect().catch(() => {})   // `reconnect` keeps trying
  }

  async load() {
    const todos = await this.request<Todo[]>(this.api.get('/todos'))
    if (todos) this.state.set('todos', todos)
  }

  add(title: string) { return this.change(this.api.post('/todos', { title })) }
  setDone(id: number, done: boolean) { return this.change(this.api.patch(`/todos/${id}`, { done })) }
  remove(id: number) { return this.change(this.api.delete(`/todos/${id}`)) }

  // The server pushes the new list to every page, this one included.
  // Without a live connection, ask for it.
  private async change(pending: Promise<any>) {
    const result = await this.request(pending)
    if (result && !this.isLive) await this.load()
    return !!result
  }

  // The rest client returns a failure as a value. It does not throw.
  private async request<T>(pending: Promise<any>): Promise<T | undefined> {
    const result = await pending
    const failed = result?.name === 'AxiosError'
    this.state.set('error', failed ? result.message : undefined)
    return failed ? undefined : result
  }
}
