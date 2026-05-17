# PolyglotShift — Complete Technical Specification
### A Production-Grade Node.js & Java → Go Transpiler Engine

---

## 1. Project Overview

**PolyglotShift** is a CLI tool and extensible engine that converts production-grade Node.js (JavaScript/TypeScript) and Java codebases into idiomatic Go. It targets teams running services on EC2 or containers who want lower memory usage, better CPU throughput, and single-binary deployments — without rewriting their codebase from scratch.

### Why This Exists

Companies like Uber, Dropbox, and Netflix have all migrated performance-critical services from Node.js or Python to Go — manually. Uber's core trip engine was originally written in Node.js; they migrated piece by piece to Go for concurrency, efficiency, and type-safe operations. Dropbox migrated around 200,000 lines of Python to Go for better concurrency and execution speed. Every one of these migrations cost months of senior engineering time.

There is currently no production-ready, open-source tool that automates this. `codeconvert.ai` handles snippets. Amazon Q handles same-language Java upgrades (Java 8 → Java 17) using OpenRewrite, but does not convert across languages. `OpenRewrite` itself is an AST-based Java refactoring engine — it transforms Java to Java, not to Go. The cross-language transpilation gap is real and unsolved.

### Performance Case (Why Go)

Benchmarks from 2024–2025 show Go frameworks like Fiber handle over 4.5 million HTTP requests in 30 seconds; Node.js/Express handles roughly 2 million in the same window. Go compiles to a single native binary with no runtime dependency. Java with Spring Boot consumes significantly more memory per instance and has longer startup times. For EC2 cost reduction alone, the migration pays for itself.

---

## 2. What This Tool Does (Scope)

### Supported Input Languages
- JavaScript (ES2020+, CommonJS, ESM)
- TypeScript (4.x / 5.x with full type annotations)
- Java (8, 11, 17 — Spring Boot REST controllers, plain Java services)

### Output
- Idiomatic Go 1.21+ source code
- `go.mod` and `go.sum` files
- Migration report (JSON + human-readable)
- Shim file listing all unresolvable npm/Maven dependencies

### Automation Levels

| Level | What it Means | Target |
|---|---|---|
| AUTO | Mechanically convertible, no ambiguity | ~60% of typical codebase |
| ASSISTED | Convertible with AI help, needs review | ~25% of codebase |
| MANUAL | Cannot be auto-converted | ~15% of codebase |

The tool converts AUTO files fully, uses the Claude API for ASSISTED files, and emits `// [polyglotshift] MANUAL: <reason>` comments for MANUAL constructs. It never crashes on unsupported syntax.

---

## 3. Project Name & Structure

