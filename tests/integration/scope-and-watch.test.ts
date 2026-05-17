import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyzeDependencies, analyzeInput } from '../../src/analyzer';
import { refreshGoModuleArtifactsFromOutput } from '../../src/codegen';
import { collectCodeFiles } from '../../src/utils/files';

describe('scoped analysis and watch helpers', () => {
  test('code discovery and analysis honor exclude patterns', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglotshift-scope-'));
    const nestedDir = path.join(root, 'nested');
    const ignoredDir = path.join(root, 'node_modules', 'pkg');

    fs.mkdirSync(nestedDir, { recursive: true });
    fs.mkdirSync(ignoredDir, { recursive: true });

    fs.writeFileSync(path.join(root, 'keep.ts'), 'import express from "express";\nexport const port = 8080;\n');
    fs.writeFileSync(path.join(root, 'skip.test.ts'), 'const lodash = require("lodash");\n');
    fs.writeFileSync(path.join(nestedDir, 'Service.java'), 'import java.util.List;\nclass Service {}\n');
    fs.writeFileSync(path.join(ignoredDir, 'index.ts'), 'import cors from "cors";\n');

    const excludePatterns = ['**/*.test.ts', '**/node_modules/**'];
    const files = collectCodeFiles(root, excludePatterns, root)
      .map((file) => path.relative(root, file))
      .sort();

    expect(files).toEqual(['keep.ts', path.join('nested', 'Service.java')]);

    const analyses = analyzeInput(root, excludePatterns);
    expect(analyses).toHaveLength(2);
    expect(analyses.every((entry) => !entry.file.endsWith('skip.test.ts'))).toBe(true);

    const deps = analyzeDependencies(root, excludePatterns);
    expect(deps.edges.some((edge) => edge.to === 'express')).toBe(true);
    expect(deps.edges.some((edge) => edge.to === 'lodash')).toBe(false);
    expect(deps.edges.some((edge) => edge.to === 'cors')).toBe(false);
  });

  test('refreshGoModuleArtifactsFromOutput preserves dependencies across generated files', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglotshift-watch-'));

    fs.writeFileSync(
      path.join(outDir, 'routes.go'),
      [
        'package transpiled',
        '',
        'import "github.com/gin-gonic/gin"',
        '',
        'func register(r *gin.Engine) {}',
        '',
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(outDir, 'ids.go'),
      [
        'package transpiled',
        '',
        'import "github.com/google/uuid"',
        '',
        'func nextID() string { return uuid.NewString() }',
        '',
      ].join('\n')
    );

    refreshGoModuleArtifactsFromOutput(outDir, 'example.com/polyglotshift');

    const goMod = fs.readFileSync(path.join(outDir, 'go.mod'), 'utf8');
    expect(goMod).toContain('module example.com/polyglotshift');
    expect(goMod).toContain('github.com/gin-gonic/gin v1.9.1');
    expect(goMod).toContain('github.com/google/uuid v1.6.0');
  });
});
