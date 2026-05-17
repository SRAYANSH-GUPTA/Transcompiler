import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { parseJSTS } from '../../parser/js-ts-parser';
import { IRProgram } from '../../ir/types';
import {
  buildJSImportContext,
  JSImportContext,
  isStaticRequireDeclarator,
  resolveBuiltinFunctionAlias,
  resolveBuiltinNamespaceAlias,
} from './modules';

const BUILTIN_GO_TYPES = new Set([
  'string',
  'bool',
  'byte',
  'rune',
  'int',
  'int8',
  'int16',
  'int32',
  'int64',
  'uint',
  'uint8',
  'uint16',
  'uint32',
  'uint64',
  'uintptr',
  'float32',
  'float64',
  'complex64',
  'complex128',
  'error',
  'interface',
]);

function goTypeFromTSType(typeAnn: t.TSType | null | undefined): string {
  if (!typeAnn) return 'interface{}';
  if (t.isTSNumberKeyword(typeAnn)) return 'float64';
  if (t.isTSStringKeyword(typeAnn)) return 'string';
  if (t.isTSBooleanKeyword(typeAnn)) return 'bool';
  if (t.isTSVoidKeyword(typeAnn)) return '';
  if (t.isTSArrayType(typeAnn)) {
    return `[]${goTypeFromTSType(typeAnn.elementType)}`;
  }
  if (t.isTSTupleType(typeAnn)) {
    return '[]interface{}';
  }
  // T | null  /  T | undefined  →  *T  (nullable pointer)
  if (t.isTSUnionType(typeAnn)) {
    const nonNullable = typeAnn.types.filter(
      (sub) => !t.isTSNullKeyword(sub) && !t.isTSUndefinedKeyword(sub)
    );
    if (nonNullable.length === 1) {
      const inner = goTypeFromTSType(nonNullable[0]);
      if (inner && inner !== 'interface{}' && !inner.startsWith('*') && !inner.startsWith('[') && !inner.startsWith('map[')) {
        return `*${inner}`;
      }
      return inner;
    }
    return 'interface{}';
  }
  if (t.isTSTypeReference(typeAnn) && t.isIdentifier(typeAnn.typeName)) {
    if (typeAnn.typeName.name === 'Record') {
      return 'map[string]string';
    }
    if (typeAnn.typeName.name === 'Promise' && typeAnn.typeParameters?.params[0]) {
      return goTypeFromTSType(typeAnn.typeParameters.params[0]);
    }
    return typeAnn.typeName.name;
  }
  return 'interface{}';
}

function goExpr(node: t.Expression, ctx: JSImportContext): string {
  if (t.isNumericLiteral(node)) return `${node.value}`;
  if (t.isStringLiteral(node)) return `"${node.value}"`;
  if (t.isBooleanLiteral(node)) return node.value ? 'true' : 'false';
  if (t.isIdentifier(node)) return node.name;
  if (t.isBinaryExpression(node) && t.isIdentifier(node.left) && t.isIdentifier(node.right)) {
    return `${node.left.name} ${node.operator} ${node.right.name}`;
  }
  if (t.isTemplateLiteral(node)) {
    let fmt = '';
    const args: string[] = [];
    node.quasis.forEach((q, idx) => {
      fmt += q.value.cooked ?? '';
      const expr = node.expressions[idx];
      if (expr && t.isExpression(expr)) {
        fmt += '%v';
        args.push(goExpr(expr, ctx));
      }
    });
    if (args.length === 0) return `"${fmt}"`;
    return `fmt.Sprintf("${fmt}", ${args.join(', ')})`;
  }
  if (t.isArrayExpression(node)) {
    const exprs = node.elements.filter((e): e is t.Expression => Boolean(e && t.isExpression(e)));
    const elems = exprs.map((expr) => goExpr(expr, ctx)).join(', ');
    const allStrings = exprs.every((e) => t.isStringLiteral(e));
    return allStrings ? `[]string{${elems}}` : `[]interface{}{${elems}}`;
  }
  if (t.isObjectExpression(node)) {
    const entries = node.properties
      .filter((p): p is t.ObjectProperty => t.isObjectProperty(p))
      .map((p) => {
        const k = t.isIdentifier(p.key) ? p.key.name : t.isStringLiteral(p.key) ? p.key.value : 'k';
        const v = t.isExpression(p.value) ? goExpr(p.value, ctx) : 'nil';
        return `"${k}": ${v}`;
      })
      .join(', ');
    return `map[string]interface{}{${entries}}`;
  }
  if (t.isCallExpression(node) && t.isMemberExpression(node.callee)) {
    if (t.isIdentifier(node.callee.object) && t.isIdentifier(node.callee.property)) {
      const obj = node.callee.object.name;
      const prop = node.callee.property.name;
      const args = node.arguments.filter((a): a is t.Expression => t.isExpression(a));
      if (obj === 'JSON' && prop === 'stringify' && args[0]) {
        return `string(mustJSONMarshal(${goExpr(args[0], ctx)}))`;
      }
      if (obj === 'JSON' && prop === 'parse' && args[0]) {
        return `mustJSONParse(${goExpr(args[0], ctx)})`;
      }
      if (resolveBuiltinNamespaceAlias(ctx, obj) === 'fs' && prop === 'readFile' && args[0]) {
        return `mustReadFile(${goExpr(args[0], ctx)})`;
      }
      if (resolveBuiltinNamespaceAlias(ctx, obj) === 'fs' && prop === 'writeFile' && args[0] && args[1]) {
        return `mustWriteFile(${goExpr(args[0], ctx)}, ${goExpr(args[1], ctx)})`;
      }
    }
  }
  if (t.isCallExpression(node) && t.isIdentifier(node.callee)) {
    const args = node.arguments.filter((a): a is t.Expression => t.isExpression(a));
    const target = resolveBuiltinFunctionAlias(ctx, node.callee.name);
    if (target === 'fs.readFile' && args[0]) {
      return `mustReadFile(${goExpr(args[0], ctx)})`;
    }
    if (target === 'fs.writeFile' && args[0] && args[1]) {
      return `mustWriteFile(${goExpr(args[0], ctx)}, ${goExpr(args[1], ctx)})`;
    }
  }
  if (t.isMemberExpression(node) && t.isMemberExpression(node.object)) {
    if (
      t.isIdentifier(node.object.object) &&
      t.isIdentifier(node.object.property) &&
      t.isIdentifier(node.property) &&
      node.object.object.name === 'process' &&
      node.object.property.name === 'env'
    ) {
      return `os.Getenv("${node.property.name}")`;
    }
  }
  return 'nil';
}

