import * as t from '@babel/types';

type BuiltinNamespace = 'fs';
type BuiltinFunctionTarget = 'fs.readFile' | 'fs.writeFile';

export interface JSImportContext {
  namespaceAliases: Map<string, BuiltinNamespace>;
  functionAliases: Map<string, BuiltinFunctionTarget>;
}

const FS_MODULES = new Set(['fs', 'fs/promises', 'node:fs', 'node:fs/promises']);
const FS_FUNCTIONS = new Set(['readFile', 'writeFile']);

function resolveNamespaceForModule(source: string): BuiltinNamespace | null {
  if (FS_MODULES.has(source)) return 'fs';
  return null;
}

function resolveFunctionTarget(source: string, imported: string): BuiltinFunctionTarget | null {
  if (!FS_MODULES.has(source) || !FS_FUNCTIONS.has(imported)) return null;
  return `fs.${imported}` as BuiltinFunctionTarget;
}

function isStaticRequire(node: t.Expression | null | undefined): node is t.CallExpression {
  return Boolean(
    node &&
      t.isCallExpression(node) &&
      t.isIdentifier(node.callee) &&
      node.callee.name === 'require' &&
      node.arguments[0] &&
      t.isStringLiteral(node.arguments[0])
  );
}

export function buildJSImportContext(ast: t.File): JSImportContext {
  const namespaceAliases = new Map<string, BuiltinNamespace>();
  const functionAliases = new Map<string, BuiltinFunctionTarget>();

  for (const stmt of ast.program.body) {
    if (t.isImportDeclaration(stmt)) {
      const namespace = resolveNamespaceForModule(stmt.source.value);
      for (const specifier of stmt.specifiers) {
        if (!namespace) continue;
        if (t.isImportDefaultSpecifier(specifier) || t.isImportNamespaceSpecifier(specifier)) {
          namespaceAliases.set(specifier.local.name, namespace);
          continue;
        }
        if (t.isImportSpecifier(specifier)) {
          const imported = t.isIdentifier(specifier.imported)
            ? specifier.imported.name
            : specifier.imported.value;
          const target = resolveFunctionTarget(stmt.source.value, imported);
          if (target) functionAliases.set(specifier.local.name, target);
        }
      }
      continue;
    }

    if (!t.isVariableDeclaration(stmt)) continue;
    for (const decl of stmt.declarations) {
      if (!isStaticRequire(decl.init)) continue;
      const sourceArg = decl.init.arguments[0];
      if (!t.isStringLiteral(sourceArg)) continue;
      const source = sourceArg.value;
      const namespace = resolveNamespaceForModule(source);

      if (t.isIdentifier(decl.id) && namespace) {
        namespaceAliases.set(decl.id.name, namespace);
      }

      if (t.isObjectPattern(decl.id)) {
        for (const prop of decl.id.properties) {
          if (!t.isObjectProperty(prop)) continue;
          const imported = t.isIdentifier(prop.key)
            ? prop.key.name
            : t.isStringLiteral(prop.key)
              ? prop.key.value
              : '';
          const target = resolveFunctionTarget(source, imported);
          if (!target) continue;

          if (t.isIdentifier(prop.value)) {
            functionAliases.set(prop.value.name, target);
          } else if (
            t.isAssignmentPattern(prop.value) &&
            t.isIdentifier(prop.value.left)
          ) {
            functionAliases.set(prop.value.left.name, target);
          }
        }
      }
    }
  }

  return { namespaceAliases, functionAliases };
}

export function isStaticRequireDeclarator(decl: t.VariableDeclarator): boolean {
  return isStaticRequire(decl.init);
}

export function resolveBuiltinNamespaceAlias(
  ctx: JSImportContext,
  identifier: string
): BuiltinNamespace | null {
  if (identifier === 'fs') return 'fs';
  return ctx.namespaceAliases.get(identifier) ?? null;
}

export function resolveBuiltinFunctionAlias(
  ctx: JSImportContext,
  identifier: string
): BuiltinFunctionTarget | null {
  return ctx.functionAliases.get(identifier) ?? null;
}