```
polyglotshift/
├── src/
│   ├── cli.ts                        # Entry: commander.js CLI
│   ├── config.ts                     # Config loader (polyglotshift.config.json)
│   │
│   ├── analyzer/
│   │   ├── index.ts                  # Orchestrates full codebase scan
│   │   ├── dependency-graph.ts       # Build import/require dep graph
│   │   └── classifier.ts            # Tags each file: AUTO / ASSISTED / MANUAL
│   │
│   ├── parser/
│   │   ├── js-ts-parser.ts          # Parse JS/TS → Babel AST
│   │   ├── typescript-types.ts      # Extract types via TS Compiler API
│   │   └── java-parser.ts           # Parse Java → java-parser AST
│   │
│   ├── ir/
│   │   └── types.ts                 # Language-agnostic Intermediate Representation
│   │
│   ├── transformer/
│   │   ├── js/
│   │   │   ├── index.ts             # JS/TS AST → IR orchestrator
│   │   │   ├── variables.ts         # var/let/const → IR
│   │   │   ├── functions.ts         # function/arrow/async fn → IR
│   │   │   ├── async.ts             # async/await/Promise → IR
│   │   │   ├── classes.ts           # class/extends → IR
│   │   │   ├── modules.ts           # import/require → IR
│   │   │   └── builtins.ts          # console/JSON/fs/process → IR
│   │   └── java/
│   │       ├── index.ts             # Java AST → IR orchestrator
│   │       ├── classes.ts           # class/interface/enum → IR
│   │       ├── spring.ts            # Spring Boot annotations → IR
│   │       ├── generics.ts          # Java generics → Go generics/interface{}
│   │       └── exceptions.ts        # checked exceptions → Go error returns
│   │
│   ├── ai-layer/
│   │   └── claude-assist.ts         # Claude API for ASSISTED files
│   │
│   ├── codegen/
│   │   ├── index.ts                 # IR → Go source string
│   │   ├── declarations.ts          # emit var, struct, interface
│   │   ├── functions.ts             # emit func, goroutine, channel
│   │   ├── async.ts                 # emit goroutine + WaitGroup patterns
│   │   ├── http.ts                  # emit net/http or Gin route handlers
│   │   └── gomod.ts                 # emit go.mod and go.sum
│   │
│   ├── reporter/
│   │   ├── index.ts                 # Generate migration report
│   │   └── shim-gen.ts              # Generate SHIMS.md for unresolved deps
│   │
│   └── utils/
│       ├── logger.ts
│       └── format.ts                # Run gofmt on output
│
├── tests/
│   ├── fixtures/
│   │   ├── js/
│   │   │   ├── simple_types.ts
│   │   │   ├── functions.ts
│   │   │   ├── async_basic.ts
│   │   │   ├── async_promise_all.ts
│   │   │   ├── classes.ts
│   │   │   ├── express_route.ts
│   │   │   └── mixed.ts
│   │   └── java/
│   │       ├── SimpleService.java
│   │       ├── SpringController.java
│   │       └── ThreadPoolExample.java
│   ├── unit/
│   └── integration/
│
├── package.json
├── tsconfig.json
├── polyglotshift.config.json        # User config
└── README.md
```

---

## 4. CLI Interface

```bash
# Full transpile of a file
polyglotshift transpile <input.ts> -o <output.go>

# Transpile entire directory
polyglotshift transpile ./src/ -o ./go-output/

# Dry run — print to stdout, don't write files
polyglotshift transpile <input.ts> --dry-run

# Verbose — show IR + transformation decisions
polyglotshift transpile <input.ts> --verbose

# Pre-flight analysis only — no code generated
polyglotshift analyze <input.ts OR ./src/>

# Java input
polyglotshift transpile ./java/src/ --lang java -o ./go-output/

# Enable AI-assisted conversion for ASSISTED files
polyglotshift transpile ./src/ -o ./go-output/ --ai-assist

# Watch mode for iterative development
polyglotshift watch ./src/ -o ./go-output/
```

### Config File (`polyglotshift.config.json`)

```json
{
  "input": "./src",
  "output": "./go-output",
  "language": "typescript",
  "goPackage": "main",
  "goModule": "github.com/yourorg/yourservice",
  "httpFramework": "gin",
  "aiAssist": false,
  "anthropicApiKey": "${ANTHROPIC_API_KEY}",
  "excludePatterns": ["**/*.test.ts", "**/node_modules/**"],
  "customMappings": {
    "lodash.get": "manual",
    "moment": "time"
  }
}
```

---

## 5. Intermediate Representation (IR)

The IR is the core of the tool. Every input language transforms to IR first, then IR generates Go. This makes adding new input languages (Python, Rust, etc.) straightforward — only a new transformer is needed.

