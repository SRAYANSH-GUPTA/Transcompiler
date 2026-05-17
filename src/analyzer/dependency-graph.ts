export interface DependencyGraph {
  nodes: string[];
  edges: Array<{ from: string; to: string }>;
}

export function buildDependencyGraph(entries: Array<{ file: string; source: string }>): DependencyGraph {
  const nodes = entries.map((e) => e.file);
  const edges: Array<{ from: string; to: string }> = [];

  for (const { file, source } of entries) {
    const addEdge = (to: string): void => {
      if (!to) return;
      edges.push({ from: file, to });
    };

    const esmImportRegex = /import\s+(?:[^'"]+\s+from\s+)?['"]([^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = esmImportRegex.exec(source)) !== null) addEdge(m[1]);

    const cjsRegex = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    while ((m = cjsRegex.exec(source)) !== null) addEdge(m[1]);

    const javaImportRegex = /import\s+([a-zA-Z0-9_.*]+)\s*;/g;
    while ((m = javaImportRegex.exec(source)) !== null) addEdge(m[1]);
  }

  return { nodes, edges };
}
