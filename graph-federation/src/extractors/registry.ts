import type { ExtractorPlugin } from './types.js';
import { configEnvExtractor } from './config/index.js';
import { javaSpringExtractor } from './java/index.js';
import { pythonFastapiExtractor } from './python/index.js';
import { typescriptNestExtractor } from './typescript/index.js';

const plugins = new Map<string, ExtractorPlugin>();

export function registerExtractor(plugin: ExtractorPlugin): void {
  plugins.set(plugin.id, plugin);
}

export function getExtractor(id: string): ExtractorPlugin | undefined {
  return plugins.get(id);
}

export function listExtractors(): ExtractorPlugin[] {
  return [...plugins.values()];
}

registerExtractor(pythonFastapiExtractor);
registerExtractor(typescriptNestExtractor);
registerExtractor(javaSpringExtractor);
registerExtractor(configEnvExtractor);
