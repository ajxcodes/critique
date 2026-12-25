/**
 * critique - DiffCoverage Value Object
 *
 * Immutable description of how much of a diff budget review covered:
 * which files were included, which were omitted and why, and the
 * configured total/per-file budgets. Pure domain logic (no I/O).
 */

import {
  DIFF_COVERAGE_STATUS_FULL,
  DIFF_COVERAGE_STATUS_PARTIAL,
  DiffCoverageStatus,
  DiffOmitReason,
  MSG_DIFF_COVERAGE_FULL_PREFIX,
  MSG_DIFF_COVERAGE_PARTIAL_PREFIX
} from '../constants';
import { ValidationError } from '../errors';

export interface OmittedDiffFile {
  readonly path: string;
  readonly reason: DiffOmitReason;
  readonly charCount: number;
}

export interface DiffCoverageProps {
  readonly totalFiles: number;
  readonly includedFiles: readonly string[];
  readonly omittedFiles: readonly OmittedDiffFile[];
  readonly totalChars: number;
  readonly includedChars: number;
  readonly budgetChars: number;
  readonly fileBudgetChars: number;
}

function assertNonNegativeInteger(value: number, field: string): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(field, value, `${field} must be a non-negative integer.`);
  }
}

export class DiffCoverage {
  public readonly totalFiles: number;
  public readonly includedFiles: readonly string[];
  public readonly omittedFiles: readonly OmittedDiffFile[];
  public readonly totalChars: number;
  public readonly includedChars: number;
  public readonly budgetChars: number;
  public readonly fileBudgetChars: number;

  constructor(props: DiffCoverageProps) {
    assertNonNegativeInteger(props.totalFiles, 'totalFiles');
    assertNonNegativeInteger(props.totalChars, 'totalChars');
    assertNonNegativeInteger(props.includedChars, 'includedChars');
    assertNonNegativeInteger(props.budgetChars, 'budgetChars');
    assertNonNegativeInteger(props.fileBudgetChars, 'fileBudgetChars');

    this.totalFiles = props.totalFiles;
    this.includedFiles = Object.freeze([...(props.includedFiles ?? [])]);
    this.omittedFiles = Object.freeze(
      (props.omittedFiles ?? []).map((file) =>
        Object.freeze({
          path: file.path,
          reason: file.reason,
          charCount: file.charCount
        })
      )
    );
    this.totalChars = props.totalChars;
    this.includedChars = props.includedChars;
    this.budgetChars = props.budgetChars;
    this.fileBudgetChars = props.fileBudgetChars;

    Object.freeze(this);
  }

  public isPartial(): boolean {
    return this.omittedFiles.length > 0;
  }

  public status(): DiffCoverageStatus {
    return this.isPartial() ? DIFF_COVERAGE_STATUS_PARTIAL : DIFF_COVERAGE_STATUS_FULL;
  }

  public formatSummary(): string {
    if (this.isPartial()) {
      return `Partial (${this.includedFiles.length}/${this.totalFiles} files reviewed; ${this.omittedFiles.length} omitted)`;
    }
    return `Full (${this.includedFiles.length}/${this.totalFiles} files reviewed)`;
  }

  public formatOmittedList(): string {
    return this.omittedFiles
      .map((file) => `- \`${file.path}\` (${file.reason}, ${file.charCount} chars)`)
      .join('\n');
  }

  public formatDiagnostic(): string {
    if (!this.isPartial()) {
      return `${MSG_DIFF_COVERAGE_FULL_PREFIX}all ${this.totalFiles} changed file(s) reviewed.`;
    }
    return `${MSG_DIFF_COVERAGE_PARTIAL_PREFIX}reviewed ${this.includedFiles.length} of ${this.totalFiles} files; ${this.omittedFiles.length} omitted:\n${this.formatOmittedList()}`;
  }

  public toJSON(): Record<string, unknown> {
    return {
      status: this.status(),
      totalFiles: this.totalFiles,
      includedFiles: [...this.includedFiles],
      omittedFiles: this.omittedFiles.map(({ path, reason, charCount }) => ({
        path,
        reason,
        charCount
      })),
      totalChars: this.totalChars,
      includedChars: this.includedChars,
      budgetChars: this.budgetChars,
      fileBudgetChars: this.fileBudgetChars
    };
  }
}
