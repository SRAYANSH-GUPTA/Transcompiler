import { IRProgram } from '../../ir/types';
import { parseJava } from '../../parser/java-parser';
import { emitSpringController } from './spring';
import { emitPlainClass } from './classes';

/**
 * Transforms Java source to an IRProgram.
 * Priority:
 *   1. @RestController → Spring/Gin handler IR
 *   2. ExecutorService / Future → concurrency IR
 *   3. Plain class → struct + methods IR
 *   4. Fallback → MANUAL comment
 */
export function transformJavaToIR(source: string): IRProgram {
  const model = parseJava(source);

  for (const cls of model.classes) {
    const springIR = emitSpringController(cls);
    if (springIR) return springIR;
  }

  // Concurrency pattern: ExecutorService / Future
  const hasConcurrency =
    source.includes('ExecutorService') || source.includes('Future');

  if (hasConcurrency) {
    const firstClass = model.classes[0];
    const fn = firstClass?.methods.find((m) => m.name !== firstClass.name)?.name ?? 'run';
    return {
      kind: 'program',
      packageName: 'main',
      imports: [],
      helpers: [],
      functions: [
        {
          name: fn,
          code: [
            `func ${fn}() (string, error) {`,
            `  resultCh := make(chan string, 1)`,
            `  errCh := make(chan error, 1)`,
            `  go func() {`,
            `    // [polyglotshift] ASSISTED: replace stub — call the actual work and send result to resultCh, or send error to errCh`,
            `    resultCh <- ""`,
            `  }()`,
            ``,
            `  select {`,
            `  case result := <-resultCh:`,
            `    return result, nil`,
            `  case err := <-errCh:`,
            `    return "", err`,
            `  }`,
            `}`,
          ].join('\n'),
        },
      ],
      mainBody: [],
    };
  }

  // Plain class
  if (model.classes.length > 0) {
    return emitPlainClass(model.classes[0]);
  }

  // Fallback
  return {
    kind: 'program',
    packageName: 'main',
    imports: [],
    helpers: ['// [polyglotshift] MANUAL: Java construct requires manual rewrite'],
    functions: [],
    mainBody: [],
    emitMain: false,
  };
}
