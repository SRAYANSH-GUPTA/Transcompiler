/**
 * Transforms Spring Boot @RestController classes into Go Gin handler code.
 * Handles @GetMapping, @PostMapping, @PutMapping, @DeleteMapping, @PatchMapping,
 * @PathVariable, @RequestBody, @RequestParam.
 */
import { IRProgram } from '../../ir/types';
import { JavaClassModel, JavaMethodModel } from '../../parser/java-parser';
import { mapJavaTypeToGo } from './generics';
import { emitNamedTypeStubs } from './classes';

function upperFirst(s: string): string {
  return s.length === 0 ? s : `${s[0].toUpperCase()}${s.slice(1)}`;
}

/** Convert Spring path templates {id} → Gin :id */
function toGinPath(springPath: string): string {
  return springPath.replace(/\{([^}]+)\}/g, ':$1');
}

const HTTP_VERB_ANNOTATIONS = ['GetMapping', 'PostMapping', 'PutMapping', 'DeleteMapping', 'PatchMapping'];

function verbFromAnnotation(annotation: string): string {
  return annotation.replace('Mapping', '').toUpperCase();
}

/**
 * Emits Go code for parsing a @PathVariable parameter.
 * Returns lines to prepend before the handler body.
 */
function emitPathVariable(param: { name: string; type: string }): string[] {
  const goType = mapJavaTypeToGo(param.type);
  if (goType === 'int64' || goType === 'int') {
    const bits = goType === 'int64' ? '64' : '0';
    return [
      `  ${param.name}, err := strconv.ParseInt(c.Param("${param.name}"), 10, ${bits})`,
      `  if err != nil {`,
      `    c.JSON(http.StatusBadRequest, gin.H{"error": "invalid ${param.name}"})`,
      `    return`,
      `  }`,
    ];
  }
  if (goType === 'float64') {
    return [
      `  ${param.name}, err := strconv.ParseFloat(c.Param("${param.name}"), 64)`,
      `  if err != nil {`,
      `    c.JSON(http.StatusBadRequest, gin.H{"error": "invalid ${param.name}"})`,
      `    return`,
      `  }`,
    ];
  }
  // String — no parsing needed
  return [`  ${param.name} := c.Param("${param.name}")`];
}

/**
 * Emits Go code for parsing a @RequestBody parameter.
 */
function emitRequestBody(param: { name: string; type: string }): string[] {
  const goType = mapJavaTypeToGo(param.type);
  // Pointer-strip for struct binding
  const bindType = goType.startsWith('*') ? goType.slice(1) : goType;
  return [
    `  var ${param.name} ${bindType}`,
    `  if err := c.ShouldBindJSON(&${param.name}); err != nil {`,
    `    c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})`,
    `    return`,
    `  }`,
  ];
}

/**
 * Emits Go code for a @RequestParam query parameter.
 */
function emitRequestParam(param: { name: string; type: string }): string[] {
  const goType = mapJavaTypeToGo(param.type);
  if (goType === 'int' || goType === 'int64') {
    const bits = goType === 'int64' ? '64' : '0';
    return [
      `  ${param.name}Str := c.Query("${param.name}")`,
      `  ${param.name}, err := strconv.ParseInt(${param.name}Str, 10, ${bits})`,
      `  if err != nil {`,
      `    c.JSON(http.StatusBadRequest, gin.H{"error": "invalid ${param.name}"})`,
      `    return`,
      `  }`,
    ];
  }
  return [`  ${param.name} := c.Query("${param.name}")`];
}

/**
 * Emits a single Gin handler function body for a mapped Spring method.
 * Extracted params are used in the stub response to avoid "declared and not
 * used" compile errors, and an ASSISTED comment guides the developer on what
 * to implement.
 */
function emitHandlerFunc(
  handlerName: string,
  method: JavaMethodModel,
  goFnName: string,
): string {
  const lines: string[] = [`func (h *${handlerName}) ${goFnName}(c *gin.Context) {`];

  type ExtractedParam = { name: string; kind: 'path' | 'body' | 'query' };
  const extractedParams: ExtractedParam[] = [];

  for (const param of method.params) {
    if (param.annotations.includes('PathVariable')) {
      lines.push(...emitPathVariable(param));
      extractedParams.push({ name: param.name, kind: 'path' });
    } else if (param.annotations.includes('RequestBody')) {
      lines.push(...emitRequestBody(param));
      extractedParams.push({ name: param.name, kind: 'body' });
    } else if (param.annotations.includes('RequestParam')) {
      lines.push(...emitRequestParam(param));
      extractedParams.push({ name: param.name, kind: 'query' });
    }
  }

  // Determine response status
  const isPost = method.annotations.some((a) => a === 'PostMapping');
  const status = isPost ? 'http.StatusCreated' : 'http.StatusOK';

  if (extractedParams.length === 0) {
    lines.push(`  c.JSON(${status}, gin.H{"status": "ok"})`);
  } else {
    const paramNames = extractedParams.map((p) => p.name).join(', ');
    lines.push(`  // [polyglotshift] ASSISTED: call service with ${paramNames}, replace stub response`);

    const bodyParam = extractedParams.find((p) => p.kind === 'body');
    if (bodyParam) {
      // Serialize the bound struct back — uses the variable and avoids blank assign
      lines.push(`  c.JSON(${status}, ${bodyParam.name})`);
    } else {
      // Include path/query params in the response map so they are referenced
      const ginEntries = extractedParams.map((p) => `"${p.name}": ${p.name}`).join(', ');
      lines.push(`  c.JSON(${status}, gin.H{${ginEntries}})`);
    }
  }

  lines.push('}');

  return lines.join('\n');
}