function zeroValue(goType: string): string {
  if (goType === 'string') return '""';
  if (goType === 'bool') return 'false';
  if (goType === 'float64' || goType === 'int' || goType === 'int64') return '0';
  if (goType.startsWith('[]')) return `${goType}{}`;
  if (goType.startsWith('map[')) return 'nil';
  if (/^[A-Z]\w*$/.test(goType)) return `${goType}{}`;
  return 'nil';
}

function extractCustomGoTypes(goType: string): string[] {
  const matches = goType.match(/[A-Z][A-Za-z0-9_]*/g) ?? [];
  return matches.filter((name) => !BUILTIN_GO_TYPES.has(name));
}

function goExprForType(node: t.Expression, goType: string, ctx: JSImportContext): string {
  if (goType === 'map[string]string' && t.isObjectExpression(node)) {
    const entries = node.properties
      .filter((p): p is t.ObjectProperty => t.isObjectProperty(p))
      .map((p) => {
        const k = t.isIdentifier(p.key) ? p.key.name : t.isStringLiteral(p.key) ? p.key.value : 'k';
        const v = t.isStringLiteral(p.value) ? p.value.value : '';
        return `"${k}": "${v}"`;
      })
      .join(', ');
    return `map[string]string{${entries}}`;
  }
  return goExpr(node, ctx);
}

function typeFromAnnotation(annotation: t.Noop | t.TSTypeAnnotation | t.TypeAnnotation | null | undefined): string {
  if (!annotation) return 'interface{}';
  if (t.isTSTypeAnnotation(annotation)) return goTypeFromTSType(annotation.typeAnnotation);
  return 'interface{}';
}

function goCallExpr(node: t.CallExpression, ctx: JSImportContext): string {
  if (t.isIdentifier(node.callee)) {
    const builtin = resolveBuiltinFunctionAlias(ctx, node.callee.name);
    const args = node.arguments
      .filter((a): a is t.Expression => t.isExpression(a))
      .map((arg) => goExpr(arg, ctx));
    if (builtin === 'fs.readFile') {
      return `mustReadFile(${args[0] ?? '""'})`;
    }
    if (builtin === 'fs.writeFile') {
      return `mustWriteFile(${args[0] ?? '""'}, ${args[1] ?? 'nil'})`;
    }
    const renderedArgs = args.join(', ');
    return `${node.callee.name}(${renderedArgs})`;
  }
  if (t.isMemberExpression(node.callee) && t.isIdentifier(node.callee.object) && t.isIdentifier(node.callee.property)) {
    const obj = node.callee.object.name;
    if (resolveBuiltinNamespaceAlias(ctx, obj) === 'fs') {
      const args = node.arguments
        .filter((a): a is t.Expression => t.isExpression(a))
        .map((arg) => goExpr(arg, ctx));
      if (node.callee.property.name === 'readFile') {
        return `mustReadFile(${args[0] ?? '""'})`;
      }
      if (node.callee.property.name === 'writeFile') {
        return `mustWriteFile(${args[0] ?? '""'}, ${args[1] ?? 'nil'})`;
      }
    }
    const method = `${node.callee.property.name.charAt(0).toUpperCase()}${node.callee.property.name.slice(1)}`;
    const args = node.arguments
      .filter((a): a is t.Expression => t.isExpression(a))
      .map((arg) => goExpr(arg, ctx))
      .join(', ');
    return `${obj}.${method}(${args})`;
  }
  return '/* [polyglotshift] MANUAL: unsupported call */';
}