```typescript
// ir/types.ts

export type IRNode =
  | IRProgram
  | IRFunction
  | IRVariable
  | IRClass
  | IRInterface
  | IRStatement
  | IRExpression;

export interface IRProgram {
  kind: 'program';
  package: string;
  imports: IRImport[];
  declarations: IRDeclaration[];
}

export interface IRImport {
  kind: 'import';
  path: string;            // Go import path
  alias?: string;
  isStdlib: boolean;
  originalSource: string;  // original npm/Maven name for SHIMS.md
  resolution: 'resolved' | 'shim' | 'unsupported';
}

export interface IRFunction {
  kind: 'function';
  name: string;
  params: IRParam[];
  returnType: IRType;
  body: IRStatement[];
  isAsync: boolean;        // async → goroutine pattern
  isMethod: boolean;
  receiver?: string;       // Go receiver type name
  isExported: boolean;
  annotations: string[];   // e.g. Spring @GetMapping
}

export interface IRParam {
  name: string;
  type: IRType;
  isVariadic: boolean;     // ...args → variadic in Go
}

export interface IRVariable {
  kind: 'variable';
  name: string;
  type: IRType;
  value: IRExpression | null;
  mutable: boolean;        // const → value semantics; let/var → pointer or direct
  scope: 'local' | 'package' | 'struct';
}

export interface IRClass {
  kind: 'class';
  name: string;
  fields: IRVariable[];
  methods: IRFunction[];
  embeds: string[];        // extends → embedded struct
  implements: string[];    // implements → Go interface check
  constructorParams: IRParam[];
}

export interface IRInterface {
  kind: 'interface';
  name: string;
  methods: Array<{ name: string; params: IRParam[]; returnType: IRType }>;
}

export interface IRHTTPRoute {
  kind: 'http_route';
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  path: string;
  handler: IRFunction;
  middleware: string[];
}

export type IRType =
  | { kind: 'primitive'; name: 'string' | 'int' | 'float64' | 'bool' | 'error' | 'byte' }
  | { kind: 'slice'; element: IRType }
  | { kind: 'map'; key: IRType; value: IRType }
  | { kind: 'pointer'; target: IRType }
  | { kind: 'named'; name: string }
  | { kind: 'interface_empty' }       // any / interface{}
  | { kind: 'channel'; element: IRType; direction: 'send' | 'recv' | 'both' }
  | { kind: 'func'; params: IRType[]; returns: IRType[] }
  | { kind: 'unknown'; original: string };  // fallback: emits interface{}

// Statements
export type IRStatement =
  | IRReturnStatement
  | IRIfStatement
  | IRForStatement
  | IRAssignment
  | IRGoStatement           // goroutine launch
  | IRChannelSend
  | IRChannelRecv
  | IRWaitGroupStatement
  | IRErrorCheck            // if err != nil { return ..., err }
  | IRExprStatement
  | IRUnsupported;          // emits // [polyglotshift] UNSUPPORTED comment

export interface IRUnsupported {
  kind: 'unsupported';
  reason: string;
  original: string;         // original source snippet
}
```

---

## 6. Transformation Rules

### 6.1 JavaScript / TypeScript

#### Type Mapping

| TypeScript | Go | Notes |
|---|---|---|
| `number` | `float64` | Use `int` if integer literal inferred |
| `string` | `string` | |
| `boolean` | `bool` | |
| `any` / `unknown` | `interface{}` | Flag as ASSISTED |
| `T[]` / `Array<T>` | `[]T` | |
| `Record<K,V>` | `map[K]V` | |
| `null` / `undefined` | `nil` | Pointer type |
| `Promise<T>` | `chan T` or `(T, error)` | Depends on context |
| `never` | `panic(...)` | |
| `void` | — | Empty return |
| `tuple [A, B]` | `struct{ A; B }` or multi-return | |

#### Variables

```typescript
// Input
const port: number = 8080;
let name = "service";
const config = { timeout: 30, retries: 3 };

// Output
const port int = 8080        // or: port := 8080
name := "service"
type Config struct {
    Timeout int
    Retries int
}
config := Config{Timeout: 30, Retries: 3}
```

#### Functions

```typescript
// Input: named function with types
function fetchUser(id: string, timeout: number): Promise<User> { ... }

// Output
func fetchUser(id string, timeout float64) (*User, error) { ... }

// Input: arrow function
const add = (a: number, b: number): number => a + b;

// Output
func add(a float64, b float64) float64 { return a + b }

// Input: default params
function connect(host: string, port: number = 5432) { ... }

// Output
func connect(host string, port float64) {
    if port == 0 { port = 5432 }
    ...
}

// Input: rest params
function log(msg: string, ...args: any[]) { ... }

// Output
func log(msg string, args ...interface{}) { ... }
```

#### Async / Await

This is the most important transformation. The tool handles 4 patterns:

