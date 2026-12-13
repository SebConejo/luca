import { useState, type FormEvent } from 'react'
import { useFeature, useStateValue } from 'luca/react'
import type { Todo } from './todoStore'

export function App() {
  const store = useFeature('todoStore')
  const todos = useStateValue<Todo[]>(store, 'todos') ?? []
  const isLive = useStateValue<boolean>(store, 'isLive')
  const error = useStateValue<string>(store, 'error')

  return (
    <>
      <h1>Live todo board</h1>
      <p>
        <span id="status" role="status">{isLive ? 'Live' : 'Offline'}</span>. Open this page twice to
        see it sync, or try the <a href="/">single-file version</a>.
      </p>
      <AddTodo />
      <p id="error" role="alert">{error}</p>
      <ul id="todos">
        {todos.map((todo) => <TodoRow key={todo.id} todo={todo} />)}
      </ul>
    </>
  )
}

function AddTodo() {
  const store = useFeature('todoStore')
  // What someone is typing belongs to this form, so it stays out of the store.
  const [title, setTitle] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await store.add(title)) setTitle('')
  }

  return (
    <form id="add" onSubmit={submit}>
      <input
        id="title" aria-label="New todo" placeholder="What needs doing?" maxLength={200} required autoFocus
        value={title} onChange={(event) => setTitle(event.target.value)}
      />
      <button>Add</button>
    </form>
  )
}

function TodoRow({ todo }: { todo: Todo }) {
  const store = useFeature('todoStore')
  return (
    <li className={todo.done ? 'done' : ''}>
      <label>
        <input type="checkbox" checked={todo.done} onChange={(event) => store.setDone(todo.id, event.target.checked)} />
        {' '}<span>{todo.title}</span>
      </label>
      <button aria-label={`Remove ${todo.title}`} onClick={() => store.remove(todo.id)}>Remove</button>
    </li>
  )
}