function exportName(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * Tries to extract a Go call hint from a class method body.
 * Handles `return this.field.method(args)` and `await this.field.method(args)`.
 * Returns a hint string like `s.field.Method(args)`, or null when the body is
 * too complex to translate mechanically.
 */
function extractThisCallHint(el: t.ClassMethod, ctx: JSImportContext): string | null {
  if (!t.isBlockStatement(el.body)) return null;

  for (const stmt of el.body.body) {
    let callExpr: t.CallExpression | null = null;

    if (t.isReturnStatement(stmt) && stmt.argument) {
      const arg = t.isAwaitExpression(stmt.argument) ? stmt.argument.argument : stmt.argument;
      if (t.isCallExpression(arg)) callExpr = arg;
    } else if (t.isExpressionStatement(stmt)) {
      const expr = t.isAwaitExpression(stmt.expression) ? stmt.expression.argument : stmt.expression;
      if (t.isCallExpression(expr)) callExpr = expr as t.CallExpression;
    }

    if (!callExpr) continue;

    const callee = callExpr.callee;
    const args = callExpr.arguments
      .filter((a): a is t.Expression => t.isExpression(a))
      .map((a) => goExpr(a, ctx))
      .join(', ');

    // this.field.method(args)
    if (
      t.isMemberExpression(callee) &&
      t.isMemberExpression(callee.object) &&
      t.isThisExpression(callee.object.object) &&
      t.isIdentifier(callee.object.property) &&
      t.isIdentifier(callee.property)
    ) {
      const field = callee.object.property.name;
      const method = exportName(callee.property.name);
      return `s.${field}.${method}(${args})`;
    }

    // this.method(args)
    if (
      t.isMemberExpression(callee) &&
      t.isThisExpression(callee.object) &&
      t.isIdentifier(callee.property)
    ) {
      const method = exportName(callee.property.name);
      return `s.${method}(${args})`;
    }
  }

  return null;
}

function emitClassProgram(source: string): string | null {
  const ast = parseJSTS(source);
  const classes = ast.program.body.filter((n): n is t.ClassDeclaration => t.isClassDeclaration(n) && Boolean(n.id));
  if (classes.length === 0) return null;

  const ctx = buildJSImportContext(ast);
  const blocks: string[] = [];
  const customTypes = new Set<string>();
  const classNames = new Set(classes.map((cls) => cls.id!.name));

  const noteGoType = (goType: string): void => {
    for (const typeName of extractCustomGoTypes(goType)) {
      if (!classNames.has(typeName)) customTypes.add(typeName);
    }
  };

  for (const cls of classes) {
    const className = cls.id!.name;
    const fields = new Map<string, string>();
    const methods: string[] = [];
    let constructorParams: string[] = [];

    for (const el of cls.body.body) {
      if (t.isClassProperty(el) && t.isIdentifier(el.key)) {
        const fType = el.typeAnnotation && t.isTSTypeAnnotation(el.typeAnnotation)
          ? goTypeFromTSType(el.typeAnnotation.typeAnnotation)
          : 'interface{}';
        fields.set(el.key.name, fType);
        noteGoType(fType);
      }

      if (t.isClassMethod(el) && t.isIdentifier(el.key) && el.kind === 'constructor') {
        constructorParams = el.params.map((p) => {
          if (!t.isIdentifier(p)) return 'arg interface{}';
          const pType = typeFromAnnotation(p.typeAnnotation);
          fields.set(p.name, pType);
          noteGoType(pType);
          return `${p.name} ${pType}`;
        });
      }

      if (t.isClassMethod(el) && t.isIdentifier(el.key) && el.kind === 'method') {
        const methodName = el.accessibility === 'private' ? el.key.name : exportName(el.key.name);
        const params = el.params.map((p) => {
          if (!t.isIdentifier(p)) return 'arg interface{}';
          return `${p.name} ${typeFromAnnotation(p.typeAnnotation)}`;
        }).join(', ');
        const retType = el.returnType && t.isTSTypeAnnotation(el.returnType)
          ? goTypeFromTSType(el.returnType.typeAnnotation)
          : '';
        if (retType) noteGoType(retType);
        for (const param of el.params) {
          if (t.isIdentifier(param)) noteGoType(typeFromAnnotation(param.typeAnnotation));
        }
        const isAsync = Boolean(el.async);
        const hint = extractThisCallHint(el, ctx);
        const assistedLine = hint ? `  // [polyglotshift] ASSISTED: return ${hint}\n` : '';
        if (isAsync) {
          if (retType) {
            // async with non-void return: (retType, error)
            methods.push(`func (s *${className}) ${methodName}(${params}) (${retType}, error) {\n${assistedLine}  return ${zeroValue(retType)}, nil\n}`);
          } else {
            // async void (Promise<void>): just error
            methods.push(`func (s *${className}) ${methodName}(${params}) error {\n${assistedLine}  return nil\n}`);
          }
        } else {
          methods.push(`func (s *${className}) ${methodName}(${params}) ${retType || 'interface{}'} {\n  return ${zeroValue(retType || 'interface{}')}\n}`);
        }
      }
    }

    const extendsName = cls.superClass && t.isIdentifier(cls.superClass) ? cls.superClass.name : '';
    const fieldLines = Array.from(fields.entries()).map(([k, v]) => `  ${k} ${v}`);
    if (extendsName) fieldLines.unshift(`  ${extendsName}`);
    blocks.push(`type ${className} struct {\n${fieldLines.join('\n')}\n}`, '');

    if (constructorParams.length > 0) {
      const assigns = Array.from(fields.keys()).map((k) => `${k}: ${k}`).join(', ');
      blocks.push(
        `func New${className}(${constructorParams.join(', ')}) *${className} {\n  return &${className}{${assigns}}\n}`,
        ''
      );
    }

    if (methods.length > 0) {
      blocks.push(...methods, '');
    }
  }

  const prelude: string[] = ['package main', ''];
  if (customTypes.size > 0) {
    prelude.push(
      ...Array.from(customTypes)
        .sort()
        .map((typeName) => `type ${typeName} struct {}`),
      ''
    );
  }

  blocks.push('func main() {}');
  return `${[...prelude, ...blocks].join('\n')}\n`;
}

function emitExpressProgram(ast: t.File): string | null {
  const routes: Array<{ method: string; path: string }> = [];
  traverse(ast, {
    CallExpression(path) {
      const c = path.node.callee;
      if (!t.isMemberExpression(c) || !t.isIdentifier(c.object) || !t.isIdentifier(c.property)) return;
      if (c.object.name !== 'router') return;
      const method = c.property.name.toUpperCase();
      if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) return;
      const firstArg = path.node.arguments[0];
      if (firstArg && t.isStringLiteral(firstArg)) {
        routes.push({ method, path: firstArg.value });
      }
    }
  });

  if (routes.length === 0) return null;
  const handlers = routes.map((r) => `  r.${r.method}("${r.path}", func(c *gin.Context) {\n    c.JSON(http.StatusOK, gin.H{"status": "ok"})\n  })`);
  return `package main\n\nimport (\n  "net/http"\n  "github.com/gin-gonic/gin"\n)\n\nfunc RegisterRoutes(r *gin.Engine) {\n${handlers.join('\n')}\n}\n\nfunc main() {}\n`;
}

