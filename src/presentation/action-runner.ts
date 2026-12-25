/**
 * critique - ActionRunner Presentation Layer
 *
 * Coordinates execution when running as a native GitHub Action.
 * Extracts PR context, queries unresolved bot threads, runs review engine,
 * resolves fixed threads, posts inline comments, and updates PR summary.
 */

import * as core from '@actions/core';
import * as github from '@actions/github';
import {
  resolveGeminiApiKey,
  resolveGitHubToken
} from '../infrastructure/gemini-client';
import { GitHubActionsAdapter } from '../infrastructure/github-actions-adapter';
import { runCritiqueEngine } from '../application/run-critique';
import { parseOptionalCharBudget } from '../domain/diff-budget';
import { evaluateFailureThreshold, parseFailOnSeverity } from '../domain/fail-on-severity';
import {
  computeFindingFingerprint,
  extractFingerprintFromBody,
  formatFingerprintMarker
} from '../domain/finding-fingerprint';
import { parseBotAuthorsInput } from '../domain/thread-authorship';
import type { UnresolvedThread } from '../ports/github-client';
import {
  AI_REVIEWER_MAX_PR_DIFF_CHARS,
  MSG_CLEAN_DIFF_REVIEW,
  MSG_MAX_DIFF_CHARS_INVALID,
  MSG_MAX_FILE_DIFF_CHARS_INVALID,
  MSG_MISSING_API_KEY,
  DEFAULT_FAIL_ON_SEVERITY
} from '../domain/constants';