**Pattern 1 — Simple async/await**
```typescript
// Input
async function getUser(id: string): Promise<User> {
  try {
    const result = await db.query("SELECT * FROM users WHERE id=$1", [id]);
    return result.rows[0];
  } catch (e) {
    throw new Error(`DB error: ${e}`);
  }
}

// Output
func getUser(id string) (*User, error) {
    result, err := db.Query("SELECT * FROM users WHERE id=$1", id)
    if err != nil {
        return nil, fmt.Errorf("DB error: %w", err)
    }
    return result.Rows[0], nil
}
```

**Pattern 2 — Promise.all**
```typescript
// Input
const [users, orders] = await Promise.all([fetchUsers(), fetchOrders()]);

// Output
var users []User
var orders []Order
var wg sync.WaitGroup
var mu sync.Mutex
var errs []error

wg.Add(2)
go func() {
    defer wg.Done()
    u, err := fetchUsers()
    mu.Lock(); defer mu.Unlock()
    if err != nil { errs = append(errs, err); return }
    users = u
}()
go func() {
    defer wg.Done()
    o, err := fetchOrders()
    mu.Lock(); defer mu.Unlock()
    if err != nil { errs = append(errs, err); return }
    orders = o
}()
wg.Wait()
if len(errs) > 0 { return nil, errs[0] }
```

**Pattern 3 — Promise chains**
```typescript
// Input
fetchData()
  .then(data => process(data))
  .then(result => save(result))
  .catch(err => console.error(err));

// Output
data, err := fetchData()
if err != nil { log.Printf("error: %v", err); return }
result, err := process(data)
if err != nil { log.Printf("error: %v", err); return }
if err := save(result); err != nil { log.Printf("error: %v", err) }
```

**Pattern 4 — Event emitters / callbacks** (ASSISTED)
Complex event emitter chains are flagged ASSISTED and sent to the AI layer.

#### Classes

```typescript
// Input
class UserService {
  private db: Database;
  
  constructor(db: Database) {
    this.db = db;
  }
  
  async getUser(id: string): Promise<User> { ... }
  
  private validate(user: User): boolean { ... }
}

// Output
type UserService struct {
    db *Database
}

func NewUserService(db *Database) *UserService {
    return &UserService{db: db}
}

func (s *UserService) GetUser(id string) (*User, error) { ... }

func (s *UserService) validate(user *User) bool { ... }
```

Class inheritance (`extends`):
```typescript
// Input
class AdminService extends UserService { ... }

// Output
type AdminService struct {
    UserService  // embedded struct — Go's inheritance model
}
```

#### Express Routes → net/http or Gin

```typescript
// Input (Express)
app.get('/users/:id', authenticateMiddleware, async (req, res) => {
  const user = await userService.getUser(req.params.id);
  res.json(user);
});

// Output (Gin)
r.GET("/users/:id", authenticateMiddleware, func(c *gin.Context) {
    user, err := userService.GetUser(c.Param("id"))
    if err != nil {
        c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
        return
    }
    c.JSON(http.StatusOK, user)
})
```

#### Built-in Mappings

| JavaScript | Go |
|---|---|
| `console.log(x)` | `fmt.Println(x)` |
| `console.error(x)` | `log.Printf("%v", x)` |
| `JSON.parse(s)` | `json.Unmarshal([]byte(s), &v)` |
| `JSON.stringify(v)` | `json.Marshal(v)` |
| `process.env.X` | `os.Getenv("X")` |
| `setTimeout(fn, ms)` | `time.AfterFunc(duration, fn)` |
| `setInterval(fn, ms)` | `time.NewTicker(duration)` |
| `fs.readFile(p)` | `os.ReadFile(p)` |
| `fs.writeFile(p, d)` | `os.WriteFile(p, d, 0644)` |
| `throw new Error(m)` | `return fmt.Errorf(m)` |
| `Array.map(fn)` | `for` loop with append |
| `Array.filter(fn)` | `for` loop with condition |
| `Array.reduce(fn, v)` | `for` loop with accumulator |
| `Object.keys(o)` | loop over map keys |
| `Math.max(a,b)` | `math.Max(a, b)` |
| `parseInt(s)` | `strconv.Atoi(s)` |
| `parseFloat(s)` | `strconv.ParseFloat(s, 64)` |

#### Module System

