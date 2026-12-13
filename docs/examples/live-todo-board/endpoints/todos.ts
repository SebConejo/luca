import { z } from 'zod'
import type { EndpointContext } from 'luca'

export const path = '/api/todos'
export const description = 'List and add todos'

export async function get(_params: unknown, { container }: EndpointContext) {
  return container.feature('todoBoard').todos
}

// A body that does not match answers 400, and the handler never runs.
export const postSchema = z.object({
  title: z.string().trim().min(1).max(200).describe('What to do'),
})

export async function post({ title }: z.infer<typeof postSchema>, { container }: EndpointContext) {
  return container.feature('todoBoard').add(title)
}
