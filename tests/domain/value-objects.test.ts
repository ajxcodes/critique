import { describe, test, expect } from 'vitest';
import {
  ReviewConfidence,
  AiReviewFinding,
  AiReviewReport,
  DiffProvenance,
  ValidationError,
  AiReviewerError,
  CONFIDENCE_HIGH,
  CONFIDENCE_MEDIUM,
  CONFIDENCE_LOW,
  DiffCoverage,
  DIFF_OMIT_REASON_FILE_BUDGET,
} from '../../src/domain';

describe('ReviewConfidence Value Object', () => {
  test('creates valid confidence instances and normalizes case', () => {
    const high = ReviewConfidence.create('high', 'Diff is small and clean');
    expect(high.level).toBe(CONFIDENCE_HIGH);
    expect(high.explanation).toBe('Diff is small and clean');
    expect(high.isHigh()).toBe(true);
    expect(high.isMedium()).toBe(false);
    expect(high.isLow()).toBe(false);

    const med = ReviewConfidence.medium('Moderate complexity');
    expect(med.level).toBe(CONFIDENCE_MEDIUM);
    expect(med.isMedium()).toBe(true);

    const low = ReviewConfidence.low('Large diff with unknown areas');
    expect(low.level).toBe(CONFIDENCE_LOW);
    expect(low.isLow()).toBe(true);
  });

  test('validates equality and formatting', () => {
    const c1 = ReviewConfidence.create('High', 'Reason');
    const c2 = ReviewConfidence.create('high', 'Reason');
    const c3 = ReviewConfidence.create('High', 'Other');

    expect(c1.equals(c2)).toBe(true);
    expect(c1.equals(c3)).toBe(false);
    expect(c1.equals(null)).toBe(false);
    expect(c1.toString()).toBe('High - Reason');
  });

  test('rejects invalid confidence levels', () => {
    expect(() => new ReviewConfidence('invalid')).toThrow(ValidationError);
    expect(() => new ReviewConfidence('')).toThrow(ValidationError);
  });

  test('tryFrom handles objects, strings, and invalid inputs', () => {
    const fromStr = ReviewConfidence.tryFrom('high');
    expect(fromStr?.isHigh()).toBe(true);

    const fromObj = ReviewConfidence.tryFrom({
      confidenceLevel: 'Low',
      confidenceExplanation: 'Complex logic'
    });
    expect(fromObj?.isLow()).toBe(true);
    expect(fromObj?.explanation).toBe('Complex logic');

    expect(ReviewConfidence.tryFrom(null)).toBeNull();
    expect(ReviewConfidence.tryFrom('invalid_level')).toBeNull();
  });
});

describe('AiReviewFinding Value Object', () => {
  test('creates finding and identifies severities and blocking status', () => {
    const crit = new AiReviewFinding({
      path: 'src/domain/constants.ts',
      line: 42,
      severity: 'critical',
      body: 'Memory leak detected'
    });
    expect(crit.isBlocking()).toBe(true);
    expect(crit.isCritical()).toBe(true);
    expect(crit.isError()).toBe(true);
    expect(crit.isWarning()).toBe(false);
    expect(crit.getIcon()).toBe('🔴');

    const warn = new AiReviewFinding({
      path: 'src/ports/ai-reviewer.ts',
      line: 10,
      severity: 'warning',
      body: 'Consider making this property optional'
    });
    expect(warn.isBlocking()).toBe(false);
    expect(warn.isWarning()).toBe(true);
    expect(warn.getIcon()).toBe('⚠️');

    const info = new AiReviewFinding({
      path: 'README.md',
      line: 1,
      severity: 'info',
      body: 'Documentation updated'
    });
    expect(info.isInfo()).toBe(true);
    expect(info.isBlocking()).toBe(false);
    expect(info.getIcon()).toBe('ℹ️');
  });

  test('formats markdown representation correctly', () => {
    const finding = new AiReviewFinding({
      path: 'src/app.ts',
      line: 15,
      severity: 'warning',
      body: 'Variable might be undefined'
    });
    const md = finding.formatMarkdown();
    expect(md).toContain('### ⚠️ src/app.ts (Line 15)');
    expect(md).toContain('Variable might be undefined');
  });

  test('rejects invalid finding inputs', () => {
    expect(() => new AiReviewFinding({ path: '', line: 10, severity: 'warning', body: 'Body' })).toThrow(ValidationError);
    expect(() => new AiReviewFinding({ path: 'a.ts', line: -1, severity: 'warning', body: 'Body' })).toThrow(ValidationError);
    expect(() => new AiReviewFinding({ path: 'a.ts', line: 10, severity: 'unknown_sev', body: 'Body' })).toThrow(ValidationError);
    expect(() => new AiReviewFinding({ path: 'a.ts', line: 10, severity: 'warning', body: '' })).toThrow(ValidationError);
  });

  test('tryFrom extracts valid finding or returns null', () => {
    const valid = AiReviewFinding.tryFrom({
      path: 'test.ts',
      line: 5,
      severity: 'error',
      body: 'Type error'
    });
    expect(valid).toBeDefined();
    expect(valid?.path).toBe('test.ts');
    expect(valid?.isError()).toBe(true);

    expect(AiReviewFinding.tryFrom(null)).toBeNull();
    expect(AiReviewFinding.tryFrom({ path: 123 })).toBeNull();
  });
});

