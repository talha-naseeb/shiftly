import { BadRequestException } from '@nestjs/common';

/**
 * Phase E (WS4) — one list-pagination + range convention for the API.
 *
 * Before Phase E the list endpoints were inconsistent: audit-logs and the
 * admin employee list were page/pageSize paginated, notifications used
 * limit/offset, several lists were silently hard-capped (leaves 100/200,
 * attendance 50/100, outbox 100) and a few were uncapped (claims,
 * documents, employees directory). Every array-returning list endpoint
 * now accepts the same optional query parameters:
 *
 *   ?limit=<n>&offset=<n>&from=<ISO date>&to=<ISO date>
 *
 * The change is strictly additive and backwards compatible:
 * - Response shapes are unchanged (arrays stay arrays).
 * - When no parameters are supplied, each endpoint keeps the exact cap it
 *   had before (or stays uncapped where it was uncapped), so existing
 *   mobile/web-admin consumers see identical first pages.
 * - `limit` is clamped to [1, MAX_LIST_LIMIT]; `offset` to >= 0.
 * - `from`/`to` are validated ISO dates; malformed values are a 400,
 *   matching how the API already rejects malformed payroll periods.
 */
export interface ListQueryOptions {
  limit?: number;
  offset?: number;
  /** Inclusive range start (ISO date or datetime). Field semantics are per-endpoint. */
  from?: string;
  /** Inclusive range end (ISO date or datetime). Field semantics are per-endpoint. */
  to?: string;
}

export const MAX_LIST_LIMIT = 1000;

/** Converts raw string query params (as controllers receive them) into options. */
export function parseListQueryOptions(raw: {
  limit?: string;
  offset?: string;
  from?: string;
  to?: string;
}): ListQueryOptions {
  const toNumber = (value?: string) => {
    if (value === undefined || value === '') {
      return undefined;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  return {
    limit: toNumber(raw.limit),
    offset: toNumber(raw.offset),
    from: raw.from || undefined,
    to: raw.to || undefined,
  };
}

/**
 * Resolves the Prisma `take`/`skip` pair for a list query.
 * `defaultLimit` preserves an endpoint's historical cap; omit it for
 * endpoints that were uncapped (they stay uncapped unless the caller
 * passes an explicit limit).
 */
export function resolveListPagination(
  options: ListQueryOptions | undefined,
  config: { defaultLimit?: number; maxLimit?: number } = {},
): { take?: number; skip: number } {
  const maxLimit = config.maxLimit ?? MAX_LIST_LIMIT;
  const requested = options?.limit ?? config.defaultLimit;
  const take =
    requested === undefined
      ? undefined
      : Math.min(maxLimit, Math.max(1, Math.floor(requested)));
  const skip = Math.max(0, Math.floor(options?.offset ?? 0));
  return { take, skip };
}

function parseRangeBound(value: string | undefined, label: string): Date | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(
      `Invalid "${label}" query parameter: expected an ISO date, received "${value}".`,
    );
  }
  return parsed;
}

/**
 * Resolves a `from`/`to` pair into a Prisma DateTime range filter
 * (for createdAt-style columns), or undefined when neither bound is set.
 */
export function resolveDateTimeRange(
  options: ListQueryOptions | undefined,
): { gte?: Date; lte?: Date } | undefined {
  const gte = parseRangeBound(options?.from, 'from');
  const lte = parseRangeBound(options?.to, 'to');
  if (!gte && !lte) {
    return undefined;
  }
  return {
    ...(gte ? { gte } : {}),
    ...(lte ? { lte } : {}),
  };
}

/**
 * Resolves a `from`/`to` pair into a range filter for ISO date-string
 * columns (yyyy-mm-dd, e.g. leave startDate, attendance dateIso). String
 * comparison is chronologically correct for zero-padded ISO dates; the
 * bounds are validated as real dates first so junk cannot silently
 * widen or narrow the result set.
 */
export function resolveIsoDateRange(
  options: ListQueryOptions | undefined,
): { gte?: string; lte?: string } | undefined {
  parseRangeBound(options?.from, 'from');
  parseRangeBound(options?.to, 'to');
  if (!options?.from && !options?.to) {
    return undefined;
  }
  return {
    ...(options.from ? { gte: options.from.slice(0, 10) } : {}),
    ...(options.to ? { lte: options.to.slice(0, 10) } : {}),
  };
}
