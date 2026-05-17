import fs from 'node:fs';
import path from 'node:path';
import { analyzeDependencies, analyzeInput } from '../../src/analyzer';
import { buildMigrationReport, writeMigrationArtifacts } from '../../src/reporter';

describe('reporting integration', () => {
  test('analyze + report has expected summary shape', () => {
    const analyses = analyzeInput('tests/fixtures/js');
    const report = buildMigrationReport('tests/fixtures/js', './go-output', analyses);

    expect(report.summary.totalFiles).toBeGreaterThan(0);
    expect(report.summary.totalLoc).toBeGreaterThan(0);
    expect(report.summary.autoFiles + report.summary.assistedFiles + report.summary.manualFiles).toBe(report.summary.totalFiles);
    expect(report.performanceProjection.throughputMultiplier.min).toBeGreaterThan(0);
  });

  test('writes migration-report.json and SHIMS.md artifacts', () => {
    const outDir = path.resolve('/tmp/polyglotshift-report-test');
    const analyses = analyzeInput('tests/fixtures/js');
    const report = buildMigrationReport('tests/fixtures/js', outDir, analyses);

    writeMigrationArtifacts(outDir, report);

    const reportPath = path.join(outDir, 'migration-report.json');
    const shimsPath = path.join(outDir, 'SHIMS.md');

    expect(fs.existsSync(reportPath)).toBe(true);
    expect(fs.existsSync(shimsPath)).toBe(true);

    const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as { summary: { totalFiles: number } };
    expect(parsed.summary.totalFiles).toBeGreaterThan(0);
  });

  test('dependency graph extracts imports/requires', () => {
    const deps = analyzeDependencies('tests/fixtures/js');
    expect(deps.nodes.length).toBeGreaterThan(0);
    expect(deps.edges.some((e) => e.to === 'express')).toBe(true);
  });
});
