import { IRProgram } from '../ir/types';

export interface EmitGoOptions {
  emitMain?: boolean;
  packageName?: string;
}

function emitImports(program: IRProgram): string {
  if (program.imports.length === 0) return '';
  if (program.imports.length === 1) {
    const i = program.imports[0];
    return `import \"${i.path}\"\n\n`;
  }
  const lines = program.imports.map((i) => (i.alias ? `  ${i.alias} \"${i.path}\"` : `  \"${i.path}\"`));
  return `import (\n${lines.join('\n')}\n)\n\n`;
}

export function emitGoFromIR(program: IRProgram, opts: EmitGoOptions = {}): string {
  if (program.rawGo) return program.rawGo;

  const out: string[] = [];
  const packageName = opts.packageName ?? program.packageName;
  const emitMain = opts.emitMain ?? program.emitMain ?? true;
  const liftedMainDecls = !emitMain
    ? program.mainBody.filter((line) => /^(?:var|const)\s+/.test(line.trim()))
    : [];

  out.push(`package ${packageName}`);
  out.push('');

  const imports = emitImports(program);
  if (imports) out.push(imports.trimEnd(), '');

  if (liftedMainDecls.length > 0) {
    out.push(...liftedMainDecls, '');
  }

  if (program.helpers.length > 0) {
    out.push(...program.helpers, '');
  }

  if (program.functions.length > 0) {
    out.push(...program.functions.map((f) => f.code), '');
  }

  if (emitMain) {
    const main = program.mainBody.length > 0
      ? `func main() {\n${program.mainBody.map((l) => `  ${l}`).join('\n')}\n}`
      : 'func main() {}';
    out.push(main);
  }

  return `${out.join('\n')}\n`;
}
