import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  dedupeGeneratedTypeStubs,
  inferPackageName,
  transpileSource,
  writeGoModuleArtifacts,
  writeOutput,
} from '../../src/codegen';

jest.setTimeout(60000);

function collectSourceFiles(dirOrFile: string): string[] {
  const abs = path.resolve(dirOrFile);
  const stat = fs.statSync(abs);
  if (stat.isFile()) return [abs];

  const files: string[] = [];
  for (const entry of fs.readdirSync(abs)) {
    const next = path.join(abs, entry);
    const nextStat = fs.statSync(next);
    if (nextStat.isDirectory()) {
      files.push(...collectSourceFiles(next));
      continue;
    }
    if (/\.(ts|js|java)$/.test(next)) files.push(next);
  }

  return files;
}

function transpileDirectory(inputDir: string, outputDir: string): void {
  const absInput = path.resolve(inputDir);
  const files = collectSourceFiles(absInput);
  const generatedFiles: string[] = [];
  const generatedSources: string[] = [];

  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const rel = path.relative(absInput, file).replace(/\.(ts|js|java)$/, '.go');
    const goCode = transpileSource(file, source, {
      lang: file.endsWith('.java') ? 'java' : 'typescript',
      emitMain: false,
      packageName: inferPackageName(rel, 'main'),
    });
    const outFile = path.join(outputDir, rel);
    writeOutput(goCode, outFile);
    generatedFiles.push(outFile);
    generatedSources.push(goCode);
  }

  dedupeGeneratedTypeStubs(generatedFiles);
  writeGoModuleArtifacts(outputDir, generatedSources);
}

/**
 * Transpiles a single source file into its own isolated temp directory and
 * returns the directory path so the caller can run `go build`.
 */
function transpileSingleFile(
  sourcePath: string,
  lang: 'typescript' | 'java' | 'javascript' = 'typescript',
): string {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglotshift-single-'));
  const absSource = path.resolve(sourcePath);
  const source = fs.readFileSync(absSource, 'utf8');
  const goCode = transpileSource(absSource, source, { lang, emitMain: true });
  writeOutput(goCode, outDir);
  writeGoModuleArtifacts(outDir, [goCode]);
  return outDir;
}

function assertGoBuilds(outputDir: string): void {
  const result = spawnSync('go', ['build', './...'], {
    cwd: outputDir,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024,
  });

  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || 'go build failed');
  }
}

const hasGo = spawnSync('go', ['version'], {
  encoding: 'utf8',
  timeout: 5000,
}).status === 0;

const goBuildTest = hasGo ? test : test.skip;

// ---------------------------------------------------------------------------
// Directory-level compile tests (all fixtures as one package)
// ---------------------------------------------------------------------------
describe('generated Go build integration — directory level', () => {
  goBuildTest('JS fixture directory transpiles into a buildable Go module', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglotshift-js-build-'));
    transpileDirectory('tests/fixtures/js', outDir);
    assertGoBuilds(outDir);
  });

  goBuildTest('Java fixture directory transpiles into a buildable Go module', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglotshift-java-build-'));
    transpileDirectory('tests/fixtures/java', outDir);
    assertGoBuilds(outDir);
  });
});

// ---------------------------------------------------------------------------
// Per-fixture compile tests (each file standalone)
// ---------------------------------------------------------------------------
describe('generated Go build integration — per fixture', () => {
  goBuildTest('simple_types.ts compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/js/simple_types.ts');
    assertGoBuilds(outDir);
  });

  goBuildTest('functions.ts compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/js/functions.ts');
    assertGoBuilds(outDir);
  });

  goBuildTest('async_basic.ts compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/js/async_basic.ts');
    assertGoBuilds(outDir);
  });

  goBuildTest('async_promise_all.ts compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/js/async_promise_all.ts');
    assertGoBuilds(outDir);
  });

  goBuildTest('classes.ts compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/js/classes.ts');
    assertGoBuilds(outDir);
  });

  goBuildTest('mixed.ts compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/js/mixed.ts');
    assertGoBuilds(outDir);
  });

  goBuildTest('SimpleService.java compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/java/SimpleService.java', 'java');
    assertGoBuilds(outDir);
  });

  goBuildTest('ThreadPoolExample.java compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/java/ThreadPoolExample.java', 'java');
    assertGoBuilds(outDir);
  });

  goBuildTest('express_route.ts (gin) compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/js/express_route.ts');
    assertGoBuilds(outDir);
  });

  goBuildTest('SpringController.java (gin) compiles standalone', () => {
    const outDir = transpileSingleFile('tests/fixtures/java/SpringController.java', 'java');
    assertGoBuilds(outDir);
  });
});

// ---------------------------------------------------------------------------
// Specific pattern compile tests (inline source → Go build)
// ---------------------------------------------------------------------------
describe('generated Go build integration — specific patterns', () => {
  /**
   * Transpiles an inline source string, writes it to a temp dir, and asserts
   * that the result compiles with `go build`.
   */
  function buildInline(
    source: string,
    lang: 'typescript' | 'java' | 'javascript' = 'typescript',
  ): void {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglotshift-inline-'));
    const goCode = transpileSource('inline.ts', source, { lang, emitMain: true });
    writeOutput(goCode, outDir);
    writeGoModuleArtifacts(outDir, [goCode]);
    assertGoBuilds(outDir);
  }

  goBuildTest('nullable union type T | null produces compilable pointer return', () => {
    buildInline(`
class Repo {
  find(id: string): string | null {
    return null;
  }
}
class UserSvc {
  private repo: Repo;
  constructor(repo: Repo) { this.repo = repo; }
  async getUser(id: string): Promise<string | null> {
    return this.repo.find(id);
  }
}
`);
  });

  goBuildTest('Promise<void> async method produces compilable error return', () => {
    buildInline(`
class Store {
  delete(id: string): void {}
}
class AdminSvc {
  private store: Store;
  constructor(store: Store) { this.store = store; }
  async remove(id: string): Promise<void> {
    await this.store.delete(id);
  }
}
`);
  });

  goBuildTest('async function with Promise.all produces compilable WaitGroup pattern', () => {
    buildInline(`
async function fetchAll(): Promise<[string[], number[]]> {
  const [names, ids] = await Promise.all([getNames(), getIds()]);
  return [names, ids];
}
`);
  });

  goBuildTest('simple sync class with multiple methods compiles', () => {
    buildInline(`
class Counter {
  private count: number;
  constructor(count: number) { this.count = count; }
  increment(): number { return this.count; }
  reset(): void {}
}
`);
  });

  goBuildTest('Java plain class with literal string return compiles', () => {
    buildInline(`
public class Greeter {
  public String hello(String name) {
    return "hello";
  }
}
`, 'java');
  });
});
