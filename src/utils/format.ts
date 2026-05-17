import { spawnSync } from 'node:child_process';

export function formatGo(source: string): string {
  const result = spawnSync('gofmt', [], {
    input: source,
    encoding: 'utf8',
    timeout: 2000,
    maxBuffer: 2 * 1024 * 1024
  });
  if (result.error) return source;
  if (result.status === 0 && result.stdout) return result.stdout;
  return source;
}
