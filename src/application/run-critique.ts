/**
 * critique - RunCritique Application Service
 *
 * Coordinates standards discovery, diff generation, prompt assembly,
 * Gemini API querying with model fallback cascade, and report parsing.
 */

import {
  DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION,
  DEFAULT_NO_UNRESOLVED_THREADS_TEXT,
  MSG_DIFF_BUDGET_ALL_FILES_DEFERRED,
  MSG_DIFF_COVERAGE_OMITTED_FILES_HEADER,
  MSG_MISSING_API_KEY,
  MSG_CLEAN_DIFF_REVIEW
} from '../domain/constants';
import { validateCommitRange } from '../domain/commit-range';
import { resolveDiffBudget } from '../domain/diff-budget';
import { DiffCoverage } from '../domain/value-objects/diff-coverage';
import { DiffProvenance } from '../domain/value-objects/diff-provenance';
import { AiReviewReport } from '../domain/value-objects/ai-review-report';
import { ReviewConfidence } from '../domain/value-objects/review-confidence';
import { AiReviewOptions } from '../ports/ai-reviewer';
import { CommandExecutorPort } from '../ports/command-executor';
import { ProcessCommandExecutor } from '../infrastructure/process-command-executor';
import { StandardsResolver } from '../infrastructure/standards-resolver';
import { DiffProvider } from '../infrastructure/diff-provider';
import {
  GeminiClient,
  resolveGeminiApiKey,
  resolveGitHubToken
} from '../infrastructure/gemini-client';

export interface CritiqueEngineDependencies {
  readonly commandExecutor?: CommandExecutorPort;
  readonly standardsResolver?: StandardsResolver;
  readonly diffProvider?: DiffProvider;
  readonly geminiClient?: GeminiClient;
  readonly fetchFn?: typeof fetch;
  readonly sleepFn?: (ms: number) => Promise<void>;
}

/**
 * Assembles the review prompt sent to the model. The canonical
 * DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION is the single prompt source of truth and
 * is always prepended here; no separate prompt definition may be introduced.
 */
export function buildCritiquePrompt(
  diffText: string,
  standardsContent?: string | null,
  previousThreadsText?: string | null,
  provenance?: DiffProvenance,
  coverage?: DiffCoverage
): string {
  const parts: string[] = [DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION];

  if (standardsContent && standardsContent.trim()) {
    parts.push(`\nRepository Standards & Guidelines to Enforce:\n\`\`\`markdown\n${standardsContent.trim()}\n\`\`\``);
  }

  if (previousThreadsText && previousThreadsText.trim()) {
    parts.push(`\nUnresolved previous AI review threads on this PR:\n\`\`\`json\n${previousThreadsText.trim()}\n\`\`\``);
  } else {
    parts.push(`\nUnresolved previous reviews:\n${DEFAULT_NO_UNRESOLVED_THREADS_TEXT}`);
  }

  if (provenance) {
    parts.push(`\nReviewed diff scope: ${provenance.formatScopeSummary()}`);
  }

  if (coverage) {
    parts.push(`\nDiff coverage: ${coverage.formatSummary()}`);
    if (coverage.isPartial()) {
      parts.push(`\n${MSG_DIFF_COVERAGE_OMITTED_FILES_HEADER}\n${coverage.formatOmittedList()}`);
    }
  }

  parts.push(`\nHere is the git diff of the changes to review:\n\`\`\`diff\n${diffText}\n\`\`\``);

  return parts.join('\n');
}

export async function runCritiqueEngine(
  options: AiReviewOptions = {},
  dependencies: CritiqueEngineDependencies = {}
): Promise<AiReviewReport> {
  if (options.bypass) {
    return AiReviewReport.bypassed('Bypassed by option');
  }

  const commitRange =
    options.commitRange !== undefined ? validateCommitRange(options.commitRange) : undefined;

  const apiKey = options.apiKey || resolveGeminiApiKey(options.cwd, options.env);
  if (!apiKey) {
    return AiReviewReport.bypassed(MSG_MISSING_API_KEY);
  }

  const executor = dependencies.commandExecutor || new ProcessCommandExecutor();
  const diffProvider = dependencies.diffProvider || new DiffProvider(executor);
  const standardsResolver = dependencies.standardsResolver || new StandardsResolver();
  const geminiClient =
    dependencies.geminiClient ||
    new GeminiClient({
      fetchFn: dependencies.fetchFn,
      sleepFn: dependencies.sleepFn,
      timeoutMs: options.timeoutMs
    });

  const cwd = options.cwd || process.cwd();
  const budget = resolveDiffBudget(
    { maxDiffChars: options.maxDiffChars, maxFileDiffChars: options.maxFileDiffChars },
    options.env
  );
  const diffOptions = {
    cwd,
    staged: options.staged,
    baseRef: options.baseRef,
    commitRange,
    prNumber: options.prNumber,
    maxChars: budget.maxDiffChars,
    maxFileDiffChars: budget.maxFileDiffChars
  };
  const result =
    typeof diffProvider.getDiffWithProvenance === 'function'
      ? await diffProvider.getDiffWithProvenance(diffOptions)
      : undefined;
  const diffText =
    result && typeof result.diff === 'string'
      ? result.diff
      : await diffProvider.getDiff(diffOptions);
  const provenance = result?.provenance;
  const coverage = result?.coverage;

  if (coverage && coverage.totalFiles > 0 && coverage.includedFiles.length === 0) {
    return AiReviewReport.create({
      summary: MSG_DIFF_BUDGET_ALL_FILES_DEFERRED,
      confidence: ReviewConfidence.low(coverage.formatDiagnostic()),
      findings: [],
      resolvedThreads: [],
      provenance,
      coverage,
      diagnosticMessage: coverage.formatDiagnostic()
    });
  }

  if (!diffText || !diffText.trim()) {
    const emptyReport = AiReviewReport.empty(MSG_CLEAN_DIFF_REVIEW, provenance);
    return coverage ? emptyReport.applyCoverage(coverage) : emptyReport;
  }

  const standardsResult = standardsResolver.resolve(cwd, options.standardsPath);
  const prompt = buildCritiquePrompt(
    diffText,
    standardsResult.content,
    options.previousThreadsText,
    provenance,
    coverage
  );

  const githubToken = options.githubToken || resolveGitHubToken(cwd, options.env);

  const queryResult = await geminiClient.query(prompt, apiKey, {
    timeoutMs: options.timeoutMs,
    githubTokenFallback: githubToken
  });

  const parsed = AiReviewReport.parse(queryResult.text, queryResult.modelUsed, provenance);
  return coverage ? parsed.applyCoverage(coverage) : parsed;
}
