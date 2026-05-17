import fs from 'node:fs';

export interface PolyglotShiftConfig {
  input: string;
  output: string;
  language: 'javascript' | 'typescript' | 'java';
  goPackage: string;
  goModule: string;
  httpFramework: 'gin' | 'nethttp';
  aiAssist: boolean;
  anthropicApiKey?: string;
  excludePatterns: string[];
  customMappings: Record<string, string>;
}

const defaults: PolyglotShiftConfig = {
  input: './src',
  output: './go-output',
  language: 'typescript',
  goPackage: 'main',
  goModule: 'github.com/yourorg/yourservice',
  httpFramework: 'gin',
  aiAssist: false,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  excludePatterns: ['**/*.test.ts', '**/node_modules/**'],
  customMappings: {}
};

export function loadConfig(path = 'polyglotshift.config.json'): PolyglotShiftConfig {
  if (!fs.existsSync(path)) return defaults;
  const parsed = JSON.parse(fs.readFileSync(path, 'utf8')) as Partial<PolyglotShiftConfig>;
  return { ...defaults, ...parsed };
}
