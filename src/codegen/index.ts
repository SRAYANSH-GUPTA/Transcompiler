import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { transformJSToIR } from '../transformer/js';
import { transformJavaToIR } from '../transformer/java';
import { ClassificationLevel } from '../ir/types';
import { emitGoFromIR } from './ir-emitter';
import { emitGoMod, emitGoSum, detectDeps } from './gomod';
import { formatGo } from '../utils/format';
import { collectGoSourceFiles } from '../utils/files';

export interface TranspileOptions {
  lang?: 'javascript' | 'typescript' | 'java';
  dryRun?: boolean;
  output?: string;
  goModule?: string;
  emitMain?: boolean;
  packageName?: string;
}

export function emitReviewStub(
  level: Extract<ClassificationLevel, 'ASSISTED' | 'MANUAL'>,
  reason?: string,
  opts: Pick<TranspileOptions, 'emitMain' | 'packageName'> = {}
): string {
  const packageName = opts.packageName ?? 'main';
  const message = (reason ?? 'review needed').replace(/\s+/g, ' ').trim();
  const lines = [
    `package ${packageName}`,
    '',
    `// [polyglotshift] ${level}: ${message}`,
  ];

  if (opts.emitMain ?? true) {
    lines.push('func main() {}');
  }

  lines.push('');
  return lines.join('\n');
}

export function transpileSource(inputPath: string, source: string, opts: TranspileOptions): string {
  const lang = opts.lang ?? (inputPath.endsWith('.java') ? 'java' : 'typescript');
  const ir = lang === 'java' ? transformJavaToIR(source) : transformJSToIR(source);
  return emitGoFromIR(ir, {
    emitMain: opts.emitMain,
    packageName: opts.packageName,
  });
}

export function writeOutput(
  goCode: string,
  outputPath: string,
  goModule = 'github.com/yourorg/yourservice'
): void {
  const formatted = formatGo(goCode);
  const abs = path.resolve(outputPath);

  if (abs.endsWith('.go')) {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, formatted);
    return;
  }

  fs.mkdirSync(abs, { recursive: true });
  fs.writeFileSync(path.join(abs, 'main.go'), formatted);

  const deps = detectDeps(goCode);
  fs.writeFileSync(path.join(abs, 'go.mod'), emitGoMod(goModule, deps));
  fs.writeFileSync(path.join(abs, 'go.sum'), emitGoSum());
}

export function normalizePackageName(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^[^a-zA-Z_]+/, '')
    .toLowerCase();
  return cleaned || 'transpiled';
}

export function inferPackageName(relativeOutputPath: string, configuredPackage = 'main'): string {
  const dir = path.dirname(relativeOutputPath);
  if (dir === '.') {
    return configuredPackage === 'main'
      ? 'transpiled'
      : normalizePackageName(configuredPackage);
  }

  return normalizePackageName(path.basename(dir));
}

export function writeGoModuleArtifacts(
  outputDir: string,
  goSources: string[],
  goModule = 'github.com/yourorg/yourservice'
): void {
  const deps = goSources.flatMap((source) => detectDeps(source));
  const deduped = Array.from(
    new Map(deps.map((dep) => [dep.module, dep])).values()
  );

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'go.mod'), emitGoMod(goModule, deduped));
  fs.writeFileSync(path.join(outputDir, 'go.sum'), emitGoSum());

  const tidy = spawnSync('go', ['mod', 'tidy'], {
    cwd: outputDir,
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 2 * 1024 * 1024,
  });

  if (tidy.error || tidy.status !== 0) {
    return;
  }
}

export function refreshGoModuleArtifactsFromOutput(
  outputDir: string,
  goModule = 'github.com/yourorg/yourservice'
): void {
  const goSources = collectGoSourceFiles(outputDir).map((filePath) => fs.readFileSync(filePath, 'utf8'));
  writeGoModuleArtifacts(outputDir, goSources, goModule);
}

export function dedupeGeneratedTypeStubs(filePaths: string[]): void {
  const seen = new Set<string>();
  const stubPattern = /^type\s+([A-Z][A-Za-z0-9_]*)\s+struct\s*\{\s*\}$/;

  for (const filePath of filePaths) {
    const source = fs.readFileSync(filePath, 'utf8');
    const lines = source.split('\n');
    const nextLines: string[] = [];

    for (const line of lines) {
      const match = line.trim().match(stubPattern);
      if (!match) {
        nextLines.push(line);
        continue;
      }

      const typeName = match[1];
      if (seen.has(typeName)) {
        continue;
      }

      seen.add(typeName);
      nextLines.push(line);
    }

    fs.writeFileSync(filePath, formatGo(nextLines.join('\n')));
  }
}
