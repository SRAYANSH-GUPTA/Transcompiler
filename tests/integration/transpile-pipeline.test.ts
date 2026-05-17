import fs from 'node:fs';
import path from 'node:path';
import { transpileSource } from '../../src/codegen';

describe('transpile pipeline integration', () => {
  test('async_basic maps fetch/text to net/http + io', () => {
    const file = path.resolve('tests/fixtures/js/async_basic.ts');
    const source = fs.readFileSync(file, 'utf8');
    const out = transpileSource(file, source, { lang: 'typescript', dryRun: true });
    expect(out).toContain('"net/http"');
    expect(out).toContain('"io"');
    expect(out).toContain('http.Get(url)');
    expect(out).toContain('io.ReadAll(response.Body)');
  });

  test('mixed maps process.env to os.Getenv', () => {
    const file = path.resolve('tests/fixtures/js/mixed.ts');
    const source = fs.readFileSync(file, 'utf8');
    const out = transpileSource(file, source, { lang: 'typescript', dryRun: true });
    expect(out).toContain('"os"');
    expect(out).toContain('os.Getenv("NODE_ENV")');
  });

  test('non-async fs mapping uses helper functions', () => {
    const source = 'const data = fs.readFile(path);\nconst err = fs.writeFile(path, data);\n';
    const out = transpileSource('inline.ts', source, { lang: 'typescript', dryRun: true });
    expect(out).toContain('func mustReadFile(path string) string');
    expect(out).toContain('func mustWriteFile(path string, data interface{}) error');
    expect(out).toContain('mustReadFile(path)');
    expect(out).toContain('mustWriteFile(path, data)');
  });

  test('CommonJS fs aliases resolve to helper functions without bogus require vars', () => {
    const source = [
      "const filePath = 'settings.json';",
      "const fileSystem = require('fs');",
      'const data = fileSystem.readFile(filePath);',
      'const err = fileSystem.writeFile(filePath, data);',
      '',
    ].join('\n');
    const out = transpileSource('commonjs_fs.js', source, { lang: 'javascript', dryRun: true });
    expect(out).toContain('mustReadFile(filePath)');
    expect(out).toContain('mustWriteFile(filePath, data)');
    expect(out).not.toContain('var fileSystem = nil');
  });

  test('destructured fs aliases resolve inside async functions', () => {
    const source = [
      "const { readFile, writeFile } = require('fs/promises');",
      '',
      'async function cloneConfig(sourcePath, targetPath) {',
      "  const raw = await readFile(sourcePath, 'utf8');",
      '  await writeFile(targetPath, raw);',
      '  return raw;',
      '}',
      '',
    ].join('\n');
    const out = transpileSource('commonjs_async.js', source, { lang: 'javascript', dryRun: true });
    expect(out).toContain('os.ReadFile(sourcePath)');
    expect(out).toContain('os.WriteFile(targetPath, []byte(raw), 0o644)');
    expect(out).not.toContain('func readFile(');
    expect(out).not.toContain('func writeFile(');
  });

  test('async Promise.all maps to waitgroup concurrency pattern', () => {
    const file = path.resolve('tests/fixtures/js/async_promise_all.ts');
    const source = fs.readFileSync(file, 'utf8');
    const out = transpileSource(file, source, { lang: 'typescript', dryRun: true });
    expect(out).toContain('"sync"');
    expect(out).toContain('var wg sync.WaitGroup');
    expect(out).toContain('go func() {');
    expect(out).toContain('if len(errs) > 0 { return nil, nil, errs[0] }');
    expect(out).toContain('var users []User');
    expect(out).toContain('var orders []Order');
  });
});
