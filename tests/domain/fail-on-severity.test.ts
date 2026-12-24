import { describe, test, expect } from 'vitest';
import {
  evaluateFailureThreshold,
  parseFailOnSeverity
} from '../../src/domain/fail-on-severity';
import { AiReviewReport } from '../../src/domain/value-objects/ai-review-report';
import { ValidationError } from '../../src/domain/errors';

function makeReport(comments: Array<{ severity: string; body?: string }>): AiReviewReport {
  return AiReviewReport.parse(
    JSON.stringify({
      summary: 'Test summary',
      confidenceLevel: 'High',
      confidenceExplanation: 'Fixture',
      resolvedThreads: [],
      comments: comments.map((comment, index) => ({
        path: `src/file-${index}.ts`,
        line: index + 1,
        severity: comment.severity,
        body: comment.body || `${comment.severity} finding`
      }))
    })
  );
}

describe('fail-on-severity domain logic', () => {
  test('parseFailOnSeverity accepts all four levels case-insensitively and rejects invalid values', () => {
    expect(parseFailOnSeverity('critical')).toBe('critical');
    expect(parseFailOnSeverity('ERROR')).toBe('error');
    expect(parseFailOnSeverity(' WARNING ')).toBe('warning');
    expect(parseFailOnSeverity('None')).toBe('none');
    expect(() => parseFailOnSeverity('bogus')).toThrow(ValidationError);
  });

  test('evaluateFailureThreshold evaluates critical, error, warning, and none thresholds', () => {
    const warningAndErrorReport = makeReport([
      { severity: 'error', body: 'error finding' },
      { severity: 'warning', body: 'warning finding' }
    ]);

    const warning = evaluateFailureThreshold(warningAndErrorReport, {
      failOnSeverity: 'warning'
    });
    expect(warning.failed).toBe(true);
    expect(warning.count).toBe(2);
    expect(warning.message).toBe(
      "Critique review failed with 2 finding(s) meeting severity threshold 'warning' (1 error(s), 1 warning(s))."
    );

    const error = evaluateFailureThreshold(warningAndErrorReport, {
      failOnSeverity: 'error'
    });
    expect(error.failed).toBe(true);
    expect(error.count).toBe(1);
    expect(error.message).toBe(
      "Critique review failed with 1 finding(s) meeting severity threshold 'error'."
    );

    const critical = evaluateFailureThreshold(warningAndErrorReport, {
      failOnSeverity: 'critical'
    });
    expect(critical.failed).toBe(false);

    const none = evaluateFailureThreshold(warningAndErrorReport, {
      failOnSeverity: 'none'
    });
    expect(none.failed).toBe(false);

    const criticalReport = makeReport([{ severity: 'critical' }]);
    const criticalFailed = evaluateFailureThreshold(criticalReport, {
      failOnSeverity: 'critical'
    });
    expect(criticalFailed.failed).toBe(true);
    expect(criticalFailed.count).toBe(1);
    expect(criticalFailed.message).toBe(
      "Critique review failed with 1 finding(s) meeting severity threshold 'critical'."
    );
  });

  test('evaluateFailureThreshold preserves strict precedence and action error default', () => {
    const errorReport = makeReport([{ severity: 'error', body: 'Blocking error' }]);

    expect(
      evaluateFailureThreshold(errorReport, { failOnSeverity: 'none', strict: true }).message
    ).toBe('Critique review failed with 1 blocking error(s).');
    expect(evaluateFailureThreshold(errorReport, {}).severity).toBe('error');
    expect(evaluateFailureThreshold(errorReport, {}).failed).toBe(true);
  });
});
