import { z } from 'zod'
import { Feature, FeatureEventsSchema, FeatureOptionsSchema, FeatureStateSchema } from 'luca'

declare module 'luca' {
  interface AvailableFeatures {
    todoBoard: typeof TodoBoard
  }
}

const TodoSchema = z.object({
  id: z.number().describe('Row id'),
  title: z.string().describe('What to do'),
  done: z.boolean().describe('Whether it is finished'),
})
export type Todo = z.infer<typeof TodoSchema>

const TodoBoardStateSchema = FeatureStateSchema.extend({
  todos: z.array(TodoSchema).default([]).describe('Every todo, oldest first'),
})
type TodoBoardState = z.infer<typeof TodoBoardStateSchema>

const TodoBoardOptionsSchema = FeatureOptionsSchema.extend({
  path: z.string().default('data/todos.sqlite').describe('Where to keep the sqlite file, relative to the project'),
})
type TodoBoardOptions = z.infer<typeof TodoBoardOptionsSchema>

const TodoBoardEventsSchema = FeatureEventsSchema.extend({
  changed: z.tuple([z.array(TodoSchema).describe('Every todo after the change')]).describe('Emitted after a todo is added, updated or removed'),
})

/**
 * The todo list, saved in sqlite and mirrored in observable state.
 *
 * It does not know about HTTP or WebSockets. The endpoints call its methods,
 * and luca.serve.ts listens for `changed`. A command, a script or an assistant
 * can use it the same way.
 *
 * @example
 * ```typescript
 * const board = container.feature('todoBoard')
 * await board.open()
 * board.on('changed', (todos) => console.log(todos.length))
 * await board.add('Write the docs')
 * ```
 */
export class TodoBoard extends Feature<TodoBoardState, TodoBoardOptions> {
  static override shortcut = 'features.todoBoard' as const
  static override stateSchema = TodoBoardStateSchema
  static override optionsSchema = TodoBoardOptionsSchema
  static override eventsSchema = TodoBoardEventsSchema
  static { Feature.register(this, 'todoBoard') }

  /** Every todo, oldest first. */
  get todos(): Todo[] {
    return this.state.get('todos') || []
  }

  private get db() {
    return this.container.feature('sqlite', { path: this.container.paths.resolve(this.options.path) })
  }

  /** Create the database if it is missing, and load the todos. Call this once, before the other methods. */
  async open(): Promise<this> {
    const { fs, paths } = this.container
    fs.ensureFolder(paths.dirname(paths.resolve(this.options.path)))
    await this.db.execute('CREATE TABLE IF NOT EXISTS todos (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)')
    await this.reload()
    return this
  }

  /**
   * Add a todo.
   * @param title - What to do
   * @returns The new todo
   */
  async add(title: string): Promise<Todo> {
    const { lastInsertRowid } = await this.db.execute('INSERT INTO todos (title) VALUES (?)', [title])
    await this.saved()
    return this.find(Number(lastInsertRowid))!
  }

  /**
   * Change the title, the done flag, or both.
   * @param id - The todo to change
   * @param changes - The new values
   * @returns The changed todo, or undefined when there is no such id
   */
  async update(id: number, changes: { title?: string; done?: boolean }): Promise<Todo | undefined> {
    const todo = this.find(id)
    if (!todo) return undefined
    const next = { ...todo, ...changes }
    await this.db.execute('UPDATE todos SET title = ?, done = ? WHERE id = ?', [next.title, next.done ? 1 : 0, id])
    await this.saved()
    return this.find(id)
  }

  /**
   * Remove a todo.
   * @param id - The todo to remove
   * @returns Whether there was one to remove
   */
  async remove(id: number): Promise<boolean> {
    if (!this.find(id)) return false
    await this.db.execute('DELETE FROM todos WHERE id = ?', [id])
    await this.saved()
    return true
  }

  private find(id: number): Todo | undefined {
    return this.todos.find((todo) => todo.id === id)
  }

  private async reload() {
    const rows = await this.db.query<{ id: number; title: string; done: number }>('SELECT id, title, done FROM todos ORDER BY id')
    this.state.set('todos', rows.map((row) => ({ ...row, done: row.done === 1 })))
  }

  private async saved() {
    await this.reload()
    this.emit('changed', this.todos)
  }
}

export default TodoBoard