export async function runGitHubAction(): Promise<void> {
  try {
    const geminiKeyInput = core.getInput('gemini_api_key');
    const githubTokenInput = core.getInput('github_token');
    const baseRefInput = core.getInput('base_ref');
    const standardsPathInput = core.getInput('standards_path');
    const postInlineComments = core.getInput('post_inline_comments') !== 'false';
    const postSummaryComment = core.getInput('post_summary_comment') !== 'false';
    const updatePrDescription = core.getInput('update_pr_description') === 'true';
    const botAuthors = parseBotAuthorsInput(core.getInput('bot_authors'));
    const strict = core.getInput('strict') === 'true';
    const failOnSeverity = parseFailOnSeverity(
      core.getInput('fail_on_severity') || DEFAULT_FAIL_ON_SEVERITY
    );
    const parsedMaxDiffChars = parseOptionalCharBudget(
      core.getInput('max_diff_chars'),
      'maxDiffChars',
      MSG_MAX_DIFF_CHARS_INVALID
    );
    const parsedMaxFileDiffChars = parseOptionalCharBudget(
      core.getInput('max_file_diff_chars'),
      'maxFileDiffChars',
      MSG_MAX_FILE_DIFF_CHARS_INVALID
    );

    const apiKey = geminiKeyInput || resolveGeminiApiKey();
    if (!apiKey) {
      core.warning(MSG_MISSING_API_KEY);
      return;
    }

    const githubToken = githubTokenInput || resolveGitHubToken();
    const pr = github.context.payload.pull_request;
    const prNumber = pr?.number || github.context.issue?.number;
    const baseRef = baseRefInput || pr?.base?.ref || 'main';

    core.info(`Running Critique code review for PR #${prNumber || 'local'} against base '${baseRef}'...`);

    let unresolvedThreads: readonly UnresolvedThread[] = [];
    let ghAdapter: GitHubActionsAdapter | null = null;

    if (githubToken && prNumber) {
      ghAdapter = new GitHubActionsAdapter(githubToken);
      unresolvedThreads = await ghAdapter.getUnresolvedThreads(prNumber, { botAuthors });
      core.info(`Discovered ${unresolvedThreads.length} existing unresolved review thread(s).`);
    }

    const previousThreadsText = unresolvedThreads.length > 0 ? JSON.stringify(unresolvedThreads, null, 2) : '';

    const report = await runCritiqueEngine({
      cwd: process.cwd(),
      baseRef: `origin/${baseRef}`,
      standardsPath: standardsPathInput,
      apiKey,
      githubToken: githubToken || undefined,
      maxDiffChars: parsedMaxDiffChars ?? AI_REVIEWER_MAX_PR_DIFF_CHARS,
      maxFileDiffChars: parsedMaxFileDiffChars,
      previousThreadsText
    });

    core.info(
      `Diff provenance: ${report.provenance ? report.provenance.formatScopeSummary() : 'unavailable'}`
    );
    const diffProvenanceOutput = report.provenance
      ? JSON.stringify(report.provenance.toJSON())
      : '';
    core.info(
      `Diff coverage: ${report.coverage ? report.coverage.formatSummary() : 'unavailable'}`
    );
    const diffCoverageOutput = report.coverage
      ? JSON.stringify(report.coverage.toJSON())
      : '';

    if (report.rawOutput === undefined && report.summary === MSG_CLEAN_DIFF_REVIEW) {
      core.info('No changes detected in diff. Skipping review.');
      core.setOutput('summary', 'No changes detected in diff. Review skipped.');
      core.setOutput('confidence', 'High');
      core.setOutput('is_passing', 'true');
      core.setOutput('has_blocking_issues', 'false');
      core.setOutput('error_count', '0');
      core.setOutput('warning_count', '0');
      core.setOutput('diff_provenance', diffProvenanceOutput);
      core.setOutput('diff_coverage', diffCoverageOutput);
      return;
    }

    if (report.coverage && report.coverage.isPartial()) {
      core.warning(report.coverage.formatDiagnostic());
    }

    core.info(`Review completed using model: ${report.modelUsed}. Confidence: ${report.confidence.level}.`);

    // GitHub PR Integration
    if (ghAdapter && prNumber) {
      // A. Update PR Description (opt-in via update_pr_description)
      if (updatePrDescription && report.summary) {
        await ghAdapter.updatePullRequestBody(prNumber, report.summary);
        core.info('Updated PR description with AI summary.');
      } else if (!updatePrDescription) {
        core.info('Skipping PR description update (update_pr_description is not enabled).');
      }

      // B. Resolve Fixed Conversation Threads (bot-authored discovered threads only)
      const discoveredBotThreadIds = new Set(unresolvedThreads.map((t) => t.threadId));
      const resolvedThreadIds = report.resolvedThreads.filter((id) =>
        discoveredBotThreadIds.has(id)
      );
      if (resolvedThreadIds.length > 0) {
        for (const threadId of resolvedThreadIds) {
          const ok = await ghAdapter.resolveThread(threadId);
          if (ok) {
            core.info(`Resolved fixed review thread: ${threadId}`);
          }
        }
      }

      // C. Post Inline Comments
      if (postInlineComments && report.findings.length > 0) {
        const prDetails = await ghAdapter.getPullRequest(prNumber);
        const knownFingerprints = new Set<string>();
        for (const thread of unresolvedThreads) {
          const fingerprint =
            thread.fingerprint ?? extractFingerprintFromBody(thread.body);
          if (fingerprint) {
            knownFingerprints.add(fingerprint);
          }
        }

        for (const finding of report.findings) {
          const fingerprint = computeFindingFingerprint(finding);
          if (knownFingerprints.has(fingerprint)) {
            continue;
          }
          knownFingerprints.add(fingerprint);

          const header = finding.getHeader();
          const commentBody = `${header}${finding.body}\n\n${formatFingerprintMarker(fingerprint)}\n*Powered by Critique AI (${report.modelUsed})*`;

          await ghAdapter.createReviewComment(prNumber, {
            commitId: prDetails.headSha,
            path: finding.path,
            line: finding.line,
            body: commentBody
          });
        }
        core.info(`Posted inline comments for ${report.findings.length} findings.`);
      }

      // D. Post Run Summary Comment
      if (postSummaryComment) {
        const resolvedList = resolvedThreadIds.map((id) => `- Resolved Thread: \`${id}\``);
        const resolvedText = resolvedList.length > 0 ? resolvedList.join('\n') : '_None_';

        const newList = report.findings.map((f) => `- \`[${f.severity}]\` \`${f.path}\` (Line ${f.line})`);
        const newCommentsText = newList.length > 0 ? newList.join('\n') : '_None_';

        const outstandingList = unresolvedThreads
          .filter((t) => !resolvedThreadIds.includes(t.threadId))
          .map((t) => `- \`${t.path}\` (Line ${t.line})`);
        const outstandingText = outstandingList.length > 0 ? outstandingList.join('\n') : '_None_';

        const diffScopeLine = report.provenance
          ? `\n- **Diff Scope**: \`${report.provenance.formatScopeSummary()}\``
          : '';
        let diffCoverageLine = '';
        if (report.coverage) {
          diffCoverageLine = `\n- **Diff Coverage**: ${report.coverage.formatSummary()}`;
          if (report.coverage.isPartial()) {
            const omittedList = report.coverage.formatOmittedList();
            if (omittedList) {
              diffCoverageLine += `\n${omittedList}`;
            }
          }
        }
        const summaryBody = `### 🤖 Critique AI Review Run Summary

- **Confidence Level**: **${report.confidence.level}** - *${report.confidence.explanation}*
- **Model**: *${report.modelUsed}*${diffScopeLine}${diffCoverageLine}

#### 🔧 Comments Resolved (${resolvedThreadIds.length})
${resolvedText}

#### 📝 New Comments Added (${report.findings.length})
${newCommentsText}

#### ⏳ Outstanding Comments (${outstandingList.length})
${outstandingText}

*Powered by Critique AI*`;

        await ghAdapter.createIssueComment(prNumber, summaryBody);
        core.info('Posted run summary comment.');
      }
    }

    // 5. Set Outputs
    core.setOutput('summary', report.summary);
    core.setOutput('confidence', report.confidence.level);
    core.setOutput('is_passing', report.isPassing().toString());
    core.setOutput('has_blocking_issues', report.hasBlockingIssues().toString());
    core.setOutput('error_count', report.errorCount().toString());
    core.setOutput('warning_count', report.warningCount().toString());
    core.setOutput('diff_provenance', diffProvenanceOutput);
    core.setOutput('diff_coverage', diffCoverageOutput);

    const threshold = evaluateFailureThreshold(report, { failOnSeverity, strict });
    if (threshold.failed) {
      core.setFailed(
        threshold.message ??
          `Critique review failed with ${threshold.count} finding(s) meeting severity threshold '${threshold.severity}'.`
      );
    }
  } catch (error) {
    core.setFailed(`Critique action failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
