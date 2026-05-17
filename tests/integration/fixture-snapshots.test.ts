import fs from 'node:fs';
import path from 'node:path';
import { transpileSource } from '../../src/codegen';

describe('fixture snapshots', () => {
  const fixtures = [
    'simple_types',
    'functions',
    'async_basic',
    'async_promise_all',
    'classes',
    'express_route',
    'mixed'
  ];

  for (const name of fixtures) {
    test(`${name}.ts matches expected go output`, () => {
      const input = path.resolve(`tests/fixtures/js/${name}.ts`);
      const expected = path.resolve(`tests/fixtures/js/${name}.expected.go`);
      const source = fs.readFileSync(input, 'utf8');
      const want = fs.readFileSync(expected, 'utf8');
      const got = transpileSource(input, source, { lang: 'typescript', dryRun: true });
      expect(got.trimEnd()).toBe(want.trimEnd());
    });
  }

  test('commonjs_fs.js matches expected go output', () => {
    const input = path.resolve('tests/fixtures/js/commonjs_fs.js');
    const expected = path.resolve('tests/fixtures/js/commonjs_fs.expected.go');
    const source = fs.readFileSync(input, 'utf8');
    const want = fs.readFileSync(expected, 'utf8');
    const got = transpileSource(input, source, { lang: 'javascript', dryRun: true });
    expect(got.trimEnd()).toBe(want.trimEnd());
  });

  test('SpringController.java matches expected go output', () => {
    const input = path.resolve('tests/fixtures/java/SpringController.java');
    const expected = path.resolve('tests/fixtures/java/SpringController.expected.go');
    const source = fs.readFileSync(input, 'utf8');
    const want = fs.readFileSync(expected, 'utf8');
    const got = transpileSource(input, source, { lang: 'java', dryRun: true });
    expect(got.trimEnd()).toBe(want.trimEnd());
  });

  test('SimpleService.java matches expected go output', () => {
    const input = path.resolve('tests/fixtures/java/SimpleService.java');
    const expected = path.resolve('tests/fixtures/java/SimpleService.expected.go');
    const source = fs.readFileSync(input, 'utf8');
    const want = fs.readFileSync(expected, 'utf8');
    const got = transpileSource(input, source, { lang: 'java', dryRun: true });
    expect(got.trimEnd()).toBe(want.trimEnd());
  });

  test('ThreadPoolExample.java matches expected go output', () => {
    const input = path.resolve('tests/fixtures/java/ThreadPoolExample.java');
    const expected = path.resolve('tests/fixtures/java/ThreadPoolExample.expected.go');
    const source = fs.readFileSync(input, 'utf8');
    const want = fs.readFileSync(expected, 'utf8');
    const got = transpileSource(input, source, { lang: 'java', dryRun: true });
    expect(got.trimEnd()).toBe(want.trimEnd());
  });
});
