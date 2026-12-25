/**
 * critique - Failure Threshold Domain Module
 *
 * Pure domain logic for parsing fail-on-severity levels and evaluating
 * whether a review report meets the configured failure threshold.
 * Shared by both the CLI and GitHub Action presentation layers.
 */

import {
  DEFAULT_FAIL_ON_SEVERITY,
  FAIL_ON_SEVERITY_CRITICAL,
  FAIL_ON_SEVERITY_ERROR,
  FAIL_ON_SEVERITY_LEVELS,
  FAIL_ON_SEVERITY_NONE,
  FAIL_ON_SEVERITY_WARNING,
  FailOnSeverity,
  MSG_INVALID_FAIL_ON_SEVERITY
} from './constants';
import { AiReviewReport } from './value-objects/ai-review-report';
import { ValidationError } from './errors';

export interface ThresholdEvaluation {
  readonly failed: boolean;
  readonly count: number;
  readonly severity: FailOnSeverity;
  readonly strict: boolean;
  readonly message?: string;
}

export interface FailureThresholdOptions {
  readonly failOnSeverity?: FailOnSeverity;
  readonly strict?: boolean;
}

export function parseFailOnSeverity(
  raw: string | null | undefined,
  defaultValue: FailOnSeverity = DEFAULT_FAIL_ON_SEVERITY
): FailOnSeverity {
  if (raw === null || raw === undefined) {
    return defaultValue;
  }

  const normalized = raw.trim().toLowerCase();
  if (!normalized) {
    return defaultValue;
  }

  for (const level of FAIL_ON_SEVERITY_LEVELS) {
    if (normalized === level) {
      return level;
    }
  }

  throw new ValidationError('failOnSeverity', raw, MSG_INVALID_FAIL_ON_SEVERITY);
}

export function evaluateFailureThreshold(
  report: AiReviewReport,
  options: FailureThresholdOptions = {}
): ThresholdEvaluation {
  const severity = options.failOnSeverity ?? DEFAULT_FAIL_ON_SEVERITY;
  const strict = options.strict === true;

  if (strict && report.hasBlockingIssues()) {
    const count = report.errorCount();
    return {
      failed: true,
      count,
      severity,
      strict,
      message: `Critique review failed with ${count} blocking error(s).`
    };
  }

  if (severity === FAIL_ON_SEVERITY_NONE) {
    return { failed: false, count: 0, severity, strict };
  }

  let count = 0;
  if (severity === FAIL_ON_SEVERITY_CRITICAL) {
    count = report.criticalCount();
  } else if (severity === FAIL_ON_SEVERITY_ERROR) {
    count = report.errorCount();
  } else if (severity === FAIL_ON_SEVERITY_WARNING) {
    count = report.errorCount() + report.warningCount();
  }

  if (count > 0) {
    const breakdown =
      severity === FAIL_ON_SEVERITY_WARNING && report.errorCount() > 0
        ? ` (${report.errorCount()} error(s), ${report.warningCount()} warning(s))`
        : '';
    return {
      failed: true,
      count,
      severity,
      strict,
      message: `Critique review failed with ${count} finding(s) meeting severity threshold '${severity}'${breakdown}.`
    };
  }

  return { failed: false, count, severity, strict };
}
