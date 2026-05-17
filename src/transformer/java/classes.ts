/**
 * Transforms plain (non-Spring) Java classes into Go structs + methods.
 */
import { IRProgram } from '../../ir/types';
import { JavaClassModel, JavaMethodModel } from '../../parser/java-parser';
import { mapJavaTypeToGo, goZeroValue } from './generics';
import { exceptionToMessage } from './exceptions';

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

function upperFirst(s: string): string {
  return s.length === 0 ? s : `${s[0].toUpperCase()}${s.slice(1)}`;
}

function collectNamedGoTypes(goType: string): string[] {
  const matches = goType.match(/[A-Z][A-Za-z0-9_]*/g) ?? [];
  return matches.filter((name) => !BUILTIN_GO_TYPES.has(name));
}

export function emitNamedTypeStubs(goTypes: string[], excluded: string[] = []): string[] {
  const excludedSet = new Set(excluded);
  const names = new Set<string>();

  for (const goType of goTypes) {
    for (const name of collectNamedGoTypes(goType)) {
      if (!excludedSet.has(name)) names.add(name);
    }
  }

  return Array.from(names)
    .sort()
    .map((name) => `type ${name} struct {}`);
}

/**
 * Infers struct field names+types from constructor parameters.
 * If there is no constructor, returns an empty list.
 */
function inferFields(cls: JavaClassModel): Array<{ name: string; goType: string }> {
  const ctor = cls.methods.find((m) => m.name === cls.name);
  if (!ctor) return [];
  return ctor.params.map((p) => ({
    name: p.name,
    goType: mapJavaTypeToGo(p.type),
  }));
}

/**
 * Determine whether a method should get an `error` return value.
 */
function methodNeedsErrorReturn(returnType: string, annotations: string[]): boolean {
  if (returnType.startsWith('Optional<')) return true;
  if (annotations.some((a) => /^(Get|Post|Put|Delete|Patch)Mapping$/.test(a))) return true;
  return false;
}

/**
 * Emits a single Go method for a plain Java class.
 */
function emitMethod(
  className: string,
  method: JavaMethodModel,
  addError: boolean,
  concurrency: boolean,
): string {
  const methodName = method.name;
  const returnType = method.returnType;
  const params = method.params;

  const goRet = mapJavaTypeToGo(returnType);
  const goParams = params.map((p) => `${p.name} ${mapJavaTypeToGo(p.type)}`).join(', ');
  const retSig = goRet
    ? addError ? `(${goRet}, error)` : goRet
    : addError ? 'error' : '';
  const zero = goZeroValue(goRet);

  if (concurrency) {
    const chanType = goRet.startsWith('chan ') ? goRet.slice(5) : goRet.replace(/^\*/, '') || 'string';
    return [
      `func (s *${className}) ${upperFirst(methodName)}(${goParams}) (${chanType}, error) {`,
      `  resultCh := make(chan ${chanType}, 1)`,
      `  errCh := make(chan error, 1)`,
      `  go func() {`,
      `    resultCh <- ${goZeroValue(chanType) === 'nil' ? 'nil' : goZeroValue(chanType)}`,
      `  }()`,
      ``,
      `  select {`,
      `  case result := <-resultCh:`,
      `    return result, nil`,
      `  case err := <-errCh:`,
      `    return ${goZeroValue(chanType)}, err`,
      `  }`,
      `}`,
    ].join('\n');
  }

  if (!goRet) {
    return [
      `func (s *${className}) ${upperFirst(methodName)}(${goParams})${retSig ? ' ' + retSig : ''} {`,
      `  // [polyglotshift] MANUAL: implement ${methodName}`,
      `}`,
    ].join('\n');
  }

  // Use literal string return when parser extracted one
  const literalReturn = method.literalStringReturn;
  let returnExpr: string;
  if (literalReturn !== undefined) {
    returnExpr = `"${literalReturn}"`;
  } else {
    returnExpr = zero;
  }

  const bodyLine = addError ? `return ${returnExpr}, nil` : `return ${returnExpr}`;

  return [
    `func (s *${className}) ${upperFirst(methodName)}(${goParams})${retSig ? ' ' + retSig : ''} {`,
    `  ${bodyLine}`,
    `}`,
  ].join('\n');
}

/**
 * Transforms a plain Java class model into an IR program.
 */
export function emitPlainClass(cls: JavaClassModel): IRProgram {
  const className = cls.name;
  const fields = inferFields(cls);
  const isConcurrency =
    cls.methods.some((m) => /Future|ExecutorService/.test(m.returnType)) ||
    cls.methods.some((m) => m.params.some((p) => /ExecutorService/.test(p.type)));

  // Struct definition — single-line when empty
  const structDecl =
    fields.length > 0
      ? `type ${className} struct {\n${fields.map((f) => `  ${f.name} ${f.goType}`).join('\n')}\n}`
      : `type ${className} struct {}`;

  // Constructor
  let constructorCode = '';
  if (fields.length > 0) {
    const paramList = fields.map((f) => `${f.name} ${f.goType}`).join(', ');
    const initList = fields.map((f) => `${f.name}: ${f.name}`).join(', ');
    constructorCode = [
      `func New${className}(${paramList}) *${className} {`,
      `  return &${className}{${initList}}`,
      `}`,
    ].join('\n');
  }

  // Methods (skip the constructor itself)
  const methods = cls.methods.filter((m) => m.name !== cls.name);
  const methodCodes = methods.map((m) => {
    const addErr = methodNeedsErrorReturn(m.returnType, m.annotations);
    return emitMethod(className, m, addErr, isConcurrency);
  });

  const stubTypes = emitNamedTypeStubs(
    [
      ...fields.map((f) => f.goType),
      ...methods.flatMap((m) => [
        mapJavaTypeToGo(m.returnType),
        ...m.params.map((p) => mapJavaTypeToGo(p.type)),
      ]),
    ],
    [className]
  );
  const helpers = [...stubTypes, structDecl];
  if (constructorCode) helpers.push(constructorCode);

  return {
    kind: 'program',
    packageName: 'main',
    imports: [],
    helpers,
    functions: methodCodes.map((code, idx) => ({
      name: `${className}_${idx}`,
      code,
    })),
    mainBody: [],
  };
}

// re-export helpers used by spring.ts and index.ts
export { mapJavaTypeToGo, goZeroValue, exceptionToMessage };
