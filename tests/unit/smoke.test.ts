import { transformJSToGo } from '../../src/transformer/js';

test('simple typed const is transformed', () => {
  const out = transformJSToGo('const port: number = 8080;');
  expect(out).toContain('const port int = 8080');
});

test('process.env mapping uses os.Getenv', () => {
  const out = transformJSToGo('const env = process.env.NODE_ENV;');
  expect(out).toContain('os.Getenv("NODE_ENV")');
});

test('json mapping injects helpers', () => {
  const out = transformJSToGo('const s = JSON.stringify({a: "b"}); const o = JSON.parse(s);');
  expect(out).toContain('mustJSONMarshal');
  expect(out).toContain('mustJSONParse');
  expect(out).toContain('"encoding/json"');
});

test('fs mapping injects read/write helpers', () => {
  const out = transformJSToGo('const data = fs.readFile(path); const err = fs.writeFile(path, data);');
  expect(out).toContain('mustReadFile');
  expect(out).toContain('mustWriteFile');
});