```typescript
// Input — named import
import { Router } from 'express';
import { readFile } from 'fs/promises';

// Output
import "github.com/gin-gonic/gin"   // express → gin
import "os"                          // fs → os

// Input — CommonJS
const express = require('express');

// Output
// [polyglotshift] SHIM NEEDED: express → gin (see SHIMS.md)
import "github.com/gin-gonic/gin"
```

---

### 6.2 Java → Go

#### Class / Interface Mapping

```java
// Input
public class OrderService {
    private final OrderRepository repo;
    private final Logger log = LoggerFactory.getLogger(OrderService.class);
    
    public OrderService(OrderRepository repo) {
        this.repo = repo;
    }
    
    public Order findById(Long id) throws NotFoundException {
        return repo.findById(id).orElseThrow(NotFoundException::new);
    }
}

// Output
type OrderService struct {
    repo *OrderRepository
}

func NewOrderService(repo *OrderRepository) *OrderService {
    return &OrderService{repo: repo}
}

func (s *OrderService) FindById(id int64) (*Order, error) {
    order, err := s.repo.FindById(id)
    if err != nil {
        return nil, fmt.Errorf("order not found: %w", err)
    }
    return order, nil
}
```

#### Spring Boot Annotations

| Spring Annotation | Go Equivalent |
|---|---|
| `@RestController` | Gin/net-http handler group |
| `@GetMapping("/path")` | `r.GET("/path", handler)` |
| `@PostMapping("/path")` | `r.POST("/path", handler)` |
| `@RequestBody` | `c.ShouldBindJSON(&body)` |
| `@PathVariable` | `c.Param("name")` |
| `@RequestParam` | `c.Query("name")` |
| `@Autowired` | Constructor parameter (manual DI) |
| `@Service` / `@Component` | Plain struct |
| `@Transactional` | `// [polyglotshift] MANUAL: transaction boundary` |

Example:
```java
// Input
@RestController
@RequestMapping("/api/orders")
public class OrderController {
    @GetMapping("/{id}")
    public ResponseEntity<Order> getOrder(@PathVariable Long id) {
        return ResponseEntity.ok(service.findById(id));
    }
}

// Output
func (h *OrderHandler) RegisterRoutes(r *gin.Engine) {
    api := r.Group("/api/orders")
    api.GET("/:id", h.GetOrder)
}

func (h *OrderHandler) GetOrder(c *gin.Context) {
    id, err := strconv.ParseInt(c.Param("id"), 10, 64)
    if err != nil {
        c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
        return
    }
    order, err := h.service.FindById(id)
    if err != nil {
        c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
        return
    }
    c.JSON(http.StatusOK, order)
}
```

#### Java Type Mapping

| Java | Go |
|---|---|
| `int` / `Integer` | `int` |
| `long` / `Long` | `int64` |
| `double` / `Double` | `float64` |
| `String` | `string` |
| `boolean` / `Boolean` | `bool` |
| `List<T>` / `ArrayList<T>` | `[]T` |
| `Map<K,V>` / `HashMap<K,V>` | `map[K]V` |
| `Optional<T>` | `(*T, error)` |
| `void` | — |
| `Object` | `interface{}` |
| Checked exception | `error` return |

#### Java Concurrency → Goroutines

```java
// Input
ExecutorService executor = Executors.newFixedThreadPool(4);
Future<Result> future = executor.submit(() -> heavyComputation());
Result result = future.get();

// Output
resultCh := make(chan Result, 1)
errCh := make(chan error, 1)
go func() {
    r, err := heavyComputation()
    if err != nil { errCh <- err; return }
    resultCh <- r
}()
select {
case result := <-resultCh:
    // use result
case err := <-errCh:
    return nil, err
}
```

---

## 7. AI Layer (ASSISTED files)

Files classified as ASSISTED are sent to the Claude API for conversion help. This handles:
- Deeply dynamic JavaScript (eval, Proxy — flagged MANUAL)
- Complex Promise chains with conditionals
- Spring Boot AOP annotations
- Large generic Java code

```typescript
// ai-layer/claude-assist.ts

import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

export async function assistedTranspile(
  sourceCode: string,
  language: 'javascript' | 'typescript' | 'java',
  context: { irSoFar: string; goImports: string[] }
): Promise<{ goCode: string; confidence: number; warnings: string[] }> {
  
  const response = await client.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 4096,
    system: `You are a code transpiler. Convert the given ${language} code to idiomatic Go.
