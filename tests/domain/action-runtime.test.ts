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

  test('repository workflows pin checkout v7 and no actions/* step at v4', () => {
    const actionYml = fs.readFileSync(path.join(repoRoot, 'action.yml'), 'utf8');
    const workflowsDir = path.join(repoRoot, '.github/workflows');
    const workflowFiles = fs
      .readdirSync(workflowsDir)
      .filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'));

    expect(workflowFiles.length).toBeGreaterThan(0);

    for (const content of [
      actionYml,
      ...workflowFiles.map((file) => fs.readFileSync(path.join(workflowsDir, file), 'utf8'))
    ]) {
      expect(content).not.toMatch(/uses:\s*actions\/[\w-]+@v4\b/);
    }

    for (const file of ['ci.yml', 'release.yml', 'critique.yml']) {
      const content = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
      expect(content, file).toMatch(/uses:\s*actions\/checkout@v7\b/);
      expect(content, file).not.toMatch(/uses:\s*actions\/checkout@v4\b/);
    }
  });

  test('bundle.mjs targets node24 for both bundles', () => {
    const bundle = fs.readFileSync(path.join(repoRoot, 'bundle.mjs'), 'utf8');
    const targets = bundle.match(/target:\s*['"]node\d+['"]/g) ?? [];

    expect(targets).toHaveLength(2);
    for (const target of targets) {
      expect(target).toMatch(/['"]node24['"]/);
    }
    expect(bundle).not.toMatch(/target:\s*['"]node20['"]/);
  });

  test('package metadata targets Node 24', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8'));

    expect(pkg.engines?.node).toBe('>=24.0.0');
    expect(pkg.devDependencies?.['@types/node']).toMatch(/^\^24\./);
    expect(lock.packages?.['']?.engines?.node).toBe('>=24.0.0');
    expect(lock.packages?.['']?.devDependencies?.['@types/node']).toMatch(/^\^24\./);
    expect(lock.packages?.['node_modules/@types/node']?.version).toMatch(/^24\./);
  });
});