/**
 * Transforms a @RestController class into an IRProgram.
 * Returns null if the class is not a @RestController.
 */
export function emitSpringController(cls: JavaClassModel): IRProgram | null {
  if (!cls.annotations.includes('RestController')) return null;

  const className = cls.name;
  const handlerName = className.endsWith('Controller')
    ? `${className.slice(0, -'Controller'.length)}Handler`
    : `${className}Handler`;

  const basePath = cls.annotationArgs.value ?? '';

  // Collect route definitions
  const routes: Array<{ verb: string; fullPath: string; goFnName: string; method: JavaMethodModel }> = [];
  for (const m of cls.methods) {
    const mappingAnn = m.annotations.find((a) => HTTP_VERB_ANNOTATIONS.includes(a));
    if (!mappingAnn) continue;
    const verb = verbFromAnnotation(mappingAnn);
    const subPath = m.annotationArgs.value ?? '';
    const fullPath = toGinPath(`${basePath}${subPath}`) || '/';
    routes.push({ verb, fullPath, goFnName: upperFirst(m.name), method: m });
  }

  if (routes.length === 0) return null;

  // RegisterRoutes function
  const routeLines = routes.map((r) => {
    // The group path is basePath; sub-path is the remainder
    const subPath = r.fullPath.startsWith(toGinPath(basePath))
      ? r.fullPath.slice(toGinPath(basePath).length) || '/'
      : r.fullPath;
    return `  api.${r.verb}("${subPath}", h.${r.goFnName})`;
  });

  const registerCode = [
    `func (h *${handlerName}) RegisterRoutes(r *gin.Engine) {`,
    `  api := r.Group("${toGinPath(basePath) || '/'}")`,
    ...routeLines,
    `}`,
  ].join('\n');

  // Handler functions
  const handlerCodes = routes.map((r) =>
    emitHandlerFunc(handlerName, r.method, r.goFnName)
  );

  const importsNeeded = new Set<string>(['net/http', 'github.com/gin-gonic/gin']);
  // Check if we need strconv
  const needsStrconv = routes.some((r) =>
    r.method.params.some((p) => {
      const gt = mapJavaTypeToGo(p.type);
      return (
        (p.annotations.includes('PathVariable') || p.annotations.includes('RequestParam')) &&
        (gt === 'int' || gt === 'int64' || gt === 'float64')
      );
    })
  );
  if (needsStrconv) importsNeeded.add('strconv');

  // Build handler struct fields from @Autowired injected dependencies.
  const depFields = cls.injectedFields.map((f) => ({
    goName: f.name,
    goType: mapJavaTypeToGo(f.type),
  }));

  const handlerStructDecl =
    depFields.length > 0
      ? `type ${handlerName} struct {\n${depFields.map((f) => `  ${f.goName} ${f.goType}`).join('\n')}\n}`
      : `type ${handlerName} struct {}`;

  let handlerConstructor = '';
  if (depFields.length > 0) {
    const paramList = depFields.map((f) => `${f.goName} ${f.goType}`).join(', ');
    const initList = depFields.map((f) => `${f.goName}: ${f.goName}`).join(', ');
    handlerConstructor = [
      `func New${handlerName}(${paramList}) *${handlerName} {`,
      `  return &${handlerName}{${initList}}`,
      `}`,
    ].join('\n');
  }

  const allTypeRefs = [
    ...routes.flatMap((r) => [
      mapJavaTypeToGo(r.method.returnType),
      ...r.method.params.map((p) => mapJavaTypeToGo(p.type)),
    ]),
    ...depFields.map((f) => f.goType),
  ];
  const stubTypes = emitNamedTypeStubs(allTypeRefs, [handlerName]);

  const helpers = [...stubTypes, handlerStructDecl];
  if (handlerConstructor) helpers.push(handlerConstructor);

  return {
    kind: 'program',
    packageName: 'main',
    imports: Array.from(importsNeeded).map((p) => ({ path: p })),
    helpers,
    functions: [
      { name: 'RegisterRoutes', code: registerCode },
      ...handlerCodes.map((code, idx) => ({ name: routes[idx].goFnName, code })),
    ],
    mainBody: [],
  };
}
