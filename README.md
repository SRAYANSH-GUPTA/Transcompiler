# PolyglotShift

A production-grade CLI transpiler that converts Node.js (JavaScript/TypeScript) and Java source code into idiomatic Go. It classifies every file as `AUTO`, `ASSISTED`, or `MANUAL`, emits stub Go with guided `[polyglotshift]` comments where full automation is not possible, and produces migration artifacts (`migration-report.json`, `SHIMS.md`) alongside the generated code.

---

## 1. What it does

PolyglotShift performs a best-effort static transpilation of your JS/TS/Java codebase to Go:

- **AUTO** — fully transpiled with no review required (typed variables, functions, classes, async/await, Spring REST controllers, etc.)
- **ASSISTED** — structurally transpiled with guided stub comments; a developer (or the optional AI layer) completes the business logic
- **MANUAL** — construct cannot be automatically translated; a `[polyglotshift] MANUAL` comment marks the exact location

Artifacts written alongside the Go output:

| Artifact | Content |
|---|---|
| `migration-report.json` | Full classification breakdown, file-by-file analysis, performance projection |
| `SHIMS.md` | Unresolved npm/Maven package dependencies with recommended Go replacements |

---

## 2. Quick start

```bash
# install
npm install
npm run build

# transpile a single TypeScript file (print to stdout)
node dist/cli.js transpile tests/fixtures/js/simple_types.ts --dry-run

# transpile a Spring controller (print to stdout)
node dist/cli.js transpile tests/fixtures/java/SpringController.java --lang java --dry-run

# transpile a full directory to ./out/
node dist/cli.js transpile tests/fixtures/js -o out/

# analyze without transpiling (human-readable report)
node dist/cli.js analyze tests/fixtures/js

# analyze and emit JSON
node dist/cli.js analyze tests/fixtures/js --json

# watch mode (re-transpile on save)
node dist/cli.js watch src/ -o out/

# enable AI-assisted conversion for ASSISTED files (requires ANTHROPIC_API_KEY)
node dist/cli.js transpile src/ -o out/ --ai-assist
```

---

## 3. Supported constructs

### JavaScript / TypeScript

| Construct | Status | Go output |
|---|---|---|
| Typed variables (`number`, `string`, `boolean`) | ✅ AUTO | `var x int64` / `var s string` |
| Array types (`number[]`, `string[]`) | ✅ AUTO | `[]int64` / `[]string` |
| Record / map types (`Record<K,V>`) | ✅ AUTO | `map[K]V` |
| Function declarations + arrow functions | ✅ AUTO | `func name(...)` |
| Default parameters | ✅ AUTO | guarded assignment |
| Rest parameters (`...args`) | ✅ AUTO | variadic `args ...T` |
| Template literals | ✅ AUTO | `fmt.Sprintf(...)` |
| `async/await` with `fetch` / `response.text()` | ✅ AUTO | `net/http`, `io.ReadAll` |
| `Promise.all([...])` | ✅ AUTO | `sync.WaitGroup` + goroutines |
| Tuple async returns `Promise<[A[], B[]]>` | ✅ AUTO | `([]A, []B, error)` multi-return |
| `process.env.X` | ✅ AUTO | `os.Getenv("X")` |
| `JSON.parse` / `JSON.stringify` | ✅ AUTO | helper functions |
| `fs.readFile` / `fs.writeFile` (sync) | ✅ AUTO | `mustReadFile` / `mustWriteFile` helpers |
| `fs.readFile` / `fs.writeFile` (async) | ✅ AUTO | `os.ReadFile` / `os.WriteFile` |
| Express route handlers | ✅ AUTO | Gin handler skeleton |
| Classes with typed fields + constructor | ✅ AUTO | Go struct + `NewX` constructor |
| `T \| null` union types | ✅ AUTO | `*T` (nullable pointer) |
| Class method bodies (`this.x.method()`) | ⚠️ ASSISTED | struct method + guided comment |
| Complex generics / conditional types | ❌ MANUAL | `[polyglotshift] MANUAL` comment |

### Java

