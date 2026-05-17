import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCLI } from '../../src/cli';

function captureStdout(run: () => Promise<void>): Promise<string> {
  const originalWrite = process.stdout.write.bind(process.stdout);
  let output = '';

  process.stdout.write = ((chunk: string | Uint8Array) => {
    output += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stdout.write;

  return run().then(
    () => output,
    (error) => {
      throw error;
    }
  ).finally(() => {
    process.stdout.write = originalWrite;
  });
}

describe('cli fallback behavior', () => {
  test('transpile emits a MANUAL stub for parse failures instead of crashing', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglotshift-cli-'));
    const input = path.join(tempDir, 'broken.ts');
    fs.writeFileSync(input, 'const =\n');

    const stdout = await captureStdout(() =>
      runCLI(['node', 'polyglotshift', 'transpile', input, '--dry-run'])
    );

    expect(stdout).toContain(`// FILE: ${path.relative(process.cwd(), input)}`);
    expect(stdout).toContain('package main');
    expect(stdout).toContain('// [polyglotshift] MANUAL: parse failure');
  });

  test('transpile emits a MANUAL stub for unsupported constructs', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglotshift-cli-'));
    const input = path.join(tempDir, 'eval.ts');
    fs.writeFileSync(input, 'const result = eval("1 + 1");\n');

    const stdout = await captureStdout(() =>
      runCLI(['node', 'polyglotshift', 'transpile', input, '--dry-run'])
    );

    expect(stdout).toContain('// [polyglotshift] MANUAL: eval() used');
  });
});
