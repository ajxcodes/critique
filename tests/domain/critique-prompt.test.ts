import { describe, test, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION,
  REVIEW_CONFIDENCE_LEVELS,
  REVIEW_SEVERITIES
} from '../../src/domain/constants';
import { AiReviewReport } from '../../src/domain/value-objects/ai-review-report';

function extractPromptSchema(): {
  summary: string;
  confidenceLevel: string;
  confidenceExplanation: string;
  resolvedThreads: string[];
  comments: Array<{ path: string; line: number; severity: string; body: string }>;
} {
  const prompt = DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION;
  const schemaText = prompt.slice(prompt.indexOf('{'), prompt.lastIndexOf('}') + 1);
  return JSON.parse(schemaText);
}

describe('Canonical review prompt', () => {
  test('encodes severity impact rubric and affirmation rule in canonical prompt', () => {
    const prompt = DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION;

    expect(prompt).toMatch(/Severity describes the impact of a real defect/i);
    expect(prompt).toMatch(/affirmations and confirmations/i);
    expect(prompt).toMatch(/at most "info" regardless of how critical the touched line is/i);
    expect(prompt).toMatch(/never emit an affirmation or confirmation as a blocking severity/i);

    for (const severity of REVIEW_SEVERITIES) {
      expect(prompt).toContain(`"${severity}"`);
    }
  });

  test('restricts no-change findings and already-satisfied suggestions to info', () => {
    const prompt = DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION;

    expect(prompt).toMatch(/If a finding requests no change/i);
    expect(prompt).toMatch(/already-satisfied suggestion/i);
    expect(prompt).toMatch(/label it "info" or omit it/i);
    expect(prompt).toMatch(/never assign it "critical", "error", "warning", or "suggestion"/i);
  });

  test('keeps prompt JSON schema keys aligned with the review report parser', () => {
    const schema = extractPromptSchema();

    expect(Object.keys(schema).sort()).toEqual([
      'comments',
      'confidenceExplanation',
      'confidenceLevel',
      'resolvedThreads',
      'summary'
    ]);
    expect(Object.keys(schema.comments[0]).sort()).toEqual(['body', 'line', 'path', 'severity']);

    const confidenceValues = schema.confidenceLevel.split('|').map((value) => value.trim());
    expect(confidenceValues).toEqual([...REVIEW_CONFIDENCE_LEVELS]);

    const severityValues = schema.comments[0].severity.split('|').map((value) => value.trim());
    expect(severityValues).toEqual([...REVIEW_SEVERITIES]);

    const payload = {
      summary: 'Summary of the change.',
      confidenceLevel: 'High',
      confidenceExplanation: 'Small, focused diff.',
      resolvedThreads: [],
      comments: [
        {
          path: 'src/index.ts',
          line: 1,
          severity: 'info',
          body: 'Neutral observation.'
        }
      ]
    };

    const report = AiReviewReport.parse(JSON.stringify(payload));
    expect(report.summary).toBe('Summary of the change.');
    expect(report.confidence.isHigh()).toBe(true);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0].severity).toBe('info');
  });

  test('removes duplicate prompts/critique.md and its .gitignore entry', () => {
    const repoRoot = process.cwd();
    expect(fs.existsSync(path.join(repoRoot, 'prompts/critique.md'))).toBe(false);

    const gitignoreLines = fs
      .readFileSync(path.join(repoRoot, '.gitignore'), 'utf8')
      .split('\n')
      .map((line) => line.trim());
    expect(gitignoreLines).not.toContain('prompts/');
  });
});
