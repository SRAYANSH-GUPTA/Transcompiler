/**
 * Maps Java types (including generic types) to their Go equivalents.
 */

const PRIMITIVE_MAP: Record<string, string> = {
  int: 'int',
  Integer: 'int',
  long: 'int64',
  Long: 'int64',
  short: 'int16',
  Short: 'int16',
  byte: 'byte',
  Byte: 'byte',
  char: 'rune',
  Character: 'rune',
  double: 'float64',
  Double: 'float64',
  float: 'float32',
  Float: 'float32',
  boolean: 'bool',
  Boolean: 'bool',
  String: 'string',
  void: '',
  Void: '',
  Object: 'interface{}',
  Number: 'float64',
};

/**
 * Recursively maps a Java type string (possibly with generics) to a Go type string.
 *
 * Examples:
 *   "String"             → "string"
 *   "Long"               → "int64"
 *   "List<String>"       → "[]string"
 *   "Map<String, Long>"  → "map[string]int64"
 *   "Optional<User>"     → "*User"
 *   "ResponseEntity<T>"  → "T"  (unwraps for HTTP handlers)
 *   "String[]"           → "[]string"
 *   "? extends Foo"      → "interface{}"
 */
export function mapJavaTypeToGo(javaType: string): string {
  const t = javaType.trim();

  // Primitives / well-known types
  if (Object.prototype.hasOwnProperty.call(PRIMITIVE_MAP, t)) {
    return PRIMITIVE_MAP[t];
  }

  // Wildcard
  if (t === '?' || t.startsWith('? extends') || t.startsWith('? super')) {
    return 'interface{}';
  }

  // T[] array syntax
  const arrayMatch = t.match(/^(.+)\[\]$/);
  if (arrayMatch) {
    return `[]${mapJavaTypeToGo(arrayMatch[1])}`;
  }

  // Generic types — extract outer name and inner params
  const genericMatch = t.match(/^([A-Za-z_]\w*)<(.+)>$/);
  if (genericMatch) {
    const outer = genericMatch[1];
    const inner = splitGenericParams(genericMatch[2]);

    switch (outer) {
      case 'List':
      case 'ArrayList':
      case 'LinkedList':
      case 'Set':
      case 'HashSet':
      case 'TreeSet':
      case 'Collection':
      case 'Iterable':
        return `[]${mapJavaTypeToGo(inner[0] ?? 'interface{}')}`;

      case 'Map':
      case 'HashMap':
      case 'LinkedHashMap':
      case 'TreeMap':
      case 'ConcurrentHashMap':
        return `map[${mapJavaTypeToGo(inner[0] ?? 'string')}]${mapJavaTypeToGo(inner[1] ?? 'interface{}')}`;

      case 'Optional':
        return `*${mapJavaTypeToGo(inner[0] ?? 'interface{}')}`;

      case 'ResponseEntity':
      case 'HttpEntity':
        // Unwrap for codegen — caller decides pointer/non-pointer
        return mapJavaTypeToGo(inner[0] ?? 'interface{}');

      case 'Future':
      case 'CompletableFuture':
        return `chan ${mapJavaTypeToGo(inner[0] ?? 'interface{}')}`;

      case 'Callable':
        return `func() (${mapJavaTypeToGo(inner[0] ?? 'interface{}')}, error)`;

      default:
        // Unknown generic — pass through with first param rendered
        return `*${outer}`;
    }
  }

  // Plain named type — assume struct pointer
  if (/^[A-Z]/.test(t)) return `*${t}`;

  return t;
}

/**
 * Splits a comma-separated list of generic parameters respecting nested angle brackets.
 * e.g.  "Map<String, Long>, String"  →  ["Map<String, Long>", "String"]
 */
function splitGenericParams(params: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of params) {
    if (ch === '<') { depth++; current += ch; }
    else if (ch === '>') { depth--; current += ch; }
    else if (ch === ',' && depth === 0) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

/**
 * Returns the zero value for a Go type string.
 */
export function goZeroValue(goType: string): string {
  if (goType === 'string') return '""';
  if (goType === 'bool') return 'false';
  if (['int', 'int64', 'int16', 'int32', 'float32', 'float64', 'byte', 'rune'].includes(goType)) return '0';
  if (goType.startsWith('[]') || goType.startsWith('map[') || goType.startsWith('*') || goType === 'interface{}') return 'nil';
  if (goType === '') return '';
  return 'nil';
}