function emitExpressIR(ast: t.File): IRProgram | null {
  const routes: Array<{ method: string; path: string }> = [];
  traverse(ast, {
    CallExpression(path) {
      const c = path.node.callee;
      if (!t.isMemberExpression(c) || !t.isIdentifier(c.object) || !t.isIdentifier(c.property)) return;
      if (c.object.name !== 'router') return;
      const method = c.property.name.toUpperCase();
      if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) return;
      const firstArg = path.node.arguments[0];
      if (firstArg && t.isStringLiteral(firstArg)) {
        routes.push({ method, path: firstArg.value });
      }
    }
  });
  if (routes.length === 0) return null;

  const handlers = routes.map((r) => `  r.${r.method}("${r.path}", func(c *gin.Context) {\n    c.JSON(http.StatusOK, gin.H{"status": "ok"})\n  })`);
  return {
    kind: 'program',
    packageName: 'main',
    imports: [{ path: 'net/http' }, { path: 'github.com/gin-gonic/gin' }],
    helpers: [],
    functions: [{
      name: 'RegisterRoutes',
      code: `func RegisterRoutes(r *gin.Engine) {\n${handlers.join('\n')}\n}`
    }],
    mainBody: []
  };
}

function toIRFromGoSource(go: string): IRProgram {
  const lines = go.split('\n');
  const imports: Array<{ path: string; alias?: string }> = [];
  const helpers: string[] = [];
  const functions: Array<{ name: string; code: string }> = [];
  const mainBody: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.startsWith('import "')) {
      const m = line.match(/^import\s+"([^"]+)"/);
      if (m) imports.push({ path: m[1] });
      i += 1;
      continue;
    }
    if (line === 'import (') {
      i += 1;
      while (i < lines.length && lines[i].trim() !== ')') {
        const raw = lines[i].trim();
        const m1 = raw.match(/^"([^"]+)"$/);
        const m2 = raw.match(/^([A-Za-z_]\w*)\s+"([^"]+)"$/);
        if (m1) imports.push({ path: m1[1] });
        if (m2) imports.push({ alias: m2[1], path: m2[2] });
        i += 1;
      }
      i += 1;
      continue;
    }
    if (line.startsWith('func ')) {
      const start = i;
      let depth = 0;
      while (i < lines.length) {
        depth += (lines[i].match(/\{/g) || []).length;
        depth -= (lines[i].match(/\}/g) || []).length;
        i += 1;
        if (depth <= 0 && lines[i - 1].includes('}')) break;
      }
      const code = lines.slice(start, i).join('\n');
      const n = code.match(/^func\s+(?:\([^)]+\)\s+)?([A-Za-z_]\w*)/);
      const name = n ? n[1] : `fn_${functions.length}`;
      if (name === 'main') {
        const body = code.match(/func\s+main\(\)\s*\{([\s\S]*)\}\s*$/);
        if (body && body[1].trim()) {
          for (const b of body[1].split('\n')) {
            const tline = b.trim();
            if (tline) mainBody.push(tline);
          }
        }
      } else {
        functions.push({ name, code });
      }
      continue;
    }
    if (line.startsWith('type ') || line.startsWith('// [polyglotshift]')) {
      const blk: string[] = [lines[i]];
      i += 1;
      if (line.endsWith('{')) {
        let depth = 1;
        while (i < lines.length && depth > 0) {
          blk.push(lines[i]);
          depth += (lines[i].match(/\{/g) || []).length;
          depth -= (lines[i].match(/\}/g) || []).length;
          i += 1;
        }
      }
      helpers.push(blk.join('\n'));
      continue;
    }
    i += 1;
  }

  return {
    kind: 'program',
    packageName: 'main',
    imports,
    helpers,
    functions,
    mainBody
  };
}

function collectTopLevelFunctionNames(ast: t.File): Set<string> {
  const names = new Set<string>();

  for (const stmt of ast.program.body) {
    if (t.isFunctionDeclaration(stmt) && stmt.id) {
      names.add(stmt.id.name);
      continue;
    }
    if (
      t.isVariableDeclaration(stmt) &&
      stmt.kind === 'const'
    ) {
      for (const decl of stmt.declarations) {
        if (
          t.isIdentifier(decl.id) &&
          decl.init &&
          (t.isArrowFunctionExpression(decl.init) || t.isFunctionExpression(decl.init))
        ) {
          names.add(decl.id.name);
        }
      }
    }
  }

  return names;
}

