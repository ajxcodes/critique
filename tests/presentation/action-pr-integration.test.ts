import { describe, test, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const repoRoot = path.resolve(__dirname, '../..');

describe('Action PR integration manifest and docs', () => {
  test('action.yml defaults update_pr_description to false and documents bot_authors', () => {
    const actionYml = fs.readFileSync(path.join(repoRoot, 'action.yml'), 'utf8');
    const start = actionYml.indexOf('update_pr_description:');
    const end = actionYml.indexOf('strict:');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = actionYml.slice(start, end);

    expect(block).toContain("default: 'false'");
    expect(block).not.toContain("default: 'true'");
    expect(block).toMatch(/opt-in/i);
    expect(block).toMatch(/false/i);
    expect(actionYml).toContain('bot_authors:');
    expect(actionYml).toContain('INPUT_BOT_AUTHORS: ${{ inputs.bot_authors }}');
    expect(actionYml).toContain(
      'INPUT_UPDATE_PR_DESCRIPTION: ${{ inputs.update_pr_description }}'
    );
  });

  test('README documents opt-in PR description, fingerprint dedup, and bot-only thread resolution', () => {
    const readme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');

    expect(readme).toContain('update_pr_description');
    expect(readme).toContain('defaults to `false`');
    expect(readme).toContain('AI_SUMMARY_START');
    expect(readme).toContain('AI_SUMMARY_END');
    expect(readme).toContain('fingerprint');
    expect(readme).toContain('bot_authors');
    expect(readme).toContain('[bot]');
    expect(readme).toMatch(/human[^\n]*untouched/i);
  });
});
