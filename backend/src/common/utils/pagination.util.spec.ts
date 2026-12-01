import { BadRequestException } from '@nestjs/common';
import {
  MAX_LIST_LIMIT,
  parseListQueryOptions,
  resolveDateTimeRange,
  resolveIsoDateRange,
  resolveListPagination,
} from './pagination.util';

describe('pagination.util (Phase E WS4)', () => {
  describe('parseListQueryOptions', () => {
    it('parses numeric strings and passes range bounds through', () => {
      expect(
        parseListQueryOptions({
          limit: '50',
          offset: '100',
          from: '2026-11-01',
          to: '2026-11-30',
        }),
      ).toEqual({
        limit: 50,
        offset: 100,
        from: '2026-11-01',
        to: '2026-11-30',
      });
    });

    it('treats missing, empty and non-numeric values as unset', () => {
      expect(parseListQueryOptions({})).toEqual({
        limit: undefined,
        offset: undefined,
        from: undefined,
        to: undefined,
      });
      expect(parseListQueryOptions({ limit: 'abc', offset: '' })).toEqual({
        limit: undefined,
        offset: undefined,
        from: undefined,
        to: undefined,
      });
    });
  });

  describe('resolveListPagination', () => {
    it('preserves the historical default cap when no limit is passed', () => {
      expect(resolveListPagination(undefined, { defaultLimit: 100 })).toEqual({
        take: 100,
        skip: 0,
      });
      expect(resolveListPagination({}, { defaultLimit: 200 })).toEqual({
        take: 200,
        skip: 0,
      });
    });

    it('stays uncapped when the endpoint had no default cap', () => {
      expect(resolveListPagination(undefined)).toEqual({
        take: undefined,
        skip: 0,
      });
      expect(resolveListPagination({ offset: 40 })).toEqual({
        take: undefined,
        skip: 40,
      });
    });

    it('honours an explicit limit/offset and clamps out-of-range values', () => {
      expect(
        resolveListPagination({ limit: 25, offset: 50 }, { defaultLimit: 100 }),
      ).toEqual({ take: 25, skip: 50 });
      expect(resolveListPagination({ limit: 99999 })).toEqual({
        take: MAX_LIST_LIMIT,
        skip: 0,
      });
      expect(resolveListPagination({ limit: 0, offset: -5 })).toEqual({
        take: 1,
        skip: 0,
      });
    });
  });

  describe('resolveDateTimeRange', () => {
    it('returns undefined without bounds and Date bounds with them', () => {
      expect(resolveDateTimeRange(undefined)).toBeUndefined();
      expect(resolveDateTimeRange({})).toBeUndefined();
      expect(
        resolveDateTimeRange({ from: '2026-11-01', to: '2026-11-30T23:59:59Z' }),
      ).toEqual({
        gte: new Date('2026-11-01'),
        lte: new Date('2026-11-30T23:59:59Z'),
      });
    });

    it('rejects malformed dates with a 400', () => {
      expect(() => resolveDateTimeRange({ from: 'not-a-date' })).toThrow(
        BadRequestException,
      );
    });
  });

  describe('resolveIsoDateRange', () => {
    it('normalises bounds to yyyy-mm-dd for ISO string columns', () => {
      expect(
        resolveIsoDateRange({ from: '2026-11-01T10:00:00Z', to: '2026-11-30' }),
      ).toEqual({ gte: '2026-11-01', lte: '2026-11-30' });
      expect(resolveIsoDateRange({})).toBeUndefined();
    });

    it('rejects malformed dates with a 400', () => {
      expect(() => resolveIsoDateRange({ to: '30/11/2026' })).toThrow(
        BadRequestException,
      );
    });
  });
});
