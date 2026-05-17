import { FileAnalysis } from '../ir/types';
import { parseJSTS } from '../parser/js-ts-parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';

export function classifyFile(file: string, source: string): FileAnalysis {
  const loc = source.split('\n').length;
  if (!/\.(ts|js|java)$/.test(file)) return { file, level: 'AUTO', loc };

  if (file.endsWith('.java')) {
    if (/\bClass\.forName\b|\bMethod\.invoke\b/.test(source)) {
      return { file, level: 'MANUAL', reason: 'java reflection construct found', loc };
    }
    if (/\b@Transactional\b/.test(source)) {
      return { file, level: 'ASSISTED', reason: 'transaction boundary requires manual review', loc };
    }
    return { file, level: 'AUTO', loc };
  }

  try {
    const ast = parseJSTS(source);
    let manualReason = '';
    let assistedReason = '';

    traverse(ast, {
      CallExpression(path) {
        if (manualReason) return;
        if (t.isIdentifier(path.node.callee) && path.node.callee.name === 'eval') {
          manualReason = 'eval() used';
          return;
        }
        if (t.isIdentifier(path.node.callee) && path.node.callee.name === 'require') {
          const arg = path.node.arguments[0];
          if (!arg || !t.isStringLiteral(arg)) {
            manualReason = 'dynamic require() used';
          }
        }
      },
      Identifier(path) {
        if (manualReason) return;
        if (path.node.name === 'Proxy' || path.node.name === 'Reflect') {
          manualReason = 'meta-programming construct found';
        }
      },
      MemberExpression(path) {
        if (assistedReason) return;
        if (t.isIdentifier(path.node.property) && path.node.property.name === 'then') {
          assistedReason = 'promise chain requires review';
        }
      },
      TSTypeAnnotation(path) {
        if (assistedReason) return;
        if (t.isTSAnyKeyword(path.node.typeAnnotation)) {
          assistedReason = 'dynamic typing (any) requires review';
        }
      }
    });

    if (manualReason) return { file, level: 'MANUAL', reason: manualReason, loc };
    if (assistedReason) {
      return { file, level: 'ASSISTED', reason: assistedReason, loc };
    }
  } catch {
    return { file, level: 'MANUAL', reason: 'parse failure', loc };
  }

  return { file, level: 'AUTO', loc };
}
