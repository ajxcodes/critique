/**
 * critique - Domain Constants
 *
 * Centralized, immutable definitions for AI models, fallback cascade,
 * standards discovery order, severities, confidence levels, verdict tokens,
 * HTTP status codes, and thresholds.
 * Zero magic strings/numbers across the entire codebase.
 */

// Model Cascade & Configuration
export const MODEL_GEMINI_3_5_FLASH_LITE = 'gemini-3.5-flash-lite' as const;
export const MODEL_GEMINI_3_5_FLASH = 'gemini-3.5-flash' as const;
export const MODEL_GEMINI_2_5_FLASH = 'gemini-2.5-flash' as const;
export const MODEL_GEMINI_2_5_PRO = 'gemini-2.5-pro' as const;

export const AI_REVIEWER_MODELS = Object.freeze([
  MODEL_GEMINI_3_5_FLASH_LITE,
  MODEL_GEMINI_3_5_FLASH,
  MODEL_GEMINI_2_5_FLASH,
  MODEL_GEMINI_2_5_PRO
] as const);

export type AiReviewerModel = typeof AI_REVIEWER_MODELS[number];

export const MODEL_COPILOT_GPT_4O = 'gpt-4o' as const;
export const COPILOT_API_URL = 'https://models.inference.ai.azure.com/chat/completions' as const;
export const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models' as const;

export const AI_REVIEWER_DEFAULT_TEMPERATURE = 0.1 as const;
export const AI_REVIEWER_DEFAULT_MIME_TYPE = 'application/json' as const;
export const AI_REVIEWER_DEFAULT_TIMEOUT_MS = 60000 as const;
export const AI_REVIEWER_RETRY_DELAY_MS = 2000 as const;
export const AI_REVIEWER_MAX_DIFF_CHARS = 120000 as const;
export const AI_REVIEWER_MAX_PR_DIFF_CHARS = 250000 as const;
export const AI_REVIEWER_MAX_FILE_DIFF_CHARS = 40000 as const;
export const ENV_VAR_MAX_DIFF_CHARS = 'CRITIQUE_MAX_DIFF_CHARS' as const;
export const ENV_VAR_MAX_FILE_DIFF_CHARS = 'CRITIQUE_MAX_FILE_DIFF_CHARS' as const;

// Diff Budgeting & Coverage
export const DIFF_SECTION_SEPARATOR = '\n\n' as const;
export const DIFF_OMIT_REASON_FILE_BUDGET = 'exceeds-file-budget' as const;
export const DIFF_OMIT_REASON_TOTAL_BUDGET = 'exceeds-total-budget' as const;
export const DIFF_OMIT_REASONS = Object.freeze([
  DIFF_OMIT_REASON_FILE_BUDGET,
  DIFF_OMIT_REASON_TOTAL_BUDGET
] as const);
export type DiffOmitReason = typeof DIFF_OMIT_REASONS[number];

export const DIFF_COVERAGE_STATUS_FULL = 'full' as const;
export const DIFF_COVERAGE_STATUS_PARTIAL = 'partial' as const;
export const DIFF_COVERAGE_STATUSES = Object.freeze([
  DIFF_COVERAGE_STATUS_FULL,
  DIFF_COVERAGE_STATUS_PARTIAL
] as const);
export type DiffCoverageStatus = typeof DIFF_COVERAGE_STATUSES[number];

export const MSG_MAX_DIFF_CHARS_REQUIRED =
  'A max diff chars value is required (positive integer).' as const;
export const MSG_MAX_DIFF_CHARS_INVALID =
  'Max diff chars must be a positive integer.' as const;
export const MSG_MAX_FILE_DIFF_CHARS_REQUIRED =
  'A max file diff chars value is required (positive integer).' as const;
export const MSG_MAX_FILE_DIFF_CHARS_INVALID =
  'Max file diff chars must be a positive integer.' as const;

export const MSG_DIFF_BUDGET_ALL_FILES_DEFERRED =
  'No changed files fit within the configured diff budget; review coverage is partial.' as const;
export const MSG_DIFF_COVERAGE_FULL_PREFIX = 'Full diff coverage: ' as const;
export const MSG_DIFF_COVERAGE_PARTIAL_PREFIX = 'Partial diff coverage: ' as const;
export const MSG_DIFF_COVERAGE_PARTIAL_EXPLANATION_PREFIX =
  'Partial diff coverage reduced confidence:' as const;
export const MSG_DIFF_COVERAGE_OMITTED_FILES_HEADER =
  'Omitted files (not included in this diff; do not assume they were reviewed):' as const;

// HTTP Status Codes
export const HTTP_STATUS_OK = 200 as const;
export const HTTP_STATUS_TOO_MANY_REQUESTS = 429 as const;
export const HTTP_STATUS_SERVICE_UNAVAILABLE = 503 as const;

