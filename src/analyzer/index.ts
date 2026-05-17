import fs from 'node:fs';
import { FileAnalysis } from '../ir/types';
import { classifyFile } from './classifier';
import { buildDependencyGraph, DependencyGraph } from './dependency-graph';
import { collectCodeFiles } from '../utils/files';

export function analyzeInput(input: string, excludePatterns: string[] = []): FileAnalysis[] {
  const files = collectCodeFiles(input, excludePatterns);
  return files.map((file) => classifyFile(file, fs.readFileSync(file, 'utf8')));
}

export function analyzeDependencies(input: string, excludePatterns: string[] = []): DependencyGraph {
  const files = collectCodeFiles(input, excludePatterns);
  const entries = files.map((file) => ({ file, source: fs.readFileSync(file, 'utf8') }));
  return buildDependencyGraph(entries);
}
