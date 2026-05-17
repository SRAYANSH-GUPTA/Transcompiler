import { DependencyGraph } from '../analyzer/dependency-graph';

export interface ShimEntry {
  originalPackage: string;
  goAlternative: string;
  effort: 'low' | 'medium' | 'high';
  notes?: string;
}

/** Known npm package → Go equivalent mapping */
const NPM_SHIMS: Record<string, Omit<ShimEntry, 'originalPackage'>> = {
  express: { goAlternative: 'github.com/gin-gonic/gin', effort: 'medium', notes: 'Replace app.get/post/... with r.GET/POST/...' },
  fastify: { goAlternative: 'github.com/gin-gonic/gin', effort: 'medium', notes: 'Replace fastify routes with Gin routes' },
  koa: { goAlternative: 'github.com/gin-gonic/gin', effort: 'medium', notes: 'Replace Koa middleware with Gin middleware' },
  hapi: { goAlternative: 'github.com/gin-gonic/gin', effort: 'high', notes: 'Replace Hapi plugins with Gin handlers' },
  axios: { goAlternative: 'net/http (stdlib)', effort: 'low', notes: 'Use http.Get/Post, or github.com/go-resty/resty' },
  'node-fetch': { goAlternative: 'net/http (stdlib)', effort: 'low', notes: 'Use http.Get/Post' },
  got: { goAlternative: 'net/http (stdlib)', effort: 'low', notes: 'Use http.Get/Post' },
  superagent: { goAlternative: 'net/http (stdlib)', effort: 'low', notes: 'Use http.Get/Post' },
  lodash: { goAlternative: 'stdlib (manual)', effort: 'low', notes: 'Most lodash functions have stdlib equivalents; use for loops' },
  'lodash.get': { goAlternative: 'direct field access or map lookup', effort: 'low' },
  underscore: { goAlternative: 'stdlib (manual)', effort: 'low', notes: 'Use for loops and stdlib' },
  moment: { goAlternative: 'time (stdlib)', effort: 'low', notes: 'Use time.Time, time.Parse, time.Format' },
  'date-fns': { goAlternative: 'time (stdlib)', effort: 'low', notes: 'Use time.Time utilities' },
  dayjs: { goAlternative: 'time (stdlib)', effort: 'low' },
  uuid: { goAlternative: 'github.com/google/uuid', effort: 'low', notes: 'Drop-in: uuid.New().String()' },
  'crypto-random-string': { goAlternative: 'crypto/rand (stdlib)', effort: 'low' },
  bcrypt: { goAlternative: 'golang.org/x/crypto/bcrypt', effort: 'low', notes: 'API is nearly identical' },
  jsonwebtoken: { goAlternative: 'github.com/golang-jwt/jwt/v5', effort: 'medium' },
  passport: { goAlternative: 'manual auth middleware', effort: 'high', notes: 'Write Gin middleware; see [polyglotshift] MANUAL comments' },
  mongoose: { goAlternative: 'go.mongodb.org/mongo-driver', effort: 'high', notes: 'Rewrite models as structs + bson tags' },
  sequelize: { goAlternative: 'github.com/go-gorm/gorm', effort: 'medium', notes: 'Map models to GORM structs' },
  typeorm: { goAlternative: 'github.com/go-gorm/gorm', effort: 'medium' },
  knex: { goAlternative: 'database/sql (stdlib)', effort: 'medium', notes: 'Use database/sql with parameter binding' },
  pg: { goAlternative: 'github.com/lib/pq or github.com/jackc/pgx', effort: 'low', notes: 'Wire via database/sql' },
  mysql: { goAlternative: 'github.com/go-sql-driver/mysql', effort: 'low', notes: 'Wire via database/sql' },
  redis: { goAlternative: 'github.com/redis/go-redis/v9', effort: 'low', notes: 'API is similar' },
  ioredis: { goAlternative: 'github.com/redis/go-redis/v9', effort: 'low' },
  dotenv: { goAlternative: 'os.Getenv (stdlib)', effort: 'low', notes: 'Use os.Getenv or github.com/joho/godotenv' },
  winston: { goAlternative: 'log (stdlib) or go.uber.org/zap', effort: 'low', notes: 'Structured logging via zap' },
  pino: { goAlternative: 'go.uber.org/zap', effort: 'low' },
  morgan: { goAlternative: 'Gin logger middleware (built-in)', effort: 'low', notes: 'Use gin.Logger()' },
  cors: { goAlternative: 'github.com/gin-contrib/cors', effort: 'low', notes: 'Use cors.Default()' },
  helmet: { goAlternative: 'manual security headers middleware', effort: 'medium' },
  joi: { goAlternative: 'manual struct validation or github.com/go-playground/validator', effort: 'medium' },
  yup: { goAlternative: 'github.com/go-playground/validator', effort: 'medium' },
  zod: { goAlternative: 'github.com/go-playground/validator', effort: 'medium' },
  'body-parser': { goAlternative: 'gin.Context.ShouldBindJSON (built-in)', effort: 'low' },
  multer: { goAlternative: 'c.FormFile + os.Create (stdlib)', effort: 'medium' },
  sharp: { goAlternative: 'github.com/disintegration/imaging', effort: 'high', notes: 'Image processing requires manual porting' },
  chokidar: { goAlternative: 'github.com/fsnotify/fsnotify', effort: 'low', notes: 'File watcher; API is slightly different' },
  'fs-extra': { goAlternative: 'os + io/fs (stdlib)', effort: 'low' },
  glob: { goAlternative: 'path/filepath.Glob or doublestar (stdlib)', effort: 'low' },
  minimatch: { goAlternative: 'path.Match or doublestar', effort: 'low' },
  chalk: { goAlternative: 'terminal color: github.com/fatih/color', effort: 'low' },
  commander: { goAlternative: 'github.com/spf13/cobra or flag (stdlib)', effort: 'medium' },
  yargs: { goAlternative: 'github.com/spf13/cobra', effort: 'medium' },
  jest: { goAlternative: 'testing (stdlib) + github.com/stretchr/testify', effort: 'medium', notes: 'Test framework; rewrite describe/it as TestXxx' },
  mocha: { goAlternative: 'testing (stdlib)', effort: 'medium' },
  sinon: { goAlternative: 'github.com/stretchr/testify/mock', effort: 'medium' },
  'socket.io': { goAlternative: 'github.com/gorilla/websocket', effort: 'high', notes: 'WebSocket; reimplementation required' },
  ws: { goAlternative: 'github.com/gorilla/websocket', effort: 'medium' },
  amqplib: { goAlternative: 'github.com/rabbitmq/amqp091-go', effort: 'medium' },
  kafkajs: { goAlternative: 'github.com/segmentio/kafka-go', effort: 'medium' },
  grpc: { goAlternative: 'google.golang.org/grpc', effort: 'medium', notes: 'Regenerate proto definitions for Go' },
};

