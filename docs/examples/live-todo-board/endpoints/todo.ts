import { z } from 'zod'
import { HttpError, type EndpointContext } from 'luca'

export const path = '/api/todos/:id'
export const description = 'Change or remove one todo'

// Route params are strings, so coerce the id.
const id = z.coerce.number().int().describe('The todo id')

export const patchSchema = z.object({
  id,
  title: z.string().trim().min(1).max(200).optional().describe('A new title'),
  done: z.boolean().optional().describe('Whether it is finished'),
})

export async function patch({ id, ...changes }: z.infer<typeof patchSchema>, { container }: EndpointContext) {
  const todo = await container.feature('todoBoard').update(id, changes)
  if (!todo) throw new HttpError(404, `No todo ${id}`)
  return todo
}

export const deleteSchema = z.object({ id })

async function del({ id }: z.infer<typeof deleteSchema>, { container }: EndpointContext) {
  if (!await container.feature('todoBoard').remove(id)) throw new HttpError(404, `No todo ${id}`)
  return { removed: id }
}

// `delete` is a reserved word, so export it under that name.
export { del as delete }
