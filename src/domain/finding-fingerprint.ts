/**
 * critique - Finding Fingerprinting (Domain Layer)
 *
 * Produces stable fingerprints for review findings so inline comments can be
 * deduplicated across runs and updated when a finding changes.
 */

import { createHash } from 'node:crypto';
import {
  FINGERPRINT_MARKER_PREFIX,
  FINGERPRINT_MARKER_SUFFIX,
  REGEX_FINGERPRINT_MARKER
} from './constants';
import type { AiReviewFinding } from './value-objects/ai-review-finding';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function normalizeFindingBody(body: string): string {
  return body
    .replace(/\r\n?/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeFindingFingerprint(
  finding: Pick<AiReviewFinding, 'path' | 'line' | 'severity' | 'body'>
): string {
  const canonical = JSON.stringify({
    path: finding.path.trim(),
    line: finding.line,
    severity: String(finding.severity).trim().toLowerCase(),
    bodyHash: sha256(normalizeFindingBody(finding.body))
  });
  return sha256(canonical);
}

export function formatFingerprintMarker(fingerprint: string): string {
  return `${FINGERPRINT_MARKER_PREFIX}${fingerprint}${FINGERPRINT_MARKER_SUFFIX}`;
}

export function extractFingerprintFromBody(body: string): string | null {
  const match = REGEX_FINGERPRINT_MARKER.exec(body);
  return match ? match[1].toLowerCase() : null;
}