| Construct | Status | Go output |
|---|---|---|
| Spring `@RestController` + `@GetMapping` / `@PostMapping` | ✅ AUTO | Gin `RegisterRoutes` + handler funcs |
| `@PathVariable` (int/string) | ✅ AUTO | `strconv.ParseInt` / `c.Param` |
| `@RequestBody` | ✅ AUTO | `c.ShouldBindJSON` |
| `@RequestParam` (int/string) | ✅ AUTO | `c.Query` + optional parsing |
| `@Autowired` constructor injection | ✅ AUTO | Handler struct fields + `NewXHandler` |
| Plain class + methods | ✅ AUTO | Go struct + methods |
| `ExecutorService` / `Future` concurrency | ⚠️ ASSISTED | goroutine + channel select skeleton |
| Spring ecosystem (MVC, Data, Security) | ⚠️ ASSISTED / ❌ MANUAL | guided stubs |

---

## 4. Unsupported constructs

| Construct | Reason |
|---|---|
| `eval()` | Dynamic execution cannot be statically transpiled |
| `new Function(...)` | Runtime code generation — no Go equivalent |
| Dynamic `require(pathVariable)` | Import target is only known at runtime |
| `Proxy` / `Reflect` meta-programming | No direct static Go equivalent |
| Decorator factories with complex logic | Requires runtime reflection |
| Java reflection (`Class.forName`, `getDeclaredMethods`) | Go reflection API differs significantly |

All unsupported constructs get a `// [polyglotshift] MANUAL: <reason>` comment at the exact location so nothing is silently dropped.

---

## 5. Architecture

```text
                        ┌──────────────────────┐
JS/TS source  ──────►   │  Babel AST parser     │
                        │  (@babel/parser)       │
                        └──────────┬───────────┘
                                   │  JavaScriptModel
                                   ▼
                        ┌──────────────────────┐
Java source   ──────►   │  Java CST parser      │      ┌─────────────────┐
                        │  (java-parser / regex) │      │  IRProgram      │
                        └──────────┬───────────┘  ───► │  (ir/types.ts)  │
                                   │  JavaClassModel    └────────┬────────┘
                                   ▼                             │
                        ┌──────────────────────┐                ▼
                        │  Transformers          │   ┌─────────────────────┐
                        │  src/transformer/js/  │   │  IR Emitter          │
                        │  src/transformer/java/│   │  (codegen/)          │
                        └──────────────────────┘   │  + gofmt             │
                                                    └──────────┬──────────┘
                        ┌──────────────────────┐              │
                        │  AI Layer (optional)  │              ▼
                        │  claude-assist.ts     │   Generated Go source
                        │  --ai-assist flag     │   migration-report.json
                        └──────────────────────┘   SHIMS.md
```

**Key modules:**

| Path | Responsibility |
|---|---|
| `src/cli.ts` | Commander CLI: `transpile`, `analyze`, `watch` commands |
| `src/transformer/js/index.ts` | JS/TS → IR (Babel AST walk) |
| `src/transformer/java/index.ts` | Java → IR (orchestrator) |
| `src/transformer/java/spring.ts` | Spring `@RestController` → Gin handler IR |
| `src/transformer/java/classes.ts` | Plain Java class → Go struct IR |
| `src/parser/java-parser.ts` | Java CST + regex fallback parser |
| `src/codegen/ir-emitter.ts` | IR → Go source string |
| `src/analyzer/classifier.ts` | File-level AUTO/ASSISTED/MANUAL classifier |
| `src/reporter/index.ts` | `buildMigrationReport` + `writeMigrationArtifacts` |
| `src/reporter/shim-gen.ts` | `SHIMS.md` generator from dependency graph |
| `src/ai-layer/claude-assist.ts` | Optional Claude API call for ASSISTED files |
| `src/ir/types.ts` | Shared IR type definitions |

---

## 6. How to extend

**Add a new JS/TS construct:**
1. Add a case to `goTypeFromTSType` or `goExpr` in `src/transformer/js/index.ts`
2. Add a fixture file in `tests/fixtures/js/` and a corresponding `*.expected.go`
3. Add a snapshot test in `tests/integration/fixture-snapshots.test.ts`

