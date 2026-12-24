/**
 * critique - Commit Range Validation
 *
 * Validates git commit ranges at the domain boundary so unsafe or malformed
 * values never reach git commands executed through a shell.
 */

import {
  COMMIT_RANGE_FIELD,
  COMMIT_RANGE_SEPARATOR,
  COMMIT_RANGE_SEPARATOR_THREE_DOT,
  MSG_COMMIT_RANGE_INVALID,
  MSG_COMMIT_RANGE_REQUIRED,
  REGEX_COMMIT_RANGE_SEGMENT,
  REGEX_COMMIT_RANGE_WHITESPACE
} from './constants';
import { ValidationError } from './errors';

export function validateCommitRange(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new ValidationError(COMMIT_RANGE_FIELD, raw, MSG_COMMIT_RANGE_REQUIRED);
  }

  if (REGEX_COMMIT_RANGE_WHITESPACE.test(raw) || raw.startsWith('-')) {
    throw new ValidationError(COMMIT_RANGE_FIELD, raw, MSG_COMMIT_RANGE_INVALID);
  }

  const separatorIndex = raw.indexOf(COMMIT_RANGE_SEPARATOR);
  if (separatorIndex === -1) {
    if (!REGEX_COMMIT_RANGE_SEGMENT.test(raw)) {
      throw new ValidationError(COMMIT_RANGE_FIELD, raw, MSG_COMMIT_RANGE_INVALID);
    }
    return raw;
  }

  const separatorLength = raw.startsWith(COMMIT_RANGE_SEPARATOR_THREE_DOT, separatorIndex)
    ? COMMIT_RANGE_SEPARATOR_THREE_DOT.length
    : COMMIT_RANGE_SEPARATOR.length;
  const left = raw.slice(0, separatorIndex);
  const right = raw.slice(separatorIndex + separatorLength);

  if (
    !left ||
    !right ||
    right.includes(COMMIT_RANGE_SEPARATOR) ||
    !REGEX_COMMIT_RANGE_SEGMENT.test(left) ||
    !REGEX_COMMIT_RANGE_SEGMENT.test(right)
  ) {
    throw new ValidationError(COMMIT_RANGE_FIELD, raw, MSG_COMMIT_RANGE_INVALID);
  }

  return raw;
}
