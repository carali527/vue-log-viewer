import type { InjectionKey } from 'vue'
import type { GeneratorParams } from '@/core/generatorParams'
import type { LogSource } from './logSource'
import { WorkerSource } from './workerSource'

export interface GeneratorSource extends LogSource {
  configure(params: GeneratorParams): void
}

export type GeneratorSourceFactory = (params: GeneratorParams) => GeneratorSource

export const defaultGeneratorSourceFactory: GeneratorSourceFactory = (params) =>
  new WorkerSource(params)

/** 讓測試可以提供不需要真正 Web Worker 的來源。 */
export const GENERATOR_SOURCE_FACTORY: InjectionKey<GeneratorSourceFactory> = Symbol(
  'generator-source-factory',
)