Rules:
- Output ONLY valid Go code, no explanation
- Use goroutines + channels for async patterns
- Map classes to structs + methods
- Use error returns, not panics, for recoverable errors
- If something cannot be converted, emit: // [polyglotshift] MANUAL: <reason>
- Imports already resolved: ${context.goImports.join(', ')}`,
    messages: [{ role: 'user', content: sourceCode }]
  });

  const goCode = response.content[0].type === 'text' ? response.content[0].text : '';
  const warnings = extractManualComments(goCode);
  
  return { goCode, confidence: warnings.length === 0 ? 0.9 : 0.6, warnings };
}
```

The AI layer is opt-in via `--ai-assist` flag. Without it, ASSISTED files get skeleton Go code with `// [polyglotshift] ASSISTED: review needed` comments.

---

## 8. Migration Report

The report is the killer feature for enterprise customers. Generated after every run.

### Console Output

```
POLYGLOTSHIFT MIGRATION REPORT
===========================================
Input:   ./src (47 files, 31,240 LOC)
Output:  ./go-output
Language: TypeScript → Go
Run time: 8.4s

CONVERSION SUMMARY
------------------
✅ AUTO (fully converted):    28 files  (19,850 LOC)  66%
⚠️  ASSISTED (needs review):  13 files  (8,900 LOC)   28%
❌ MANUAL (human rewrite):     6 files  (2,490 LOC)    8%

BLOCKERS IDENTIFIED
-------------------
❌ 3 files use eval() — cannot auto-convert
❌ 5 files use dynamic require() — flagged in SHIMS.md
⚠️  14 files use lodash — Go equivalent suggested in SHIMS.md
⚠️  2 async patterns too complex for rule-based conversion (AI layer recommended)

PERFORMANCE PROJECTION
----------------------
Estimated throughput gain:   2.1x – 3.4x (HTTP request benchmarks)
Estimated memory reduction:  55% – 70%
EC2 instance right-sizing:   t3.medium → t3.small (estimated)

OUTPUT FILES
------------
./go-output/             — converted Go source
./go-output/go.mod       — module file
./go-output/SHIMS.md     — 17 npm packages needing manual mapping
./migration-report.json  — machine-readable full report
```

### JSON Report (`migration-report.json`)

```json
{
  "timestamp": "2025-05-01T10:23:44Z",
  "input": "./src",
  "output": "./go-output",
  "summary": {
    "totalFiles": 47,
    "totalLoc": 31240,
    "autoFiles": 28,
    "assistedFiles": 13,
    "manualFiles": 6,
    "autoPercent": 66
  },
  "blockers": [
    { "file": "src/eval-runner.ts", "reason": "eval() used on line 23", "level": "MANUAL" },
    { "file": "src/config.ts", "reason": "dynamic require() on line 7", "level": "MANUAL" }
  ],
  "shims": [
    { "npmPackage": "lodash", "goAlternative": "standard library (see SHIMS.md)", "effort": "low" },
    { "npmPackage": "moment", "goAlternative": "time (stdlib)", "effort": "low" },
    { "npmPackage": "express", "goAlternative": "github.com/gin-gonic/gin", "effort": "medium" }
  ],
  "performanceProjection": {
    "throughputMultiplier": { "min": 2.1, "max": 3.4 },
    "memoryReductionPercent": { "min": 55, "max": 70 }
  }
}
```

---

## 9. Technology Stack

| Component | Library | Version |
|---|---|---|
| Language | TypeScript | 5.x |
| JS/TS Parser | `@babel/parser` + `@babel/traverse` | latest |
| TS Type Extraction | `typescript` (Compiler API) | 5.x |
| Java Parser | `java-parser` | latest |
| CLI | `commander` | ^12 |
| AI Layer | `@anthropic-ai/sdk` | latest |
| Output formatting | `prettier` (Go plugin) or shell `gofmt` | — |
| Testing | `jest` + `ts-jest` | latest |
| File watching | `chokidar` | ^3 |

### Install Commands

