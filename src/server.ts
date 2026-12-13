import type { NodeContainer } from './node/container.js'
import { Helper } from './helper.js'
import { Registry } from './registry.js'
import { z } from 'zod'
import { ServerStateSchema, ServerOptionsSchema, ServerEventsSchema } from './schemas/base.js'

export type ServerState = z.infer<typeof ServerStateSchema>
export type ServerOptions = z.infer<typeof ServerOptionsSchema>

export type StartOptions = {
  port?: number;
  host?: string;
}

export type ServerFactory = <T extends keyof AvailableServers>(
      key: T,
      options?: ConstructorParameters<AvailableServers[T]>[0]
) => NonNullable<InstanceType<AvailableServers[T]>>

export interface ServersInterface {
  servers: ServersRegistry;
  server: ServerFactory
}

export interface AvailableServers {}

export class Server<T extends ServerState = ServerState, K extends ServerOptions = ServerOptions> extends Helper<T, K> {
    // annotated with z.ZodObject<any> (like Feature) so subclasses can override
    // with extended/defaulted shapes without tripping TS2417 static-side checks
    static override stateSchema: z.ZodObject<any> = ServerStateSchema
    static override optionsSchema: z.ZodObject<any> = ServerOptionsSchema
    static override eventsSchema: z.ZodObject<any> = ServerEventsSchema

    /** Self-register a Server subclass from a static initialization block. */
    static register: (SubClass: abstract new (options: any, context: any) => Server<any, any>, id?: string) => abstract new (options: any, context: any) => Server<any, any>

    override get initialState() : T {
      return ({
        port: this.options.port || 3000,
        listening: false,
        configured: false,
        stopped: false
      } as unknown) as T
    }

    override get options() : K {
      return {
        port: 3000,
        host: '0.0.0.0',
        ...this._options,
      }
    }

    static attach(container: NodeContainer & ServersInterface) {
      container.servers = servers

      Object.assign(container, {
        server<T extends keyof AvailableServers>(
          id: T,
          options?: ConstructorParameters<AvailableServers[T]>[0]
        ): NonNullable<InstanceType<AvailableServers[T]>> {
          const BaseClass = servers.lookup(id) as AvailableServers[T]

          return container.createHelperInstance({
            cache: helperCache,
            type: 'server',
            id: String(id),
            BaseClass,
            options,
            fallbackName: String(id),
          }) as NonNullable<InstanceType<AvailableServers[T]>>
        }
      })

      container.registerHelperType('servers', 'server')

      return container
    }

    override get container() : NodeContainer {
        return super.container as NodeContainer
    }

    /** Async functions passed to `.use()` before `start()` — drained in `start()`. */
    _pendingPlugins: Promise<void>[] = []

    /**
     * Register a setup function against this server. The function receives the
     * server instance and can configure it however it likes.
     *
     * - If the server hasn't started yet, async return values are queued and
     *   awaited when `start()` is called.
     * - If the server is already listening, the function is fire-and-forget.
     * - Always returns `this` synchronously for chaining.
     *
     * @example
     * ```typescript
     * server
     *   .use((s) => s.app.use(cors()))
     *   .use(async (s) => { await loadRoutes(s) })
     * await server.start()
     * ```
     */
    use(fn: (server: this) => void | Promise<void>): this {
      const result = fn(this)
      if (result && typeof (result as any).then === 'function') {
        if (!this.isListening) {
          this._pendingPlugins.push(result as Promise<void>)
        }
      }
      return this
    }

    /** Drain all pending `.use()` promises. Subclasses should call this at the top of `start()`. */
    protected async _drainPendingPlugins() {
      if (this._pendingPlugins.length) {
        await Promise.all(this._pendingPlugins)
        this._pendingPlugins = []
      }
    }

    get isListening() {
      return !!this.state.get('listening')
    }

    get isConfigured() {
      return !!this.state.get('configured')
    }

    get isStopped() {
      return !!this.state.get('stopped')
    }

    /** The port this server will bind to. Reads from state first (set by start() or configure()), then constructor options, then defaults to 3000. */
    get port() {
      return this.state.get('port') || this.options.port || 3000
    }

