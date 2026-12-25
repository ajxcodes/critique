import { describe, test, expect, vi, beforeEach } from 'vitest';
import * as github from '@actions/github';
import { GitHubActionsAdapter } from '../../src/infrastructure/github-actions-adapter';

vi.mock('@actions/github', () => ({
  getOctokit: vi.fn(),
  context: {
    repo: {
      owner: 'ajxcodes',
      repo: 'critique'
    }
  }
}));

describe('GitHubActionsAdapter PR comment hygiene', () => {
  let adapter: GitHubActionsAdapter;
  let graphql: ReturnType<typeof vi.fn>;
  let pullsGet: ReturnType<typeof vi.fn>;
  let pullsUpdate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    graphql = vi.fn();
    pullsGet = vi.fn();
    pullsUpdate = vi.fn();
    vi.mocked(github.getOctokit).mockReturnValue({
      graphql,
      rest: {
        pulls: {
          get: pullsGet,
          update: pullsUpdate
        },
        issues: {
          createComment: vi.fn()
        }
      }
    } as any);
    adapter = new GitHubActionsAdapter('fake-token');
  });

  const threadsResponse = (nodes: unknown[]) => ({
    repository: {
      pullRequest: {
        reviewThreads: {
          nodes
        }
      }
    }
  });

  test('getUnresolvedThreads includes only bot-authored Critique threads and parses fingerprints', async () => {
    const fingerprint = '1'.repeat(64);
    const botBody = `🔴 **ERROR**: Fix it\n\n<!-- critique:fingerprint:${fingerprint} -->\n*Powered by Critique AI*`;

    graphql.mockResolvedValue(
      threadsResponse([
        {
          id: 'bot-thread',
          isResolved: false,
          path: 'src/a.ts',
          line: 12,
          comments: {
            nodes: [
              {
                id: 'comment-1',
                body: botBody,
                author: { login: 'github-actions[bot]' }
              }
            ]
          }
        },
        {
          id: 'human-thread',
          isResolved: false,
          path: 'src/human.ts',
          line: 5,
          comments: {
            nodes: [
              {
                id: 'comment-2',
                body: 'Critique AI Suggestion quoted by a human',
                author: { login: 'alice' }
              }
            ]
          }
        },
        {
          id: 'dependabot-thread',
          isResolved: false,
          path: 'package.json',
          line: 1,
          comments: {
            nodes: [
              {
                id: 'comment-3',
                body: 'Bump dependency',
                author: { login: 'dependabot[bot]' }
              }
            ]
          }
        },
        {
          id: 'resolved-thread',
          isResolved: true,
          path: 'src/resolved.ts',
          line: 3,
          comments: {
            nodes: [
              {
                id: 'comment-4',
                body: 'Critique AI Suggestion',
                author: { login: 'github-actions[bot]' }
              }
            ]
          }
        }
      ])
    );

    const threads = await adapter.getUnresolvedThreads(42);

    expect(threads).toHaveLength(1);
    expect(threads[0]).toEqual({
      threadId: 'bot-thread',
      path: 'src/a.ts',
      line: 12,
      body: botBody,
      fingerprint
    });
  });

  test('getUnresolvedThreads honors configured bot_authors', async () => {
    const fingerprint = '2'.repeat(64);
    graphql.mockResolvedValue(
      threadsResponse([
        {
          id: 'custom-thread',
          isResolved: false,
          path: 'src/custom.ts',
          line: 7,
          comments: {
            nodes: [
              {
                id: 'comment-1',
                body: `Critique AI Suggestion\n<!-- critique:fingerprint:${fingerprint} -->`,
                author: { login: 'custom-reviewer' }
              }
            ]
          }
        }
      ])
    );

    expect(await adapter.getUnresolvedThreads(42)).toEqual([]);

    const threads = await adapter.getUnresolvedThreads(42, {
      botAuthors: ['custom-reviewer']
    });
    expect(threads).toHaveLength(1);
    expect(threads[0].threadId).toBe('custom-thread');
  });

  test('updatePullRequestBody preserves user content and replaces only marked AI summary block', async () => {
    const originalBody =
      'Intro user text\n\n<!-- AI_SUMMARY_START -->\n### 🤖 Critique AI Summary\n\nOld summary\n<!-- AI_SUMMARY_END -->\n\nOutro user text';
    pullsGet.mockResolvedValue({ data: { body: originalBody } });
    pullsUpdate.mockResolvedValue({});

    const ok = await adapter.updatePullRequestBody(42, 'New summary');

    expect(ok).toBe(true);
    const updated = pullsUpdate.mock.calls[0][0].body as string;
    expect(updated.match(/Intro user text/g)).toHaveLength(1);
    expect(updated.match(/Outro user text/g)).toHaveLength(1);
    expect(updated).not.toContain('Old summary');
    expect(updated.match(/New summary/g)).toHaveLength(1);
    expect(updated.match(/<!-- AI_SUMMARY_START -->/g)).toHaveLength(1);
    expect(updated.match(/<!-- AI_SUMMARY_END -->/g)).toHaveLength(1);

    pullsUpdate.mockClear();
    const originalNoMarkers = 'User PR body without markers';
    pullsGet.mockResolvedValue({ data: { body: originalNoMarkers } });

    await adapter.updatePullRequestBody(42, 'Fresh summary');

    const appended = pullsUpdate.mock.calls[0][0].body as string;
    expect(appended.startsWith(originalNoMarkers)).toBe(true);
    expect(appended).toContain('<!-- AI_SUMMARY_START -->');
    expect(appended).toContain('Fresh summary');
    expect(appended).toContain('<!-- AI_SUMMARY_END -->');
  });
});