describe('AiReviewReport Value Object & Parser', () => {
  test('parses raw JSON response into structured AiReviewReport', () => {
    const rawJson = JSON.stringify({
      summary: 'High-level PR summary.\n\n- Feat A\n- Feat B',
      confidenceLevel: 'High',
      confidenceExplanation: 'Clear isolated diff',
      resolvedThreads: ['thread-1', 'thread-2'],
      comments: [
        {
          path: 'src/ports/ai-reviewer.ts',
          line: 12,
          severity: 'warning',
          body: 'Consider adding JSDoc comments.'
        }
      ]
    });

    const report = AiReviewReport.parse(rawJson, 'gemini-3.5-flash');
    expect(report.summary).toContain('High-level PR summary.');
    expect(report.confidence.isHigh()).toBe(true);
    expect(report.findings.length).toBe(1);
    expect(report.findings[0].path).toBe('src/ports/ai-reviewer.ts');
    expect(report.findings[0].isWarning()).toBe(true);
    expect(report.warningCount()).toBe(1);
    expect(report.errorCount()).toBe(0);
    expect(report.hasBlockingIssues()).toBe(false);
    expect(report.isPassing()).toBe(true);
    expect(report.resolvedThreads).toEqual(['thread-1', 'thread-2']);
    expect(report.modelUsed).toBe('gemini-3.5-flash');
  });

  test('parses JSON embedded inside markdown codeblock', () => {
    const markdownResponse = `Here is my review:
\`\`\`json
{
  "summary": "Clean pull request.",
  "confidenceLevel": "High",
  "confidenceExplanation": "Simple changes",
  "comments": []
}
\`\`\`
Hope this helps!`;

    const report = AiReviewReport.parse(markdownResponse);
    expect(report.confidence.isHigh()).toBe(true);
    expect(report.findings.length).toBe(0);
    expect(report.isPassing()).toBe(true);
  });

  test('detects blocking issues and prevents passing verdict', () => {
    const report = new AiReviewReport({
      summary: 'Changes with issues',
      confidence: ReviewConfidence.high('Good diff coverage'),
      findings: [
        new AiReviewFinding({
          path: 'src/main.ts',
          line: 25,
          severity: 'critical',
          body: 'Security SQL injection hazard'
        })
      ]
    });

    expect(report.hasBlockingIssues()).toBe(true);
    expect(report.criticalCount()).toBe(1);
    expect(report.errorCount()).toBe(1);
    expect(report.isPassing()).toBe(false);
  });

  test('handles empty diff and bypassed report factories', () => {
    const emptyReport = AiReviewReport.empty();
    expect(emptyReport.findings.length).toBe(0);
    expect(emptyReport.confidence.isHigh()).toBe(true);
    expect(emptyReport.bypassed).toBe(false);

    const bypassed = AiReviewReport.bypassed('GEMINI_API_KEY missing');
    expect(bypassed.bypassed).toBe(true);
    expect(bypassed.isPassing()).toBe(false);
    expect(bypassed.diagnosticMessage).toBe('GEMINI_API_KEY missing');
  });

  test('throws AiReviewerError on unparseable JSON', () => {
    expect(() => AiReviewReport.parse('This is not json { [')).toThrow(AiReviewerError);
    expect(() => AiReviewReport.parse('')).toThrow(AiReviewerError);
  });

  test('toJSON includes additive provenance field while preserving existing report keys', () => {
    const provenance = new DiffProvenance({
      mode: 'base',
      includeUntracked: false,
      baseRef: 'origin/main',
      baseSha: 'a'.repeat(40),
      headRef: 'HEAD',
      headSha: 'b'.repeat(40),
      commitRange: null,
      prNumber: null
    });

    const rawJson = JSON.stringify({
      summary: 'Base review summary',
      confidenceLevel: 'High',
      confidenceExplanation: 'Clear isolated diff',
      resolvedThreads: ['thread-1'],
      comments: []
    });

    const report = AiReviewReport.parse(rawJson, 'gemini-2.5-pro', provenance);
    const json = report.toJSON();

    for (const key of [
      'summary',
      'confidenceLevel',
      'confidenceExplanation',
      'resolvedThreads',
      'comments',
      'bypassed',
      'diagnosticMessage',
      'modelUsed'
    ]) {
      expect(json).toHaveProperty(key);
    }
    expect(json.summary).toBe('Base review summary');
    expect(json.confidenceLevel).toBe('High');
    expect(json.confidenceExplanation).toBe('Clear isolated diff');
    expect(json.resolvedThreads).toEqual(['thread-1']);
    expect(json.comments).toEqual([]);
    expect(json.bypassed).toBe(false);
    expect(json.modelUsed).toBe('gemini-2.5-pro');
    expect(json.provenance).toEqual(provenance.toJSON());

    const markdown = report.formatMarkdownReport();
    expect(markdown).toContain('**Diff scope:**');
    expect(markdown).toContain('mode=base');

    const reportWithoutProvenance = AiReviewReport.parse(rawJson, 'gemini-2.5-pro');
    expect(reportWithoutProvenance.toJSON().provenance).toBeNull();
  });

  test('applies partial coverage by capping confidence and emitting an omission notice', () => {
    const partialCoverage = new DiffCoverage({
      totalFiles: 2,
      includedFiles: ['src/small.ts'],
      omittedFiles: [
        { path: 'src/big.ts', reason: DIFF_OMIT_REASON_FILE_BUDGET, charCount: 900 }
      ],
      totalChars: 1000,
      includedChars: 100,
      budgetChars: 2000,
      fileBudgetChars: 500
    });
    const fullCoverage = new DiffCoverage({
      totalFiles: 2,
      includedFiles: ['src/small.ts', 'src/other.ts'],
      omittedFiles: [],
      totalChars: 300,
      includedChars: 300,
      budgetChars: 2000,
      fileBudgetChars: 500
    });

    const rawJson = JSON.stringify({
      summary: 'Review summary',
      confidenceLevel: 'High',
      confidenceExplanation: 'Original confidence explanation.',
      resolvedThreads: [],
      comments: []
    });
    const original = AiReviewReport.parse(rawJson, 'gemini-2.5-pro');
    const partial = original.applyCoverage(partialCoverage);

    expect(partial.confidence.level).toBe(CONFIDENCE_MEDIUM);
    expect(partial.confidence.isMedium()).toBe(true);
    expect(partial.confidence.explanation).toContain('Original confidence explanation.');
    expect(partial.confidence.explanation).toContain('Partial diff coverage');
    expect(partial.diagnosticMessage).toContain('Partial diff coverage');
    expect(partial.diagnosticMessage).toContain('src/big.ts');
    expect(partial.diagnosticMessage).toContain(DIFF_OMIT_REASON_FILE_BUDGET);
    expect(partial.hasBlockingIssues()).toBe(false);
    expect(partial.isPassing()).toBe(false);

    const partialJson = partial.toJSON();
    const coverageJson = partialJson.coverage as Record<string, unknown>;
    expect(coverageJson.status).toBe('partial');
    expect(coverageJson.omittedFiles).toEqual([
      { path: 'src/big.ts', reason: DIFF_OMIT_REASON_FILE_BUDGET, charCount: 900 }
    ]);

    const partialMarkdown = partial.formatMarkdownReport();
    expect(partialMarkdown).toContain('**Diff coverage:** Partial');
    expect(partialMarkdown).toContain('- `src/big.ts` (exceeds-file-budget, 900 chars)');
    expect(partialMarkdown).toContain('> **Notice:**');

    const full = original.applyCoverage(fullCoverage);
    expect(full.confidence.isHigh()).toBe(true);
    expect(full.confidence.level).toBe(CONFIDENCE_HIGH);
    expect(full.diagnosticMessage).toBeUndefined();
    expect(full.formatMarkdownReport()).toContain('**Diff coverage:** Full');

    const mediumReport = AiReviewReport.parse(
      JSON.stringify({
        summary: 'Medium review',
        confidenceLevel: 'Medium',
        confidenceExplanation: 'Medium explanation',
        resolvedThreads: [],
        comments: []
      })
    ).applyCoverage(partialCoverage);
    expect(mediumReport.confidence.level).toBe(CONFIDENCE_MEDIUM);

    const lowReport = AiReviewReport.parse(
      JSON.stringify({
        summary: 'Low review',
        confidenceLevel: 'Low',
        confidenceExplanation: 'Low explanation',
        resolvedThreads: [],
        comments: []
      })
    ).applyCoverage(partialCoverage);
    expect(lowReport.confidence.level).toBe(CONFIDENCE_LOW);
  });
});
