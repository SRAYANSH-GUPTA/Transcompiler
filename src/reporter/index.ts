import fs from 'node:fs';
import path from 'node:path';
import { AIAssistedFile, FileAnalysis, MigrationReport } from '../ir/types';
import { DependencyGraph } from '../analyzer/dependency-graph';
import { buildShimEntries, generateShimsMd } from './shim-gen';

export interface ReportOptions {
  aiAssistedFiles?: AIAssistedFile[];
  depGraph?: DependencyGraph;
  customMappings?: Record<string, string>;
}

export function buildMigrationReport(
  input: string,
  output: string,
  analyses: FileAnalysis[],
  opts: ReportOptions = {}
): MigrationReport {
  const totalFiles = analyses.length;
  const totalLoc = analyses.reduce((n, a) => n + a.loc, 0);
  const autoFiles = analyses.filter((a) => a.level === 'AUTO').length;
  const assistedFiles = analyses.filter((a) => a.level === 'ASSISTED').length;
  const manualFiles = analyses.filter((a) => a.level === 'MANUAL').length;
  const blockers = analyses
    .filter((a) => a.level !== 'AUTO')
    .map((a) => ({ file: a.file, reason: a.reason || 'review needed', level: a.level }));

  // Build shims from real dependency graph when available
  const shimEntries = buildShimEntries(opts.depGraph, opts.customMappings);
  const shims = shimEntries.map((e) => ({
    npmPackage: e.originalPackage,
    goAlternative: e.goAlternative,
    effort: e.effort,
  }));

  const report: MigrationReport = {
    timestamp: new Date().toISOString(),
    input,
    output,
    summary: {
      totalFiles,
      totalLoc,
      autoFiles,
      assistedFiles,
      manualFiles,
      autoPercent: totalFiles === 0 ? 0 : Math.round((autoFiles / totalFiles) * 100),
    },
    blockers: blockers as Array<{ file: string; reason: string; level: 'MANUAL' | 'ASSISTED' }>,
    shims,
    performanceProjection: {
      throughputMultiplier: { min: 2.1, max: 3.4 },
      memoryReductionPercent: { min: 55, max: 70 },
    },
  };

  if (opts.aiAssistedFiles && opts.aiAssistedFiles.length > 0) {
    report.aiAssistedFiles = opts.aiAssistedFiles;
  }

  return report;
}

export function writeMigrationArtifacts(
  outputDir: string,
  report: MigrationReport,
  opts: ReportOptions = {}
): void {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(
    path.join(outputDir, 'migration-report.json'),
    JSON.stringify(report, null, 2)
  );
  const shimEntries = buildShimEntries(opts.depGraph, opts.customMappings);
  fs.writeFileSync(path.join(outputDir, 'SHIMS.md'), generateShimsMd(shimEntries));
}