```bash
npm install @babel/parser @babel/traverse @babel/types \
            typescript \
            java-parser \
            commander \
            @anthropic-ai/sdk \
            chokidar \
            --save

npm install jest ts-jest @types/jest @types/node \
            @babel/types \
            --save-dev
```

---

## 10. Test Fixtures

Create these files in `tests/fixtures/js/`. Each must have a corresponding `*.expected.go` file for snapshot testing.

### `simple_types.ts`
```typescript
const port: number = 8080;
const host: string = "localhost";
const debug: boolean = false;
let counter = 0;
const tags: string[] = ["api", "service"];
const config: Record<string, string> = { env: "prod" };
```

### `functions.ts`
```typescript
function add(a: number, b: number): number {
  return a + b;
}

const multiply = (a: number, b: number): number => a * b;

function greet(name: string, greeting: string = "Hello"): string {
  return `${greeting}, ${name}!`;
}

function sum(...numbers: number[]): number {
  return numbers.reduce((acc, n) => acc + n, 0);
}
```

### `async_basic.ts`
```typescript
async function fetchData(url: string): Promise<string> {
  try {
    const response = await fetch(url);
    const data = await response.text();
    return data;
  } catch (err) {
    throw new Error(`Fetch failed: ${err}`);
  }
}
```

### `async_promise_all.ts`
```typescript
async function fetchAll(): Promise<[User[], Order[]]> {
  const [users, orders] = await Promise.all([
    fetchUsers(),
    fetchOrders()
  ]);
  return [users, orders];
}
```

### `classes.ts`
```typescript
class UserService {
  private db: Database;
  public readonly name: string;
  
  constructor(db: Database, name: string) {
    this.db = db;
    this.name = name;
  }
  
  async getUser(id: string): Promise<User | null> {
    return this.db.find(id);
  }
  
  private validate(user: User): boolean {
    return user.id.length > 0;
  }
}

class AdminService extends UserService {
  async deleteUser(id: string): Promise<void> {
    await this.db.delete(id);
  }
}
```

### `express_route.ts`
```typescript
import express from 'express';
const router = express.Router();

router.get('/users/:id', async (req, res) => {
  try {
    const user = await userService.getUser(req.params.id);
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/users', async (req, res) => {
  const { name, email } = req.body;
  const user = await userService.createUser(name, email);
  res.status(201).json(user);
});
```

### Java Fixture — `SpringController.java`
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
    public ResponseEntity<User> getUser(@PathVariable Long id) {
        return userService.findById(id)
            .map(ResponseEntity::ok)
            .orElse(ResponseEntity.notFound().build());
    }
    
    @PostMapping
    public ResponseEntity<User> createUser(@RequestBody CreateUserRequest request) {
        User user = userService.create(request.getName(), request.getEmail());
        return ResponseEntity.status(201).body(user);
    }
}
```

---

## 11. Non-Goals (Explicit)

Document these clearly in the README so users set correct expectations.

**Will NEVER auto-convert:**
- `eval()` — dynamic code execution is impossible to statically transform
- `Proxy` / `Reflect` — meta-programming with no direct Go equivalent
- Dynamic `require(path)` where path is a variable
- Browser APIs (`window`, `document`, `fetch` in browser context)
- npm packages without a Go equivalent — listed in `SHIMS.md` instead
- Java reflection API (`Class.forName`, `Method.invoke`)
- Spring AOP / aspect weaving — flagged MANUAL with explanation
- Java `synchronized` blocks with complex monitor patterns

**Will flag ASSISTED (AI layer recommended):**
- `any`-typed variables in hot paths
- Complex event emitter patterns
- Deeply nested Promise chains (3+ levels)
- Java generics with multiple bounded wildcards

---

## 12. Competitive Landscape

| Tool | Handles | Does NOT Handle | Gap |
|---|---|---|---|
| `codeconvert.ai` | Code snippets, multi-language | Repo-level, production quality | No context, no dep graph |
| Amazon Q Transform | Java 8/11 → Java 17 | Cross-language (Java → Go) | Same-language only |
| `OpenRewrite` | Java refactoring, framework upgrades | Cross-language | Java → Java only |
| GitHub Copilot | Inline suggestions | Bulk migration, repo-level | Not a transpiler |
| `Moderne.io` | Large-scale OpenRewrite recipes | Cross-language | Java ecosystem only |
| **PolyglotShift** | Node.js + Java → Go, repo-level | See Non-Goals above | **This is the gap** |

---

## 13. Error Handling Strategy

The tool must NEVER crash on valid (even exotic) input code.

```
Rule 1: If a construct is unsupported, emit a comment and continue.
Rule 2: If a file fails to parse, emit a skeleton .go file with a MANUAL comment and continue.
Rule 3: If the AI layer fails, fall back to skeleton output — never block the pipeline.
Rule 4: If gofmt fails on output, save the raw output anyway with a warning.
Rule 5: Always produce a migration report even if every file is MANUAL.
```

Comment format for unsupported constructs:
```go
// [polyglotshift] UNSUPPORTED: eval() on line 23 — dynamic code execution cannot be statically transpiled
// [polyglotshift] MANUAL: Spring @Transactional — implement explicit database transaction in Go
// [polyglotshift] ASSISTED: complex Promise chain — review AI-generated goroutine logic below
// [polyglotshift] SHIM: 'lodash.get' — see SHIMS.md for Go equivalent
```

---

## 14. How to Extend the Tool

### Adding a New Transformation Rule (JS/TS)

1. Open `src/transformer/js/builtins.ts` (or the relevant file)
2. Find the `visitCallExpression` function
3. Add a new case:
```typescript
case 'newFunction':
  return {
    kind: 'call',
    callee: 'goEquivalent',
    args: node.arguments.map(transformExpression)
  };
