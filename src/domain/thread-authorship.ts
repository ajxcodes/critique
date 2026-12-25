/**
 * critique - Thread Authorship Classification (Domain Layer)
 *
 * Distinguishes Critique/bot-authored review comments from human-authored
 * comments so only bot threads are discovered and auto-resolved.
 */

import {
  BOT_LOGIN_SUFFIX,
  CRITIQUE_COMMENT_MARKERS,
  DEFAULT_BOT_AUTHORS,
  REGEX_FINGERPRINT_MARKER
} from './constants';

export function normalizeBotAuthors(authors?: readonly string[]): string[] {
  return (authors ?? [])
    .map((author) => author.trim().toLowerCase())
    .filter((author) => author.length > 0);
}

export function isBotAuthor(
  login: string | undefined | null,
  additionalBotAuthors?: readonly string[]
): boolean {
  if (typeof login !== 'string' || !login.trim()) {
    return false;
  }
  const normalized = login.trim().toLowerCase();
  if (normalized.endsWith(BOT_LOGIN_SUFFIX)) {
    return true;
  }
  if ((DEFAULT_BOT_AUTHORS as readonly string[]).includes(normalized)) {
    return true;
  }
  return normalizeBotAuthors(additionalBotAuthors).includes(normalized);
}

export function hasCritiqueCommentMarker(body: string): boolean {
  if (typeof body !== 'string' || !body) {
    return false;
  }
  return (
    CRITIQUE_COMMENT_MARKERS.some((marker) => body.includes(marker)) ||
    REGEX_FINGERPRINT_MARKER.test(body)
  );
}

export function isCritiqueAuthoredComment(
  comment: { readonly body?: string; readonly authorLogin?: string },
  additionalBotAuthors?: readonly string[]
): boolean {
  return (
    isBotAuthor(comment.authorLogin, additionalBotAuthors) &&
    hasCritiqueCommentMarker(comment.body ?? '')
  );
}

export function parseBotAuthorsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}
