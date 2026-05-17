export type ClassificationLevel = 'AUTO' | 'ASSISTED' | 'MANUAL';

export interface IRImport {
  path: string;
  alias?: string;
}

export interface IRFunction {
  name: string;
  receiver?: string;
  code: string;
}

export interface IRProgram {
  kind: 'program';
  packageName: string;
  imports: IRImport[];
  helpers: string[];
  functions: IRFunction[];
  mainBody: string[];
  emitMain?: boolean;
  rawGo?: string;
}

export interface FileAnalysis {
  file: string;
  level: ClassificationLevel;
  reason?: string;
  loc: number;
}

export interface AIAssistedFile {
  file: string;
  confidence: number;       // 0.0–1.0
  warnings: string[];       // [polyglotshift] MANUAL: ... comments extracted from AI output
}

export interface MigrationReport {
  timestamp: string;
  input: string;
  output: string;
  summary: {
    totalFiles: number;
    totalLoc: number;
    autoFiles: number;
    assistedFiles: number;
    manualFiles: number;
    autoPercent: number;
  };
  blockers: Array<{ file: string; reason: string; level: 'MANUAL' | 'ASSISTED' }>;
  shims: Array<{ npmPackage: string; goAlternative: string; effort: 'low' | 'medium' | 'high' }>;
  aiAssistedFiles?: AIAssistedFile[];
  performanceProjection: {
    throughputMultiplier: { min: number; max: number };
    memoryReductionPercent: { min: number; max: number };
  };
}