    /** @internal Port explicitly passed to start() at runtime — tracked so configure() can tell an explicit request apart from the default. */
    protected _runtimePort?: number

    /**
     * The port explicitly requested by the caller — via constructor options or
     * a start({ port }) override — or `undefined` when no port was specified
     * and configure() is free to auto-select an open one.
     */
    get requestedPort(): number | undefined {
      return this._runtimePort ?? (this._options as any)?.port
    }

    async stop() {
      if(this.isStopped) {
        return this
      }

      this.state.set('stopped', true)

      return this
    }

    /**
     * Start the server. Runtime options override constructor options and update state
     * so that `server.port` always reflects the actual listening port.
     *
     * @param options - Optional runtime overrides for port and host
     */
    async start(options?: StartOptions) {
      if(this.isListening) {
        return this
      }

      await this._drainPendingPlugins()

      if (options?.port) {
        this._runtimePort = options.port
        this.state.set('port', options.port)
      }

      this.state.set('listening', true)

      return this
    }

    /**
     * Resolve the port to bind. When no port was explicitly requested, a busy
     * default port auto-drifts to the next open one and a `portChanged` event
     * is emitted with the requested and selected ports. When the caller DID
     * explicitly request a port (constructor option or start({ port })) and it
     * is busy, this throws an EADDRINUSE-style Error (`error.code ===
     * 'EADDRINUSE'`, `error.port` set) instead of silently binding elsewhere.
     *
     * @returns This server, with `state.port` set to the resolved port
     * @throws Error with `code: 'EADDRINUSE'` when an explicitly requested port is busy
     *
     * @example
     * ```typescript
     * const server = container.server('websocket', { port: 9350 })
     * try {
     *   await server.start()
     * } catch (err) {
     *   if (err.code === 'EADDRINUSE') console.error(`port ${err.port} is busy`)
     * }
     * ```
     */
    async configure() {
      const requested = this.port
      const port = await this.container.networking.findOpenPort(requested)

      if (port !== requested) {
        if (this.requestedPort) {
          const error: any = new Error(
            `listen EADDRINUSE: address already in use :::${requested} — port ${requested} was explicitly requested but something is already bound to it. Stop the other process, or omit the port to auto-select an open one.`
          )
          error.code = 'EADDRINUSE'
          error.port = requested
          throw error
        }

        this.state.set('port', port)
        this.emit('portChanged', requested, port)
      }

      this.state.set('configured', true)

      return this
    }
}

export class ServersRegistry extends Registry<Server<any>> {
  override scope = "servers"
  override baseClass = Server
}

export const servers = new ServersRegistry()

export const helperCache = new Map()

/**
 * Self-register a Server subclass from a static initialization block.
 * IMPORTANT: Place the static block AFTER all static override declarations
 * so schemas, envVars, and other metadata are set before interceptRegistration fires.
 *
 * @example
 * ```typescript
 * export class ExpressServer extends Server {
 *   static override stateSchema = ServerStateSchema
 *   static override optionsSchema = ExpressServerOptionsSchema
 *   static { Server.register(this, 'express') }  // must come last
 * }
 * ```
 */
Server.register = function registerServer(
  SubClass: abstract new (options: any, context: any) => Server<any, any>,
  id?: string,
) {
  const registryId = id ?? SubClass.name[0]!.toLowerCase() + SubClass.name.slice(1)

  // Auto-set shortcut if not explicitly overridden on this class
  if (!Object.getOwnPropertyDescriptor(SubClass, 'shortcut')?.value ||
      (SubClass as any).shortcut === 'unspecified') {
    ;(SubClass as any).shortcut = `servers.${registryId}` as const
  }

  // Register in the servers registry (interceptRegistration sees all statics above)
  servers.register(registryId, SubClass as any)

  // Generate default attach() if not explicitly overridden on this class
  if (!Object.getOwnPropertyDescriptor(SubClass, 'attach')) {
    ;(SubClass as any).attach = (container: any) => {
      servers.register(registryId, SubClass as any)
      return container
    }
  }

  return SubClass
}
