export interface JavaParam {
  name: string;
  type: string;
  annotations: string[];
}

export interface JavaMethodModel {
  name: string;
  returnType: string;
  annotations: string[];
  annotationArgs: Record<string, string>;
  params: JavaParam[];
  /** Literal string value from a simple `return "..."` body, if extractable */
  literalStringReturn?: string;
}

export interface JavaClassModel {
  name: string;
  annotations: string[];
  annotationArgs: Record<string, string>;
  methods: JavaMethodModel[];
  /** Params from an @Autowired (or sole) constructor — the injected dependencies */
  injectedFields: Array<{ name: string; type: string }>;
}

export interface JavaParseModel {
  imports: string[];
  classes: JavaClassModel[];
}

function scoreParseModel(model: JavaParseModel): number {
  let score = model.imports.length;

  for (const cls of model.classes) {
    score += cls.annotations.length;
    if (cls.annotationArgs.value) score += 1;

    for (const method of cls.methods) {
      if (method.returnType && method.returnType !== 'Object') score += 2;
      score += method.annotations.length;
      if (method.annotationArgs.value) score += 1;

      for (const param of method.params) {
        if (param.type && param.type !== 'Object') score += 2;
        score += param.annotations.length;
      }
    }
  }

  return score;
}

function parseJavaFallback(source: string): JavaParseModel {
  const imports = Array.from(source.matchAll(/import\s+([a-zA-Z0-9_.*]+)\s*;/g)).map((m) => m[1]);
  const className = (source.match(/class\s+([A-Za-z_]\w*)/) || [])[1] || 'UnknownClass';

  const classAnnotations: string[] = [];
  const classAnnotationArgs: Record<string, string> = {};
  if (source.includes('@RestController')) classAnnotations.push('RestController');
  const reqMap = source.match(/@RequestMapping\("([^"]+)"\)/);
  if (reqMap) {
    classAnnotations.push('RequestMapping');
    classAnnotationArgs.value = reqMap[1];
  }

  const methods: JavaMethodModel[] = [];
  const methodRegex = /((?:@[A-Za-z_]\w*(?:\("([^"]*)"\))?\s*)*)\s*public\s+([A-Za-z0-9_<>,?]+)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g;
  let mm: RegExpExecArray | null;
  while ((mm = methodRegex.exec(source)) !== null) {
    const annBlock = mm[1] ?? '';
    const returnType = mm[3] ?? 'Object';
    const name = mm[4] ?? 'method';
    const rawParams = mm[5] ?? '';
    const annotations = Array.from(annBlock.matchAll(/@([A-Za-z_]\w*)/g)).map((m) => m[1]);
    const annotationArgsMap: Record<string, string> = {};
    const annArg = annBlock.match(/@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping)\("([^"]*)"\)/);
    if (annArg) annotationArgsMap.value = annArg[2];

    const params: JavaParam[] = rawParams
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        const anns = Array.from(p.matchAll(/@([A-Za-z_]\w*)/g)).map((m) => m[1]);
        const cleaned = p.replace(/@[A-Za-z_]\w*/g, '').trim();
        const parts = cleaned.split(/\s+/);
        const namePart = parts[parts.length - 1] || 'arg';
        const typePart = parts.slice(0, -1).join(' ') || 'Object';
        return { name: namePart, type: typePart, annotations: anns };
      });

    // Try to extract a simple literal string return from the approximate method body.
    // We look for the method signature in the source, then scan forward for the first `return "..."`.
    let literalStringReturn: string | undefined;
    if (returnType === 'String' || returnType === 'string') {
      const sigIdx = source.indexOf(`${name}(`);
      if (sigIdx !== -1) {
        const bodyStart = source.indexOf('{', sigIdx);
        const bodyEnd = source.indexOf('}', bodyStart);
        if (bodyStart !== -1 && bodyEnd !== -1) {
          const body = source.slice(bodyStart, bodyEnd);
          const litMatch = body.match(/return\s+"([^"]*)"\s*;/);
          if (litMatch) literalStringReturn = litMatch[1];
        }
      }
    }

    methods.push({ name, returnType, annotations, annotationArgs: annotationArgsMap, params, literalStringReturn });
  }

  // Extract injected dependencies from @Autowired constructor (or sole public constructor).
  // Pattern: optional @Autowired, then public ClassName(Type param, ...)
  const injectedFields: Array<{ name: string; type: string }> = [];
  const ctorRegex = new RegExp(
    `(?:@Autowired\\s+)?public\\s+${className}\\s*\\(([^)]*)\\)`,
    's'
  );
  const ctorMatch = ctorRegex.exec(source);
  if (ctorMatch && ctorMatch[1].trim()) {
    for (const part of ctorMatch[1].split(',')) {
      const cleaned = part.replace(/@\w+\s*/g, '').trim();
      const tokens = cleaned.split(/\s+/);
      if (tokens.length >= 2) {
        const type = tokens[tokens.length - 2];
        const name = tokens[tokens.length - 1];
        if (/^[A-Z]/.test(type) && /^[a-z]/.test(name)) {
          injectedFields.push({ name, type });
        }
      }
    }
  }

  return {
    imports,
    classes: [{
      name: className,
      annotations: classAnnotations,
      annotationArgs: classAnnotationArgs,
      methods,
      injectedFields,
    }]
  };
}

function children(node: any, key: string): any[] {
  return node?.children?.[key] ?? [];
}

