/**
 * Emits go.mod and go.sum files for the transpiled output.
 *
 * go.sum contains placeholder checksums.  When the user runs `go mod tidy`
 * in the output directory, Go will replace these with real hashes.
 */

export interface GoModOptions {
  moduleName: string;
  goVersion?: string;
  /** Additional dependencies to include, e.g. from detected imports */
  deps?: Array<{ module: string; version: string }>;
}

const DEFAULT_GO_VERSION = '1.21';

/** Standard dependencies injected when detected in output */
const KNOWN_DEPS: Record<string, string> = {
  'github.com/gin-gonic/gin': 'v1.9.1',
  'github.com/google/uuid': 'v1.6.0',
  'github.com/golang-jwt/jwt/v5': 'v5.2.0',
  'github.com/go-gorm/gorm': 'v1.25.7',
  'github.com/lib/pq': 'v1.10.9',
  'github.com/go-sql-driver/mysql': 'v1.7.1',
  'github.com/redis/go-redis/v9': 'v9.4.0',
  'go.uber.org/zap': 'v1.27.0',
  'github.com/stretchr/testify': 'v1.9.0',
  'github.com/gin-contrib/cors': 'v1.5.0',
  'github.com/gorilla/websocket': 'v1.5.1',
  'github.com/fsnotify/fsnotify': 'v1.7.0',
  'github.com/go-playground/validator/v10': 'v10.19.0',
};

export function emitGoMod(moduleName: string, extraDeps: Array<{ module: string; version: string }> = []): string {
  const lines = [`module ${moduleName}`, '', `go ${DEFAULT_GO_VERSION}`, ''];

  const allDeps = [...extraDeps];
  if (allDeps.length > 0) {
    lines.push('require (');
    for (const d of allDeps) {
      lines.push(`\t${d.module} ${d.version}`);
    }
    lines.push(')', '');
  }

  return lines.join('\n');
}

/**
 * Detects which known Go modules are imported in the generated Go source,
 * and returns their version entries.
 */
export function detectDeps(goSource: string): Array<{ module: string; version: string }> {
  const deps: Array<{ module: string; version: string }> = [];
  for (const [mod, ver] of Object.entries(KNOWN_DEPS)) {
    if (goSource.includes(mod)) {
      deps.push({ module: mod, version: ver });
    }
  }
  return deps;
}

export function emitGoSum(): string {
  return '';
}