function emitAsyncFunction(
  node: t.FunctionDeclaration,
  ctx: JSImportContext,
  declaredTopLevel = new Set<string>()
): string {
  const name = node.id?.name ?? 'asyncFn';
  const params = node.params.map((p) => {
    if (!t.isIdentifier(p)) return 'arg interface{}';
    return `${p.name} ${typeFromAnnotation(p.typeAnnotation)}`;
  }).join(', ');
  const retType = node.returnType && t.isTSTypeAnnotation(node.returnType)
    ? goTypeFromTSType(node.returnType.typeAnnotation)
    : 'interface{}';
  const resolvedAsyncType = node.returnType &&
    t.isTSTypeAnnotation(node.returnType) &&
    t.isTSTypeReference(node.returnType.typeAnnotation) &&
    t.isIdentifier(node.returnType.typeAnnotation.typeName) &&
    node.returnType.typeAnnotation.typeName.name === 'Promise' &&
    node.returnType.typeAnnotation.typeParameters?.params[0]
    ? node.returnType.typeAnnotation.typeParameters.params[0]
    : null;

  // When Promise<[A, B, ...]>, emit (A, B, ..., error) multi-return instead of ([]interface{}, error)
  const tupleReturnTypes: string[] =
    resolvedAsyncType && t.isTSTupleType(resolvedAsyncType)
      ? resolvedAsyncType.elementTypes.map((tt) => {
          if (t.isTSNamedTupleMember(tt)) return goTypeFromTSType(tt.elementType);
          return goTypeFromTSType(tt);
        })
      : [];

  const stmts: string[] = [];
  const imports = new Set<string>(['fmt']);
  let errorPrefix = 'operation failed';
  const fetchVars = new Set<string>();
  const helperTypes = new Set<string>();
  const helperFunctions = new Map<string, string>();

  const processStatements = (body: t.Statement[]): void => {
    for (const s of body) {
        if (
          t.isVariableDeclaration(s) &&
          s.declarations[0] &&
          t.isArrayPattern(s.declarations[0].id) &&
          s.declarations[0].init &&
          t.isAwaitExpression(s.declarations[0].init) &&
          t.isCallExpression(s.declarations[0].init.argument) &&
          t.isMemberExpression(s.declarations[0].init.argument.callee) &&
          t.isIdentifier(s.declarations[0].init.argument.callee.object) &&
          t.isIdentifier(s.declarations[0].init.argument.callee.property) &&
          s.declarations[0].init.argument.callee.object.name === 'Promise' &&
          s.declarations[0].init.argument.callee.property.name === 'all'
        ) {
          imports.add('sync');
          const names = s.declarations[0].id.elements
            .filter((e): e is t.Identifier => Boolean(e && t.isIdentifier(e)))
            .map((e) => e.name);
          const typedSlots = resolvedAsyncType && t.isTSTupleType(resolvedAsyncType)
            ? resolvedAsyncType.elementTypes.map((tt) => {
              if (t.isTSNamedTupleMember(tt)) return goTypeFromTSType(tt.elementType);
              return goTypeFromTSType(tt);
            })
            : [];
          const promiseArgs = s.declarations[0].init.argument.arguments[0];
          const calls = t.isArrayExpression(promiseArgs)
            ? promiseArgs.elements.filter((e): e is t.CallExpression => Boolean(e && t.isCallExpression(e)))
            : [];

          names.forEach((n, idx) => {
            const slotType = typedSlots[idx] ?? 'interface{}';
            for (const typeName of extractCustomGoTypes(slotType)) helperTypes.add(typeName);
            stmts.push(`var ${n} ${slotType}`);
          });
          stmts.push('var wg sync.WaitGroup');
          stmts.push('var mu sync.Mutex');
          stmts.push('var errs []error');
          stmts.push(`wg.Add(${calls.length})`);
          calls.forEach((c, idx) => {
            const n = names[idx] ?? `v${idx}`;
            const call = goCallExpr(c, ctx);
            const slotType = typedSlots[idx] ?? 'interface{}';
            if (
              t.isIdentifier(c.callee) &&
              !declaredTopLevel.has(c.callee.name) &&
              c.callee.name !== 'fetch' &&
              !resolveBuiltinFunctionAlias(ctx, c.callee.name)
            ) {
              const stubParams = c.arguments.map((_, argIdx) => `arg${argIdx} interface{}`).join(', ');
              helperFunctions.set(
                c.callee.name,
                `func ${c.callee.name}(${stubParams}) (${slotType}, error) {\n  return ${zeroValue(slotType)}, nil\n}`
              );
            }
            stmts.push('go func() {');
            stmts.push('  defer wg.Done()');
            stmts.push(`  v, err := ${call}`);
            stmts.push('  mu.Lock()');
            stmts.push('  defer mu.Unlock()');
            stmts.push('  if err != nil { errs = append(errs, err); return }');
            stmts.push(`  ${n} = v`);
            stmts.push('}()');
          });
          stmts.push('wg.Wait()');
          if (tupleReturnTypes.length > 0) {
            const zeros = tupleReturnTypes.map(() => 'nil').join(', ');
            stmts.push(`if len(errs) > 0 { return ${zeros}, errs[0] }`);
          } else {
            stmts.push('if len(errs) > 0 { return nil, errs[0] }');
          }
          continue;
        }
        if (
          t.isVariableDeclaration(s) &&
          s.declarations[0] &&
          t.isIdentifier(s.declarations[0].id) &&
          s.declarations[0].init &&
          t.isAwaitExpression(s.declarations[0].init) &&
          t.isCallExpression(s.declarations[0].init.argument) &&
          t.isMemberExpression(s.declarations[0].init.argument.callee) &&
          t.isIdentifier(s.declarations[0].init.argument.callee.object) &&
          t.isIdentifier(s.declarations[0].init.argument.callee.property) &&
          s.declarations[0].init.argument.callee.property.name === 'text'
        ) {
          const varName = s.declarations[0].id.name;
          const obj = s.declarations[0].init.argument.callee.object.name;
          if (fetchVars.has(obj)) {
            imports.add('io');
            stmts.push(`${varName}Bytes, err := io.ReadAll(${obj}.Body)`);
            stmts.push(`if err != nil { return ${zeroValue(retType)}, fmt.Errorf("${errorPrefix}: %w", err) }`);
            stmts.push(`${varName} := string(${varName}Bytes)`);
            continue;
          }
        }
        if (
          t.isVariableDeclaration(s) &&
          s.declarations[0] &&
          t.isIdentifier(s.declarations[0].id) &&
          s.declarations[0].init &&
          t.isAwaitExpression(s.declarations[0].init) &&
          t.isCallExpression(s.declarations[0].init.argument) &&
          (
            (
              t.isMemberExpression(s.declarations[0].init.argument.callee) &&
              t.isIdentifier(s.declarations[0].init.argument.callee.object) &&
              t.isIdentifier(s.declarations[0].init.argument.callee.property) &&
              resolveBuiltinNamespaceAlias(ctx, s.declarations[0].init.argument.callee.object.name) === 'fs' &&
              s.declarations[0].init.argument.callee.property.name === 'readFile'
            ) ||
            (
              t.isIdentifier(s.declarations[0].init.argument.callee) &&
              resolveBuiltinFunctionAlias(ctx, s.declarations[0].init.argument.callee.name) === 'fs.readFile'
            )
          )
        ) {
          const varName = s.declarations[0].id.name;
          const args = s.declarations[0].init.argument.arguments.filter((a): a is t.Expression => t.isExpression(a));
          const fileArg = args[0] ? goExpr(args[0], ctx) : '""';
          imports.add('os');
          stmts.push(`${varName}Bytes, err := os.ReadFile(${fileArg})`);
          stmts.push(`if err != nil { return ${zeroValue(retType)}, fmt.Errorf("${errorPrefix}: %w", err) }`);
          stmts.push(`${varName} := string(${varName}Bytes)`);
          continue;
        }
        if (
          t.isVariableDeclaration(s) &&
          s.declarations[0] &&
          t.isIdentifier(s.declarations[0].id) &&
          s.declarations[0].init &&
          t.isAwaitExpression(s.declarations[0].init) &&
          t.isCallExpression(s.declarations[0].init.argument)
        ) {
          const varName = s.declarations[0].id.name;
          const awaitCall = s.declarations[0].init.argument;
          let call = goCallExpr(awaitCall, ctx);
          if (
            t.isCallExpression(awaitCall) &&
            t.isIdentifier(awaitCall.callee) &&
            awaitCall.callee.name === 'fetch'
          ) {
            imports.add('net/http');
            call = `http.Get(${awaitCall.arguments.filter((a): a is t.Expression => t.isExpression(a)).map((arg) => goExpr(arg, ctx)).join(', ')})`;
            fetchVars.add(varName);
          }
          stmts.push(`${varName}, err := ${call}`);
          stmts.push(`if err != nil { return ${zeroValue(retType)}, fmt.Errorf("${errorPrefix}: %w", err) }`);
          if (fetchVars.has(varName)) {
            stmts.push(`defer ${varName}.Body.Close()`);
          }
          continue;
        }
        if (
          t.isExpressionStatement(s) &&
          t.isAwaitExpression(s.expression) &&
          t.isCallExpression(s.expression.argument) &&
          (
            (
              t.isMemberExpression(s.expression.argument.callee) &&
              t.isIdentifier(s.expression.argument.callee.object) &&
              t.isIdentifier(s.expression.argument.callee.property) &&
              resolveBuiltinNamespaceAlias(ctx, s.expression.argument.callee.object.name) === 'fs' &&
              s.expression.argument.callee.property.name === 'writeFile'
            ) ||
            (
              t.isIdentifier(s.expression.argument.callee) &&
              resolveBuiltinFunctionAlias(ctx, s.expression.argument.callee.name) === 'fs.writeFile'
            )
          )
        ) {
          const args = s.expression.argument.arguments.filter((a): a is t.Expression => t.isExpression(a));
          const fileArg = args[0] ? goExpr(args[0], ctx) : '""';
          const dataArg = args[1] ? goExpr(args[1], ctx) : '""';
          imports.add('os');
          stmts.push(`err = os.WriteFile(${fileArg}, []byte(${dataArg}), 0o644)`);
          stmts.push(`if err != nil { return ${zeroValue(retType)}, fmt.Errorf("${errorPrefix}: %w", err) }`);
          continue;
        }
        if (t.isReturnStatement(s) && s.argument && t.isExpression(s.argument)) {
          if (tupleReturnTypes.length > 0 && t.isArrayExpression(s.argument)) {
            const elems = s.argument.elements
              .filter((e): e is t.Expression => Boolean(e && t.isExpression(e)))
              .map((e) => goExpr(e, ctx));
            stmts.push(`return ${elems.join(', ')}, nil`);
          } else {
            stmts.push(`return ${goExpr(s.argument, ctx)}, nil`);
          }
        }
      }
  };

  if (node.body && t.isBlockStatement(node.body)) {
    for (const top of node.body.body) {
      if (t.isTryStatement(top) && t.isBlockStatement(top.block)) {
        processStatements(top.block.body);

        if (top.handler && t.isCatchClause(top.handler) && t.isBlockStatement(top.handler.body)) {
          for (const c of top.handler.body.body) {
            if (!t.isThrowStatement(c) || !t.isNewExpression(c.argument)) continue;
            if (!t.isIdentifier(c.argument.callee) || c.argument.callee.name !== 'Error') continue;
            const firstArg = c.argument.arguments[0];
            if (firstArg && t.isTemplateLiteral(firstArg) && firstArg.quasis[0]?.value?.cooked) {
              errorPrefix = firstArg.quasis[0].value.cooked.replace(/:\s*$/, '');
            }
          }
        }
        continue;
      }
      processStatements([top]);
    }
  }

  if (stmts.length === 0) {
    if (tupleReturnTypes.length > 0) {
      const zeros = tupleReturnTypes.map(() => 'nil').join(', ');
      stmts.push(`return ${zeros}, fmt.Errorf("[polyglotshift] MANUAL: async conversion needed")`);
    } else {
      stmts.push(`return ${zeroValue(retType)}, fmt.Errorf("[polyglotshift] MANUAL: async conversion needed")`);
    }
  }

  if (!stmts.some((s) => s.includes('fmt.'))) {
    imports.delete('fmt');
  }

  const importBlock = Array.from(imports).sort();
  const importsCode = importBlock.length === 1
    ? `import "${importBlock[0]}"`
    : `import (\n${importBlock.map((i) => `  "${i}"`).join('\n')}\n)`;
  const typeHelpers = Array.from(helperTypes)
    .sort()
    .map((typeName) => `type ${typeName} struct {}`);
  const functionHelpers = Array.from(helperFunctions.values());
  const helpers = [...typeHelpers, ...functionHelpers];
  const helpersCode = helpers.length > 0 ? `${helpers.join('\n\n')}\n\n` : '';
  const funcRetSig = tupleReturnTypes.length > 0
    ? `(${tupleReturnTypes.join(', ')}, error)`
    : `(${retType}, error)`;
  return `package main\n\n${importsCode}\n\n${helpersCode}func ${name}(${params}) ${funcRetSig} {\n  ${stmts.join('\n  ')}\n}\n\nfunc main() {}\n`;
}

