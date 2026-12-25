/**
 * critique - AiReviewReport Value Object
 *
 * Immutable representation of a complete AI PR Review report.
 * Provides structured diagnostic parsing, severity queries, and markdown formatting.
 * Pure domain value object: 100% free of external I/O or child processes.
 */

import {
  BANNER_REVIEW_TITLE,
  BANNER_SUMMARY,
  BANNER_CODE_COMMENTS,
  CONFIDENCE_HIGH,
  CONFIDENCE_MEDIUM,
  MSG_DIFF_COVERAGE_PARTIAL_EXPLANATION_PREFIX,
  MSG_NO_ISSUES_FOUND,
  MSG_CLEAN_DIFF_REVIEW,
  REGEX_JSON_CODE_BLOCK
} from '../constants';
import { ValidationError, AiReviewerError } from '../errors';
import { ReviewConfidence } from './review-confidence';
import { AiReviewFinding } from './ai-review-finding';
import { DiffCoverage } from './diff-coverage';
import { DiffProvenance } from './diff-provenance';

export interface AiReviewReportProps {
  readonly summary: string;
  readonly confidence: ReviewConfidence;
  readonly findings: readonly AiReviewFinding[];
  readonly resolvedThreads?: readonly string[];
  readonly bypassed?: boolean;
  readonly diagnosticMessage?: string;
  readonly rawOutput?: string;
  readonly modelUsed?: string;
  readonly provenance?: DiffProvenance;
  readonly coverage?: DiffCoverage;
}

interface RawReviewJsonPayload {
  readonly summary?: unknown;
  readonly confidenceLevel?: unknown;
  readonly confidenceExplanation?: unknown;
  readonly resolvedThreads?: unknown;
  readonly comments?: unknown;
}

function extractJsonString(rawText: string): string {
  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return trimmed;
  }

  const codeBlockMatch = trimmed.match(REGEX_JSON_CODE_BLOCK);
  if (codeBlockMatch && codeBlockMatch[1]) {
    return codeBlockMatch[1].trim();
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.substring(firstBrace, lastBrace + 1).trim();
  }

  return trimmed;
}

export class AiReviewReport {
  public readonly summary: string;
  public readonly confidence: ReviewConfidence;
  public readonly findings: readonly AiReviewFinding[];
  public readonly resolvedThreads: readonly string[];
  public readonly bypassed: boolean;
  public readonly diagnosticMessage?: string;
  public readonly rawOutput?: string;
  public readonly modelUsed?: string;
  public readonly provenance?: DiffProvenance;
  public readonly coverage?: DiffCoverage;

  constructor(props: AiReviewReportProps) {
    if (typeof props.summary !== 'string') {
      throw new ValidationError('summary', props.summary, 'Review summary must be a string.');
    }
    if (!(props.confidence instanceof ReviewConfidence)) {
      throw new ValidationError('confidence', props.confidence, 'Review confidence must be a ReviewConfidence instance.');
    }

    this.summary = props.summary.trim();
    this.confidence = props.confidence;
    this.findings = Object.freeze([...(props.findings || [])]);
    this.resolvedThreads = Object.freeze([...(props.resolvedThreads || [])]);
    this.bypassed = Boolean(props.bypassed);
    this.diagnosticMessage = props.diagnosticMessage;
    this.rawOutput = props.rawOutput;
    this.modelUsed = props.modelUsed;
    this.provenance = props.provenance;
    this.coverage = props.coverage;

    Object.freeze(this);
  }

  public applyCoverage(coverage: DiffCoverage): AiReviewReport {
    if (!coverage.isPartial()) {
      return new AiReviewReport({
        summary: this.summary,
        confidence: this.confidence,
        findings: this.findings,
        resolvedThreads: this.resolvedThreads,
        bypassed: this.bypassed,
        diagnosticMessage: this.diagnosticMessage,
        rawOutput: this.rawOutput,
        modelUsed: this.modelUsed,
        provenance: this.provenance,
        coverage
      });
    }

    const cappedLevel =
      this.confidence.level === CONFIDENCE_HIGH ? CONFIDENCE_MEDIUM : this.confidence.level;
    const partialExplanation = `${MSG_DIFF_COVERAGE_PARTIAL_EXPLANATION_PREFIX} ${coverage.formatDiagnostic()}`;
    const explanation = this.confidence.explanation
      ? `${this.confidence.explanation} ${partialExplanation}`
      : partialExplanation;
    const confidence = ReviewConfidence.create(cappedLevel, explanation);
    const diagnostic = coverage.formatDiagnostic();
    const diagnosticMessage = this.diagnosticMessage
      ? `${this.diagnosticMessage}\n${diagnostic}`
      : diagnostic;

    return new AiReviewReport({
      summary: this.summary,
      confidence,
      findings: this.findings,
      resolvedThreads: this.resolvedThreads,
      bypassed: this.bypassed,
      diagnosticMessage,
      rawOutput: this.rawOutput,
      modelUsed: this.modelUsed,
      provenance: this.provenance,
      coverage
    });
  }

  public isPassing(): boolean {
    if (this.bypassed) return false;
    return !this.hasBlockingIssues() && this.confidence.isHigh();
  }