/** Known Maven group:artifact → Go equivalent mapping */
const MAVEN_SHIMS: Record<string, Omit<ShimEntry, 'originalPackage'>> = {
  'org.springframework.boot': { goAlternative: 'github.com/gin-gonic/gin', effort: 'high', notes: 'Replace Spring Boot with Gin + manual DI' },
  'org.springframework': { goAlternative: 'github.com/gin-gonic/gin', effort: 'high' },
  'com.fasterxml.jackson': { goAlternative: 'encoding/json (stdlib)', effort: 'low' },
  'org.apache.commons': { goAlternative: 'stdlib equivalents', effort: 'low' },
  'com.google.guava': { goAlternative: 'stdlib equivalents', effort: 'low', notes: 'Most guava utilities have stdlib Go equivalents' },
  'org.slf4j': { goAlternative: 'log (stdlib) or go.uber.org/zap', effort: 'low' },
  'ch.qos.logback': { goAlternative: 'go.uber.org/zap', effort: 'low' },
  'org.junit': { goAlternative: 'testing (stdlib)', effort: 'low' },
  'org.mockito': { goAlternative: 'github.com/stretchr/testify/mock', effort: 'medium' },
  'org.postgresql': { goAlternative: 'github.com/lib/pq', effort: 'low' },
  'mysql:mysql-connector-java': { goAlternative: 'github.com/go-sql-driver/mysql', effort: 'low' },
  'io.jsonwebtoken': { goAlternative: 'github.com/golang-jwt/jwt/v5', effort: 'medium' },
};