**Add a new Java construct:**
1. Extend `parseJavaFallback` / CST path in `src/parser/java-parser.ts` if needed
2. Add a handler in `src/transformer/java/index.ts` or a new transformer file
3. Add a fixture + snapshot test

**Add a new npm → Go shim mapping:**
1. Add an entry to `NPM_SHIMS` in `src/reporter/shim-gen.ts`

**Add a new custom mapping (project-level):**
```json
// polyglotshift.config.json
{
  "customMappings": {
    "my-http-client": "github.com/my-org/go-http"
  }
}
```

---

## 7. Example: input vs output

### Input — Spring REST controller (`SpringController.java`)

```java
@RestController
@RequestMapping("/api/users")
public class UserController {
  private final UserService userService;

  @Autowired
  public UserController(UserService userService) {
    this.userService = userService;
  }

  @GetMapping("/{id}")
  public User getUser(@PathVariable Long id) {
    return userService.findById(id);
  }

  @PostMapping("/")
  public User createUser(@RequestBody CreateUserRequest request) {
    return userService.create(request);
  }
}
```

### Output (`SpringController.go`)

```go
package main

import (
  "net/http"
  "github.com/gin-gonic/gin"
  "strconv"
)

type CreateUserRequest struct {}
type User struct {}
type UserService struct {}
type UserHandler struct {
  userService *UserService
}
func NewUserHandler(userService *UserService) *UserHandler {
  return &UserHandler{userService: userService}
}

func (h *UserHandler) RegisterRoutes(r *gin.Engine) {
  api := r.Group("/api/users")
  api.GET("/:id", h.GetUser)
  api.POST("/", h.CreateUser)
}
func (h *UserHandler) GetUser(c *gin.Context) {
  id, err := strconv.ParseInt(c.Param("id"), 10, 64)
  if err != nil {
    c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
    return
  }
  // [polyglotshift] ASSISTED: call service with id, replace stub response
  c.JSON(http.StatusOK, gin.H{"id": id})
}
func (h *UserHandler) CreateUser(c *gin.Context) {
  var request CreateUserRequest
  if err := c.ShouldBindJSON(&request); err != nil {
    c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
    return
  }
  // [polyglotshift] ASSISTED: call service with request, replace stub response
  c.JSON(http.StatusCreated, request)
}

func main() {}
```

---

## 8. Migration report example

```
===================================================
POLYGLOTSHIFT MIGRATION REPORT
Input: src/
===================================================
✅ AUTO      : 14 files  (1842 LOC)
⚠️  ASSISTED  : 3 files  (412 LOC)
❌ MANUAL    : 1 files  (88 LOC)
---------------------------------------------------
Total: 18 files, 2342 LOC

BLOCKERS IDENTIFIED
  ⚠️  src/auth/passport.ts: dynamic require pattern
  ❌ src/legacy/eval-runner.ts: eval() usage

PERFORMANCE PROJECTION
  Throughput : 2.1x – 3.4x
  Memory     : 55% – 70% reduction
===================================================
```

Use `--json` to get the full machine-readable report:

```bash
node dist/cli.js analyze src/ --json > migration-report.json
```

---

## 9. Contributing

1. Fork the repo and create a branch.
2. Add or refine a transformer rule in `src/transformer/`.
3. Add fixture inputs in `tests/fixtures/` and regenerate `*.expected.go` if behavior changed.
4. Run `npm run build && npm test` — all tests must pass.
5. Mark unsupported cases explicitly with `// [polyglotshift] MANUAL: <reason>` rather than silently dropping them.
6. Open a PR. The PR description should include before/after Go output for any changed construct.

### Running tests

```bash
npm run build          # compile TypeScript
npm test               # all Jest tests (~45 tests)
npm test -- --testPathPattern integration   # integration tests only
npm test -- --testPathPattern snapshot      # snapshot tests only
```

### Environment variables

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Required for `--ai-assist` mode (Claude API) |

### Configuration (`polyglotshift.config.json`)

```json
{
  "output": "out/",
  "goModule": "github.com/my-org/my-service",
  "goPackage": "main",
  "aiAssist": false,
  "excludePatterns": ["node_modules", "dist"],
  "customMappings": {
    "my-package": "github.com/my-org/go-package"
  }
}
```
