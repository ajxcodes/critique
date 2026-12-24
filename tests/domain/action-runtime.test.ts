import { describe, test, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const repoRoot = path.resolve(__dirname, '../..');

describe('Action runtime pins', () => {
  test('action.yml pins actions/setup-node@v7 with Node 24', () => {
    const actionYml = fs.readFileSync(path.join(repoRoot, 'action.yml'), 'utf8');

    expect(actionYml).toMatch(
      /uses:\s*actions\/setup-node@v7\s*\n\s*with:\s*\n\s*node-version:\s*['"]?24['"]?\s*$/m
    );
    expect(actionYml).not.toMatch(/actions\/setup-node@v4\b/);
    expect(actionYml).not.toMatch(/node-version:\s*['"]?20['"]?\s*$/m);
  });

  test('repository workflows do not pin setup-node v4 or Node 20', () => {
    const workflowsDir = path.join(repoRoot, '.github/workflows');
    const workflowFiles = fs
      .readdirSync(workflowsDir)
      .filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'));

    expect(workflowFiles.length).toBeGreaterThan(0);

    for (const file of workflowFiles) {
      const content = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
      expect(content, file).not.toMatch(/actions\/setup-node@v4\b/);
      expect(content, file).not.toMatch(/node-version:\s*['"]?20['"]?\s*$/m);
    }
  });
});