function tokenImage(node: any): string {
  if (!node) return '';
  if (typeof node.image === 'string') return node.image;
  if (node.children?.Identifier?.[0]?.image) return node.children.Identifier[0].image;
  return '';
}

function annotationName(annotationNode: any): string {
  const typeName = children(annotationNode, 'typeName')[0];
  const ids = children(typeName, 'Identifier').map((t) => t.image);
  return ids.join('.');
}

function firstStringLiteral(node: any): string {
  if (!node || typeof node !== 'object') return '';
  if (node.image && /^".*"$/.test(node.image)) return node.image.slice(1, -1);
  if (node.children) {
    for (const k of Object.keys(node.children)) {
      for (const c of node.children[k]) {
        const s = firstStringLiteral(c);
        if (s) return s;
      }
    }
  }
  return '';
}

function annotationArgs(annotationNode: any): Record<string, string> {
  const out: Record<string, string> = {};
  const ev = children(annotationNode, 'elementValue')[0];
  if (ev) {
    const s = firstStringLiteral(ev);
    if (s) out.value = s;
  }
  const evpl = children(annotationNode, 'elementValuePairList')[0];
  if (evpl) {
    const pairs = children(evpl, 'elementValuePair');
    for (const p of pairs) {
      const id = tokenImage(children(p, 'Identifier')[0]);
      const val = firstStringLiteral(children(p, 'elementValue')[0]);
      if (id && val) out[id] = val;
    }
  }
  return out;
}

function parseMethod(methodNode: any): JavaMethodModel | null {
  const header = children(methodNode, 'methodHeader')[0];
  const declarator = children(header, 'methodDeclarator')[0];
  const name = tokenImage(children(declarator, 'Identifier')[0]);
  if (!name) return null;

  const result = children(header, 'result')[0];
  const returnType = tokenImage(children(result, 'unannType')[0]) || tokenImage(children(result, 'voidType')[0]) || 'Object';

  const annotations: string[] = [];
  const annotationArgsMap: Record<string, string> = {};
  for (const mm of children(methodNode, 'methodModifier')) {
    const ann = children(mm, 'annotation')[0];
    if (!ann) continue;
    const an = annotationName(ann);
    if (an) annotations.push(an);
    Object.assign(annotationArgsMap, annotationArgs(ann));
  }

  const params: JavaParam[] = [];
  const formalList = children(children(declarator, 'formalParameterList')[0], 'formalParameter');
  for (const p of formalList) {
    const pType = tokenImage(children(p, 'unannType')[0]) || 'Object';
    const pName = tokenImage(children(p, 'variableParaRegularParameter')[0]?.children?.variableDeclaratorId?.[0]);
    const anns = children(p, 'variableModifier')
      .map((vm) => children(vm, 'annotation')[0])
      .filter(Boolean)
      .map(annotationName);
    if (pName) params.push({ name: pName, type: pType, annotations: anns });
  }

  return { name, returnType, annotations, annotationArgs: annotationArgsMap, params };
}

export function parseJava(source: string): JavaParseModel {
  let cst: any;
  const fallbackModel = parseJavaFallback(source);
  try {
    // Lazy load avoids hard dependency at module init and allows runtime fallback.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { parse } = require('java-parser') as { parse: (s: string) => any };
    cst = parse(source);
  } catch {
    return fallbackModel;
  }
  const imports: string[] = [];
  const classes: JavaClassModel[] = [];

  const ordinary = children(cst, 'ordinaryCompilationUnit')[0];
  for (const imp of children(ordinary, 'importDeclaration')) {
    const qn = children(imp, 'packageOrTypeName')[0];
    const ids = children(qn, 'Identifier').map((t) => t.image);
    if (ids.length > 0) imports.push(ids.join('.'));
  }

  for (const td of children(ordinary, 'typeDeclaration')) {
    const classDecl = children(td, 'classDeclaration')[0];
    const normal = children(classDecl, 'normalClassDeclaration')[0];
    if (!normal) continue;
    const className = tokenImage(children(normal, 'typeIdentifier')[0]);
    if (!className) continue;

    const clsAnnotations: string[] = [];
    const clsAnnotationArgs: Record<string, string> = {};
    for (const mod of children(classDecl, 'classModifier')) {
      const ann = children(mod, 'annotation')[0];
      if (!ann) continue;
      const an = annotationName(ann);
      if (an) clsAnnotations.push(an);
      Object.assign(clsAnnotationArgs, annotationArgs(ann));
    }

    const methods: JavaMethodModel[] = [];
    const body = children(normal, 'classBody')[0];
    for (const decl of children(body, 'classBodyDeclaration')) {
      const member = children(decl, 'classMemberDeclaration')[0];
      const methodDecl = children(member, 'methodDeclaration')[0];
      if (!methodDecl) continue;
      const method = parseMethod(methodDecl);
      if (method) methods.push(method);
    }

    // Reuse injectedFields extracted by the fallback parser (regex-based constructor scan).
    const fallbackClass = fallbackModel.classes.find((c) => c.name === className);
    classes.push({
      name: className,
      annotations: clsAnnotations,
      annotationArgs: clsAnnotationArgs,
      methods,
      injectedFields: fallbackClass?.injectedFields ?? [],
    });
  }

  const parsedModel = { imports, classes };
  return scoreParseModel(fallbackModel) > scoreParseModel(parsedModel)
    ? fallbackModel
    : parsedModel;
}
