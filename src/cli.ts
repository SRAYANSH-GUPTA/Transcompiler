#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import { loadConfig } from './config';
import { analyzeDependencies, analyzeInput } from './analyzer';
import {
  dedupeGeneratedTypeStubs,
  emitReviewStub,
  refreshGoModuleArtifactsFromOutput,
  inferPackageName,
  transpileSource,
  writeGoModuleArtifacts,
  writeOutput,
} from './codegen';
import { buildMigrationReport, writeMigrationArtifacts } from './reporter';
import { classifyFile } from './analyzer/classifier';
import { assistedTranspile } from './ai-layer/claude-assist';
import { AIAssistedFile } from './ir/types';
import {
  collectCodeFiles,
  matchesExclude,
  pruneEmptyDirectories,
  toGeneratedGoPath,
  toRelativeGoPath,
} from './utils/files';

function rewriteGoPackage(goCode: string, packageName: string, emitMain: boolean): string {
  let rewritten = goCode.replace(/^package\s+\w+/m, `package ${packageName}`);
  if (!emitMain) {
    rewritten = rewritten.replace(/\nfunc main\(\) \{\}\n?$/m, '\n');
  }
  return rewritten;
}

async function transpileFile(
  file: string,
  {
    lang,
    shouldAI,
    cfg,
    aiAssistedFiles,
    options,
  }: {
    lang: 'javascript' | 'typescript' | 'java';
    shouldAI: boolean;
    cfg: ReturnType<typeof loadConfig>;
    aiAssistedFiles: AIAssistedFile[];
    options: {
      output?: string;
      lang?: 'javascript' | 'typescript' | 'java';
      dryRun?: boolean;
      emitMain?: boolean;
      packageName?: string;
    };
  }
): Promise<string> {
  const source = fs.readFileSync(file, 'utf8');
  const classification = classifyFile(file, source);

  if (classification.level === 'ASSISTED' && shouldAI) {
    const assisted = await assistedTranspile(
      source,
      lang === 'java' ? 'java' : lang === 'javascript' ? 'javascript' : 'typescript',
      { irSoFar: '', goImports: [] }
    );
    aiAssistedFiles.push({
      file: path.relative(process.cwd(), file),
      confidence: assisted.confidence,
      warnings: assisted.warnings,
    });
    return rewriteGoPackage(
      assisted.goCode,
      options.packageName ?? 'main',
      options.emitMain ?? true
    );
  }

  if (classification.level === 'ASSISTED' && !shouldAI) {
    return emitReviewStub(
      'ASSISTED',
      `review needed (${classification.reason ?? 'complex construct'})`,
      {
        packageName: options.packageName,
        emitMain: options.emitMain,
      }
    );
  }

  if (classification.level === 'MANUAL') {
    return emitReviewStub('MANUAL', classification.reason, {
      packageName: options.packageName,
      emitMain: options.emitMain,
    });
  }

  try {
    return transpileSource(file, source, {
      lang: options.lang,
      dryRun: options.dryRun,
      output: options.output,
      goModule: cfg.goModule,
      emitMain: options.emitMain,
      packageName: options.packageName,
    });
  } catch (error) {
    const reason =
      error instanceof Error && error.message
        ? `transpile failure (${error.message})`
        : 'transpile failure';
    return emitReviewStub('MANUAL', reason, {
      packageName: options.packageName,
      emitMain: options.emitMain,
    });
  }
}

