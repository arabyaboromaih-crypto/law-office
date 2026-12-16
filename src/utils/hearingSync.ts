/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Case,
  HearingSession,
  StateCouncilStageKey,
  StateCouncilStageTracks,
  StateCouncilTrackSessionData
} from '../types';

/**
 * Converts Arabic-Indic numerals (e.g., ٠١٢٣٤٥٦٧٨٩) to standard Western Arabic numerals (0-9).
 */
export function convertArabicIndicDigits(str: string): string {
  const map: { [key: string]: string } = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9'
  };
  return str.replace(/[٠-٩]/g, (d) => map[d] || d);
}

/**
 * Normalizes any date string (with Arabic-Indic numerals, slashes, dots, or dashes) to standard Western YYYY-MM-DD.
 */
export function normalizeHearingDate(d?: string): string {
  if (!d) return '';
  const clean = convertArabicIndicDigits(d.trim()).replace(/[\/\.]/g, '-');
  const parts = clean.split('-');
  if (parts.length === 3) {
    // If format was DD-MM-YYYY (parts[2] is 4 digits)
    if (parts[2].length === 4 && parts[0].length <= 2) {
      const y = parts[2];
      const m = parts[1].padStart(2, '0');
      const day = parts[0].padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    const y = parts[0].padStart(4, '20');
    const m = parts[1].padStart(2, '0');
    const day = parts[2].padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return clean;
}

/**
 * Normalizes any time string (e.g. "09:00 ص", "٠٢:٣٠ م", "14:30", "2:30 PM") to canonical 24h "HH:MM" for <input type="time"> and sorting.
 */
export function normalizeTimeTo24Hour(raw?: string, fallback: string = '09:00'): string {
  if (!raw || !raw.trim()) return fallback;
  const cleaned = convertArabicIndicDigits(raw.trim());
  const isPM = /(^|[\s\d:])(م|pm|p\.m\.?)$/i.test(cleaned) || /\bم\b/.test(cleaned) || cleaned.includes('مساء');
  const isAM = /(^|[\s\d:])(ص|am|a\.m\.?)$/i.test(cleaned) || /\bص\b/.test(cleaned) || cleaned.includes('صباح');
  const match = cleaned.match(/(\d{1,2})\s*:\s*(\d{1,2})/);
  if (!match) {
    const hourOnly = cleaned.match(/\b(\d{1,2})\b/);
    if (!hourOnly) return fallback;
    let h = parseInt(hourOnly[1], 10);
    if (isNaN(h) || h < 0 || h > 23) return fallback;
    if (isPM && h < 12) h += 12;
    if (isAM && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:00`;
  }
  let hours = parseInt(match[1], 10);
  const mins = parseInt(match[2], 10);
  if (isNaN(hours) || isNaN(mins) || hours < 0 || hours > 23 || mins < 0 || mins > 59) {
    return fallback;
  }
  if (isPM && hours < 12) hours += 12;
  if (isAM && hours === 12) hours = 0;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/**
 * Formats any time string ("14:30", "09:00", "09:00 ص") into clear 12-hour Arabic notation ("02:30 م", "09:00 ص").
 */
export function formatSessionTimeDisplay(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  const hhmm = normalizeTimeTo24Hour(raw, '');
  if (!hhmm) return raw.trim();
  const [hStr, mStr] = hhmm.split(':');
  const h24 = parseInt(hStr, 10);
  if (isNaN(h24)) return raw.trim();
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${period}`;
}

/**
 * Safely adds days to a date string in pure calendar math (at noon local time)
 * to prevent any timezone offset or daylight savings shifts.
 */
export function addDaysToDateString(dateStr: string, daysToAdd: number): string {
  const norm = normalizeHearingDate(dateStr);
  if (!norm) return '';
  const parts = norm.split('-');
  if (parts.length !== 3) return norm;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return norm;
  // Initialize at noon (12:00:00) so +/- 1h timezone / DST differences can never change the date
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  dt.setDate(dt.getDate() + daysToAdd);
  const resY = dt.getFullYear();
  const resM = String(dt.getMonth() + 1).padStart(2, '0');
  const resD = String(dt.getDate()).padStart(2, '0');
  return `${resY}-${resM}-${resD}`;
}

/**
 * Returns today's date in local calendar 'YYYY-MM-DD' format without timezone distortion.
 */
export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Scans a string for date patterns and returns them in YYYY-MM-DD format if found.
 * Supports:
 * - YYYY-MM-DD or YYYY/MM/DD
 * - DD-MM-YYYY or DD/MM/YYYY
 * - DD-MM or DD/MM (uses current year)
 */
export function extractHearingDate(text: string): string | null {
  if (!text) return null;
  
  const cleanText = convertArabicIndicDigits(text);
  
  // 1. Match YYYY-MM-DD or YYYY/MM/DD
  const ymdRegex = /(?:^|[^0-9])(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[^0-9])/;
  const ymdMatch = cleanText.match(ymdRegex);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 2. Match DD-MM-YYYY or DD/MM/YYYY
  const dmyRegex = /(?:^|[^0-9])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:$|[^0-9])/;
  const dmyMatch = cleanText.match(dmyRegex);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 3. Match DD-MM or DD/MM (without year, fallback to current year)
  const dmRegex = /(?:^|[^0-9])(\d{1,2})[-/.](\d{1,2})(?:$|[^0-9])/;
  const dmMatch = cleanText.match(dmRegex);
  if (dmMatch) {
    const day = parseInt(dmMatch[1], 10);
    const month = parseInt(dmMatch[2], 10);
    const year = new Date().getFullYear();
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      // Ensure we don't accidentally match something like 15-05 in "Case 15-05" unless it's likely a date
      // We can check if the surrounding context contains calendar words
      const dateIndicatorKeywords = ['جلسة', 'تاريخ', 'يوم', 'جلسه', 'شهر', 'عام'];
      const hasIndicator = dateIndicatorKeywords.some(kw => (text || '').includes(kw));
      if (hasIndicator) {
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }

  return null;
}

/**
 * Checks if a case has been referred to court (محالة للمحكمة / محالة للمحاكمة الجنائية).
 */
export function isCaseReferredToCourt(c?: Partial<Case> | null): boolean {
  if (!c) return false;
  if ((c as any).isReferredToCourt === true) return true;
  const s = (c.status || '').trim();
  const defStatus = ((c as any).investigationDefendantStatus || '').trim();
  const keywords = [
    'محالة للمحكمة',
    'محالة للمحاكمة',
    'محالة للمحاكمة الجنائية',
    'تمت الإحالة للمحكمة',
    'تمت الإحالة للمحاكمة',
    'إحالة للمحكمة',
    'إحالة للمحاكمة'
  ];
  return keywords.some(kw => s.includes(kw) || defStatus.includes(kw));
}

/**
 * Checks if a file name or category suggests it relates to a court hearing session.
 */
export function isAutoGeneratedSessionId(id: string): boolean {
  return (
    id.startsWith('session-court-') ||
    id.startsWith('session-expert-') ||
    id.startsWith('session-expert-next-') ||
    id.startsWith('session-detention-') ||
    id.startsWith('session-proc-') ||
    id.startsWith('session-file-') ||
    id.startsWith('session-sync-expert-') ||
    id.startsWith('session-detention-next-') ||
    id.startsWith('session-detention-prev-') ||
    id.startsWith('session-next-') ||
    (id.startsWith('session-sc-') && !id.includes('-manual-'))
  );
}

/**
 * Resolves whether a session belongs to an independent State Council ('مجلس الدولة') track:
 * 'commissioners' (جلسة هيئة مفوضي الدولة) or 'court' (جلسة المحكمة).
 * Returns undefined for all non-State-Council sessions so existing logic stays unchanged.
 */
export function getStateCouncilTrackKind(
  s?: Partial<HearingSession> | null,
  parentCase?: Case | null
): 'commissioners' | 'court' | undefined {
  if (!s) return undefined;
  if (s.stateCouncilTrack === 'commissioners' || s.stateCouncilTrack === 'court') {
    return s.stateCouncilTrack;
  }
  const rawType = (s.sessionType || '').trim();
  if (rawType === 'جلسة هيئة مفوضي الدولة') return 'commissioners';
  if (rawType === 'جلسة المحكمة') return 'court';
  if (s.id) {
    if (
      s.id.startsWith('session-sc-comm-') ||
      s.id.startsWith('session-sc-second-comm-') ||
      s.id.startsWith('session-sc-supreme-comm-') ||
      (s.id.startsWith('session-sc-') && s.id.includes('-comm-'))
    ) {
      return 'commissioners';
    }
    if (
      s.id.startsWith('session-sc-court-') ||
      s.id.startsWith('session-sc-second-court-') ||
      s.id.startsWith('session-sc-supreme-court-') ||
      (s.id.startsWith('session-sc-') && s.id.includes('-court-'))
    ) {
      return 'court';
    }
  }
  if (parentCase?.type === 'مجلس الدولة' && rawType && rawType.includes('مفوضي الدولة')) {
    return 'commissioners';
  }
  return undefined;
}

export function getStateCouncilStageKeyFromDegree(degree?: string): StateCouncilStageKey {
  if (
    degree === 'نقض' ||
    degree === 'أمام المحكمة الإدارية العليا' ||
    degree === 'الطعن أمام المحكمة الإدارية العليا' ||
    degree === 'المحكمة الإدارية العليا'
  ) {
    return 'supreme';
  }
  if (
    degree === 'استئناف' ||
    degree === 'أمام محكمة القضاء الإداري' ||
    degree === 'محكمة القضاء الإداري' ||
    degree === 'ثاني درجة'
  ) {
    return 'second';
  }
  return 'first';
}

export function getStateCouncilStageDisplayLabel(stage?: StateCouncilStageKey | null): string {
  if (stage === 'supreme') return 'أمام المحكمة الإدارية العليا';
  if (stage === 'second') return 'أمام محكمة القضاء الإداري';
  return 'أمام المحاكم الإدارية';
}

export function getStateCouncilStageShortLabel(stage?: StateCouncilStageKey | null): string {
  if (stage === 'supreme') return 'الإدارية العليا';
  if (stage === 'second') return 'القضاء الإداري';
  return 'المحاكم الإدارية';
}

export function getStateCouncilStageTracks(
  c?: Partial<Case> | null,
  stage: StateCouncilStageKey = 'first'
): StateCouncilStageTracks | undefined {
  if (!c || c.type !== 'مجلس الدولة' || !c.stateCouncilSessions) return undefined;
  const sc = c.stateCouncilSessions;
  if (stage === 'first') {
    const comm = sc.first?.commissioners || sc.commissioners;
    const court = sc.first?.court || sc.court;
    if (!comm && !court) return undefined;
    return { commissioners: comm, court };
  }
  if (stage === 'second') return sc.second;
  return sc.supreme;
}

export function getStateCouncilTrackSlot(
  c: Partial<Case> | null | undefined,
  stage: StateCouncilStageKey = 'first',
  track: 'commissioners' | 'court'
): StateCouncilTrackSessionData | undefined {
  const stageTracks = getStateCouncilStageTracks(c, stage);
  return stageTracks?.[track];
}

export function getStateCouncilAutoSessionId(
  caseId: string,
  stage: StateCouncilStageKey,
  track: 'commissioners' | 'court'
): string {
  const trackSlug = track === 'commissioners' ? 'comm' : 'court';
  if (stage === 'first') {
    return `session-sc-${trackSlug}-${caseId}`;
  }
  return `session-sc-${stage}-${trackSlug}-${caseId}`;
}

export function getStateCouncilStageKind(
  s?: Partial<HearingSession> | null,
  parentCase?: Case | null
): StateCouncilStageKey | undefined {
  if (!s) return undefined;
  if (s.stateCouncilStage === 'first' || s.stateCouncilStage === 'second' || s.stateCouncilStage === 'supreme') {
    return s.stateCouncilStage;
  }
  const scTrack = getStateCouncilTrackKind(s, parentCase);
  const isScCase = parentCase?.type === 'مجلس الدولة' || s.type === 'مجلس الدولة';
  if (!scTrack && !isScCase) return undefined;

  if (s.id) {
    if (s.id.startsWith('session-sc-supreme-') || (s.id.startsWith('session-sc-') && s.id.includes('-supreme-'))) {
      return 'supreme';
    }
    if (s.id.startsWith('session-sc-second-') || (s.id.startsWith('session-sc-') && s.id.includes('-second-'))) {
      return 'second';
    }
    if (s.id.startsWith('session-sc-comm-') || s.id.startsWith('session-sc-court-')) {
      return 'first';
    }
  }

  const courtStr = (s.court || '').trim();
  const subjectStr = (s.subject || '').trim();
  if (courtStr.includes('الإدارية العليا') || courtStr.includes('الادارية العليا') || courtStr.includes('نقض') || subjectStr.includes('الإدارية العليا')) {
    return 'supreme';
  }
  if (
    courtStr.includes('القضاء الإداري') ||
    courtStr.includes('القضاء الاداري') ||
    courtStr.includes('ثاني درجة') ||
    courtStr.includes('استئناف') ||
    subjectStr.includes('القضاء الإداري') ||
    subjectStr.includes('القضاء الاداري') ||
    subjectStr.includes('ثاني درجة') ||
    subjectStr.includes('استئناف')
  ) {
    return 'second';
  }
  return scTrack ? 'first' : undefined;
}

export function isDateCoveredByStateCouncilCase(c?: Partial<Case> | null, normDate?: string): boolean {
  if (!c || c.type !== 'مجلس الدولة' || !normDate || !c.stateCouncilSessions) return false;
  const stages: StateCouncilStageKey[] = ['first', 'second', 'supreme'];
  return stages.some((stage) => {
    const tracks = getStateCouncilStageTracks(c, stage);
    return (
      normalizeHearingDate(tracks?.commissioners?.date) === normDate ||
      normalizeHearingDate(tracks?.court?.date) === normDate
    );
  });
}

/**
 * Generates a deterministic, collision-proof session ID for detention renewal hearings.
 * Enforces: caseId + normalized date + detention type.
 */
export function getDetentionSessionId(caseId: string, date: string): string {
  const norm = normalizeHearingDate(date);
  return `session-detention-${caseId}-${norm}`;
}

/**
 * Resolves a collision-free session ID so creating/syncing a session on `targetDate`
 * can NEVER overwrite a different session on another date (or a explicitly forbidden ID).
 */
export function resolveUniqueSessionId(
  baseId: string,
  targetDate: string,
  existingSessions: HearingSession[],
  forbiddenId?: string
): string {
  const normTarget = normalizeHearingDate(targetDate);
  const isOccupiedOnOtherDate = (candidate: string) =>
    (!!forbiddenId && candidate === forbiddenId) ||
    existingSessions.some(s => s.id === candidate && normalizeHearingDate(s.date) !== normTarget);

  if (!isOccupiedOnOtherDate(baseId)) {
    return baseId;
  }

  let counter = 2;
  let candidate = `${baseId}-${counter}`;
  while (isOccupiedOnOtherDate(candidate) && counter < 50) {
    counter += 1;
    candidate = `${baseId}-${counter}`;
  }
  if (isOccupiedOnOtherDate(candidate)) {
    candidate = `${baseId}-${Date.now().toString(36)}`;
  }
  return candidate;
}

export interface SessionActualTypeResult {
  kind: 'detention' | 'expert' | 'court';
  label: string;
}

export function isExplicitDetentionSessionRecord(s?: Partial<HearingSession> | null): boolean {
  if (!s) return false;
  if (s.sessionType === 'جلسة تجديد حبس') return true;
  if (s.isDetentionRenewal === true) return true;
  if (s.id && (s.id.startsWith('session-detention-') || s.id.includes('session-detention'))) return true;
  return false;
}

/**
 * Resolves the exact session type strictly from the stored HearingSession database record,
 * without overriding an explicit court session with case referral/investigation flags or guessing.
 * Detention classification is only allowed if parentCase is absent OR parentCase.isInvestigationActive is true.
 */
export function resolveSessionActualType(
  s?: Partial<HearingSession> | null,
  parentCase?: Case | null
): SessionActualTypeResult {
  if (!s) {
    return { kind: 'court', label: 'جلسة محكمة' };
  }

  const invActive = parentCase ? !!parentCase.isInvestigationActive : true;
  const rawType = (s.sessionType || '').trim();

  const scTrack = getStateCouncilTrackKind(s, parentCase);
  if (scTrack === 'commissioners') {
    return { kind: 'court', label: 'جلسة هيئة مفوضي الدولة' };
  }
  if (scTrack === 'court') {
    return { kind: 'court', label: 'جلسة المحكمة' };
  }

  if (rawType === 'جلسة تجديد حبس') {
    if (!invActive) {
      return { kind: 'court', label: 'جلسة محكمة' };
    }
    return { kind: 'detention', label: 'جلسة تجديد حبس' };
  }

  if (rawType === 'جلسة خبراء') {
    return { kind: 'expert', label: 'جلسة خبراء' };
  }

  if (rawType === 'جلسة محكمة') {
    if (invActive && s.isDetentionRenewal === true) {
      return { kind: 'detention', label: 'جلسة تجديد حبس' };
    }
    return { kind: 'court', label: 'جلسة محكمة' };
  }

  if (rawType === 'جلسة عادية') {
    if (invActive && s.isDetentionRenewal === true) {
      return { kind: 'detention', label: 'جلسة تجديد حبس' };
    }
    const isExplicitCourtId = !!(s.id && (s.id.startsWith('session-court-') || s.id.startsWith('session-court-manual-')));
    if (s.isDetentionRenewal === false || isExplicitCourtId) {
      return { kind: 'court', label: 'جلسة عادية' };
    }
    if (parentCase?.isInvestigationActive && !isCaseReferredToCourt(parentCase)) {
      return { kind: 'detention', label: 'جلسة تجديد حبس' };
    }
    return { kind: 'court', label: 'جلسة عادية' };
  }

  if (rawType) {
    const kind: SessionActualTypeResult['kind'] = s.isExpertSession === true
      ? 'expert'
      : (invActive && s.isDetentionRenewal === true)
        ? 'detention'
        : 'court';
    return { kind, label: rawType };
  }

  // Fallback for legacy database records missing sessionType
  if (invActive && s.isDetentionRenewal === true) {
    return { kind: 'detention', label: 'جلسة تجديد حبس' };
  }
  if (s.isExpertSession === true) {
    return { kind: 'expert', label: 'جلسة خبراء' };
  }

  if (s.id) {
    if (invActive && (s.id.startsWith('session-detention') || s.id.includes('session-detention'))) {
      return { kind: 'detention', label: 'جلسة تجديد حبس' };
    }
    if (s.id.includes('session-expert')) {
      return { kind: 'expert', label: 'جلسة خبراء' };
    }
    if (s.id.startsWith('session-court-') || s.id.startsWith('session-court-manual-')) {
      return { kind: 'court', label: 'جلسة محكمة' };
    }
  }

  if (invActive && s.isDetentionRenewal !== false && (s.detentionRenewalId || s.detentionRenewalNumber || s.detentionAuthority || s.detentionDurationDays)) {
    return { kind: 'detention', label: 'جلسة تجديد حبس' };
  }

  if (
    s.isExpertSession !== false &&
    (
      (s.court && (s.court.includes('خبراء') || s.court.includes('خبير'))) ||
      (s.subject && (s.subject.includes('خبراء') || s.subject.includes('خبير') || s.subject.includes('خبرة')))
    )
  ) {
    return { kind: 'expert', label: 'جلسة خبراء' };
  }

  if (
    invActive &&
    s.isDetentionRenewal !== false &&
    (
      (s.court && (s.court.includes('تجديد') || s.court.includes('مشورة'))) ||
      (s.subject && (s.subject.includes('تجديد') || s.subject.includes('حبس') || s.subject.includes('احتياطي')))
    )
  ) {
    return { kind: 'detention', label: 'جلسة تجديد حبس' };
  }

  return { kind: 'court', label: 'جلسة محكمة' };
}

/**
 * Categorizes a session into 'expert', 'detention', or court/regular case type.
 */
export function getSessionCategory(s: Partial<HearingSession>, parentCase?: Case | null): string {
  if (!s) return parentCase?.type || 'court';

  const resolved = resolveSessionActualType(s, parentCase);
  if (resolved.kind === 'expert') return 'expert';
  if (resolved.kind === 'detention') return 'detention';

  return (s.type || parentCase?.type || 'court').trim();
}

/**
 * Normalizes case number for consistent matching and deduplication:
 * - converts Eastern Arabic digits to Western digits
 * - removes all extra spaces and slashes formatting
 */
export function normalizeCaseNumber(caseNum?: string): string {
  if (!caseNum) return '';
  const clean = convertArabicIndicDigits(caseNum.trim());
  return clean.replace(/\s+/g, '').replace(/[\\/]/g, '/');
}

/**
 * Normalizes opponent name for robust deduplication and matching:
 * - strips punctuation, extra spaces, honorifics (السيد / الأستاذ / شركة / ضد)
 * - unifies Arabic letter variants (أ, إ, آ -> ا), (ى -> ي), (ة -> ه)
 * - converts Eastern Arabic digits
 */
export function normalizeOpponentName(name?: string): string {
  if (!name) return '';
  let clean = convertArabicIndicDigits(name.trim().toLowerCase());
  // Remove common prefixes or noise words that might vary in manual entry
  clean = clean.replace(/^(ضد|الخصم|السيد|السيدة|الأستاذ|الاستاذ|شركة|مؤسسة)\s+/g, '');
  // Normalize Alef forms
  clean = clean.replace(/[إأآا]/g, 'ا');
  // Normalize Yaa / Alef Maksura
  clean = clean.replace(/[يى]/g, 'ي');
  // Normalize Taa Marbuta / Haa
  clean = clean.replace(/[ةه]/g, 'ه');
  // Remove Arabic diacritics / tashkeel
  clean = clean.replace(/[\u064B-\u065F\u0670]/g, '');
  // Remove all non-alphanumeric characters (including symbols, punctuation, dashes, quotes)
  clean = clean.replace(/[^\w\d\u0600-\u06FF]/g, '');
  return clean;
}

/**
 * Checks if two opponent names match or one contains the other.
 */
export function isOpponentMatch(opp1?: string, opp2?: string): boolean {
  const placeholders = new Set(['غيرمحدد', 'غيرمحده', 'الخصم', 'لايوجد']);
  const n1 = normalizeOpponentName(opp1);
  const n2 = normalizeOpponentName(opp2);
  if (!n1 || !n2 || placeholders.has(n1) || placeholders.has(n2)) return true; // If unspecified or placeholder, do not block match
  return n1 === n2 || n1.includes(n2) || n2.includes(n1);
}

/**
 * Checks if two sessions represent the exact same session based strictly on
 * (caseId + Session Date + Session Kind).
 */
export function isSameSession(s1: Partial<HearingSession>, s2: Partial<HearingSession>, cases?: Case[]): boolean {
  if (!s1 || !s2) return false;
  if (s1.id && s2.id && s1.id === s2.id) return true;

  // 1. Strict caseId exclusivity: if either session has a caseId, they must match by caseId
  if (s1.caseId && s2.caseId) {
    if (s1.caseId !== s2.caseId) return false;
  } else if (s1.caseId || s2.caseId) {
    return false;
  }

  // 2. Session Date matching
  const date1 = normalizeHearingDate(s1.date);
  const date2 = normalizeHearingDate(s2.date);
  if (!date1 || !date2 || date1 !== date2) return false;

  const c1 = s1.caseId ? cases?.find(c => c.id === s1.caseId) : undefined;
  const c2 = s2.caseId ? cases?.find(c => c.id === s2.caseId) : undefined;

  // 3. Fallback identity matching ONLY when neither session carries a caseId
  if (!s1.caseId && !s2.caseId) {
    const num1 = normalizeCaseNumber(s1.caseNumber);
    const num2 = normalizeCaseNumber(s2.caseNumber);
    const isCaseNumMatch = !!(num1 && num2 && num1 === num2);
    if (!isCaseNumMatch) return false;

    if (!isOpponentMatch(s1.opponentName, s2.opponentName)) return false;
  }

  // 4. Session kind matching (detention vs expert vs court)
  const isDet1 = isDetentionSession(s1, c1, cases);
  const isDet2 = isDetentionSession(s2, c2, cases);
  if (isDet1 !== isDet2) return false;

  const isCourt1 = s1.sessionType === 'جلسة محكمة' || s1.sessionType === 'جلسة عادية';
  const isCourt2 = s2.sessionType === 'جلسة محكمة' || s2.sessionType === 'جلسة عادية';
  const isExp1 = !isCourt1 && (s1.sessionType === 'جلسة خبراء' || s1.isExpertSession === true || (s1.id && s1.id.includes('expert')));
  const isExp2 = !isCourt2 && (s2.sessionType === 'جلسة خبراء' || s2.isExpertSession === true || (s2.id && s2.id.includes('expert')));
  if (isExp1 !== isExp2) return false;

  // Keep State Council dual tracks & stages independent even on the exact same date
  const sc1 = getStateCouncilTrackKind(s1, c1);
  const sc2 = getStateCouncilTrackKind(s2, c2);
  if (sc1 !== sc2) return false;
  if (sc1 && sc2) {
    const st1 = getStateCouncilStageKind(s1, c1) || 'first';
    const st2 = getStateCouncilStageKind(s2, c2) || 'first';
    if (st1 !== st2) return false;
  }

  return true;
}

/**
 * Finds an existing session matching an incoming session by:
 * (Case Number + Opponents + Session Date).
 * Matches existing records so incoming sessions update the existing record
 * instead of creating duplicate records for the same case, opponents, and date.
 */
export function findMatchingSession(
  existingSessions: HearingSession[], 
  target: Partial<HearingSession>, 
  parentCase?: Case | null,
  cases?: Case[]
): HearingSession | undefined {
  if (!target) return undefined;

  const pCase = parentCase || (target.caseId ? cases?.find(c => c.id === target.caseId) : undefined);
  const targetCaseId = target.caseId || pCase?.id;
  
  // 1. Direct ID match - ONLY if dates AND caseId match
  if (target.id) {
    const direct = existingSessions.find(s => s.id === target.id);
    if (direct) {
      if (targetCaseId && direct.caseId && direct.caseId !== targetCaseId) {
        return undefined; // Never cross-match across distinct caseIds!
      }
      const targetDate = normalizeHearingDate(target.date);
      const directDate = normalizeHearingDate(direct.date);
      if (targetDate && directDate) {
        if (targetDate === directDate) return direct;
        return undefined; // Strictly NEVER match if dates are different!
      }
      return direct;
    }
  }

  const targetDate = normalizeHearingDate(target.date);
  if (!targetDate) return undefined;

  const targetCaseNum = normalizeCaseNumber(target.caseNumber || pCase?.caseNumberFirstInstance || pCase?.investigationNumber);
  const targetCaseYear = target.caseYear || pCase?.caseYearFirstInstance || pCase?.investigationYear;
  const targetOpponent = target.opponentName || pCase?.opponent?.name;

  return existingSessions.find(s => {
    // 1. Check Date (must match exactly)
    if (normalizeHearingDate(s.date) !== targetDate) return false;

    // 2. Strict Case Ownership (exclusively by caseId when targetCaseId is known)
    if (targetCaseId) {
      if (!s.caseId || s.caseId !== targetCaseId) return false;
    } else {
      if (s.caseId) return false;
      const sCaseNum = normalizeCaseNumber(s.caseNumber);
      const sCaseYear = s.caseYear;
      const isSameNum = !!(targetCaseNum && sCaseNum && targetCaseNum === sCaseNum && (!targetCaseYear || !sCaseYear || targetCaseYear === sCaseYear));
      if (!isSameNum) return false;
      if (!isOpponentMatch(targetOpponent, s.opponentName)) return false;
    }

    const sCase = (targetCaseId && s.caseId === targetCaseId)
      ? pCase
      : (s.caseId ? cases?.find(c => c.id === s.caseId) : undefined);

    // For detention renewal sessions:
    // Strictly enforce ONE detention session per case per date!
    const isTargetDet = isDetentionSession(target, pCase, cases);
    const isSDet = isDetentionSession(s, sCase, cases);
    if (isTargetDet || isSDet) {
      // If one is detention and the other is not, they never match!
      // If both are detention sessions for this case on this date, they always match!
      return isTargetDet && isSDet;
    }

    // Check session kind for court vs expert:
    const isTargetCourt = target.sessionType === 'جلسة محكمة' || target.sessionType === 'جلسة عادية';
    const isSCourt = s.sessionType === 'جلسة محكمة' || s.sessionType === 'جلسة عادية';
    const isTargetExp = !isTargetCourt && (target.sessionType === 'جلسة خبراء' || target.isExpertSession === true || (target.id && target.id.includes('expert')));
    const isSExp = !isSCourt && (s.sessionType === 'جلسة خبراء' || s.isExpertSession === true || (s.id && s.id.includes('expert')));

    // In case of expert referral, the case can have a regular court session + an expert session at the same time!
    // They are independent and must NOT match each other!
    if (isTargetExp !== isSExp) return false;

    // Keep State Council commissioners vs court tracks & litigation stages independent on the same date
    const scTarget = getStateCouncilTrackKind(target, pCase);
    const scS = getStateCouncilTrackKind(s, sCase);
    if (scTarget !== scS) return false;
    if (scTarget && scS) {
      const stageTarget = getStateCouncilStageKind(target, pCase) || 'first';
      const stageS = getStateCouncilStageKind(s, sCase) || 'first';
      if (stageTarget !== stageS) return false;
    }

    return true;
  });
}

/**
 * Merges incoming session updates into an existing session while preserving original session ID,
 * history, decisions, notes, and requirements.
 */
export function mergeSessionData(existing: HearingSession, incoming: Partial<HearingSession>): HearingSession {
  const normIncomingDate = normalizeHearingDate(incoming.date);
  const normIncomingNextDate = normalizeHearingDate(incoming.nextHearingDate);
  const normExistingDate = normalizeHearingDate(existing.date);
  const normExistingNextDate = normalizeHearingDate(existing.nextHearingDate);

  const existingHasDecision = (!!existing.decision && existing.decision.trim() !== '') || existing.status === 'completed';
  const incomingHasDecision = incoming.decision !== undefined && incoming.decision !== null && incoming.decision.trim() !== '';

  const finalDecision = incomingHasDecision 
    ? incoming.decision!.trim() 
    : (existingHasDecision ? existing.decision : undefined);

  const isDetMerged =
    existing.isDetentionRenewal === true ||
    incoming.isDetentionRenewal === true ||
    existing.sessionType === 'جلسة تجديد حبس' ||
    incoming.sessionType === 'جلسة تجديد حبس' ||
    (!!existing.id && existing.id.startsWith('session-detention-')) ||
    (!!incoming.id && incoming.id.startsWith('session-detention-'));

  // CRITICAL: A completed session with a recorded decision must NEVER be reverted back to pending!
  // For preventive detention sessions with a recorded decision, keep status as 'completed' on its original held date.
  const finalStatus: HearingSession['status'] = incomingHasDecision
    ? (isDetMerged ? 'completed' : (incoming.status === 'postponed' ? 'postponed' : 'completed'))
    : existingHasDecision
    ? (isDetMerged ? 'completed' : (existing.status === 'postponed' ? 'postponed' : 'completed'))
    : (incoming.status || existing.status || 'pending');

  // CRITICAL: An existing session's original date must NEVER be overwritten with a new or different date
  const finalDate = normExistingDate || normIncomingDate;

  return {
    ...existing,
    ...incoming,
    id: existing.id, // ALWAYS preserve the original ID!
    caseId: existing.caseId || incoming.caseId || '',
    caseNumber: existing.caseNumber || incoming.caseNumber || '',
    caseYear: existing.caseYear || incoming.caseYear || '',
    clientName: incoming.clientName || existing.clientName || '',
    opponentName: incoming.opponentName || existing.opponentName || 'غير محدد',
    date: finalDate,
    time: incoming.time || existing.time || '09:00',
    court: incoming.court || existing.court || '',
    circuit: incoming.circuit || existing.circuit || '',
    venue: incoming.venue || existing.venue,
    type: incoming.type || existing.type || 'مدني',
    subject: incoming.subject || existing.subject || 'جلسة متداولة ومتابعة',
    decision: finalDecision,
    nextHearingDate: normIncomingNextDate || normExistingNextDate || undefined,
    nextHearingTime: incoming.nextHearingTime || existing.nextHearingTime,
    status: finalStatus,
    whatHappened: incoming.whatHappened || existing.whatHappened,
    requirements: incoming.requirements || existing.requirements,
    rollPhotoUrl: incoming.rollPhotoUrl || existing.rollPhotoUrl,
    notes: incoming.notes || existing.notes,
    assignedLawyerId: incoming.assignedLawyerId || existing.assignedLawyerId,
    assignedLawyerName: incoming.assignedLawyerName || existing.assignedLawyerName,
    isDetentionRenewal: (incoming.isDetentionRenewal || existing.isDetentionRenewal) ? true : (incoming.isDetentionRenewal ?? existing.isDetentionRenewal),
    detentionStartDate: incoming.detentionStartDate || existing.detentionStartDate,
    detentionDurationDays: incoming.detentionDurationDays || existing.detentionDurationDays,
    detentionDuration: incoming.detentionDuration || existing.detentionDuration,
    detentionRenewalNumber: incoming.detentionRenewalNumber || existing.detentionRenewalNumber,
    detentionDecisionNumber: incoming.detentionDecisionNumber || existing.detentionDecisionNumber,
    detentionAuthority: incoming.detentionAuthority || existing.detentionAuthority,
    detentionNextAuthority: incoming.detentionNextAuthority || existing.detentionNextAuthority,
    detentionRenewalId: incoming.detentionRenewalId || existing.detentionRenewalId,
    isExpertSession: incoming.isExpertSession ?? existing.isExpertSession,
    expertSessionId: incoming.expertSessionId || existing.expertSessionId,
    stateCouncilTrack: existing.stateCouncilTrack || incoming.stateCouncilTrack,
    stateCouncilStage: existing.stateCouncilStage || incoming.stateCouncilStage,
    sessionType: (existing.sessionType === 'جلسة محكمة' && existing.isDetentionRenewal === false)
      ? existing.sessionType
      : (incoming.sessionType === 'جلسة تجديد حبس' || existing.sessionType === 'جلسة تجديد حبس')
        ? ((incoming.sessionType === 'جلسة محكمة' && incoming.isDetentionRenewal === false) ? incoming.sessionType : 'جلسة تجديد حبس')
        : (incoming.sessionType || existing.sessionType),
    expertOffice: incoming.expertOffice || existing.expertOffice
  };
}

/**
 * Deduplicates an array of sessions strictly based on (Case Number + Opponents + Session Date),
 * merging duplicates into single comprehensive records with all decisions and notes preserved,
 * while allowing multiple sessions for the same case if they have different dates.
 */
export function deduplicateSessions(sessions: HearingSession[], cases?: Case[]): HearingSession[] {
  if (!sessions || sessions.length === 0) return [];

  const map = new Map<string, HearingSession>();

  for (const s of sessions) {
    const normDate = normalizeHearingDate(s.date);
    if (!normDate) continue;

    const parentCase = s.caseId ? cases?.find(c => c.id === s.caseId) : undefined;

    const normCaseNum = normalizeCaseNumber(s.caseNumber || parentCase?.caseNumberFirstInstance || parentCase?.investigationNumber || s.caseId);
    const caseYear = s.caseYear || parentCase?.caseYearFirstInstance || parentCase?.investigationYear || '';
    const caseKey = `${normCaseNum}_${caseYear}`;
    const isDet = isDetentionSession(s, parentCase, cases);
    const isCourtSession = !isDet && (s.sessionType === 'جلسة محكمة' || s.sessionType === 'جلسة عادية');
    const isExp = !isDet && !isCourtSession && (s.sessionType === 'جلسة خبراء' || s.isExpertSession === true || (s.id && s.id.includes('expert')));
    const scTrack = (!isDet && !isExp) ? getStateCouncilTrackKind(s, parentCase) : undefined;
    const scStage = scTrack ? (getStateCouncilStageKind(s, parentCase) || 'first') : undefined;
    const sessionKind = isDet
      ? 'detention'
      : isExp
        ? 'expert'
        : scTrack === 'commissioners'
          ? `sc_${scStage}_commissioners`
          : scTrack === 'court'
            ? `sc_${scStage}_court`
            : 'court';
    const opponentKey = isDet ? 'detention' : normalizeOpponentName(s.opponentName || parentCase?.opponent?.name || '');
    
    // Strictly scope deduplication by s.caseId (never fallback to caseNumber across distinct cases)
    const effectiveCaseId = s.caseId || parentCase?.id || `orphan__${caseKey}__${opponentKey}`;
    const dedupeKey = isDet
      ? `detention__${effectiveCaseId}__${normDate}`
      : `${sessionKind}__${effectiveCaseId}__${normDate}`;

    const existing = map.get(dedupeKey);
    if (!existing) {
      map.set(dedupeKey, { ...s, date: normDate });
    } else {
      const existingHasDecision = (!!existing.decision && existing.decision.trim() !== '') || existing.status === 'completed';
      const sHasDecision = (!!s.decision && s.decision.trim() !== '') || s.status === 'completed';

      // Always prioritize the record that has a decision as the base so it is never lost or overwritten
      if (sHasDecision && !existingHasDecision) {
        const merged = mergeSessionData(s, existing);
        map.set(dedupeKey, merged);
      } else {
        const merged = mergeSessionData(existing, s);
        map.set(dedupeKey, merged);
      }
    }
  }

  return Array.from(map.values());
}

/**
 * Extracts all expected automated hearing sessions from a given case.
 */
export function generateExpectedAutoSessionsForCase(c: Case, users: any[] = []): HearingSession[] {
  const result: HearingSession[] = [];
  if (!c || c.isArchived) return result;

  const assignedLawyerName = users.find(u => u.id === c.assignedLawyerId)?.fullName || undefined;
  const dismissedSet = new Set((c.dismissedAutoSessionKeys || []).filter(Boolean));
  const isDismissed = (...keys: (string | undefined)[]) =>
    keys.some(k => !!k && dismissedSet.has(k));

  const isGenericExpertLocation = (loc?: string) => {
    const t = (loc || '').trim();
    return !t || t === 'مكتب الخبراء' || t === 'جلسة خبراء' || t === 'جلسة خبراء أولى' || t === 'غير محدد' || t === 'مقر المباشرة غير محدد';
  };
  const referralOffice = (c.expertReferral?.expertOffice || '').trim();

  // 1. Files scan
  if (c.files && Array.isArray(c.files)) {
    c.files.forEach(file => {
      if (!file || !file.name) return;
      const fileDate = extractHearingDate(file.name);
      if (!fileDate) return;
      const sessionId = `session-file-${c.id}-${file.id || Math.random().toString(36).substr(2, 9)}`;
      if (isDismissed(sessionId, file.id ? `file:${file.id}` : undefined, `kind:court:${fileDate}`)) return;
      result.push({
        id: sessionId,
        caseId: c.id,
        caseNumber: c.caseNumberFirstInstance,
        caseYear: c.caseYearFirstInstance,
        clientName: c.clientName,
        opponentName: c.opponent?.name || (c.opponentsList && c.opponentsList[0]?.name) || 'غير محدد',
        court: c.court || 'غير محدد',
        circuit: c.circuit || 'غير محدد',
        type: c.type,
        date: fileDate,
        time: '09:00',
        subject: `جلسة مستخرجة ومزامنة تلقائياً من مستند: ${file.name}`,
        status: 'pending',
        assignedLawyerId: c.assignedLawyerId || undefined,
        assignedLawyerName,
        notes: `تم رصد الجلسة وإضافتها تلقائياً بناءً على الملف: ${file.name}`
      });
    });
  }

  // 2. Expert sessions scan
  if ((c.isReferredToExperts || c.expertReferral?.isReferred) && c.expertReferral) {
    // 2.1 First session date if specified AND not already included in sessions array
    const normFirstDate = normalizeHearingDate(c.expertReferral.firstSessionDate);
    const hasFirstInSessions = c.expertReferral.firstSessionDate && c.expertReferral.sessions?.some(s => normalizeHearingDate(s.date) === normFirstDate);
    if (c.expertReferral.firstSessionDate && !hasFirstInSessions) {
      const firstSessId = `session-expert-first-${c.id}`;
      if (!isDismissed(firstSessId, 'expert:first-session', normFirstDate ? `kind:expert:${normFirstDate}` : undefined)) {
        const firstVenue = referralOffice || (c.expertReferral.courtOrCircuit || '').trim() || 'مقر المباشرة غير محدد';
        result.push({
          id: firstSessId,
          caseId: c.id,
          caseNumber: c.caseNumberFirstInstance,
          caseYear: c.caseYearFirstInstance,
          clientName: c.clientName,
          opponentName: c.opponent?.name || 'غير محدد',
          court: referralOffice || c.court || 'مكتب خبراء وزارة العدل',
          circuit: firstVenue,
          type: c.type,
          date: c.expertReferral.firstSessionDate,
          time: '10:00',
          subject: `جلسة خبراء أولى - ${referralOffice || 'مكتب الخبراء'} (الخبير: ${c.expertReferral.expertName || 'غير محدد'})`,
          status: 'pending',
          sessionType: 'جلسة خبراء',
          decision: undefined,
          assignedLawyerId: c.assignedLawyerId || undefined,
          assignedLawyerName,
          notes: `جلسة إحالة للخبراء الأولى محددة بالقضية. ${c.expertReferral.referralReason || ''}`,
          isExpertSession: true,
          expertSessionId: 'first-session',
          expertOffice: referralOffice || undefined
        });
      }
    }

    // 2.2 Sessions array
    if (c.expertReferral.sessions && c.expertReferral.sessions.length > 0) {
      c.expertReferral.sessions.forEach((expSess, idx) => {
        const expKey = expSess.id || `exp-${idx}`;
        const normExpDate = normalizeHearingDate(expSess.date);
        const resolvedVenue =
          (!isGenericExpertLocation(expSess.location) ? expSess.location.trim() : '') ||
          referralOffice ||
          (c.expertReferral?.courtOrCircuit || '').trim() ||
          'مقر المباشرة غير محدد';

        if (expSess.date) {
          const sessionId = `session-expert-${c.id}-${expKey}`;
          if (!isDismissed(sessionId, `expert:${expKey}`, normExpDate ? `kind:expert:${normExpDate}` : undefined)) {
            const hasRealDecision = !!expSess.decisionOrAction && expSess.decisionOrAction.trim() !== '';
            const effectiveStatus = expSess.status === 'pending'
              ? 'pending'
              : expSess.status === 'postponed'
              ? 'postponed'
              : (hasRealDecision || expSess.status === 'completed')
              ? 'completed'
              : 'pending';

            result.push({
              id: sessionId,
              caseId: c.id,
              caseNumber: c.caseNumberFirstInstance,
              caseYear: c.caseYearFirstInstance,
              clientName: c.clientName,
              opponentName: c.opponent?.name || 'غير محدد',
              court: referralOffice || c.court || 'مكتب خبراء وزارة العدل',
              circuit: resolvedVenue,
              type: c.type,
              date: expSess.date,
              time: normalizeTimeTo24Hour(expSess.time, '10:00'),
              subject: `جلسة خبرة (${expSess.sessionType || 'حضور الخبير'}) - ${resolvedVenue}`,
              status: effectiveStatus,
              sessionType: 'جلسة خبراء',
              decision: hasRealDecision ? expSess.decisionOrAction : undefined,
              assignedLawyerId: c.assignedLawyerId || undefined,
              assignedLawyerName,
              notes: expSess.notes || 'جلسة خبراء مسجلة في ملف القضية.',
              isExpertSession: true,
              expertSessionId: expKey,
              expertOffice: referralOffice || undefined
            });
          }
        }

        // Next session date if set and distinct from current session date and not already an explicit session item
        if (expSess.nextSessionDate && expSess.nextSessionDate !== expSess.date) {
          const normExpNextDate = normalizeHearingDate(expSess.nextSessionDate);
          const hasNextInArray = c.expertReferral?.sessions?.some(s => normalizeHearingDate(s.date) === normExpNextDate);
          if (!hasNextInArray && normExpNextDate) {
            const nextKey = `session-expert-${c.id}-${normExpNextDate}`;
            if (!isDismissed(nextKey, `kind:expert:${normExpNextDate}`)) {
              result.push({
                id: nextKey,
                caseId: c.id,
                caseNumber: c.caseNumberFirstInstance,
                caseYear: c.caseYearFirstInstance,
                clientName: c.clientName,
                opponentName: c.opponent?.name || 'غير محدد',
                court: referralOffice || 'مكتب خبراء وزارة العدل',
                circuit: resolvedVenue,
                type: c.type,
                date: normExpNextDate,
                time: normalizeTimeTo24Hour(expSess.nextSessionTime, '10:00'),
                subject: `جلسة خبرة ومباشرة قادمة (${expSess.sessionType || 'متابعة'}) - ${resolvedVenue}`,
                status: 'pending',
                sessionType: 'جلسة خبراء',
                decision: undefined,
                assignedLawyerId: c.assignedLawyerId || undefined,
                assignedLawyerName,
                notes: `جلسة خبراء مؤجلة بناءً على قرار الجلسة السابقة: ${expSess.decisionOrAction || ''}`,
                isExpertSession: true,
                expertSessionId: `exp-sess-${c.id}-${normExpNextDate}`,
                expertOffice: referralOffice || undefined
              });
            }
          }
        }
      });
    }
  }

  // 3. Detention Renewals scan (سجل تجديدات الحبس الاحتياطي - حصرياً عند تفعيل مرحلة التحقيق)
  if (c.isInvestigationActive && c.detentionRenewals && c.detentionRenewals.length > 0) {
    const isReferred = isCaseReferredToCourt(c);
    const nowLocal = new Date();
    const todayLocalStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;

    c.detentionRenewals.forEach((ren, idx) => {
      const renKey = ren.id || `ren-${idx}`;
      const normRenDate = normalizeHearingDate(ren.date || ren.renewalDate);
      const normNextDate = normalizeHearingDate(ren.nextRenewalDate);

      // Check if both dates exist and are different, and that nextRenewalDate isn't already covered by another explicit renewal record (or a rescheduled subsequent renewal record)
      const isNextDateCovered = !!(normNextDate && c.detentionRenewals!.some(r => {
        if (r.id === renKey) return false;
        const rDate = normalizeHearingDate(r.date || r.renewalDate);
        if (rDate === normNextDate) return true;
        if (r.id === `ren-${c.id}-${normNextDate}`) return true;
        if (
          ren.renewalNumber !== undefined &&
          r.renewalNumber !== undefined &&
          Number(r.renewalNumber) > Number(ren.renewalNumber) &&
          rDate &&
          normRenDate &&
          rDate > normRenDate
        ) {
          return true;
        }
        return false;
      }));
      const hasDistinctNextDate = !!(normNextDate && normRenDate && normNextDate !== normRenDate && !isNextDateCovered);
      const effectiveDate = normRenDate || normNextDate;

      // A. Upcoming detention renewal session (when distinct next date exists)
      // حظر قاطع: لا تُنشئ أي جلسة تجديد حبس جديدة أو قادمة بعد إحالة القضية للمحكمة!
      if (!isReferred && hasDistinctNextDate && normNextDate) {
        const nextSessionId = getDetentionSessionId(c.id, normNextDate);
        if (!isDismissed(nextSessionId, `kind:detention:${normNextDate}`)) {
          const matchingUpcomingRen = c.detentionRenewals!.find(r => r.id !== renKey && normalizeHearingDate(r.date || r.renewalDate) === normNextDate);
          const existingSessIdx = result.findIndex(r => 
            normalizeHearingDate(r.date) === normNextDate && isDetentionSession(r, c)
          );

          const upcomingData: Partial<HearingSession> = {
            court: ren.court || ren.nextAuthority || ren.authority || c.investigationAuthority || c.court || 'النيابة العامة / غرفة المشورة',
            circuit: ren.circuit || c.circuit || 'دائرة تجديد الحبس',
            type: c.type || 'جنح',
            date: normNextDate,
            time: '09:00',
            subject: `جلسة تجديد حبس احتياطي (${ren.nextAuthority || ren.authority || 'جهة التجديد'})`,
            status: 'pending',
            sessionType: 'جلسة تجديد حبس',
            assignedLawyerId: c.assignedLawyerId || undefined,
            assignedLawyerName,
            notes: `جلسة تجديد حبس احتياطي قادمة للمتهم/الموكل: ${c.clientName}. ${ren.notes || ''}`,
            isDetentionRenewal: true,
            detentionStartDate: ren.detentionStartDate || c.detentionStartDate,
            detentionAuthority: ren.nextAuthority || ren.authority,
            detentionNextAuthority: ren.nextAuthority,
            detentionDurationDays: ren.durationDays,
            detentionDuration: ren.duration || (ren.durationDays ? `${ren.durationDays} يوم` : undefined),
            detentionRenewalNumber: ren.renewalNumber ? (Number(ren.renewalNumber) + 1) : (idx + 2),
            detentionRenewalId: matchingUpcomingRen?.id || `ren-${c.id}-${normNextDate}`
          };

          if (existingSessIdx >= 0) {
            result[existingSessIdx] = mergeSessionData(result[existingSessIdx], upcomingData);
          } else {
            const safeNextId = resolveUniqueSessionId(nextSessionId, normNextDate, result);
            result.push({
              id: safeNextId,
              caseId: c.id,
              caseNumber: c.investigationNumber ? `${c.investigationNumber}/${c.investigationYear || c.caseYearFirstInstance}` : c.caseNumberFirstInstance,
              caseYear: c.investigationYear || c.caseYearFirstInstance,
              clientName: c.clientName,
              opponentName: c.investigationAuthority || (c.opponent?.name || 'النيابة العامة'),
              ...upcomingData
            } as HearingSession);
          }
        }
      }

      // B. Primary / Recorded renewal session date
      if (effectiveDate) {
        const renSessionId = getDetentionSessionId(c.id, effectiveDate);
        if (isDismissed(renSessionId, `detention:${renKey}`, `kind:detention:${effectiveDate}`)) {
          return;
        }
        const hasDecision = !!ren.decision && ren.decision.trim() !== '';

        // إذا كانت القضية محالة للمحكمة: حافظ على جميع جلسات تجديد الحبس السابقة كسجل تاريخي للعرض، وامنع الجلسات القادمة غير المبتوت فيها
        if (isReferred && !hasDecision && effectiveDate >= todayLocalStr) {
          return;
        }

        const existingSessIdx = result.findIndex(r => 
          normalizeHearingDate(r.date) === effectiveDate && isDetentionSession(r, c)
        );

        const renData: Partial<HearingSession> = {
          court: ren.court || ren.authority || c.investigationAuthority || c.court || 'النيابة العامة',
          circuit: ren.circuit || c.circuit || 'دائرة تجديد الحبس',
          type: c.type || 'جنح',
          date: effectiveDate,
          time: '09:00',
          subject: `جلسة تجديد حبس احتياطي (${ren.authority || 'النيابة العامة'})`,
          status: hasDecision ? 'completed' : 'pending',
          sessionType: 'جلسة تجديد حبس',
          decision: hasDecision ? ren.decision.trim() : undefined,
          nextHearingDate: (!isReferred && normNextDate && normNextDate !== effectiveDate) ? normNextDate : undefined,
          assignedLawyerId: c.assignedLawyerId || undefined,
          assignedLawyerName,
          notes: `جلسة تجديد حبس احتياطي مسجلة في ملف القضية. ${ren.notes || ''}`,
          isDetentionRenewal: true,
          detentionStartDate: ren.detentionStartDate || c.detentionStartDate,
          detentionAuthority: ren.authority,
          detentionNextAuthority: ren.nextAuthority,
          detentionDurationDays: ren.durationDays,
          detentionDuration: ren.duration || (ren.durationDays ? `${ren.durationDays} يوم` : undefined),
          detentionRenewalNumber: ren.renewalNumber || (idx + 1),
          detentionDecisionNumber: ren.decisionNumber,
          detentionRenewalId: renKey
        };

        if (existingSessIdx >= 0) {
          result[existingSessIdx] = mergeSessionData(result[existingSessIdx], renData);
        } else {
          const safeRenId = resolveUniqueSessionId(renSessionId, effectiveDate, result);
          result.push({
            id: safeRenId,
            caseId: c.id,
            caseNumber: c.investigationNumber ? `${c.investigationNumber}/${c.investigationYear || c.caseYearFirstInstance}` : c.caseNumberFirstInstance,
            caseYear: c.investigationYear || c.caseYearFirstInstance,
            clientName: c.clientName,
            opponentName: c.investigationAuthority || (c.opponent?.name || 'النيابة العامة'),
            ...renData
          } as HearingSession);
        }
      }
    });
  }

  // 4. Investigation Procedures scan (سجل إجراءات التحقيق بالنيابة - يتم إنشاؤها فقط عند تفعيل مرحلة التحقيق)
  if (c.isInvestigationActive && c.investigationProcedures && c.investigationProcedures.length > 0) {
    const isReferred = isCaseReferredToCourt(c);
    const nowLocal = new Date();
    const todayLocalStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;

    c.investigationProcedures.forEach((proc, idx) => {
      const normProcDate = normalizeHearingDate(proc.sessionDate);
      if (normProcDate) {
        // Prevent duplicate if an explicit detention renewal record already covers this exact date
        const isCoveredByRenewal = c.detentionRenewals && c.detentionRenewals.some(r => normalizeHearingDate(r.date || r.renewalDate) === normProcDate);
        if (isCoveredByRenewal) return;

        const isDetention = (proc.actionType || '').includes('تجديد') || (proc.actionType || '').includes('حبس') || (proc.actionType || '').includes('استئناف أمر الحبس') || (proc.actionType || '').includes('تحقيق');

        // إذا كانت القضية محالة للمحكمة، لا تُنشئ إجراءات تجديد قادمة بدون قرار
        if (isReferred && isDetention && !proc.decision && normProcDate >= todayLocalStr) {
          return;
        }

        const procKey = proc.id || `proc-${idx}`;
        const procSessionId = isDetention ? getDetentionSessionId(c.id, normProcDate) : `session-proc-${c.id}-${procKey}`;
        if (isDismissed(procSessionId, `proc:${procKey}`, isDetention ? `kind:detention:${normProcDate}` : `kind:court:${normProcDate}`)) {
          return;
        }
        result.push({
          id: procSessionId,
          caseId: c.id,
          caseNumber: c.investigationNumber ? `${c.investigationNumber}/${c.investigationYear || c.caseYearFirstInstance}` : c.caseNumberFirstInstance,
          caseYear: c.investigationYear || c.caseYearFirstInstance,
          clientName: c.clientName,
          opponentName: proc.authority || c.investigationAuthority || 'النيابة العامة',
          court: proc.authority || c.court || 'النيابة العامة',
          circuit: c.circuit || 'غرفة المشورة / التحقيق',
          type: c.type || 'جنائي',
          date: normProcDate,
          time: '09:00',
          subject: `جلسة ${proc.actionType || 'تجديد حبس احتياطي'} - ${proc.authority || 'النيابة العامة'}`,
          status: proc.decision ? 'completed' : 'pending',
          sessionType: isDetention ? 'جلسة تجديد حبس' : 'جلسة عادية',
          decision: proc.decision ? proc.decision.trim() : undefined,
          assignedLawyerId: c.assignedLawyerId || undefined,
          assignedLawyerName,
          notes: `إجراء تحقيق وتجديد حبس مسجل بملف التحقيقات. ${proc.notes || ''}`,
          isDetentionRenewal: isDetention,
          detentionAuthority: proc.authority,
          detentionDurationDays: proc.renewalDays || 15
        });
      }
    });
  }

  // 4.5. State Council Dual Independent Sessions across the 3 court divisions (قضايا مجلس الدولة فقط)
  if (c.type === 'مجلس الدولة' && c.stateCouncilSessions) {
    const scOpponentDisplay = c.opponent?.name ||
      (c.opponentsList && c.opponentsList.length > 0 ? c.opponentsList.map(o => o?.name).filter(Boolean).join('، ') : 'الخصم');

    const stagesToSync: {
      stage: StateCouncilStageKey;
      stageLabel: string;
      caseNumber: string;
      caseYear: string;
      court: string;
      defaultCircuit: string;
    }[] = [
      {
        stage: 'first',
        stageLabel: 'أمام المحاكم الإدارية',
        caseNumber: c.caseNumberFirstInstance || 'غير محدد',
        caseYear: c.caseYearFirstInstance || '',
        court: c.courtFirstInstance || 'المحاكم الإدارية',
        defaultCircuit: c.circuitFirstInstance || c.circuit || 'غير محدد'
      },
      {
        stage: 'second',
        stageLabel: 'أمام محكمة القضاء الإداري',
        caseNumber: c.caseNumberSecondInstance || c.caseNumberFirstInstance || 'غير محدد',
        caseYear: c.caseYearSecondInstance || c.caseYearFirstInstance || '',
        court: c.courtSecondInstance || 'محكمة القضاء الإداري',
        defaultCircuit: c.circuitSecondInstance || c.circuit || 'غير محدد'
      },
      {
        stage: 'supreme',
        stageLabel: 'أمام المحكمة الإدارية العليا',
        caseNumber: c.cassationNumber || c.caseNumberSecondInstance || c.caseNumberFirstInstance || 'غير محدد',
        caseYear: c.cassationYear || c.caseYearSecondInstance || c.caseYearFirstInstance || '',
        court: c.courtCassation || 'المحكمة الإدارية العليا',
        defaultCircuit: c.circuitCassation || c.circuit || 'دائرة المحكمة الإدارية العليا'
      }
    ];

    stagesToSync.forEach(({ stage, stageLabel, caseNumber, caseYear, court, defaultCircuit }) => {
      const stageTracks = getStateCouncilStageTracks(c, stage);
      if (!stageTracks) return;

      // Track 1: جلسة هيئة مفوضي الدولة
      const comm = stageTracks.commissioners;
      const normCommDate = normalizeHearingDate(comm?.date);
      if (comm && normCommDate) {
        const commId = comm.sessionId || getStateCouncilAutoSessionId(c.id, stage, 'commissioners');
        const legacyFirstKey = stage === 'first' ? 'sc:commissioners' : undefined;
        const legacyKindKey = stage === 'first' ? `kind:sc_commissioners:${normCommDate}` : undefined;
        if (!isDismissed(commId, `sc:${stage}:commissioners`, `kind:sc_${stage}_commissioners:${normCommDate}`, legacyFirstKey, legacyKindKey)) {
          const commVenue = (comm.venue || '').trim();
          const commCircuit = (comm.circuit || '').trim() || defaultCircuit;
          result.push({
            id: commId,
            caseId: c.id,
            caseNumber,
            caseYear,
            clientName: c.clientName,
            opponentName: scOpponentDisplay,
            court,
            circuit: commCircuit,
            venue: commVenue || undefined,
            type: c.type,
            date: normCommDate,
            time: comm.time || '09:00',
            subject: `جلسة هيئة مفوضي الدولة (${stageLabel})`,
            status: 'pending',
            sessionType: 'جلسة هيئة مفوضي الدولة',
            stateCouncilTrack: 'commissioners',
            stateCouncilStage: stage,
            assignedLawyerId: c.assignedLawyerId || undefined,
            assignedLawyerName,
            notes: commVenue ? `مقر الانعقاد: ${commVenue}` : `جلسة هيئة مفوضي الدولة (${stageLabel}) المسجلة بملف القضية.`,
            isDetentionRenewal: false
          });
        }
      }

      // Track 2: جلسة المحكمة
      const scCourt = stageTracks.court;
      const normScCourtDate = normalizeHearingDate(scCourt?.date);
      if (scCourt && normScCourtDate) {
        const scCourtId = scCourt.sessionId || getStateCouncilAutoSessionId(c.id, stage, 'court');
        const legacyFirstKey = stage === 'first' ? 'sc:court' : undefined;
        const legacyKindKey = stage === 'first' ? `kind:sc_court:${normScCourtDate}` : undefined;
        if (!isDismissed(scCourtId, `sc:${stage}:court`, `kind:sc_${stage}_court:${normScCourtDate}`, legacyFirstKey, legacyKindKey)) {
          const scCourtVenue = (scCourt.venue || '').trim();
          const scCourtCircuit = (scCourt.circuit || '').trim() || defaultCircuit;
          result.push({
            id: scCourtId,
            caseId: c.id,
            caseNumber,
            caseYear,
            clientName: c.clientName,
            opponentName: scOpponentDisplay,
            court,
            circuit: scCourtCircuit,
            venue: scCourtVenue || undefined,
            type: c.type,
            date: normScCourtDate,
            time: scCourt.time || '09:00',
            subject: `جلسة المحكمة (${stageLabel})`,
            status: 'pending',
            sessionType: 'جلسة المحكمة',
            stateCouncilTrack: 'court',
            stateCouncilStage: stage,
            assignedLawyerId: c.assignedLawyerId || undefined,
            assignedLawyerName,
            notes: scCourtVenue ? `مقر الانعقاد: ${scCourtVenue}` : `جلسة المحكمة (${stageLabel}) المسجلة بملف قضية مجلس الدولة.`,
            isDetentionRenewal: false
          });
        }
      }
    });
  }

  // 5. Regular Court / Upcoming Hearing Session (جلسة المحاكمة أو المتابعة المحددة بالقضية)
  if (!c.noUpcomingHearing && c.nextHearingDate) {
    const normNextCourtDate = normalizeHearingDate(c.nextHearingDate);
    const isCoveredByStateCouncilTrack = isDateCoveredByStateCouncilCase(c, normNextCourtDate);
    if (normNextCourtDate && !isCoveredByStateCouncilTrack) {
      const isDet = !!(c.isInvestigationActive && !isCaseReferredToCourt(c));
      const nextAutoId = isDet ? getDetentionSessionId(c.id, normNextCourtDate) : `session-court-${c.id}-${normNextCourtDate}`;
      if (!isDismissed(nextAutoId, isDet ? `kind:detention:${normNextCourtDate}` : `kind:court:${normNextCourtDate}`)) {

        // Check if a session of this exact kind on this exact date is already generated
        const existingMatchIdx = result.findIndex(r => {
          if (normalizeHearingDate(r.date) !== normNextCourtDate) return false;
          if (isDet) return isDetentionSession(r, c);
          const isExp = r.sessionType === 'جلسة خبراء' || r.isExpertSession;
          const rIsDet = isDetentionSession(r, c);
          const rScTrack = getStateCouncilTrackKind(r, c);
          return !isExp && !rIsDet && !rScTrack;
        });

        if (existingMatchIdx >= 0) {
          // If a session already exists on this date, update it with case's next hearing details
          result[existingMatchIdx] = mergeSessionData(result[existingMatchIdx], {
            time: c.nextHearingTime || result[existingMatchIdx].time || '09:00',
            subject: c.nextHearingSubject || result[existingMatchIdx].subject,
            court: c.court || result[existingMatchIdx].court,
            circuit: c.circuit || result[existingMatchIdx].circuit
          });
        } else {
          const opponentDisplayName = c.opponent?.name || 
            (c.opponentsList && c.opponentsList.length > 0 ? c.opponentsList.map(o => o?.name).filter(Boolean).join('، ') : 'الخصم');

          result.push({
            id: nextAutoId,
            caseId: c.id,
            caseNumber: c.caseNumberFirstInstance || c.investigationNumber || 'غير محدد',
            caseYear: c.caseYearFirstInstance || c.investigationYear || '',
            clientName: c.clientName,
            opponentName: opponentDisplayName,
            court: c.court || c.courtFirstInstance || (isDet ? (c.investigationAuthority || 'النيابة العامة') : 'المحكمة المختصة'),
            circuit: c.circuit || c.circuitFirstInstance || (isDet ? 'غرفة المشورة / النيابة' : 'دائرة المحاكمة'),
            type: c.type || (isDet ? 'جنح' : 'جنائي'),
            date: normNextCourtDate,
            time: c.nextHearingTime || '09:00',
            subject: c.nextHearingSubject || (isDet ? 'جلسة تجديد حبس احتياطي' : (isCaseReferredToCourt(c) ? 'جلسة محاكمة أول درجة' : 'جلسة محاكمة')),
            status: 'pending',
            sessionType: isDet ? 'جلسة تجديد حبس' : 'جلسة عادية',
            assignedLawyerId: c.assignedLawyerId || undefined,
            assignedLawyerName,
            notes: isDet ? 'جلسة تجديد حبس مسجلة للمتابعة القضائية.' : (isCaseReferredToCourt(c) ? 'جلسة محاكمة عادية مجدولة بعد إحالة القضية للمحكمة.' : 'جلسة محاكمة عادية.'),
            isDetentionRenewal: isDet,
            detentionAuthority: isDet ? (c.investigationAuthority || 'النيابة العامة') : undefined,
            detentionDurationDays: isDet ? 15 : undefined
          });
        }
      }
    }
  }

  return deduplicateSessions(result, [c]);
}

/**
 * Extracts all expected automated hearing sessions from all active cases.
 */
export function generateExpectedAutoSessionsForAllCases(cases: Case[], users: any[] = []): Map<string, HearingSession> {
  const map = new Map<string, HearingSession>();
  if (!cases || cases.length === 0) return map;

  cases.forEach(c => {
    const sessions = generateExpectedAutoSessionsForCase(c, users);
    sessions.forEach(sess => {
      if (!map.has(sess.id)) {
        map.set(sess.id, sess);
      } else {
        const safeId = resolveUniqueSessionId(sess.id, sess.date, Array.from(map.values()));
        map.set(safeId, safeId === sess.id ? sess : { ...sess, id: safeId });
      }
    });
  });

  return map;
}

/**
 * Checks if a file name or category suggests it relates to a court hearing session.
 */
export function checkIfRelatesToHearing(fileName: string, fileCategory: string): boolean {
  const lowerFileName = (fileName || '').toLowerCase();
  
  // Keywords indicating hearing
  const hearingKeywords = [
    'جلسة', 'جلسه', 'حضور', 'رول', 'محضر', 'مرافعة', 
    'مرافعه', 'مذكرة', 'مذكره', 'دفاع', 'حكم', 'قرار', 'تأجيل', 'أجندة', 'اجندة'
  ];
  
  const hasKeyword = hearingKeywords.some(kw => lowerFileName.includes(kw));
  const isHearingCategory = fileCategory ? ['صحف الدعاوى', 'مذكرات', 'أحكام'].includes(fileCategory) : false;
  
  return hasKeyword || isHearingCategory;
}

/**
 * Generates a pre-filled suggestion for a hearing session based on the file metadata.
 */
export function suggestHearingSession(
  fileName: string, 
  fileCategory: string, 
  currentCase: Case
): {
  isSuggested: boolean;
  session: Omit<HearingSession, 'id'>;
} {
  const isSuggested = checkIfRelatesToHearing(fileName, fileCategory);
  const today = new Date();
  const localDateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const detectedDate = extractHearingDate(fileName) || currentCase.nextHearingDate || localDateStr;
  
  // Build a nice subject
  let subject = '';
  if (fileCategory === 'أحكام') {
    subject = `جلسة النطق بالحكم / استلام منطوق الحكم: ${fileName}`;
  } else if (fileCategory === 'مذكرات') {
    subject = `جلسة تقديم مذكرة الدفاع: ${fileName}`;
  } else if (fileCategory === 'صحف الدعاوى') {
    subject = `جلسة تقديم صحيفة الدعوى / إعلان العريضة: ${fileName}`;
  } else {
    subject = `جلسة متابعة مستندات: ${fileName}`;
  }

  return {
    isSuggested,
    session: {
      caseId: currentCase.id,
      caseNumber: currentCase.caseNumberFirstInstance,
      caseYear: currentCase.caseYearFirstInstance,
      clientName: currentCase.clientName,
      opponentName: currentCase.opponent?.name || (currentCase.opponentsList && currentCase.opponentsList[0]?.name) || 'غير محدد',
      court: currentCase.court,
      circuit: currentCase.circuit,
      type: currentCase.type,
      date: detectedDate,
      time: '09:00',
      subject: subject,
      status: 'pending',
      assignedLawyerId: currentCase.assignedLawyerId,
      notes: `تمت جدولة هذه الجلسة تلقائياً ومزامنتها بناءً على إرفاق ملف: ${fileName} المصنف كـ (${fileCategory})`
    }
  };
}

export interface UpcomingHearingInfo {
  session?: HearingSession;
  sessionId?: string;
  sessionType?: string;
  date?: string;
  time?: string;
  hasUpcoming: boolean;
  isExpert?: boolean;
  isDetention?: boolean;
}

/**
 * Resolves the closest actual upcoming hearing session for a given case from the sessions agenda.
 * Agenda is the primary single source of truth for upcoming sessions.
 */
export function getClosestUpcomingSession(
  c: Case,
  sessions: HearingSession[] = []
): UpcomingHearingInfo {
  if (!c) {
    return { hasUpcoming: false };
  }

  // Calculate today's date in local YYYY-MM-DD
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // 1. Filter sessions strictly for this case by exclusive caseId
  const caseSessions = (sessions || []).filter(s => {
    if (!s || !c.id) return false;
    return s.caseId === c.id;
  });

  // Helper to determine if a session is a genuine detention renewal session
  const isActualDetentionSession = (s: HearingSession): boolean => {
    if (!s) return false;
    // الشرط الأول: أن تكون مرحلة التحقيق مفعّلة بالقضية وغير محالة للمحكمة
    if (!c.isInvestigationActive || isCaseReferredToCourt(c)) return false;
    if (s.sessionType === 'جلسة خبراء') return false;
    if (s.isDetentionRenewal === false) return false;
    if (s.sessionType === 'جلسة محكمة') return s.isDetentionRenewal === true;
    if (s.id && (s.id.startsWith('session-court-') || s.id.startsWith('session-court-manual-')) && s.sessionType !== 'جلسة تجديد حبس') {
      return false;
    }
    if (s.sessionType === 'جلسة تجديد حبس') return true;
    if (s.isDetentionRenewal === true) return true;
    if (s.detentionRenewalId || s.detentionRenewalNumber || s.detentionAuthority || s.detentionDurationDays) return true;
    if (s.id && (s.id.includes('detention') || s.id.includes('session-detention'))) return true;
    if (s.subject && (s.subject.includes('تجديد') || s.subject.includes('حبس') || s.subject.includes('احتياطي'))) return true;
    if (s.court && (s.court.includes('تجديد') || s.court.includes('مشورة'))) return true;
    if (c.detentionRenewals && c.detentionRenewals.length > 0) {
      const match = c.detentionRenewals.some(r =>
        (r.id && (r.id === s.detentionRenewalId || s.id?.includes(r.id))) ||
        ((r.date || r.renewalDate) === s.date) ||
        (r.nextRenewalDate === s.date)
      );
      if (match) return true;
    }
    return false;
  };

  // 2. Identify candidate upcoming sessions
  const candidateList: { session: HearingSession; sessionType: string; date: string; time: string; isDetention: boolean; isExpert: boolean; isPast?: boolean }[] = [];
  const isReferred = isCaseReferredToCourt(c);

  for (const s of caseSessions) {
    const normDate = normalizeHearingDate(s.date);
    if (!normDate) continue;

    // Exclude explicit detention sessions if investigation stage is not active on the case
    if (!c.isInvestigationActive && isExplicitDetentionSessionRecord(s)) {
      continue;
    }

    const isCompleted = s.status === 'completed' || (!!s.decision && s.decision.trim() !== '');

    const resolvedType = resolveSessionActualType(s, c);
    const isExpert = resolvedType.kind === 'expert';
    const isDet = !isExpert && (resolvedType.kind === 'detention' || isActualDetentionSession(s));
    const effectiveLabel = isDet && resolvedType.kind === 'court' ? 'جلسة تجديد حبس' : resolvedType.label;

    // إذا كانت القضية محالة للمحكمة: استبعد تماماً أي جلسة تجديد حبس من أن تكون جلسة قادمة
    if (isReferred && (isDet || s.isDetentionRenewal || (s.id && s.id.includes('detention')))) {
      continue;
    }

    // إذا اختار المستخدم «لا توجد جلسة محددة»، تُستبعد أي جلسة محاكمة عادية غير مبتوت فيها
    if (c.noUpcomingHearing && !isExpert && !isDet) {
      continue;
    }
    
    // 2. Identify candidate sessions (both future/today upcoming, and past sessions awaiting decision)
    if (!isCompleted) {
      if (normDate >= todayStr) {
        candidateList.push({
          session: s,
          sessionType: effectiveLabel,
          date: normDate,
          time: s.time || '09:00',
          isDetention: isDet,
          isExpert,
          isPast: false
        });
      } else {
        candidateList.push({
          session: s,
          sessionType: effectiveLabel,
          date: normDate,
          time: s.time || '09:00',
          isDetention: isDet,
          isExpert,
          isPast: true
        });
      }
    }

    // If the session has a postponed/nextHearingDate scheduled:
    if (s.nextHearingDate) {
      const normNextDate = normalizeHearingDate(s.nextHearingDate);
      if (normNextDate) {
        // Check if there is already a separate session in caseSessions with this date
        const hasSeparateSession = caseSessions.some(other => normalizeHearingDate(other.date) === normNextDate);
        if (!hasSeparateSession) {
          candidateList.push({
            session: s,
            sessionType: effectiveLabel,
            date: normNextDate,
            time: s.time || '09:00',
            isDetention: isDet,
            isExpert,
            isPast: normNextDate < todayStr
          });
        }
      }
    }
  }

  // 3. Prioritize upcoming/today candidates first, then most recent past pending candidates
  const upcomingCandidates = candidateList.filter(c => !c.isPast);
  const pastPendingCandidates = candidateList.filter(c => c.isPast);

  if (upcomingCandidates.length > 0) {
    // Sort ascending: closest future/today session first
    upcomingCandidates.sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      return (a.time || '09:00').localeCompare(b.time || '09:00');
    });

    let chosen = upcomingCandidates[0];
    if (c.isInvestigationActive && !isCaseReferredToCourt(c)) {
      const upcomingDetention = upcomingCandidates.find(item => item.isDetention);
      if (upcomingDetention) {
        chosen = upcomingDetention;
      }
    }

    return {
      hasUpcoming: true,
      session: chosen.session,
      sessionId: chosen.session.id,
      sessionType: chosen.sessionType,
      date: chosen.date,
      time: chosen.time,
      isExpert: chosen.isExpert,
      isDetention: chosen.isDetention
    };
  }

  if (pastPendingCandidates.length > 0) {
    // Sort descending: most recent past pending session first
    pastPendingCandidates.sort((a, b) => {
      const cmp = b.date.localeCompare(a.date);
      if (cmp !== 0) return cmp;
      return (b.time || '09:00').localeCompare(a.time || '09:00');
    });

    let chosen = pastPendingCandidates[0];
    if (c.isInvestigationActive && !isCaseReferredToCourt(c)) {
      const pendingDetention = pastPendingCandidates.find(item => item.isDetention);
      if (pendingDetention) {
        chosen = pendingDetention;
      }
    }

    return {
      hasUpcoming: true,
      session: chosen.session,
      sessionId: chosen.session.id,
      sessionType: chosen.sessionType,
      date: chosen.date,
      time: chosen.time,
      isExpert: chosen.isExpert,
      isDetention: chosen.isDetention
    };
  }

  // If no session exists in the agenda, check if case has specified nextHearingDate:
  if (c.noUpcomingHearing) {
    return { hasUpcoming: false };
  }

  // If case has nextHearingDate specified (whether future, today, or in the past awaiting decision), resolve it directly:
  if (c.nextHearingDate) {
    const normCaseDate = normalizeHearingDate(c.nextHearingDate);
    if (normCaseDate) {
      const isExpertDateMatch = !!(
        (c.isReferredToExperts || c.expertReferral?.isReferred) &&
        (
          normalizeHearingDate(c.expertReferral?.firstSessionDate) === normCaseDate ||
          c.expertReferral?.sessions?.some(es =>
            normalizeHearingDate(es.date) === normCaseDate ||
            normalizeHearingDate(es.nextSessionDate) === normCaseDate
          )
        )
      );
      const isScCommMatch = c.type === 'مجلس الدولة' && (['first', 'second', 'supreme'] as StateCouncilStageKey[]).some(
        (stage) => normalizeHearingDate(getStateCouncilStageTracks(c, stage)?.commissioners?.date) === normCaseDate
      );
      const isScCourtMatch = c.type === 'مجلس الدولة' && (['first', 'second', 'supreme'] as StateCouncilStageKey[]).some(
        (stage) => normalizeHearingDate(getStateCouncilStageTracks(c, stage)?.court?.date) === normCaseDate
      );
      const isDet = !isExpertDateMatch && !isScCommMatch && !isScCourtMatch && !isReferred && !!c.isInvestigationActive;
      return {
        hasUpcoming: true,
        date: normCaseDate,
        time: c.nextHearingTime || '09:00',
        isExpert: isExpertDateMatch,
        isDetention: isDet,
        sessionType: isExpertDateMatch
          ? 'جلسة خبراء'
          : isScCommMatch
            ? 'جلسة هيئة مفوضي الدولة'
            : isScCourtMatch
              ? 'جلسة المحكمة'
              : isDet
                ? 'جلسة تجديد حبس'
                : 'جلسة محكمة'
      };
    }
  }

  return {
    hasUpcoming: false,
    isExpert: false,
    isDetention: false
  };
}

/**
 * Detects if a session is a detention renewal session.
 */
export function isDetentionSession(s: Partial<HearingSession>, parentCase?: Case | null, allCases?: Case[]): boolean {
  if (!s) return false;
  const effectiveCase = parentCase || (allCases && s.caseId ? allCases.find(c => c.id === s.caseId) : null);
  if (effectiveCase && !effectiveCase.isInvestigationActive) return false;
  if (s.sessionType === 'جلسة تجديد حبس') return true;
  if (s.sessionType === 'جلسة خبراء') return false;
  if (s.isDetentionRenewal === false) return false;
  if (s.sessionType === 'جلسة محكمة') return s.isDetentionRenewal === true;
  if (s.id && (s.id.startsWith('session-court-') || s.id.startsWith('session-court-manual-')) && s.isDetentionRenewal !== true) {
    return false;
  }
  if (s.sessionType === 'جلسة عادية') {
    if (s.isDetentionRenewal === true) return true;
    if (effectiveCase && effectiveCase.isInvestigationActive && !isCaseReferredToCourt(effectiveCase)) {
      return true;
    }
    return false;
  }
  if (s.isDetentionRenewal === true) return true;
  if (s.detentionRenewalId || s.detentionRenewalNumber || s.detentionAuthority || s.detentionDurationDays) return true;
  if (s.id && (s.id.startsWith('session-detention') || s.id.includes('detention'))) return true;
  const subj = (s.subject || '').trim();
  if (subj.includes('تجديد') || subj.includes('حبس') || subj.includes('احتياطي')) return true;
  const courtStr = (s.court || '').trim();
  if (courtStr.includes('تجديد') || courtStr.includes('مشورة')) return true;
  if (effectiveCase && effectiveCase.detentionRenewals && effectiveCase.detentionRenewals.length > 0) {
    return effectiveCase.detentionRenewals.some(r =>
      (r.id && (r.id === s.detentionRenewalId || s.id?.includes(r.id))) ||
      ((r.date || r.renewalDate) === s.date) ||
      (r.nextRenewalDate === s.date)
    );
  }
  return false;
}

/**
 * Cancels and deletes all upcoming detention renewal sessions for a given case in Firestore and local state,
 * while strictly preserving:
 * 1. All past detention sessions (date < today).
 * 2. All sessions that have a recorded decision or are completed (سجل تاريخي للعرض).
 * 3. All non-detention sessions (court hearings, expert sessions).
 * 4. The currently being recorded session (if currentSessionIdToKeep is specified).
 */
export async function cancelUpcomingDetentionSessionsForCase(
  targetCase: Case,
  allSessions: HearingSession[],
  currentSessionIdToKeep?: string,
  deleteDocFn?: (collectionName: string, id: string) => Promise<void>
): Promise<{ remainingSessions: HearingSession[]; deletedCount: number }> {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  
  const toDelete: HearingSession[] = [];
  const toKeep: HearingSession[] = [];

  for (const s of allSessions) {
    // If not for this case (exclusively by caseId), always keep
    const isThisCase = !!(s.caseId && targetCase.id && s.caseId === targetCase.id);
    if (!isThisCase) {
      toKeep.push(s);
      continue;
    }

    // Never delete the session currently being updated
    if (currentSessionIdToKeep && s.id === currentSessionIdToKeep) {
      toKeep.push(s);
      continue;
    }

    // Never delete expert sessions or court sessions
    if (s.isExpertSession || s.isDetentionRenewal === false) {
      toKeep.push(s);
      continue;
    }

    const isDet = isDetentionSession(s, targetCase);
    if (!isDet) {
      toKeep.push(s);
      continue;
    }

    // If it's a detention session:
    const hasDecision = !!s.decision && s.decision.trim() !== '';
    const isCompleted = s.status === 'completed';
    const normDate = normalizeHearingDate(s.date);
    const isPast = normDate < todayStr;

    // RULE: Preserve all past detention sessions and all sessions with decisions as historical records!
    if (isPast || hasDecision || isCompleted) {
      toKeep.push(s);
    } else {
      // It is an upcoming / pending detention renewal session with no decision -> DELETE IT!
      toDelete.push(s);
    }
  }

  // Delete from Firestore
  if (deleteDocFn && toDelete.length > 0) {
    for (const d of toDelete) {
      try {
        await deleteDocFn('sessions', d.id);
      } catch (err) {
        console.warn(`Failed to delete upcoming detention session ${d.id}:`, err);
      }
    }
  }

  return {
    remainingSessions: toKeep,
    deletedCount: toDelete.length
  };
}
