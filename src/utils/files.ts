import fs from 'node:fs';
import path from 'node:path';

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '');
}

function escapeRegex(value: string): string {
  return value.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
}

function globToRegExp(pattern: string): RegExp {
  const normalized = normalizePath(pattern);
  let source = '^';

  for (let i = 0; i < normalized.length; ) {
    if (normalized.startsWith('**/', i)) {
      source += '(?:.*/)?';
      i += 3;
      continue;
    }

    if (normalized.startsWith('**', i)) {
      source += '.*';
      i += 2;
      continue;
    }

    if (normalized[i] === '*') {
      source += '[^/]*';
      i += 1;
      continue;
    }

    source += escapeRegex(normalized[i]);
    i += 1;
  }

  source += '$';
  return new RegExp(source);
}

export function isSupportedSourceFile(filePath: string): boolean {
  return /\.(ts|js|java)$/.test(filePath);
}

export function matchesExclude(
  candidatePath: string,
  patterns: string[],
  rootDir = process.cwd()
): boolean {
  if (patterns.length === 0) return false;

  const absoluteCandidate = path.isAbsolute(candidatePath)
    ? candidatePath
    : path.resolve(rootDir, candidatePath);
  const relativeCandidate = normalizePath(path.relative(path.resolve(rootDir), absoluteCandidate));
  const basename = path.posix.basename(relativeCandidate);

  return patterns.some((pattern) => {
    const matcher = globToRegExp(pattern);
    return matcher.test(relativeCandidate) || matcher.test(basename);
  });
}

export function collectCodeFiles(
  inputPath: string,
  excludePatterns: string[] = [],
  rootDir = inputPath
): string[] {
  const absoluteInput = path.resolve(inputPath);
  const absoluteRoot = path.resolve(rootDir);

  if (matchesExclude(absoluteInput, excludePatterns, absoluteRoot)) {
    return [];
  }

  const stat = fs.statSync(absoluteInput);
  if (stat.isFile()) {
    return isSupportedSourceFile(absoluteInput) ? [absoluteInput] : [];
  }

  const files: string[] = [];
  for (const entry of fs.readdirSync(absoluteInput)) {
    files.push(...collectCodeFiles(path.join(absoluteInput, entry), excludePatterns, absoluteRoot));
  }
  return files;
}

export function toRelativeGoPath(inputRoot: string, sourceFile: string): string {
  return path.relative(path.resolve(inputRoot), path.resolve(sourceFile)).replace(/\.(ts|js|java)$/, '.go');
}

export function toGeneratedGoPath(inputRoot: string, outputRoot: string, sourceFile: string): string {
  return path.join(path.resolve(outputRoot), toRelativeGoPath(inputRoot, sourceFile));
}

export function collectGoSourceFiles(outputDir: string): string[] {
  const absoluteOutput = path.resolve(outputDir);
  if (!fs.existsSync(absoluteOutput)) return [];

  const stat = fs.statSync(absoluteOutput);
  if (stat.isFile()) {
    return absoluteOutput.endsWith('.go') ? [absoluteOutput] : [];
  }

  const files: string[] = [];
  for (const entry of fs.readdirSync(absoluteOutput)) {
    files.push(...collectGoSourceFiles(path.join(absoluteOutput, entry)));
  }
  return files;
}

export function pruneEmptyDirectories(startDir: string, stopDir: string): void {
  let current = path.resolve(startDir);
  const boundary = path.resolve(stopDir);

  while (current.startsWith(boundary) && current !== boundary) {
    if (!fs.existsSync(current) || fs.readdirSync(current).length > 0) {
      return;
    }
    fs.rmdirSync(current);
    current = path.dirname(current);
  }
}
