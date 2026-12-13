import { Helper } from './helper.js';
import { Registry } from './registry.js'
import type { ContainerContext } from './container.js'
import { kebabCase, camelCase } from 'lodash-es'
import type { YAML } from './node/features/yaml.js';
import { z } from 'zod'
import { FeatureStateSchema, FeatureOptionsSchema, FeatureEventsSchema } from './schemas/base.js'

/**
 * Use module augmentation to register features, the same way you would register
 * them at runtime.  This will help developers get autocomplete etc.
*/
export interface AvailableFeatures {
    yaml: typeof YAML
}

export type FeatureOptions = z.infer<typeof FeatureOptionsSchema>
export type FeatureState = z.infer<typeof FeatureStateSchema>

export abstract class Feature<T extends FeatureState = FeatureState, K extends FeatureOptions = FeatureOptions> extends Helper<T, K> {
    // Annotated as ZodObject<any> so subclasses may assign schemas of any shape
    // (a bare initializer narrows the static type and breaks subclasses whose
    // schemas don't structurally extend the base schema)
    static override stateSchema: z.ZodObject<any> = FeatureStateSchema
    static override optionsSchema: z.ZodObject<any> = FeatureOptionsSchema
    static override eventsSchema: z.ZodObject<any> = FeatureEventsSchema

    /** Self-register a Feature subclass from a static initialization block. */
    static register: (SubClass: abstract new (options: any, context: any) => Feature<any, any>, id?: string) => abstract new (options: any, context: any) => Feature<any, any>

    override get shortcut() {
        return (this.constructor as any).shortcut as string
    }

    get isEnabled() {
        return this.state.get('enabled')
    }    
   
    constructor(options: K, context: ContainerContext) {
        super(options, context)

        if(typeof context.container !== 'object') {
            console.error(this, options, context)
            throw new Error('You should not instantiate a feature directly. Use container.feature() instead.')
        }


        if(options?.enable) {
          this.enable()
        }
    }

    /** 
     * For features where there only needs to be a single instance, you
     * can use this method to attach the feature to the container.
    */
    protected attachToContainer() {
        Object.defineProperty(this.container, this.shortcut.split('.').pop()!, {
            get: () => this,
            configurable: true,
            enumerable: true,
        })        
    }

    async enable(options: any = {}) : Promise<this> {
        this.attachToContainer()
        this.emit('enabled')
        this.state.set('enabled', true)
        
        this.container.emit('featureEnabled', this.shortcut, this)

        return this
    }
}

export class FeaturesRegistry extends Registry<Feature<any, any>> {
    override scope = "features"
    override baseClass = Feature as any
}

export const features = new FeaturesRegistry()

/**
 * Self-register a Feature subclass from a static initialization block.
 * IMPORTANT: Place the static block AFTER all static override declarations
 * so schemas, envVars, and other metadata are set before interceptRegistration fires.
 *
 * @example
 * ```typescript
 * export default class DNS extends Feature<DnsState, DnsOptions> {
 *   static override stateSchema = DnsStateSchema
 *   static override optionsSchema = DnsOptionsSchema
 *   static { Feature.register(this, 'dns') }  // must come last
 * }
 * ```
 */
Feature.register = function registerFeature(
  SubClass: abstract new (options: any, context: any) => Feature<any, any>,
  id?: string,
) {
  const registryId = id ?? SubClass.name[0]!.toLowerCase() + SubClass.name.slice(1)

  // Auto-set shortcut if not explicitly overridden on this class
  if (!Object.getOwnPropertyDescriptor(SubClass, 'shortcut')?.value ||
      (SubClass as any).shortcut === 'unspecified') {
    ;(SubClass as any).shortcut = `features.${registryId}` as const
  }

  // Register in the features registry (interceptRegistration sees all statics above)
  features.register(registryId, SubClass as any)

  // Generate default attach() if not explicitly overridden on this class
  if (!Object.getOwnPropertyDescriptor(SubClass, 'attach')) {
    ;(SubClass as any).attach = (container: any) => {
      features.register(registryId, SubClass as any)
      return container
    }
  }

  return SubClass
}