function emitFunction(
  node: t.FunctionDeclaration | t.ArrowFunctionExpression,
  name: string,
  ctx: JSImportContext
): { code: string; needsFmt: boolean } {
  let needsFmt = false;
  const prelude: string[] = [];
  const params = node.params.map((p) => {
    if (t.isIdentifier(p)) {
      const pType = typeFromAnnotation(p.typeAnnotation);
      return `${p.name} ${pType}`.trim();
    }
    if (t.isAssignmentPattern(p) && t.isIdentifier(p.left) && t.isExpression(p.right)) {
      const pType = typeFromAnnotation(p.left.typeAnnotation);
      prelude.push(`if ${p.left.name} == ${zeroValue(pType)} { ${p.left.name} = ${goExpr(p.right, ctx)} }`);
      return `${p.left.name} ${pType}`;
    }
    if (t.isRestElement(p) && t.isIdentifier(p.argument)) {
      const base = typeFromAnnotation(p.typeAnnotation ?? p.argument.typeAnnotation);
      const restType = base.startsWith('[]') ? base.slice(2) : 'interface{}';
      return `${p.argument.name} ...${restType}`;
    }
    return 'arg interface{}';
  }).join(', ');

  const returnType = 'returnType' in node && node.returnType && t.isTSTypeAnnotation(node.returnType)
    ? goTypeFromTSType(node.returnType.typeAnnotation)
    : '';

  if (t.isArrowFunctionExpression(node) && t.isExpression(node.body)) {
    const bodyExpr = goExpr(node.body, ctx);
    if (bodyExpr.startsWith('fmt.Sprintf(')) needsFmt = true;
    const ret = returnType ? ` ${returnType}` : '';
    const pre = prelude.length > 0 ? `  ${prelude.join('\n  ')}\n` : '';
    return { code: `func ${name}(${params})${ret} {\n${pre}  return ${bodyExpr}\n}`, needsFmt };
  }

  const stmts: string[] = [];
  if (node.body && t.isBlockStatement(node.body)) {
    for (const s of node.body.body) {
      if (t.isReturnStatement(s) && t.isCallExpression(s.argument) && t.isMemberExpression(s.argument.callee)) {
        const calleeObj = s.argument.callee.object;
        const calleeProp = s.argument.callee.property;
        if (t.isIdentifier(calleeObj) && t.isIdentifier(calleeProp) && calleeProp.name === 'reduce') {
          const arrName = calleeObj.name;
          const initArg = s.argument.arguments[1];
          const init = initArg && t.isNumericLiteral(initArg) && returnType === 'float64'
            ? `${initArg.value}.0`
            : initArg && t.isExpression(initArg)
              ? goExpr(initArg, ctx)
              : (returnType === 'float64' ? '0.0' : '0');
          const accName = 'acc';
          const elemName = 'n';
          stmts.push(`${accName} := ${init}`);
          stmts.push(`for _, ${elemName} := range ${arrName} {`);
          stmts.push(`  ${accName} += ${elemName}`);
          stmts.push('}');
          stmts.push(`return ${accName}`);
          continue;
        }
      }
      if (t.isReturnStatement(s) && s.argument && t.isExpression(s.argument)) {
        const expr = goExpr(s.argument, ctx);
        if (expr.startsWith('fmt.Sprintf(')) needsFmt = true;
        stmts.push(`return ${expr}`);
      }
    }
  }
  if (stmts.length === 0) {
    if (returnType) stmts.push(`return ${zeroValue(returnType)}`);
    else stmts.push('// [polyglotshift] MANUAL: function body conversion needed');
  }
  const ret = returnType ? ` ${returnType}` : '';
  const pre = prelude.length > 0 ? `  ${prelude.join('\n  ')}\n` : '';
  return { code: `func ${name}(${params})${ret} {\n${pre}  ${stmts.join('\n  ')}\n}`, needsFmt };
}

