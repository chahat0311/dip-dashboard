// FILE: client/test/notifications.test.js  (Vitest) - tests lib/notificationFormat.js and api/notifications.js with a fake fetch.

import { describe, expect, it } from 'vitest';
import { badgeText, kindLabel, timeAgo } from '../src/lib/notificationFormat.js';
import { listNotifications, markAllNotificationsRead, markNotificationRead } from '../src/api/notifications.js';

describe('notification display helpers', () => {
  it('caps the badge at 99+', () => {
    expect(badgeText(3)).toBe('3');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });

  it('gives known kinds a label and tidies unknown ones', () => {
    expect(kindLabel('itinerary_approved')).toBe('Itinerary approved');
    expect(kindLabel('some_new_kind')).toBe('Some new kind');
    expect(kindLabel(undefined)).toBe('Notice');
  });

  it('formats relative time', () => {
    const now = new Date('2026-12-02T12:00:00Z').getTime();
    expect(timeAgo('2026-12-02T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-12-02T11:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo('2026-12-02T09:00:00Z', now)).toBe('3 h ago');
    expect(timeAgo('2026-11-30T12:00:00Z', now)).toBe('2 d ago');
    expect(timeAgo('2026-11-01T12:00:00Z', now)).toBeNull();
    expect(timeAgo('not a date', now)).toBe('');
  });
});

describe('notification api calls', () => {
  it('uses the right paths, methods and credentials', async () => {
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push([init.method, url.replace(/^.*\/api\/v1/, ''), init.credentials]);
      return { ok: true, status: 200, json: async () => ({}) };
    };
    // The exported helpers use the real fetch; check the same URL rules through a stubbed global.
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      await listNotifications({ limit: 10 });
      await markNotificationRead('7');
      await markAllNotificationsRead();
    } finally {
      globalThis.fetch = original;
    }
    expect(seen).toEqual([
      ['GET', '/notifications?limit=10', 'include'],
      ['POST', '/notifications/7/read', 'include'],
      ['POST', '/notifications/mark-all-read', 'include'],
    ]);
  });

  it('turns an error response into an ApiError', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, status: 403, json: async () => ({ error: { code: 'FORBIDDEN', message: 'Access denied' } }) });
    try {
      await expect(listNotifications()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    } finally {
      globalThis.fetch = original;
    }
  });
});