```
4. Add the IR → Go codegen in `src/codegen/declarations.ts`
5. Add a fixture in `tests/fixtures/js/` with expected output

### Adding a New Input Language (e.g., Python)

1. Create `src/parser/python-parser.ts` — parse Python AST (use `@python-wasm/ast`)
2. Create `src/transformer/python/index.ts` — walk Python AST → IR (reuse all existing IR types)
3. Add `--lang python` to the CLI
4. Add Python fixtures

The IR is the contract — once you emit valid IR, the entire Go codegen layer works for free.

---

## 15. Deliverables & Acceptance Criteria

The project is complete when all of the following pass:

```bash
# Install and build
npm install && npm run build

# Dry-run on each JS fixture — must produce valid Go (or MANUAL comments, no crashes)
node dist/cli.js transpile tests/fixtures/js/simple_types.ts --dry-run
node dist/cli.js transpile tests/fixtures/js/functions.ts --dry-run
node dist/cli.js transpile tests/fixtures/js/async_basic.ts --dry-run
node dist/cli.js transpile tests/fixtures/js/async_promise_all.ts --dry-run
node dist/cli.js transpile tests/fixtures/js/classes.ts --dry-run
node dist/cli.js transpile tests/fixtures/js/express_route.ts --dry-run

# Dry-run on Java fixture
node dist/cli.js transpile tests/fixtures/java/SpringController.java --lang java --dry-run

# Analyze produces a valid report
node dist/cli.js analyze tests/fixtures/js/ --json

# Unit tests pass
npm test

# Output compiles with Go (for AUTO files)
node dist/cli.js transpile tests/fixtures/js/simple_types.ts -o /tmp/out.go
go build /tmp/out.go
```

---

## 16. README Structure (Required)

The README must include these sections in order:

1. **What it does** — one paragraph, link to this spec
2. **Quick start** — 5 commands from zero to first conversion
3. **Supported constructs table** — JS and Java separately
4. **Unsupported constructs table** — with reason for each
5. **Architecture diagram** (ASCII):
```
JS/TS Source  ──►  Babel AST  ──►  IR  ──►  Go Code
Java Source   ──►  java-parser AST  ──►  IR  ──►  Go Code
                                    ▲
                              AI Layer (optional)
```
6. **How to extend** — link to section 14 above
7. **Example: input vs output** — show express_route.ts → gin handler side by side
8. **Migration report example** — paste the console output from section 8
9. **Contributing** — how to add a transformation rule

---

*PolyglotShift — built for the gap no one has filled yet.*
