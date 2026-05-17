import { parse } from '@babel/parser';
import type { File } from '@babel/types';

export function parseJSTS(source: string): File {
  return parse(source, {
    sourceType: 'unambiguous',
    plugins: ['typescript', 'classProperties', 'topLevelAwait']
  });
}