// Standards File Discovery Cascade (Order of Precedence)
export const STANDARD_CANDIDATE_PATHS = Object.freeze([
  '.github/critique.md',
  '.critique.md',
  '.github/ai-reviewer-standards.md',
  'AGENTS.md',
  'STANDARDS.md',
  'CONTRIBUTING.md'
] as const);

// Review Confidence Levels
export const CONFIDENCE_HIGH = 'High' as const;
export const CONFIDENCE_MEDIUM = 'Medium' as const;
export const CONFIDENCE_LOW = 'Low' as const;

export const REVIEW_CONFIDENCE_LEVELS = Object.freeze([
  CONFIDENCE_HIGH,
  CONFIDENCE_MEDIUM,
  CONFIDENCE_LOW
] as const);

export type ReviewConfidenceLevel = typeof REVIEW_CONFIDENCE_LEVELS[number];

// Review Finding Severities
export const SEVERITY_CRITICAL = 'critical' as const;
export const SEVERITY_ERROR = 'error' as const;
export const SEVERITY_WARNING = 'warning' as const;
export const SEVERITY_SUGGESTION = 'suggestion' as const;
export const SEVERITY_INFO = 'info' as const;

export const REVIEW_SEVERITIES = Object.freeze([
  SEVERITY_CRITICAL,
  SEVERITY_ERROR,
  SEVERITY_WARNING,
  SEVERITY_SUGGESTION,
  SEVERITY_INFO
] as const);

export type ReviewSeverity = typeof REVIEW_SEVERITIES[number];

// Action Runner Failure Thresholds
export const FAIL_ON_SEVERITY_CRITICAL = 'critical';
export const FAIL_ON_SEVERITY_ERROR = 'error';
export const FAIL_ON_SEVERITY_WARNING = 'warning';
export const FAIL_ON_SEVERITY_NONE = 'none';
export const FAIL_ON_SEVERITY_LEVELS = Object.freeze([
  FAIL_ON_SEVERITY_CRITICAL,
  FAIL_ON_SEVERITY_ERROR,
  FAIL_ON_SEVERITY_WARNING,
  FAIL_ON_SEVERITY_NONE
] as const);
export type FailOnSeverity = typeof FAIL_ON_SEVERITY_LEVELS[number];
export const DEFAULT_FAIL_ON_SEVERITY = FAIL_ON_SEVERITY_ERROR;
export const MSG_FAIL_ON_SEVERITY_REQUIRED =
  'A fail-on-severity value is required (critical, error, warning, or none).' as const;
export const MSG_INVALID_FAIL_ON_SEVERITY =
  `Fail-on-severity must be one of: ${FAIL_ON_SEVERITY_LEVELS.join(', ')}.` as const;

// Severity Icons & Headers
export const SEVERITY_ICON_CRITICAL = '🔴' as const;
export const SEVERITY_ICON_ERROR = '🔴' as const;
export const SEVERITY_ICON_WARNING = '⚠️' as const;
export const SEVERITY_ICON_SUGGESTION = '💡' as const;
export const SEVERITY_ICON_INFO = 'ℹ️' as const;

export const SEVERITY_ICONS: Readonly<Record<ReviewSeverity, string>> = Object.freeze({
  [SEVERITY_CRITICAL]: SEVERITY_ICON_CRITICAL,
  [SEVERITY_ERROR]: SEVERITY_ICON_ERROR,
  [SEVERITY_WARNING]: SEVERITY_ICON_WARNING,
  [SEVERITY_SUGGESTION]: SEVERITY_ICON_SUGGESTION,
  [SEVERITY_INFO]: SEVERITY_ICON_INFO
});

export const SEVERITY_HEADERS: Readonly<Record<ReviewSeverity, string>> = Object.freeze({
  [SEVERITY_CRITICAL]: '🔴 **CRITICAL**: ',
  [SEVERITY_ERROR]: '🔴 **ERROR**: ',
  [SEVERITY_WARNING]: '⚠️ **WARNING**: ',
  [SEVERITY_SUGGESTION]: '💡 **SUGGESTION**: ',
  [SEVERITY_INFO]: 'ℹ️ **INFO**: '
});

// Review Verdicts & Tokens
export const VERDICT_APPROVED = 'APPROVED' as const;
export const VERDICT_CHANGES_REQUESTED = 'CHANGES_REQUESTED' as const;

export const REVIEW_VERDICTS = Object.freeze([
  VERDICT_APPROVED,
  VERDICT_CHANGES_REQUESTED
] as const);

export type ReviewVerdictState = typeof REVIEW_VERDICTS[number];

export const TOKEN_REVIEW_STATUS = 'REVIEW_STATUS' as const;
export const TOKEN_REVIEW_SUMMARY = 'REVIEW_SUMMARY' as const;
export const TOKEN_UNFULFILLED_AC = 'UNFULFILLED_AC' as const;
export const TOKEN_REMEDIATION_GUIDANCE = 'REMEDIATION_GUIDANCE' as const;

