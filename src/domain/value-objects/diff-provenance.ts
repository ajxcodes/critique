/**
 * critique - DiffProvenance Value Object
 *
 * Immutable description of which diff scope was reviewed: mode, refs/SHAs,
 * and whether untracked files were included. Pure domain logic (no I/O).
 */

import {
  DIFF_HEADER_INCLUDE_UNTRACKED,
  DIFF_MODE_WORKING_TREE,
  DIFF_PROVENANCE_HEADER_PREFIX
} from '../constants';

export type DiffMode = 'working-tree' | 'staged' | 'base' | 'commit-range' | 'pr';

export interface DiffProvenanceProps {
  readonly mode: DiffMode;
  readonly includeUntracked: boolean;
  readonly baseRef: string | null;
  readonly baseSha: string | null;
  readonly headRef: string | null;
  readonly headSha: string | null;
  readonly commitRange?: string | null;
  readonly prNumber?: number | null;
}

export class DiffProvenance {
  public readonly mode: DiffMode;
  public readonly includeUntracked: boolean;
  public readonly baseRef: string | null;
  public readonly baseSha: string | null;
  public readonly headRef: string | null;
  public readonly headSha: string | null;
  public readonly commitRange: string | null;
  public readonly prNumber: number | null;

  constructor(props: DiffProvenanceProps) {
    this.mode = props.mode;
    this.includeUntracked = Boolean(props.includeUntracked);
    this.baseRef = props.baseRef ?? null;
    this.baseSha = props.baseSha ?? null;
    this.headRef = props.headRef ?? null;
    this.headSha = props.headSha ?? null;
    this.commitRange = props.commitRange ?? null;
    this.prNumber = props.prNumber ?? null;

    Object.freeze(this);
  }

  public toJSON(): Record<string, unknown> {
    return {
      mode: this.mode,
      baseRef: this.baseRef,
      baseSha: this.baseSha,
      headRef: this.headRef,
      headSha: this.headSha,
      includeUntracked: this.includeUntracked,
      commitRange: this.commitRange ?? null,
      prNumber: this.prNumber ?? null
    };
  }

  public formatScopeSummary(): string {
    const parts: string[] = [`mode=${this.mode}`];

    if (this.baseRef !== null) {
      parts.push(`base=${this.baseRef}`);
    }
    if (this.baseSha !== null) {
      parts.push(`baseSha=${this.baseSha}`);
    }
    if (this.headRef !== null) {
      parts.push(`head=${this.headRef}`);
    }
    if (this.headSha !== null) {
      parts.push(`headSha=${this.headSha}`);
    }

    parts.push(`includeUntracked=${this.includeUntracked}`);

    if (this.commitRange !== null) {
      parts.push(`commitRange=${this.commitRange}`);
    }
    if (this.prNumber !== null) {
      parts.push(`prNumber=${this.prNumber}`);
    }

    return parts.join(' ');
  }

  public formatDiffHeader(): string {
    const provenanceLine = `${DIFF_PROVENANCE_HEADER_PREFIX}${this.formatScopeSummary()}`;
    if (this.mode === DIFF_MODE_WORKING_TREE) {
      return `${DIFF_HEADER_INCLUDE_UNTRACKED}\n${provenanceLine}`;
    }
    return provenanceLine;
  }
}
