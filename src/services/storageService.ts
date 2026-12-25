import { createSeedStore } from '../data/seedData.ts';
import type { LocalStoreState, ThemePreference } from '../types/models.ts';

const STORE_KEY = 'rc_local_preview_store_v2';
const THEME_KEY = 'rc_theme_preference';

/**
 * Local preview persistence adapter (NO passwords, tokens, or secrets are stored here).
 * Clear legacy v1 key that may have contained local prototype fields.
 */
function clearLegacyStorage(): void {
  try {
    localStorage.removeItem('rc_local_dev_db_v1');
  } catch {
    // ignore
  }
}

export function loadLocalStore(): LocalStoreState {
  clearLegacyStorage();
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) {
      const seeded = createSeedStore();
      saveLocalStore(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw) as LocalStoreState;
    if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.members)) {
      const seeded = createSeedStore();
      saveLocalStore(seeded);
      return seeded;
    }
    return parsed;
  } catch {
    return createSeedStore();
  }
}

export function saveLocalStore(state: LocalStoreState): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function loadThemePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (value === 'light' || value === 'dark' || value === 'system') {
      return value;
    }
  } catch {
    // ignore
  }
  return 'system';
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    // ignore
  }
}