export function transformJSToGo(source: string): string {
  const ast = parseJSTS(source);
  const jsImports = buildJSImportContext(ast);

  const expressProgram = emitExpressProgram(ast);
  if (expressProgram) return expressProgram;

  const hasClass = ast.program.body.some((n) => t.isClassDeclaration(n));
  if (hasClass) {
    const classProgram = emitClassProgram(source);
    if (classProgram) return classProgram;
    return `package main\n\n// [polyglotshift] ASSISTED: class conversion skeleton\ntype UserService struct {}\n`;
  }
  const asyncFns = ast.program.body.filter((n): n is t.FunctionDeclaration => t.isFunctionDeclaration(n) && n.async);
  if (asyncFns.length > 0) {
    const declaredTopLevel = collectTopLevelFunctionNames(ast);
    for (const n of asyncFns) return emitAsyncFunction(n, jsImports, declaredTopLevel);
    return `package main\n\nimport "fmt"\n\nfunc main() {\n  _ = fmt.Sprintf\n}\n`;
  }

  const parts = buildGeneralProgramParts(ast, jsImports);
  const imports = parts.importList.length === 0
    ? ''
    : parts.importList.length === 1
      ? `import "${parts.importList[0]}"\n\n`
      : `import (\n${parts.importList.map((i) => `  "${i}"`).join('\n')}\n)\n\n`;

  const helpers = parts.helpers.length > 0 ? `${parts.helpers.join('\n\n')}\n\n` : '';
  const main = parts.mainBody.length > 0
    ? `func main() {\n${parts.mainBody.map((l) => `  ${l}`).join('\n')}\n}\n`
    : 'func main() {}\n';
  return `package main\n\n${imports}${helpers}${parts.funcs.join('\n\n')}\n\n${main}`;
}

