/**
 * critique - CLI Presentation Layer
 *
 * Dispatches CLI invocations, parses command line flags, formats reports,
 * and handles exit codes.
 */

import { AiReviewOptions } from '../ports/ai-reviewer';
import { runCritiqueEngine } from '../application/run-critique';
import {
  COMMIT_RANGE_FIELD,
  CRITIQUE_VERSION,
  EXIT_CODE_SUCCESS,
  EXIT_CODE_FAILURE,
  FAIL_ON_SEVERITY_ERROR,
  FAIL_ON_SEVERITY_NONE,
  FailOnSeverity,
  MSG_COMMIT_RANGE_REQUIRED,
  MSG_FAIL_ON_SEVERITY_REQUIRED
} from '../domain/constants';
import { validateCommitRange } from '../domain/commit-range';
import { evaluateFailureThreshold, parseFailOnSeverity } from '../domain/fail-on-severity';
import { ValidationError } from '../domain/errors';

export interface CliArguments extends AiReviewOptions {
  readonly json?: boolean;
  readonly help?: boolean;
  readonly version?: boolean;
  readonly failOnSeverity?: FailOnSeverity;
}

export function parseCliArguments(argv: string[]): CliArguments {
  const args = argv.slice(2);
  let staged = false;
  let baseRef: string | undefined;
  let prNumber: number | undefined;
  let commitRange: string | undefined;
  let json = false;
  let help = false;
  let version = false;
  let strict = false;
  let timeoutMs: number | undefined;
  let standardsPath: string | undefined;
  let failOnSeverity: FailOnSeverity | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--staged' || arg === '-s') {
      staged = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--version' || arg === '-v') {
      version = true;
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--fail-on-severity' || arg.startsWith('--fail-on-severity=')) {
      let value: string | undefined;
      if (arg.startsWith('--fail-on-severity=')) {
        value = arg.slice('--fail-on-severity='.length);
      } else {
        value = i + 1 < args.length ? args[i + 1] : undefined;
        if (value !== undefined && value !== '' && !value.startsWith('-')) {
          i++;
        }
      }
      if (value === undefined || value === '' || value.startsWith('-')) {
        throw new ValidationError('failOnSeverity', value, MSG_FAIL_ON_SEVERITY_REQUIRED);
      }
      failOnSeverity = parseFailOnSeverity(value);
    } else if ((arg === '--base' || arg === '-b') && i + 1 < args.length) {
      baseRef = args[++i];
    } else if ((arg === '--pr' || arg === '-p') && i + 1 < args.length) {
      const parsed = parseInt(args[++i], 10);
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        prNumber = parsed;
      }
    } else if (arg === '--commit' || arg === '-c') {
      const value = i + 1 < args.length ? args[i + 1] : undefined;
      if (value === undefined || value === '' || value.startsWith('-')) {
        throw new ValidationError(COMMIT_RANGE_FIELD, value, MSG_COMMIT_RANGE_REQUIRED);
      }
      commitRange = validateCommitRange(value);
      i++;
    } else if (arg === '--standards' && i + 1 < args.length) {
      standardsPath = args[++i];
    } else if (arg === '--timeout' && i + 1 < args.length) {
      const parsed = parseInt(args[++i], 10);
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        timeoutMs = parsed;
      }
    }
  }

  return {
    staged,
    baseRef,
    prNumber,
    commitRange,
    json,
    help,
    version,
    strict,
    timeoutMs,
    standardsPath,
    failOnSeverity
  };
}

export function printHelp(): void {
  console.log(`
critique - Standalone AI Code Reviewer & PR Quality Gatekeeper v${CRITIQUE_VERSION}

Usage:
  critique [options]

Options:
  -s, --staged           Review staged changes only (git diff --cached)
  -b, --base <ref>       Review changes against a base branch/commit (git diff <ref>...HEAD)
  -p, --pr <number>      Review a pull request by number (via 'gh pr diff')
  -c, --commit <range>   Review changes within a non-empty git commit range (e.g. HEAD~1..HEAD)
      --standards <path> Custom path to markdown review standards document
      --fail-on-severity <level>
                         Exit with code 1 when findings meet the severity threshold
                         (critical, error, warning, none; default: none)
      --strict           Equivalent to --fail-on-severity error (fails on blocking
                         critical/error findings)
      --json             Output review results in structured JSON format
      --timeout <ms>     Request timeout in milliseconds (default: 60000)
  -v, --version          Show version number and exit
  -h, --help             Show this help message and exit

Standards File Cascade:
  Critique automatically discovers repository rules in the following order:
  1. .github/critique.md
  2. .critique.md
  3. .github/ai-reviewer-standards.md
  4. AGENTS.md
  5. STANDARDS.md
  6. CONTRIBUTING.md

Environment:
  GEMINI_API_KEY         Google Gemini API Key (resolved from env, ./.env, or ~/.env)
  GITHUB_TOKEN           GitHub Personal Access Token (for Copilot fallback or gh CLI)
`);
}

export async function runCritiqueCli(argv: string[] = process.argv): Promise<number> {
  try {
    const parsedArgs = parseCliArguments(argv);

    if (parsedArgs.help) {
      printHelp();
      return EXIT_CODE_SUCCESS;
    }

    if (parsedArgs.version) {
      console.log(`critique v${CRITIQUE_VERSION}`);
      return EXIT_CODE_SUCCESS;
    }

    const report = await runCritiqueEngine({
      staged: parsedArgs.staged,
      baseRef: parsedArgs.baseRef,
      commitRange: parsedArgs.commitRange,
      prNumber: parsedArgs.prNumber,
      timeoutMs: parsedArgs.timeoutMs,
      standardsPath: parsedArgs.standardsPath,
      strict: parsedArgs.strict
    });

    if (parsedArgs.json) {
      console.log(JSON.stringify(report.toJSON(), null, 2));
    } else {
      console.log(report.formatMarkdownReport());
    }

    const threshold = evaluateFailureThreshold(report, {
      failOnSeverity:
        parsedArgs.failOnSeverity ??
        (parsedArgs.strict ? FAIL_ON_SEVERITY_ERROR : FAIL_ON_SEVERITY_NONE),
      strict: parsedArgs.strict
    });

    if (threshold.failed) {
      console.error(threshold.message);
      return EXIT_CODE_FAILURE;
    }

    return EXIT_CODE_SUCCESS;
  } catch (err) {
    console.error('critique error:', err instanceof Error ? err.message : String(err));
    return EXIT_CODE_FAILURE;
  }
}

if (require.main === module && process.env.GITHUB_ACTIONS !== 'true') {
  runCritiqueCli().then((code) => {
    if (code !== 0) {
      process.exit(code);
    }
  });
}