  public hasBlockingIssues(): boolean {
    return this.findings.some((finding) => finding.isBlocking());
  }

  public hasFindings(): boolean {
    return this.findings.length > 0;
  }

  public criticalCount(): number {
    return this.findings.filter((finding) => finding.isCritical()).length;
  }

  public errorCount(): number {
    return this.findings.filter((f) => f.isError()).length;
  }

  public warningCount(): number {
    return this.findings.filter((f) => f.isWarning()).length;
  }

  public suggestionCount(): number {
    return this.findings.filter((f) => f.isSuggestion()).length;
  }

  public infoCount(): number {
    return this.findings.filter((f) => f.isInfo()).length;
  }

  public formatMarkdownReport(): string {
    const sections: string[] = [
      '====================================',
      BANNER_REVIEW_TITLE,
      '====================================\n',
      `${BANNER_SUMMARY}\n${this.summary}\n`,
      `**Confidence:** ${this.confidence.toString()}\n`
    ];

    if (this.provenance) {
      sections.push(`**Diff scope:** ${this.provenance.formatScopeSummary()}\n`);
    }

    if (this.coverage) {
      sections.push(`**Diff coverage:** ${this.coverage.formatSummary()}\n`);
      if (this.coverage.isPartial()) {
        const omittedList = this.coverage.formatOmittedList();
        if (omittedList) {
          sections.push(`${omittedList}\n`);
        }
      }
    }

    if (this.modelUsed) {
      sections.push(`*Evaluated by Google Gemini (${this.modelUsed})*\n`);
    }

    if (this.findings.length > 0) {
      sections.push(`${BANNER_CODE_COMMENTS}\n`);
      for (const finding of this.findings) {
        sections.push(finding.formatMarkdown());
      }
    } else {
      sections.push(`${BANNER_CODE_COMMENTS}\n${MSG_NO_ISSUES_FOUND}\n`);
    }

    if (this.diagnosticMessage) {
      sections.push(`\n> **Notice:** ${this.diagnosticMessage}\n`);
    }

    return sections.join('\n');
  }

  public toJSON(): Record<string, unknown> {
    return {
      summary: this.summary,
      confidenceLevel: this.confidence.level,
      confidenceExplanation: this.confidence.explanation,
      resolvedThreads: [...this.resolvedThreads],
      comments: this.findings.map((f) => f.toJSON()),
      bypassed: this.bypassed,
      diagnosticMessage: this.diagnosticMessage,
      modelUsed: this.modelUsed,
      provenance: this.provenance ? this.provenance.toJSON() : null,
      coverage: this.coverage ? this.coverage.toJSON() : null
    };
  }

  public static create(props: AiReviewReportProps): AiReviewReport {
    return new AiReviewReport(props);
  }

  public static empty(
    customMessage: string = MSG_CLEAN_DIFF_REVIEW,
    provenance?: DiffProvenance
  ): AiReviewReport {
    return new AiReviewReport({
      summary: customMessage,
      confidence: ReviewConfidence.high(customMessage),
      findings: [],
      resolvedThreads: [],
      bypassed: false,
      provenance
    });
  }

  public static bypassed(reason: string): AiReviewReport {
    return new AiReviewReport({
      summary: `AI review was bypassed: ${reason}`,
      confidence: ReviewConfidence.low(reason),
      findings: [],
      resolvedThreads: [],
      bypassed: true,
      diagnosticMessage: reason
    });
  }

  public static parse(
    rawText: string,
    modelUsed?: string,
    provenance?: DiffProvenance
  ): AiReviewReport {
    if (typeof rawText !== 'string' || !rawText.trim()) {
      throw new AiReviewerError('parse', 'Cannot parse empty review payload.');
    }

    const candidateJson = extractJsonString(rawText);
    let parsed: RawReviewJsonPayload;

    try {
      parsed = JSON.parse(candidateJson);
    } catch (err) {
      throw new AiReviewerError(
        'parse',
        `Failed to parse review JSON response: ${err instanceof Error ? err.message : String(err)}`,
        { rawSnippet: rawText.substring(0, 300) },
        err
      );
    }

    const summary = typeof parsed.summary === 'string' ? parsed.summary : '';
    const confidenceLevel =
      typeof parsed.confidenceLevel === 'string' ? parsed.confidenceLevel : 'Medium';
    const confidenceExplanation =
      typeof parsed.confidenceExplanation === 'string' ? parsed.confidenceExplanation : '';

    const confidence = ReviewConfidence.create(confidenceLevel, confidenceExplanation);

    const findings: AiReviewFinding[] = [];
    if (Array.isArray(parsed.comments)) {
      for (const item of parsed.comments) {
        const finding = AiReviewFinding.tryFrom(item);
        if (finding) {
          findings.push(finding);
        }
      }
    }

    const resolvedThreads: string[] = [];
    if (Array.isArray(parsed.resolvedThreads)) {
      for (const thread of parsed.resolvedThreads) {
        if (typeof thread === 'string') {
          resolvedThreads.push(thread);
        }
      }
    }

    return new AiReviewReport({
      summary,
      confidence,
      findings,
      resolvedThreads,
      rawOutput: rawText,
      modelUsed,
      provenance
    });
  }
}