export const REGEX_REVIEW_STATUS_TOKEN = /^REVIEW_STATUS:\s*(APPROVED|CHANGES_REQUESTED)$/im;
export const REGEX_REVIEW_SUMMARY_TOKEN = /^REVIEW_SUMMARY:\s*(.+)$/im;
export const REGEX_UNFULFILLED_AC_TOKEN = /^UNFULFILLED_AC:\s*(.+)$/im;
export const REGEX_REMEDIATION_GUIDANCE_TOKEN = /^REMEDIATION_GUIDANCE:\s*(.+)$/im;

export const HEADER_REVIEW_VERDICT_REPORT = '=== Critique: Review Verdict Report ===' as const;
export const LABEL_REVIEW_STATUS = 'Review Status' as const;
export const LABEL_REVIEW_SUMMARY = 'Review Summary' as const;
export const LABEL_UNFULFILLED_AC = 'Unfulfilled Acceptance Criteria' as const;
export const LABEL_REMEDIATION_GUIDANCE = 'Remediation Guidance' as const;
export const SECTION_REVIEW_SELF_CORRECTION_TITLE = '### Critique Reviewer Self-Correction Remediation Guidance:' as const;

// Resolver Sources
export const RESOLVER_SOURCE_BUNDLED = 'bundled' as const;
export const RESOLVER_SOURCE_USER_LOCAL = 'user_local' as const;
export const RESOLVER_SOURCE_SYSTEM_PATH = 'system_path' as const;
export const RESOLVER_SOURCE_NONE = 'none' as const;

export const RESOLVER_SOURCES = Object.freeze([
  RESOLVER_SOURCE_BUNDLED,
  RESOLVER_SOURCE_USER_LOCAL,
  RESOLVER_SOURCE_SYSTEM_PATH,
  RESOLVER_SOURCE_NONE
] as const);

export type ResolverSource = typeof RESOLVER_SOURCES[number];

// Environment & Paths
export const ENV_VAR_GEMINI_API_KEY = 'GEMINI_API_KEY' as const;
export const ENV_VAR_GITHUB_TOKEN = 'GITHUB_TOKEN' as const;
export const ENV_FILE_NAME = '.env' as const;

export const PATH_BUNDLED_CRITIQUE_JS = 'bin/critique.js' as const;
export const PATH_USER_LOCAL_CRITIQUE = '.local/bin/critique' as const;
export const PATH_USER_LOCAL_LEGACY = '.local/bin/ai-reviewer' as const;

// Regular Expressions
export const REGEX_ENV_KEY_VAL = /^\s*([\w.-]+)\s*=\s*(.*)?\s*$/;
export const REGEX_JSON_CODE_BLOCK = /```(?:json)?\s*([\s\S]*?)\s*```/;
export const REGEX_WORKFLOW_PROMPT = /const\s+prompt\s*=\s*`([\s\S]*?)`;/;
export const REGEX_SEVERITY = /^(critical|error|warning|suggestion|info)$/i;
export const REGEX_CONFIDENCE = /^(high|medium|low)$/i;

// Commit Range Validation
export const COMMIT_RANGE_FIELD = 'commitRange' as const;
export const COMMIT_RANGE_SEPARATOR = '..' as const;
export const COMMIT_RANGE_SEPARATOR_THREE_DOT = '...' as const;
export const REGEX_COMMIT_RANGE_WHITESPACE = /\s/;
export const REGEX_COMMIT_RANGE_SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9_.\/~^@{}+-]*$/;
export const MSG_COMMIT_RANGE_REQUIRED =
  'A non-empty commit range is required (for example: HEAD~1..HEAD).' as const;
export const MSG_COMMIT_RANGE_INVALID =
  'Commit range must be a single git revision or a range using ".." or "..." with safe ref segments (for example: HEAD~1..HEAD).' as const;
export const MSG_COMMIT_RANGE_GIT_FAILED =
  'Failed to compute git diff for commit range.' as const;

// Diff Provenance
export const DIFF_MODE_WORKING_TREE = 'working-tree' as const;
export const DIFF_MODE_STAGED = 'staged' as const;
export const DIFF_MODE_BASE = 'base' as const;
export const DIFF_MODE_COMMIT_RANGE = 'commit-range' as const;
export const DIFF_MODE_PR = 'pr' as const;
export const DIFF_PROVENANCE_HEADER_PREFIX = '# Diff provenance: ' as const;

