/**
 * critique - Diff Budgeting Domain Module
 *
 * Deterministic whole-file diff budgeting. Splits a git diff into whole file
 * sections at `diff --git ` boundaries and includes or omits each section as
 * a unit under configurable total and per-file character budgets.
 * Pure domain logic (no I/O).
 */

import {
  AI_REVIEWER_MAX_DIFF_CHARS,
  AI_REVIEWER_MAX_FILE_DIFF_CHARS,
  DIFF_OMIT_REASON_FILE_BUDGET,
  DIFF_OMIT_REASON_TOTAL_BUDGET,
  DIFF_SECTION_SEPARATOR,
  ENV_VAR_MAX_DIFF_CHARS,
  ENV_VAR_MAX_FILE_DIFF_CHARS,
  MSG_MAX_DIFF_CHARS_INVALID,
  MSG_MAX_FILE_DIFF_CHARS_INVALID
} from './constants';
import { ValidationError } from './errors';
import { DiffCoverage, OmittedDiffFile } from './value-objects/diff-coverage';

export interface DiffBudgetOptions {
  readonly maxDiffChars?: number;
  readonly maxFileDiffChars?: number;
}

export interface DiffBudget {
  readonly maxDiffChars: number;
  readonly maxFileDiffChars: number;
}

export interface DiffFileSection {
  readonly path: string;
  readonly content: string;
  readonly charCount: number;
}

export interface DiffBudgetResult {
  readonly diff: string;
  readonly coverage: DiffCoverage;
}

const DIFF_GIT_MARKER = 'diff --git ';
const DIFF_PLUS_PREFIX = '+++ b/';
const REGEX_POSITIVE_INTEGER = /^\d+$/;
const REGEX_DIFF_HEADER_PATH = /^diff --git a\/.* b\/(.+)$/;
const REGEX_SECTION_SPLIT = /\n(?=diff --git )/;

export function parsePositiveCharBudget(
  raw: string | number,
  field: string,
  invalidMessage: string
): number {
  if (typeof raw === 'number') {
    if (Number.isSafeInteger(raw) && raw >= 1) {
      return raw;
    }
    throw new ValidationError(field, raw, invalidMessage);
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (REGEX_POSITIVE_INTEGER.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed) && parsed >= 1) {
        return parsed;
      }
    }
  }

  throw new ValidationError(field, raw, invalidMessage);
}

export function parseOptionalCharBudget(
  raw: string | null | undefined,
  field: string,
  invalidMessage: string
): number | undefined {
  if (raw === null || raw === undefined) {
    return undefined;
  }
  if (raw.trim() === '') {
    return undefined;
  }
  return parsePositiveCharBudget(raw, field, invalidMessage);
}

export function resolveDiffBudget(
  options: DiffBudgetOptions = {},
  env: Readonly<Record<string, string | undefined>> = process.env
): DiffBudget {
  const envMaxDiffChars = parseOptionalCharBudget(
    env[ENV_VAR_MAX_DIFF_CHARS],
    'maxDiffChars',
    MSG_MAX_DIFF_CHARS_INVALID
  );
  const envMaxFileDiffChars = parseOptionalCharBudget(
    env[ENV_VAR_MAX_FILE_DIFF_CHARS],
    'maxFileDiffChars',
    MSG_MAX_FILE_DIFF_CHARS_INVALID
  );

  const maxDiffChars =
    options.maxDiffChars !== undefined
      ? parsePositiveCharBudget(
          options.maxDiffChars,
          'maxDiffChars',
          MSG_MAX_DIFF_CHARS_INVALID
        )
      : (envMaxDiffChars ?? AI_REVIEWER_MAX_DIFF_CHARS);

  const maxFileDiffChars =
    options.maxFileDiffChars !== undefined
      ? parsePositiveCharBudget(
          options.maxFileDiffChars,
          'maxFileDiffChars',
          MSG_MAX_FILE_DIFF_CHARS_INVALID
        )
      : (envMaxFileDiffChars ?? AI_REVIEWER_MAX_FILE_DIFF_CHARS);

  return { maxDiffChars, maxFileDiffChars };
}