/**
 * Node built-ins and aliases already handled transparently by the transformer.
 * These must not appear in SHIMS.md.
 */
const TRANSFORMER_HANDLED = new Set([
  'fs', 'node:fs', 'fs/promises', 'node:fs/promises',
  'path', 'node:path',
  'os', 'node:os',
  'http', 'node:http', 'https', 'node:https',
  'url', 'node:url',
  'crypto', 'node:crypto',
  'util', 'node:util',
  'stream', 'node:stream',
  'buffer', 'node:buffer',
  'events', 'node:events',
  'assert', 'node:assert',
  'child_process', 'node:child_process',
  'process',
]);

/**
 * Generates shim entries by scanning dependency graph edges for known packages.
 * Falls back to the static default entries when no graph is provided.
 */
export function buildShimEntries(
  depGraph?: DependencyGraph,
  customMappings: Record<string, string> = {}
): ShimEntry[] {
  const found = new Map<string, ShimEntry>();

  const addShim = (pkg: string) => {
    if (found.has(pkg)) return;
    // Skip packages the transformer handles natively
    if (TRANSFORMER_HANDLED.has(pkg)) return;
    // Custom mapping overrides built-in
    if (customMappings[pkg]) {
      found.set(pkg, {
        originalPackage: pkg,
        goAlternative: customMappings[pkg],
        effort: 'medium',
      });
      return;
    }
    if (NPM_SHIMS[pkg]) {
      found.set(pkg, { originalPackage: pkg, ...NPM_SHIMS[pkg] });
      return;
    }
    // Try prefix matching for Maven group IDs
    for (const [groupPrefix, info] of Object.entries(MAVEN_SHIMS)) {
      if (pkg.startsWith(groupPrefix)) {
        found.set(pkg, { originalPackage: pkg, ...info });
        return;
      }
    }
    // External package not in built-in map
    if (!pkg.startsWith('.') && !pkg.startsWith('/') && !/^[a-zA-Z]:/.test(pkg)) {
      const isScoped = pkg.startsWith('@');
      const isRelative = pkg.startsWith('.');
      if (!isRelative) {
        found.set(pkg, {
          originalPackage: pkg,
          goAlternative: '// [polyglotshift] SHIM: no known Go equivalent',
          effort: 'high',
          notes: 'Manual mapping required — see project.md §6 for guidance',
        });
      }
    }
  };

  if (depGraph) {
    for (const edge of depGraph.edges) {
      addShim(edge.to);
    }
  } else {
    // Default shims when no graph available
    addShim('express');
    addShim('lodash');
  }

  return Array.from(found.values());
}

/**
 * Generates a SHIMS.md document from shim entries.
 */
export function generateShimsMd(
  entries: ShimEntry[],
): string {
  if (entries.length === 0) {
    return '# SHIMS\n\nNo external dependencies requiring manual mapping were detected.\n';
  }

  const lines = [
    '# SHIMS — Unresolved Dependencies',
    '',
    'The following npm / Maven packages have no automatic Go equivalent.',
    'Review each entry and choose the suggested replacement or implement a manual shim.',
    '',
    '| Original Package | Go Alternative | Effort | Notes |',
    '|---|---|---|---|',
  ];

  for (const e of entries) {
    const notes = e.notes ?? '';
    lines.push(`| \`${e.originalPackage}\` | \`${e.goAlternative}\` | ${e.effort} | ${notes} |`);
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Legacy compat: generate default SHIMS.md without a dep graph.
 */
export function generateShims(): string {
  return generateShimsMd(buildShimEntries());
}