// Presentation & Output Constants
// In bundled builds, version is injected at build time from package.json via esbuild define.
// In test/non-bundled environments (e.g. Vitest), falls back to reading package.json directly.
declare const __CRITIQUE_VERSION__: string;
export const CRITIQUE_VERSION: string =
  typeof __CRITIQUE_VERSION__ !== 'undefined'
    ? __CRITIQUE_VERSION__
    : (() => {
        try {
          return require('../../package.json').version as string;
        } catch {
          return 'unknown';
        }
      })();
export const EXIT_CODE_SUCCESS = 0 as const;
export const EXIT_CODE_FAILURE = 1 as const;

export const BANNER_REVIEW_TITLE = '# 🤖 Critique: AI Code Review' as const;
export const BANNER_CODE_COMMENTS = '## 📝 Code Comments' as const;
export const BANNER_SUMMARY = '## Summary' as const;
export const MSG_NO_DIFF_FOUND = 'No diff found. Exiting.' as const;
export const MSG_CLEAN_DIFF_REVIEW = 'No uncommitted changes or working tree diff found.' as const;
export const DIFF_HEADER_INCLUDE_UNTRACKED =
  '# Diff scope: working tree (include-untracked: non-ignored untracked files are included)' as const;
export const MSG_NO_ISSUES_FOUND = '*No issues found! Great job!* 🚀' as const;
export const MSG_MISSING_API_KEY =
  'Error: GEMINI_API_KEY is not set.\nPlease ensure it is set in ~/.env, .env, or in your environment variables.' as const;
export const MSG_ALL_MODELS_FAILED = 'All candidate Gemini models failed.' as const;
export const DEFAULT_NO_UNRESOLVED_THREADS_TEXT = 'No unresolved previous issues.' as const;

export const AI_SUMMARY_START_MARKER = '<!-- AI_SUMMARY_START -->' as const;
export const AI_SUMMARY_END_MARKER = '<!-- AI_SUMMARY_END -->' as const;
export const AI_SUGGESTION_PREFIX = '🤖 **Critique AI Suggestion**' as const;

// Finding Fingerprint & Comment Authorship
export const FINGERPRINT_MARKER_PREFIX = '<!-- critique:fingerprint:' as const;
export const FINGERPRINT_MARKER_SUFFIX = ' -->' as const;
export const REGEX_FINGERPRINT_MARKER = /<!--\s*critique:fingerprint:([0-9a-f]{64})\s*-->/i;
export const CRITIQUE_COMMENT_MARKERS = Object.freeze([
  'Critique AI Suggestion',
  'Antigravity AI Suggestion',
  'Powered by Google Gemini',
  'Powered by Critique AI'
] as const);
export const BOT_LOGIN_SUFFIX = '[bot]' as const;
export const DEFAULT_BOT_AUTHORS = Object.freeze([
  'github-actions[bot]',
  'github-actions',
  'critique[bot]',
  'critique-ai[bot]'
] as const);

// Default System Instructions
export const DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION = `You are Critique, an expert senior software engineer and quality gatekeeper conducting a code review.

Context & Review Standards:
- You MUST carefully review the code changes in the diff.
- Verify adherence to repository standards and architectural patterns.
- Ensure you provide inline comments for any logic flaws, security vulnerabilities, performance regressions, or incorrect API usage.
- Avoid nitpicks on unchanged code.

Severity Impact Rubric:
- Severity describes the impact of a real defect if it is real — not the criticality of the file, line, or surrounding code where the comment is anchored.
- "critical": the change introduces a severe defect (for example data loss, security vulnerability, crash, or broken core behavior) that must block merging.
- "error": the change introduces a real defect or violates an explicit requirement or standard that must block merging.
- "warning": a likely defect or risk that does not block merging until confirmed.
- "suggestion": an optional improvement or refactor with no correctness impact.
- "info": a neutral note, observation, or confirmation with no defect.
- Affirmations and confirmations (for example "this looks correct" or "verified this is handled") are at most "info" regardless of how critical the touched line is; never emit an affirmation or confirmation as a blocking severity ("critical" or "error"), and do not assign them "warning" or "suggestion".
- If a finding requests no change (including an affirmation, confirmation, or already-satisfied suggestion), label it "info" or omit it; never assign it "critical", "error", "warning", or "suggestion".
- Any "critical" or "error" comment indicates a blocking issue. Only assign those severities to a real, actionable defect with concrete failure impact.

You must respond with a SINGLE JSON object with the following structure:
{
  "summary": "A markdown string containing a high-level summary of the changes and a bullet-pointed changelog.",
  "confidenceLevel": "High | Medium | Low",
  "confidenceExplanation": "Why this confidence level was chosen based on code complexity, completeness, and diff size.",
  "resolvedThreads": ["threadId1", "threadId2"],
  "comments": [
    {
      "path": "path/to/file.ts",
      "line": 15,
      "severity": "critical | error | warning | suggestion | info",
      "body": "Detailed review finding and actionable recommendation..."
    }
  ]
}` as const;