function extractHeaderPath(headerLine: string): string | null {
  if (!headerLine.startsWith(DIFF_GIT_MARKER)) {
    return null;
  }
  const match = headerLine.match(REGEX_DIFF_HEADER_PATH);
  if (!match || !match[1]) {
    return null;
  }
  const path = match[1].trim();
  return path.length > 0 ? path : null;
}

function extractPlusPath(content: string): string | null {
  for (const line of content.split('\n')) {
    if (line.startsWith(DIFF_PLUS_PREFIX)) {
      const path = line.replace(DIFF_PLUS_PREFIX, '').trim();
      if (path.length > 0) {
        return path;
      }
    }
  }
  return null;
}

export function splitDiffIntoFileSections(rawDiff: string): DiffFileSection[] {
  const trimmed = rawDiff.trim();
  if (!trimmed) {
    return [];
  }

  const hasMarker =
    trimmed.startsWith(DIFF_GIT_MARKER) || trimmed.includes(`\n${DIFF_GIT_MARKER}`);
  if (!hasMarker) {
    const path = extractPlusPath(trimmed) ?? 'file-1';
    return [{ path, content: trimmed, charCount: trimmed.length }];
  }

  const parts = trimmed.split(REGEX_SECTION_SPLIT);
  const sections: DiffFileSection[] = [];
  for (let i = 0; i < parts.length; i++) {
    const content = parts[i];
    if (!content.startsWith(DIFF_GIT_MARKER)) {
      continue;
    }
    const headerLine = content.split('\n')[0];
    const path =
      extractHeaderPath(headerLine) ?? extractPlusPath(content) ?? `file-${i + 1}`;
    sections.push({ path, content, charCount: content.length });
  }
  return sections;
}

export function applyDiffBudget(rawDiff: string, budget: DiffBudget): DiffBudgetResult {
  const trimmed = rawDiff.trim();
  if (!trimmed) {
    return {
      diff: '',
      coverage: new DiffCoverage({
        totalFiles: 0,
        includedFiles: [],
        omittedFiles: [],
        totalChars: 0,
        includedChars: 0,
        budgetChars: budget.maxDiffChars,
        fileBudgetChars: budget.maxFileDiffChars
      })
    };
  }

  const sections = splitDiffIntoFileSections(trimmed);
  const includedSections: DiffFileSection[] = [];
  const includedFiles: string[] = [];
  const omittedFiles: OmittedDiffFile[] = [];
  let totalChars = 0;
  let includedChars = 0;
  let remaining = budget.maxDiffChars;

  for (const section of sections) {
    totalChars += section.charCount;

    if (section.charCount > budget.maxFileDiffChars) {
      omittedFiles.push({
        path: section.path,
        reason: DIFF_OMIT_REASON_FILE_BUDGET,
        charCount: section.charCount
      });
      continue;
    }

    const separatorCost = includedSections.length > 0 ? DIFF_SECTION_SEPARATOR.length : 0;
    const cost = section.charCount + separatorCost;
    if (cost > remaining) {
      omittedFiles.push({
        path: section.path,
        reason: DIFF_OMIT_REASON_TOTAL_BUDGET,
        charCount: section.charCount
      });
      continue;
    }

    includedSections.push(section);
    includedFiles.push(section.path);
    remaining -= cost;
    includedChars += section.charCount;
  }

  const diff = includedSections.map((section) => section.content).join(DIFF_SECTION_SEPARATOR);
  const coverage = new DiffCoverage({
    totalFiles: sections.length,
    includedFiles,
    omittedFiles,
    totalChars,
    includedChars,
    budgetChars: budget.maxDiffChars,
    fileBudgetChars: budget.maxFileDiffChars
  });

  return { diff, coverage };
}
