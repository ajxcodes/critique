import { describe, test, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const rootDir = path.resolve(__dirname, '../../');

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(rootDir, relativePath), 'utf-8');
}

describe('CLI and GitHub Action parity', () => {
  test('action runner and CLI share runCritiqueEngine and evaluateFailureThreshold with no local threshold switch', () => {
    const actionRunner = readSource('src/presentation/action-runner.ts');
    const cli = readSource('src/presentation/critique-cli.ts');

    expect(actionRunner).toContain('runCritiqueEngine');
    expect(actionRunner).toContain('evaluateFailureThreshold');
    expect(actionRunner).not.toContain('case FAIL_ON_SEVERITY_');
    expect(cli).toContain('evaluateFailureThreshold');
    expect(cli).not.toContain('case FAIL_ON_SEVERITY_');
  });
});
