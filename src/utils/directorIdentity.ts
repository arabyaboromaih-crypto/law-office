/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface GeneralDirectorIdentity {
  name: string;
  title: string;
  phone: string;
  email: string;
}

export const GENERAL_DIRECTOR_IDENTITY_VERSION = 2;

export const DEFAULT_GENERAL_DIRECTOR: GeneralDirectorIdentity = {
  name: 'الأستاذ عربي رميح',
  title: 'المدير العام ومدير المؤسسة',
  phone: '01143472682',
  email: 'araby@romeih-law.com',
};

const STORAGE_KEYS = {
  name: 'romeih_general_director_name',
  title: 'romeih_general_director_title',
  phone: 'romeih_general_director_phone',
  email: 'romeih_general_director_email',
} as const;

/**
 * Resolves the firm's General Director strictly from centralized office settings
 * persisted in Firestore (never derived from currentUser or the signed-in account).
 */
export function resolveGeneralDirector(officeSettings?: any): GeneralDirectorIdentity {
  const rawName = typeof officeSettings?.generalDirectorName === 'string'
    ? officeSettings.generalDirectorName.trim()
    : '';
  const rawTitle = typeof officeSettings?.generalDirectorTitle === 'string'
    ? officeSettings.generalDirectorTitle.trim()
    : '';
  const rawPhone = typeof officeSettings?.generalDirectorPhone === 'string'
    ? officeSettings.generalDirectorPhone.trim()
    : '';
  const rawEmail = typeof officeSettings?.generalDirectorEmail === 'string'
    ? officeSettings.generalDirectorEmail.trim()
    : '';

  return {
    name: rawName || DEFAULT_GENERAL_DIRECTOR.name,
    title: rawTitle || DEFAULT_GENERAL_DIRECTOR.title,
    phone: rawPhone || DEFAULT_GENERAL_DIRECTOR.phone,
    email: rawEmail || DEFAULT_GENERAL_DIRECTOR.email,
  };
}

/**
 * Mirrors centralized Firestore General Director identity into localStorage cache
 * for non-React report generators and print utilities.
 */
export function syncGeneralDirectorToLocalCache(director: GeneralDirectorIdentity): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEYS.name, director.name || DEFAULT_GENERAL_DIRECTOR.name);
    localStorage.setItem(STORAGE_KEYS.title, director.title || DEFAULT_GENERAL_DIRECTOR.title);
    localStorage.setItem(STORAGE_KEYS.phone, director.phone || DEFAULT_GENERAL_DIRECTOR.phone);
    localStorage.setItem(STORAGE_KEYS.email, director.email || DEFAULT_GENERAL_DIRECTOR.email);
    localStorage.setItem('romeih_general_director_assigned', 'true');
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Reads the centralized General Director identity cached from Firestore settings,
 * always falling back to الأستاذ عربي رميح.
 */
export function getStoredGeneralDirector(): GeneralDirectorIdentity {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_GENERAL_DIRECTOR };
  }
  try {
    return {
      name: (localStorage.getItem(STORAGE_KEYS.name) || '').trim() || DEFAULT_GENERAL_DIRECTOR.name,
      title: (localStorage.getItem(STORAGE_KEYS.title) || '').trim() || DEFAULT_GENERAL_DIRECTOR.title,
      phone: (localStorage.getItem(STORAGE_KEYS.phone) || '').trim() || DEFAULT_GENERAL_DIRECTOR.phone,
      email: (localStorage.getItem(STORAGE_KEYS.email) || '').trim() || DEFAULT_GENERAL_DIRECTOR.email,
    };
  } catch {
    return { ...DEFAULT_GENERAL_DIRECTOR };
  }
}