export function createProgram(): Command {
  const program = new Command();
  program.name('polyglotshift').description('Node.js/Java to Go transpiler').version('0.1.0');

  program
    .command('transpile')
    .argument('<input>', 'input file or directory')
    .option('-o, --output <path>', 'output file or directory')
    .option('--lang <lang>', 'javascript|typescript|java')
    .option('--dry-run', 'print output to stdout')
    .option('--verbose', 'verbose logs')
    .option('--ai-assist', 'enable AI conversion for ASSISTED files')
    .action(async (
      input: string,
      options: {
        output?: string;
        lang?: 'javascript' | 'typescript' | 'java';
        dryRun?: boolean;
        verbose?: boolean;
        aiAssist?: boolean;
      }
    ) => {
      const cfg = loadConfig();
      const absInput = path.resolve(input);
      const files = collectCodeFiles(absInput, cfg.excludePatterns, absInput);
      if (files.length === 0) throw new Error('No supported files found');
      const outPath = options.output ?? cfg.output;
      const inputIsDir = fs.statSync(absInput).isDirectory();
      const shouldAI = Boolean(options.aiAssist ?? cfg.aiAssist);
      const aiAssistedFiles: AIAssistedFile[] = [];
      const generatedSources: string[] = [];
      const generatedFiles: string[] = [];

      for (const file of files) {
        const lang =
          options.lang ?? (file.endsWith('.java') ? 'java' : 'typescript');
        const rel = toRelativeGoPath(absInput, file);
        const emitMain = !inputIsDir;
        const packageName = inputIsDir
          ? inferPackageName(rel, cfg.goPackage)
          : cfg.goPackage;
        const goCode = await transpileFile(file, {
          lang,
          shouldAI,
          cfg,
          aiAssistedFiles,
          options: {
            ...options,
            emitMain,
            packageName,
          },
        });
        generatedSources.push(goCode);

        if (options.dryRun) {
          process.stdout.write(`// FILE: ${path.relative(process.cwd(), file)}\n${goCode}\n`);
          continue;
        }

        if (inputIsDir) {
          const outputFile = path.join(path.resolve(outPath), rel);
          writeOutput(goCode, outputFile, cfg.goModule);
          generatedFiles.push(outputFile);
        } else {
          writeOutput(goCode, outPath, cfg.goModule);
        }
      }

      const depGraph = analyzeDependencies(input, cfg.excludePatterns);
      const analyses = analyzeInput(input, cfg.excludePatterns);
      const report = buildMigrationReport(input, outPath, analyses, {
        aiAssistedFiles,
        depGraph,
        customMappings: cfg.customMappings,
      });
      const reportDir =
        inputIsDir || !path.extname(outPath)
          ? path.resolve(outPath)
          : path.dirname(path.resolve(outPath));

      if (!options.dryRun) {
        if (inputIsDir) {
          dedupeGeneratedTypeStubs(generatedFiles);
          writeGoModuleArtifacts(reportDir, generatedSources, cfg.goModule);
        }
        writeMigrationArtifacts(reportDir, report, {
          depGraph,
          customMappings: cfg.customMappings,
        });
      }

      if (options.verbose) {
        process.stdout.write(JSON.stringify(report, null, 2) + '\n');
      }
    });

  program
    .command('analyze')
    .argument('<input>', 'input file or directory')
    .option('--json', 'emit JSON')
    .option('--deps', 'include dependency graph')
    .action((input: string, options: { json?: boolean; deps?: boolean }) => {
      const cfg = loadConfig();
      const analyses = analyzeInput(input, cfg.excludePatterns);
      const depGraph = options.deps ? analyzeDependencies(input, cfg.excludePatterns) : undefined;
      const report = buildMigrationReport(input, cfg.output, analyses, {
        depGraph,
        customMappings: cfg.customMappings,
      });
      if (options.json) {
        process.stdout.write(
          JSON.stringify(depGraph ? { report, dependencyGraph: depGraph } : report, null, 2) + '\n'
        );
        return;
      }

      const bar = '='.repeat(51);
      const sep = '-'.repeat(51);
      const autoLoc = analyses.filter((a) => a.level === 'AUTO').reduce((n, a) => n + a.loc, 0);
      const assistedLoc = analyses.filter((a) => a.level === 'ASSISTED').reduce((n, a) => n + a.loc, 0);
      const manualLoc = analyses.filter((a) => a.level === 'MANUAL').reduce((n, a) => n + a.loc, 0);
      console.log(bar);
      console.log('POLYGLOTSHIFT MIGRATION REPORT');
      console.log(`Input: ${input}`);
      console.log(bar);
      console.log(`✅ AUTO      : ${report.summary.autoFiles} files  (${autoLoc} LOC)`);
      console.log(`⚠️  ASSISTED  : ${report.summary.assistedFiles} files  (${assistedLoc} LOC)`);
      console.log(`❌ MANUAL    : ${report.summary.manualFiles} files  (${manualLoc} LOC)`);
      console.log(sep);
      console.log(`Total: ${report.summary.totalFiles} files, ${report.summary.totalLoc} LOC`);
      if (depGraph) {
        console.log(`Dependencies: ${depGraph.edges.length} edges`);
      }
      if (report.blockers.length > 0) {
        console.log('');
        console.log('BLOCKERS IDENTIFIED');
        for (const b of report.blockers) {
          const icon = b.level === 'MANUAL' ? '❌' : '⚠️ ';
          console.log(`  ${icon} ${b.file}: ${b.reason}`);
        }
      }
      console.log('');
      console.log('PERFORMANCE PROJECTION');
      const pp = report.performanceProjection;
      console.log(`  Throughput : ${pp.throughputMultiplier.min}x – ${pp.throughputMultiplier.max}x`);
      console.log(`  Memory     : ${pp.memoryReductionPercent.min}% – ${pp.memoryReductionPercent.max}% reduction`);
      console.log(bar);
    });

  program
    .command('watch')
    .argument('<input>', 'input directory')
    .option('-o, --output <path>', 'output directory')
    .option('--lang <lang>', 'javascript|typescript|java')
    .option('--ai-assist', 'enable AI conversion for ASSISTED files')
    .action(async (
      input: string,
      options: { output?: string; lang?: 'javascript' | 'typescript' | 'java'; aiAssist?: boolean }
    ) => {
      let chokidar: typeof import('chokidar');
      try {
        chokidar = await import('chokidar');
      } catch {
        console.error('chokidar is not installed. Run: npm install chokidar');
        process.exit(1);
      }

      const cfg = loadConfig();
      const absInput = path.resolve(input);
      const outPath = options.output ?? cfg.output;
      const shouldAI = Boolean(options.aiAssist ?? cfg.aiAssist);

      const handleFile = async (file: string): Promise<void> => {
        if (!/\.(ts|js|java)$/.test(file)) return;
        if (matchesExclude(file, cfg.excludePatterns, absInput)) return;

        const lang: 'javascript' | 'typescript' | 'java' =
          options.lang ?? (file.endsWith('.java') ? 'java' : 'typescript');
        const aiAssistedFiles: AIAssistedFile[] = [];

        try {
          const goCode = await transpileFile(file, {
            lang,
            shouldAI,
            cfg,
            aiAssistedFiles,
            options: {
              lang: options.lang,
              emitMain: false,
              packageName: inferPackageName(
                toRelativeGoPath(absInput, file),
                cfg.goPackage
              ),
            },
          });
          const rel = toRelativeGoPath(absInput, file);
          writeOutput(goCode, toGeneratedGoPath(absInput, outPath, file), cfg.goModule);
          refreshGoModuleArtifactsFromOutput(path.resolve(outPath), cfg.goModule);
          console.log(`[polyglotshift] ✓ ${path.relative(process.cwd(), file)} → ${rel}`);
        } catch (err) {
          console.error(
            `[polyglotshift] ✗ ${path.relative(process.cwd(), file)}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      };

      const handleRemove = (file: string): void => {
        if (!/\.(ts|js|java)$/.test(file)) return;
        if (matchesExclude(file, cfg.excludePatterns, absInput)) return;

        const outputFile = toGeneratedGoPath(absInput, outPath, file);
        if (fs.existsSync(outputFile)) {
          fs.unlinkSync(outputFile);
          pruneEmptyDirectories(path.dirname(outputFile), path.resolve(outPath));
        }
        refreshGoModuleArtifactsFromOutput(path.resolve(outPath), cfg.goModule);
        console.log(`[polyglotshift] - ${path.relative(process.cwd(), file)} removed`);
      };

      const watcher = chokidar.watch(absInput, {
        ignored: cfg.excludePatterns,
        persistent: true,
        ignoreInitial: false,
      });

      console.log(`[polyglotshift] Watching ${absInput} → ${outPath}`);
      watcher.on('add', handleFile);
      watcher.on('change', handleFile);
      watcher.on('unlink', handleRemove);
      watcher.on('error', (err) => console.error('[polyglotshift] Watch error:', err));
    });

  return program;
}

export async function runCLI(argv: string[] = process.argv): Promise<void> {
  await createProgram().parseAsync(argv);
}

if (require.main === module) {
  runCLI().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
