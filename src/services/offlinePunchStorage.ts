import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { OfflineAttendancePunch } from './offlineSyncAndCompliance';

const QUEUE_KEY_PREFIX = 'macqhr.offline.punches';

const storageKey = (userId: string) => `${QUEUE_KEY_PREFIX}.${userId}`;

/**
 * The offline queue has to survive an app restart or a crash mid-outage, so it
 * lives beside the device key rather than only in React state. It is scoped per
 * account because two profiles can share one handset.
 */
export async function loadOfflinePunchQueue(userId: string): Promise<OfflineAttendancePunch[]> {
  try {
    const raw = Platform.OS === 'web'
      ? globalThis.sessionStorage?.getItem(storageKey(userId))
      : await SecureStore.getItemAsync(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineAttendancePunch[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveOfflinePunchQueue(
  userId: string,
  punches: OfflineAttendancePunch[],
): Promise<void> {
  const raw = JSON.stringify(punches);
  if (Platform.OS === 'web') {
    globalThis.sessionStorage?.setItem(storageKey(userId), raw);
    return;
  }
  await SecureStore.setItemAsync(storageKey(userId), raw);
}
