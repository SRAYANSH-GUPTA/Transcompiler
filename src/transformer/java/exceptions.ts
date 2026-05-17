/**
 * Maps Java checked exceptions to Go error-return patterns.
 */

/** Well-known exception type → descriptive error message */
const EXCEPTION_MESSAGES: Record<string, string> = {
  NotFoundException: 'not found',
  NoSuchElementException: 'element not found',
  IllegalArgumentException: 'invalid argument',
  IllegalStateException: 'illegal state',
  NullPointerException: 'null pointer dereference',
  IOException: 'I/O error',
  FileNotFoundException: 'file not found',
  ClassNotFoundException: 'class not found',
  UnsupportedOperationException: 'unsupported operation',
  IndexOutOfBoundsException: 'index out of bounds',
  RuntimeException: 'runtime error',
  Exception: 'operation failed',
  Throwable: 'operation failed',
};

/**
 * Returns a human-readable error message for a Java exception type name.
 * Falls back to a lowercase-derived message when the type is not in the map.
 */
export function exceptionToMessage(exceptionType: string): string {
  if (EXCEPTION_MESSAGES[exceptionType]) return EXCEPTION_MESSAGES[exceptionType];
  // Derive from name: "DatabaseException" → "database error"
  const stripped = exceptionType.replace(/Exception$/, '').replace(/Error$/, '');
  if (!stripped) return 'operation failed';
  return stripped
    .replace(/([A-Z])/g, (c, i) => (i === 0 ? c.toLowerCase() : ` ${c.toLowerCase()}`))
    .trim();
}

/**
 * Emits a Go error-check block for a variable `err` coming from the previous call.
 * Returns the nil return value and wraps with fmt.Errorf.
 */
export function emitErrorCheck(nilReturnExpr: string, errMsg: string): string {
  return `if err != nil {\n    return ${nilReturnExpr}, fmt.Errorf("${errMsg}: %w", err)\n  }`;
}

/**
 * Given a list of Java exception type names from `throws` clause,
 * returns true if the method should gain an `error` return in Go.
 * (All Java checked exceptions map to Go error returns.)
 */
export function throwsNeedsErrorReturn(exceptionTypes: string[]): boolean {
  return exceptionTypes.length > 0;
}

/**
 * Given a list of exception type names, picks the most descriptive message.
 */
export function primaryExceptionMessage(exceptionTypes: string[]): string {
  if (exceptionTypes.length === 0) return 'operation failed';
  return exceptionToMessage(exceptionTypes[0]);
}