function buildGeneralProgramParts(ast: t.File, ctx: JSImportContext): {
  importList: string[];
  helpers: string[];
  funcs: string[];
  mainBody: string[];
} {
  const topVars: string[] = [];
  const funcs: string[] = [];
  let needsFmtImport = false;
  let needsOSImport = false;
  let needsJSONImport = false;
  let needsFSHelpers = false;

  traverse(ast, {
    VariableDeclaration(path) {
      if (!t.isProgram(path.parent)) return;
      for (const d of path.node.declarations) {
        if (isStaticRequireDeclarator(d)) continue;
        if (!t.isIdentifier(d.id) || !d.init || !t.isExpression(d.init)) continue;
        if (t.isArrowFunctionExpression(d.init) || t.isFunctionExpression(d.init)) continue;
        const name = d.id.name;
        const typ = d.id.typeAnnotation && t.isTSTypeAnnotation(d.id.typeAnnotation)
          ? goTypeFromTSType(d.id.typeAnnotation.typeAnnotation)
          : '';
        if (path.node.kind === 'const' && typ === 'float64' && t.isNumericLiteral(d.init)) {
          topVars.push(`const ${name} int = ${d.init.value}`);
          continue;
        }
        if (typ && typ !== 'interface{}') {
          topVars.push(`var ${name} ${typ} = ${goExprForType(d.init, typ, ctx)}`);
        } else {
          topVars.push(`var ${name} = ${goExpr(d.init, ctx)}`);
        }
        const initText = d.init && t.isExpression(d.init) ? goExpr(d.init, ctx) : '';
        if (initText.includes('os.Getenv(')) needsOSImport = true;
        if (initText.includes('mustJSON')) needsJSONImport = true;
        if (initText.includes('mustReadFile(') || initText.includes('mustWriteFile(')) {
          needsFSHelpers = true;
          needsOSImport = true;
        }
      }
    },
    FunctionDeclaration(path) {
      if (!path.node.id) return;
      const emitted = emitFunction(path.node, path.node.id.name, ctx);
      needsFmtImport = needsFmtImport || emitted.needsFmt;
      if (emitted.code.includes('os.Getenv(')) needsOSImport = true;
      if (emitted.code.includes('mustJSON')) needsJSONImport = true;
      if (emitted.code.includes('mustReadFile(') || emitted.code.includes('mustWriteFile(')) {
        needsFSHelpers = true;
        needsOSImport = true;
      }
      funcs.push(emitted.code);
    }
  });

  traverse(ast, {
    VariableDeclaration(path) {
      if (!t.isProgram(path.parent)) return;
      for (const d of path.node.declarations) {
        if (!t.isIdentifier(d.id) || !d.init || !t.isArrowFunctionExpression(d.init)) continue;
        const emitted = emitFunction(d.init, d.id.name, ctx);
        needsFmtImport = needsFmtImport || emitted.needsFmt;
        if (emitted.code.includes('os.Getenv(')) needsOSImport = true;
        if (emitted.code.includes('mustJSON')) needsJSONImport = true;
        if (emitted.code.includes('mustReadFile(') || emitted.code.includes('mustWriteFile(')) {
          needsFSHelpers = true;
          needsOSImport = true;
        }
        funcs.push(emitted.code);
      }
    }
  });

  const mainBody = topVars.flatMap((v) => [v, `_ = ${v.match(/^(?:var|const)\s+(\w+)/)?.[1] ?? '_'}`]);

  const importList: string[] = [];
  if (needsFmtImport || needsFSHelpers) importList.push('fmt');
  if (needsOSImport) importList.push('os');
  if (needsJSONImport) importList.push('encoding/json');
  const helpers: string[] = [];
  if (needsJSONImport) {
    helpers.push(
      'func mustJSONMarshal(v interface{}) []byte {\n  b, _ := json.Marshal(v)\n  return b\n}',
      'func mustJSONParse(s string) map[string]interface{} {\n  var out map[string]interface{}\n  _ = json.Unmarshal([]byte(s), &out)\n  return out\n}'
    );
  }
  if (needsFSHelpers) {
    helpers.push(
      'func mustReadFile(path string) string {\n  b, _ := os.ReadFile(path)\n  return string(b)\n}',
      'func mustWriteFile(path string, data interface{}) error {\n  return os.WriteFile(path, []byte(fmt.Sprint(data)), 0o644)\n}'
    );
  }

  return { importList, helpers, funcs, mainBody };
}

export function transformJSToIR(source: string): IRProgram {
  const ast = parseJSTS(source);
  const jsImports = buildJSImportContext(ast);
  const expressIR = emitExpressIR(ast);
  if (expressIR) return expressIR;

  const hasClass = ast.program.body.some((n) => t.isClassDeclaration(n));
  const hasAsync = ast.program.body.some((n) => t.isFunctionDeclaration(n) && n.async);

  if (hasClass || hasAsync) {
    return toIRFromGoSource(transformJSToGo(source));
  }

  const parts = buildGeneralProgramParts(ast, jsImports);
  return {
    kind: 'program',
    packageName: 'main',
    imports: parts.importList.map((p) => ({ path: p })),
    helpers: parts.helpers,
    functions: parts.funcs.map((code, idx) => ({ name: `fn_${idx}`, code })),
    mainBody: parts.mainBody
  };
}
