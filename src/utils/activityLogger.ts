/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgendaTicket,
  AuditActionType,
  AuditFieldDiff,
  AuditLog,
  Case,
  Client,
  Company,
  HearingSession,
  LegalTask,
  ReOwner,
  ReProperty,
  ReRentAdjustment,
  ReTenant,
  ReUnit,
  RequestNoticeRecord,
  ServiceTicket,
  User,
  UserPermissions,
} from '../types';
import { addAuditLogDoc } from '../services/dbSync';
import {
  formatCairoTimeWithSeconds,
  getNetworkISOString,
  timeService,
} from './timeService';

export interface ActivityLogExtras {
  module?: string;
  actionLabel?: string;
  entityType?: string;
  entityId?: string;
  entityLabel?: string;
  caseId?: string;
  changes?: AuditFieldDiff[];
  dedupeKey?: string;
}

export const ROLE_LABELS_AR: Record<string, string> = {
  admin: 'مدير النظام',
  lawyer: 'محامٍ',
  secretary: 'سكرتير',
  employee: 'موظف / مندوب',
};

export const ACTION_TYPE_META: Record<
  AuditActionType,
  { label: string; filterGroup: string; badgeClass: string }
> = {
  login: {
    label: 'تسجيل دخول',
    filterGroup: 'auth',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  logout: {
    label: 'تسجيل خروج',
    filterGroup: 'auth',
    badgeClass: 'bg-slate-200 text-slate-800 border-slate-300',
  },
  add: {
    label: 'إضافة',
    filterGroup: 'add',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  edit: {
    label: 'تعديل',
    filterGroup: 'edit',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
  },
  delete: {
    label: 'حذف',
    filterGroup: 'delete',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  view: {
    label: 'عرض / معاينة',
    filterGroup: 'view',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
  },
  archive: {
    label: 'أرشفة',
    filterGroup: 'archive',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  restore: {
    label: 'استعادة',
    filterGroup: 'archive',
    badgeClass: 'bg-teal-100 text-teal-800 border-teal-200',
  },
  collection: {
    label: 'تحصيل مالي',
    filterGroup: 'finance',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
  payout: {
    label: 'صرف وتسوية',
    filterGroup: 'finance',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-200',
  },
  expense: {
    label: 'مصروفات / سلفة',
    filterGroup: 'finance',
    badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
  },
  permissions: {
    label: 'تعديل صلاحيات',
    filterGroup: 'admin',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  settings: {
    label: 'تعديل إعدادات',
    filterGroup: 'admin',
    badgeClass: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  },
  print: {
    label: 'طباعة',
    filterGroup: 'view',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  export: {
    label: 'نسخ / تصدير',
    filterGroup: 'admin',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  failed_login: {
    label: 'دخول مرفوض',
    filterGroup: 'auth',
    badgeClass: 'bg-red-100 text-red-900 border-red-300',
  },
  unauthorized_access: {
    label: 'وصول غير مصرح',
    filterGroup: 'auth',
    badgeClass: 'bg-red-100 text-red-900 border-red-300',
  },
};

export const PERMISSION_LABELS_AR: Partial<Record<keyof UserPermissions, string>> = {
  viewCases: 'عرض القضايا',
  addCase: 'إضافة قضية',
  editCase: 'تعديل القضايا',
  deleteCase: 'حذف القضايا',
  archiveCase: 'أرشفة القضايا',
  restoreCase: 'استعادة القضايا',
  printCase: 'طباعة القضايا',
  viewCompanies: 'عرض الشركات',
  addCompany: 'إضافة شركة',
  editCompany: 'تعديل الشركات',
  deleteCompany: 'حذف الشركات',
  archiveCompany: 'أرشفة الشركات',
  restoreCompany: 'استعادة الشركات',
  printCompany: 'طباعة الشركات',
  viewClients: 'عرض الموكلين',
  addClient: 'إضافة موكل',
  editClient: 'تعديل الموكلين',
  deleteClient: 'حذف الموكلين',
  viewAgenda: 'عرض الأجندة',
  addAgendaHearing: 'إضافة موعد بالأجندة',
  editAgendaHearing: 'تعديل مواعيد الأجندة',
  deleteAgendaHearing: 'حذف مواعيد الأجندة',
  addSession: 'إضافة جلسة',
  editSession: 'تعديل الجلسات',
  deleteSession: 'حذف الجلسات',
  recordSessionDecision: 'رصد قرار الجلسة',
  editSessionDecision: 'تعديل قرار الجلسة',
  viewRealEstate: 'عرض العقارات والإيجارات',
  addRealEstate: 'إضافة عقارات/عقود',
  addRealEstateProperty: 'إضافة عقار',
  editRealEstate: 'تعديل بيانات العقارات',
  editRealEstateProperty: 'تعديل العقار',
  deleteRealEstate: 'حذف العقارات والوحدات',
  deleteRealEstateProperty: 'حذف العقار',
  addRealEstateContract: 'إضافة عقد إيجار',
  editRealEstateContract: 'تعديل عقد إيجار',
  collectRent: 'تحصيل الإيجارات',
  collectRealEstateRent: 'تحصيل الإيجارات',
  reverseCollectRent: 'الرجوع عن تحصيل الإيجار',
  rollbackRealEstateCollection: 'إلغاء تحصيل الإيجار',
  payoutOwner: 'صرف مستحقات الملاك',
  disburseOwnerPayment: 'صرف مستحقات الملاك',
  reversePayoutOwner: 'إلغاء صرف المالك',
  addRealEstateExpense: 'إضافة مصروفات عقارية',
  manageOwnerAdvances: 'إدارة سلف الملاك',
  printRealEstateReports: 'طباعة تقارير العقارات',
  viewArchive: 'عرض الأرشيف العام',
  deleteArchive: 'حذف من الأرشيف',
  viewExperts: 'عرض ملفات الخبراء',
  manageExperts: 'إدارة ملفات الخبراء',
  viewInvestigationReports: 'عرض محاضر التحقيق',
  uploadDoc: 'رفع المستندات',
  downloadDoc: 'تحميل المستندات',
  deleteDoc: 'حذف المستندات',
  printDoc: 'طباعة المستندات',
  viewFees: 'عرض الأتعاب والمالية',
  addReceipt: 'إضافة سند قبض',
  editFees: 'تعديل الأتعاب',
  deleteFees: 'حذف سندات الأتعاب',
  viewReports: 'عرض التقارير',
  printReports: 'طباعة التقارير',
  exportPdf: 'تصدير PDF',
  exportExcel: 'تصدير Excel',
  manageUsers: 'إدارة المستخدمين والصلاحيات',
  manageSettings: 'إدارة إعدادات النظام',
  viewBackup: 'عرض النسخ الاحتياطي',
  backupSystemData: 'تصدير النسخ الاحتياطي',
  restoreBackup: 'استعادة النسخ الاحتياطي',
  restoreSystemData: 'استعادة بيانات النظام',
  viewTasks: 'عرض المهام',
  addTask: 'إضافة مهمة',
  editTask: 'تعديل المهام',
  deleteTask: 'حذف المهام',
  assignTask: 'توزيع المهام',
  reassignTask: 'إعادة إسناد المهام',
  changeTaskStatus: 'تغيير حالة المهمة',
  sendTaskWhatsapp: 'إرسال إشعار واتساب للمهام',
  viewAllTasks: 'عرض جميع المهام',
  viewOwnTasksOnly: 'عرض المهام المسندة فقط',
  approveTaskCompletion: 'اعتماد إتمام المهام',
  reopenTask: 'إعادة فتح المهام',
  manageTasks: 'إدارة المهام الشاملة',
  viewUserTaskTracking: 'متابعة تنفيذ المهام',
  viewTaskExecutionTracking: 'تتبع تنفيذ المهام التفصيلي',
};

const SECRET_KEY_PATTERN = /(password|passcode|pin|secret|token|apikey|api_key|credential)/i;

export function getRoleLabelAr(role?: string): string {
  if (!role) return 'عضو مكتب';
  return ROLE_LABELS_AR[role] || role;
}

export function getActionTypeLabelAr(actionType?: string, customLabel?: string): string {
  if (customLabel && customLabel.trim()) return customLabel.trim();
  if (!actionType) return 'نشاط';
  return ACTION_TYPE_META[actionType as AuditActionType]?.label || actionType;
}

export function getActionBadgeClass(actionType?: string): string {
  if (!actionType) return 'bg-slate-100 text-slate-700 border-slate-200';
  return ACTION_TYPE_META[actionType as AuditActionType]?.badgeClass || 'bg-slate-100 text-slate-700 border-slate-200';
}

export function formatDiffValue(val: any): string {
  if (val === undefined || val === null) return 'غير محدد';
  if (typeof val === 'boolean') return val ? 'نعم (مفعّل)' : 'لا (غير مفعّل)';
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return 'غير محدد';
    return String(val);
  }
  const str = String(val).trim();
  if (!str) return 'فارغ';
  return str.length > 350 ? `${str.slice(0, 347)}...` : str;
}

export function sanitizeFieldDiff(diff: AuditFieldDiff): AuditFieldDiff {
  if (SECRET_KEY_PATTERN.test(diff.field) || SECRET_KEY_PATTERN.test(diff.label)) {
    return {
      field: diff.field,
      label: diff.label,
      before: '•••••• (محمية)',
      after: '•••••• (تم التحديث)',
    };
  }
  return {
    field: String(diff.field || ''),
    label: String(diff.label || diff.field || ''),
    before: formatDiffValue(diff.before),
    after: formatDiffValue(diff.after),
  };
}

export function collectScalarDiffs(
  prevObj: Record<string, any> | undefined | null,
  nextObj: Record<string, any> | undefined | null,
  fields: Array<{ key: string; label: string; format?: (v: any) => string }>
): AuditFieldDiff[] {
  const prev = prevObj || {};
  const next = nextObj || {};
  const diffs: AuditFieldDiff[] = [];

  for (const f of fields) {
    if (SECRET_KEY_PATTERN.test(f.key)) continue;
    const rawBefore = prev[f.key];
    const rawAfter = next[f.key];

    const normBefore = f.format ? f.format(rawBefore) : formatDiffValue(rawBefore);
    const normAfter = f.format ? f.format(rawAfter) : formatDiffValue(rawAfter);

    if (normBefore !== normAfter) {
      diffs.push(
        sanitizeFieldDiff({
          field: f.key,
          label: f.label,
          before: normBefore,
          after: normAfter,
        })
      );
    }
  }

  return diffs;
}

export function getDeviceInfoLabel(): string {
  if (typeof navigator === 'undefined') return 'متصفح الويب';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'هاتف أندرويد (تطبيق المكتب)';
  if (/iphone|ipad|ipod/i.test(ua)) return 'هاتف آيفون / آيباد';
  if (/mobi/i.test(ua)) return 'هاتف محمول';
  return 'جهاز كمبيوتر (المتصفح الرئيسي)';
}

// Extract exact Cairo YYYY-MM-DD, Date string & HH:mm:ss string
export function getAuditCairoParts(isoOrTimestamp?: string): {
  cairoDateYMD: string;
  dateDisplayAr: string;
  timeWithSecondsAr: string;
  epochMs: number;
} {
  let d: Date;
  if (isoOrTimestamp) {
    const parsed = new Date(isoOrTimestamp);
    d = !Number.isNaN(parsed.getTime()) ? parsed : timeService.getNowDate();
  } else {
    d = timeService.getNowDate();
  }

  const epochMs = d.getTime();
  let cairoDateYMD = '';
  try {
    cairoDateYMD = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    cairoDateYMD = d.toISOString().slice(0, 10);
  }

  let dateDisplayAr = cairoDateYMD;
  try {
    dateDisplayAr = d.toLocaleDateString('ar-EG', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    dateDisplayAr = cairoDateYMD;
  }

  let timeWithSecondsAr = formatCairoTimeWithSeconds(d);
  if (!timeWithSecondsAr) {
    timeWithSecondsAr = d.toTimeString().slice(0, 8);
  }

  return {
    cairoDateYMD,
    dateDisplayAr,
    timeWithSecondsAr,
    epochMs,
  };
}

// Recent activity deduplication map: cacheKey -> timestampMs
const recentLogDedupeCache = new Map<string, number>();
const DEDUPE_WINDOW_MS = 3500;

function cleanupDedupeCache(nowMs: number) {
  if (recentLogDedupeCache.size < 120) return;
  for (const [key, ts] of recentLogDedupeCache.entries()) {
    if (nowMs - ts > DEDUPE_WINDOW_MS * 3) {
      recentLogDedupeCache.delete(key);
    }
  }
}

export function buildAuditLogId(): string {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `log-${ts}-${rand}`;
}

// Live authenticated user & directory registry so logs never depend on stale closures, localStorage, or General Director fallbacks
const registeredUsersById = new Map<string, User>();
let activeActivityActor: User | null = null;

const SYNTHETIC_ACTOR_IDS = new Set(['', 'system', 'anonymous', 'unknown']);
const SYNTHETIC_ACTOR_NAMES = new Set([
  'مستخدم النظام',
  'المستخدم الحالي',
  'النظام',
  'المسؤول',
]);

export function syncRegisteredUsersDirectory(usersList: User[]): void {
  registeredUsersById.clear();
  if (!Array.isArray(usersList)) return;
  for (const u of usersList) {
    if (u && u.id && !SYNTHETIC_ACTOR_IDS.has(u.id)) {
      registeredUsersById.set(u.id, u);
    }
  }
  if (activeActivityActor?.id) {
    const live = registeredUsersById.get(activeActivityActor.id);
    if (live && live.status !== 'suspended') {
      activeActivityActor = live;
    }
  }
}

export function setActiveActivityActor(user: User | null): void {
  if (!user || !user.id || SYNTHETIC_ACTOR_IDS.has(user.id)) {
    activeActivityActor = null;
    return;
  }
  const live = registeredUsersById.get(user.id);
  activeActivityActor = live && live.status !== 'suspended' ? live : user;
}

export function getActiveActivityActor(): User | null {
  if (!activeActivityActor?.id) return null;
  const live = registeredUsersById.get(activeActivityActor.id);
  if (live) {
    return live.status === 'suspended' ? null : live;
  }
  return activeActivityActor;
}

export function resolveCanonicalActor(
  passedUser: Partial<User> | null | undefined,
  actionType?: AuditActionType
): User | null {
  const rawId = typeof passedUser?.id === 'string' ? passedUser.id.trim() : '';
  const hasRealId = Boolean(rawId) && !SYNTHETIC_ACTOR_IDS.has(rawId);

  if (hasRealId) {
    // Allow explicit security-event guest actors (e.g., failed login attempt) without overriding their details
    if (
      (actionType === 'failed_login' || actionType === 'unauthorized_access') &&
      rawId.startsWith('auth-')
    ) {
      return {
        id: rawId,
        username: String(passedUser?.username || rawId).trim(),
        fullName: String(passedUser?.fullName || passedUser?.username || 'زائر').trim(),
        phone: String(passedUser?.phone || ''),
        role: (passedUser?.role as User['role']) || 'employee',
        title: String(passedUser?.title || 'محاولة دخول غير مصرح بها'),
        hireDate: '',
        status: 'active',
        forcePasswordChange: false,
        permissions: passedUser?.permissions || ({} as UserPermissions),
      };
    }

    const liveFromRegistry = registeredUsersById.get(rawId);
    if (liveFromRegistry) {
      return {
        ...liveFromRegistry,
        fullName: liveFromRegistry.fullName || String(passedUser?.fullName || liveFromRegistry.username || ''),
        username: liveFromRegistry.username || String(passedUser?.username || liveFromRegistry.phone || rawId),
        role: liveFromRegistry.role,
        title: liveFromRegistry.title || passedUser?.title,
      };
    }

    const rawName = String(passedUser?.fullName || '').trim();
    const validName = rawName && !SYNTHETIC_ACTOR_NAMES.has(rawName) ? rawName : '';
    const validUsername = String(passedUser?.username || passedUser?.phone || '').trim();
    if (validName || validUsername) {
      return {
        ...(passedUser as User),
        id: rawId,
        fullName: validName || validUsername,
        username: validUsername || rawId,
        phone: String(passedUser?.phone || ''),
        role: (passedUser?.role as User['role']) || 'lawyer',
        title: String(passedUser?.title || ''),
        hireDate: passedUser?.hireDate || '',
        status: passedUser?.status || 'active',
        forcePasswordChange: Boolean(passedUser?.forcePasswordChange),
        permissions: passedUser?.permissions || ({} as UserPermissions),
      };
    }
  }

  // Fallback ONLY to the live authenticated actor (never localStorage or General Director)
  const liveActive = getActiveActivityActor();
  if (liveActive) {
    return liveActive;
  }

  return null;
}

/**
 * Core centralized immutable user activity writer.
 * Strictly binds every record to the real executing User ID, fullName, username, and role/title at execution time.
 * Automatically enriches timestamps (Cairo date + exact HH:mm:ss), device info,
 * redacts secrets, and prevents duplicate logs for the exact same mutation within a 3.5s window.
 */
export async function recordUserActivity(
  user: Partial<User> | null | undefined,
  actionType: AuditActionType,
  details: string,
  extras?: ActivityLogExtras
): Promise<AuditLog | null> {
  const canonicalActor = resolveCanonicalActor(user, actionType);
  if (!canonicalActor || !canonicalActor.id || SYNTHETIC_ACTOR_IDS.has(canonicalActor.id)) {
    return null;
  }

  const actorId = canonicalActor.id;
  const actorUsername = canonicalActor.username || canonicalActor.phone || actorId;
  const actorName = canonicalActor.fullName || actorUsername;
  const actorRole = canonicalActor.role || 'lawyer';
  const actorTitle = canonicalActor.title || getRoleLabelAr(actorRole);

  // Redact any accidental password/token leaks in description text
  const safeDetails = String(details || '')
    .replace(/(password|كلمة\s*المرور|كلمة\s*السر)\s*[:=]\s*\S+/gi, '$1: ••••••')
    .trim();

  const dedupeIdentity = extras?.dedupeKey
    ? `${actorId}|${extras.dedupeKey}`
    : `${actorId}|${actionType}|${extras?.module || ''}|${extras?.entityId || ''}|${safeDetails.slice(0, 80)}`;

  const nowEpoch = Date.now();
  const prevEpoch = recentLogDedupeCache.get(dedupeIdentity);
  if (prevEpoch && nowEpoch - prevEpoch < DEDUPE_WINDOW_MS) {
    return null;
  }
  recentLogDedupeCache.set(dedupeIdentity, nowEpoch);
  cleanupDedupeCache(nowEpoch);

  if (typeof window !== 'undefined' && !timeService.getStatus().isSynced) {
    void timeService.syncNetworkTime();
  }

  const isoNow = getNetworkISOString();
  const { cairoDateYMD, timeWithSecondsAr } = getAuditCairoParts(isoNow);

  const sanitizedChanges =
    extras?.changes && extras.changes.length > 0
      ? extras.changes.slice(0, 40).map(sanitizeFieldDiff)
      : undefined;

  const newLog: AuditLog = {
    id: buildAuditLogId(),
    userId: actorId,
    username: actorUsername,
    fullName: actorName,
    userRole: actorRole,
    userTitle: actorTitle,
    timestamp: isoNow,
    cairoDate: cairoDateYMD,
    cairoTime: timeWithSecondsAr,
    deviceInfo: getDeviceInfoLabel(),
    actionType,
    actionLabel: getActionTypeLabelAr(actionType, extras?.actionLabel),
    module: extras?.module || inferModuleFromDetails(actionType, safeDetails),
    entityType: extras?.entityType,
    entityId: extras?.entityId,
    entityLabel: extras?.entityLabel,
    ...(extras?.caseId ? { caseId: extras.caseId } : {}),
    details: safeDetails,
    ...(sanitizedChanges && sanitizedChanges.length > 0 ? { changes: sanitizedChanges } : {}),
    dedupeKey: extras?.dedupeKey,
  };

  try {
    await addAuditLogDoc(newLog);
    return newLog;
  } catch (err) {
    console.error('[ActivityLogger] Failed to write activity log:', err);
    return null;
  }
}

function inferModuleFromDetails(actionType: AuditActionType, details: string): string {
  if (actionType === 'login' || actionType === 'logout' || actionType === 'failed_login' || actionType === 'unauthorized_access') {
    return 'المصادقة والدخول';
  }
  if (details.includes('تذكرة') || details.includes('طلب') || details.includes('إعلان') || details.includes('إنذار')) {
    return 'الطلبات والإعلانات والإنذارات';
  }
  if (details.includes('مستند') || details.includes('مرفق')) {
    return 'المستندات';
  }
  if (details.includes('جلسة') || details.includes('الأجندة')) {
    return 'الجلسات والأجندة';
  }
  if (details.includes('إيجار') || details.includes('مالك') || details.includes('عقار') || details.includes('وحدة') || details.includes('مستأجر') || details.includes('سلفة') || details.includes('عمولة')) {
    return 'العقارات والتحصيل';
  }
  if (details.includes('سند') || details.includes('أتعاب') || details.includes('مالية')) {
    return 'الأتعاب والمالية';
  }
  if (details.includes('مهمة') || details.includes('المهام')) {
    return 'المهام';
  }
  if (details.includes('شركة')) {
    return 'الشركات';
  }
  if (details.includes('موكل')) {
    return 'الموكلين';
  }
  if (details.includes('صلاحيات') || details.includes('زميل') || details.includes('مستخدم') || details.includes('حساب')) {
    return 'المستخدمين والصلاحيات';
  }
  if (details.includes('إعدادات') || details.includes('نسخة احتياطية') || details.includes('تصفير')) {
    return 'الإعدادات والنسخ الاحتياطي';
  }
  if (details.includes('قضية') || details.includes('دعوى')) {
    return 'القضايا';
  }
  return 'النظام العام';
}

// ---------------------------------------------------------------------------
// ENTITY DIFF BUILDERS
// ---------------------------------------------------------------------------

export function getCaseDisplayLabel(c: Partial<Case>): string {
  const num = c.caseNumberFirstInstance || c.investigationNumber || c.officeFileNo || c.id || 'غير مرقمة';
  const year = c.caseYearFirstInstance || c.investigationYear || '';
  const ref = year ? `${num} لسنة ${year}` : `${num}`;
  return c.clientName ? `قضية رقم (${ref}) — ${c.clientName}` : `قضية رقم (${ref})`;
}

export function diffCases(
  prev: Case | undefined,
  next: Case
): {
  actionType: AuditActionType;
  actionLabel: string;
  module: string;
  details: string;
  changes: AuditFieldDiff[];
} {
  const caseLabel = getCaseDisplayLabel(next);

  if (!prev) {
    return {
      actionType: 'add',
      actionLabel: 'إضافة قضية',
      module: 'القضايا',
      details: `تسجيل ${caseLabel} أمام ${next.court || 'المحكمة المختصة'}`,
      changes: [],
    };
  }

  // 1. Check file uploads/deletions first
  const prevFiles = prev.files || [];
  const nextFiles = next.files || [];
  const prevFileIds = new Set(prevFiles.map((f) => f.id));
  const nextFileIds = new Set(nextFiles.map((f) => f.id));
  const addedFiles = nextFiles.filter((f) => !prevFileIds.has(f.id));
  const removedFiles = prevFiles.filter((f) => !nextFileIds.has(f.id));

  // 2. Check payments added/deleted
  const prevPayments = prev.payments || [];
  const nextPayments = next.payments || [];
  const prevPayIds = new Set(prevPayments.map((p) => p.id));
  const nextPayIds = new Set(nextPayments.map((p) => p.id));
  const addedPayments = nextPayments.filter((p) => !prevPayIds.has(p.id));
  const removedPayments = prevPayments.filter((p) => !nextPayIds.has(p.id));

  // 3. Check case notes
  const prevNotes = prev.caseNotes || [];
  const nextNotes = next.caseNotes || [];
  const prevNoteIds = new Set(prevNotes.map((n) => n.id));
  const nextNoteIds = new Set(nextNotes.map((n) => n.id));
  const addedNotes = nextNotes.filter((n) => !prevNoteIds.has(n.id));
  const removedNotes = prevNotes.filter((n) => !nextNoteIds.has(n.id));

  // 3b. Check case expenses
  const prevExpenses: any[] = Array.isArray((prev as any).expenses) ? (prev as any).expenses : [];
  const nextExpenses: any[] = Array.isArray((next as any).expenses) ? (next as any).expenses : [];
  const prevExpenseIds = new Set(prevExpenses.map((e) => e.id));
  const nextExpenseIds = new Set(nextExpenses.map((e) => e.id));
  const addedExpenses = nextExpenses.filter((e) => !prevExpenseIds.has(e.id));
  const removedExpenses = prevExpenses.filter((e) => !nextExpenseIds.has(e.id));

  // 4. Scalar field diffs
  const scalarDiffs = collectScalarDiffs(prev as any, next as any, [
    { key: 'officeFileNo', label: 'رقم ملف المكتب' },
    { key: 'caseNumberFirstInstance', label: 'رقم القضية (أول درجة)' },
    { key: 'caseYearFirstInstance', label: 'سنة القضية (أول درجة)' },
    { key: 'caseNumberSecondInstance', label: 'رقم الاستئناف' },
    { key: 'caseYearSecondInstance', label: 'سنة الاستئناف' },
    { key: 'cassationNumber', label: 'رقم طعن النقض' },
    { key: 'cassationYear', label: 'سنة طعن النقض' },
    { key: 'totalCaseNumber', label: 'الرقم الكلي للقضية' },
    { key: 'administrativeNumber', label: 'الرقم الإداري' },
    { key: 'administrativeYear', label: 'سنة الرقم الإداري' },
    { key: 'investigationNumber', label: 'رقم التحقيق / المحضر' },
    { key: 'investigationYear', label: 'سنة التحقيق' },
    { key: 'degree', label: 'درجة التقاضي' },
    { key: 'type', label: 'نوع القضية' },
    { key: 'court', label: 'المحكمة' },
    { key: 'circuit', label: 'الدائرة' },
    { key: 'status', label: 'حالة القضية' },
    { key: 'subject', label: 'موضوع الدعوى' },
    { key: 'clientName', label: 'اسم الموكل' },
    { key: 'clientRole', label: 'صفة الموكل' },
    { key: 'nextHearingDate', label: 'تاريخ الجلسة القادمة' },
    { key: 'nextHearingTime', label: 'موعد الجلسة القادمة' },
    { key: 'noUpcomingHearing', label: 'لا توجد جلسة محددة' },
    { key: 'totalFees', label: 'إجمالي الأتعاب' },
    { key: 'paidFees', label: 'الأتعاب المسددة' },
    { key: 'remainingFees', label: 'الأتعاب المتبقية' },
    { key: 'prosecutorName', label: 'عضو النيابة / المحقق' },
    { key: 'enforcementNumber', label: 'رقم الحصر / التنفيذ' },
    { key: 'isReferredToExperts', label: 'الإحالة إلى الخبراء' },
    { key: 'isInvestigationActive', label: 'مرحلة التحقيق والحبس' },
    { key: 'isReferredToCourt', label: 'إحالة التحقيق للمحكمة' },
    { key: 'investigationDefendantStatus', label: 'حالة المتهم' },
    { key: 'notes', label: 'ملاحظات عامة' },
    { key: 'isArchived', label: 'حالة الأرشفة' },
  ]);

  // 4b. Opponent object scalar diffs
  const opponentDiffs = collectScalarDiffs(prev.opponent as any, next.opponent as any, [
    { key: 'name', label: 'اسم الخصم' },
    { key: 'role', label: 'صفة الخصم' },
    { key: 'phone', label: 'هاتف الخصم' },
    { key: 'lawyer', label: 'محامي الخصم' },
    { key: 'lawyerPhone', label: 'هاتف محامي الخصم' },
    { key: 'address', label: 'عنوان الخصم' },
    { key: 'notes', label: 'ملاحظات الخصم' },
  ]);
  scalarDiffs.push(...opponentDiffs);

  // 4c. Parties lists (clientsList & opponentsList) diffs
  const prevClientsList = Array.isArray(prev.clientsList) ? prev.clientsList : [];
  const nextClientsList = Array.isArray(next.clientsList) ? next.clientsList : [];
  if (JSON.stringify(prevClientsList) !== JSON.stringify(nextClientsList)) {
    const formatParty = (p: any) => `${p?.name || '—'}${p?.role ? ` (${p.role})` : ''}`;
    scalarDiffs.push(
      sanitizeFieldDiff({
        field: 'clientsList',
        label: 'قائمة الموكلين في القضية',
        before: prevClientsList.length > 0 ? prevClientsList.map(formatParty).join('، ') : 'غير محدد',
        after: nextClientsList.length > 0 ? nextClientsList.map(formatParty).join('، ') : 'غير محدد',
      })
    );
  }

  const prevOpponentsList = Array.isArray(prev.opponentsList) ? prev.opponentsList : [];
  const nextOpponentsList = Array.isArray(next.opponentsList) ? next.opponentsList : [];
  if (JSON.stringify(prevOpponentsList) !== JSON.stringify(nextOpponentsList)) {
    const formatOpp = (p: any) => `${p?.name || '—'}${p?.role ? ` (${p.role})` : ''}`;
    scalarDiffs.push(
      sanitizeFieldDiff({
        field: 'opponentsList',
        label: 'قائمة الخصوم في القضية',
        before: prevOpponentsList.length > 0 ? prevOpponentsList.map(formatOpp).join('، ') : 'غير محدد',
        after: nextOpponentsList.length > 0 ? nextOpponentsList.map(formatOpp).join('، ') : 'غير محدد',
      })
    );
  }

  // 4d. Detention & investigation procedures diffs (item-level + count)
  const prevRen = Array.isArray(prev.detentionRenewals) ? prev.detentionRenewals : [];
  const nextRen = Array.isArray(next.detentionRenewals) ? next.detentionRenewals : [];
  const prevRenMap = new Map(prevRen.map((r) => [r.id, r]));
  const nextRenMap = new Map(nextRen.map((r) => [r.id, r]));
  const formatRenewal = (r: any) =>
    `${r.renewalDate || r.date || '—'} — ${r.durationDays ? `${r.durationDays} يوم` : r.duration || ''} (${r.decision || r.authority || 'تجديد حبس'})`.trim();
  for (const r of nextRen) {
    const old = prevRenMap.get(r.id);
    if (!old) {
      scalarDiffs.push(
        sanitizeFieldDiff({
          field: `detentionRenewal.${r.id}`,
          label: 'إضافة جلسة تجديد حبس',
          before: 'غير موجودة',
          after: formatRenewal(r),
        })
      );
    } else if (JSON.stringify(old) !== JSON.stringify(r)) {
      scalarDiffs.push(
        sanitizeFieldDiff({
          field: `detentionRenewal.${r.id}`,
          label: `تعديل جلسة تجديد حبس (${r.renewalDate || r.date || '—'})`,
          before: formatRenewal(old),
          after: formatRenewal(r),
        })
      );
    }
  }
  for (const old of prevRen) {
    if (!nextRenMap.has(old.id)) {
      scalarDiffs.push(
        sanitizeFieldDiff({
          field: `detentionRenewal.${old.id}`,
          label: 'حذف جلسة تجديد حبس',
          before: formatRenewal(old),
          after: 'تم الحذف',
        })
      );
    }
  }

  const prevProc = Array.isArray(prev.investigationProcedures) ? prev.investigationProcedures : [];
  const nextProc = Array.isArray(next.investigationProcedures) ? next.investigationProcedures : [];
  const prevProcMap = new Map(prevProc.map((p) => [p.id, p]));
  const nextProcMap = new Map(nextProc.map((p) => [p.id, p]));
  const formatProc = (p: any) => `${p.actionType || 'إجراء'} (${p.sessionDate || '—'}) — ${p.decision || p.authority || '—'}`;
  for (const p of nextProc) {
    const old = prevProcMap.get(p.id);
    if (!old) {
      scalarDiffs.push(
        sanitizeFieldDiff({
          field: `investigationProcedure.${p.id}`,
          label: 'إضافة إجراء تحقيق',
          before: 'غير موجود',
          after: formatProc(p),
        })
      );
    } else if (JSON.stringify(old) !== JSON.stringify(p)) {
      scalarDiffs.push(
        sanitizeFieldDiff({
          field: `investigationProcedure.${p.id}`,
          label: `تعديل إجراء تحقيق (${p.sessionDate || '—'})`,
          before: formatProc(old),
          after: formatProc(p),
        })
      );
    }
  }
  for (const old of prevProc) {
    if (!nextProcMap.has(old.id)) {
      scalarDiffs.push(
        sanitizeFieldDiff({
          field: `investigationProcedure.${old.id}`,
          label: 'حذف إجراء تحقيق',
          before: formatProc(old),
          after: 'تم الحذف',
        })
      );
    }
  }

  // 4e. Expert referral metadata, sessions, documents, requests, action logs & report diffs
  const prevExp = prev.expertReferral;
  const nextExp = next.expertReferral;
  if (prevExp || nextExp) {
    scalarDiffs.push(
      ...collectScalarDiffs(prevExp as any, nextExp as any, [
        { key: 'isReferred', label: 'حالة الإحالة للخبراء' },
        { key: 'referralDate', label: 'تاريخ الإحالة للخبراء' },
        { key: 'expertOffice', label: 'مكتب الخبراء' },
        { key: 'expertName', label: 'اسم الخبير' },
        { key: 'expertPhone', label: 'هاتف الخبير' },
        { key: 'fileNumber', label: 'رقم ملف الخبراء' },
        { key: 'status', label: 'حالة ملف الخبراء' },
        { key: 'firstSessionDate', label: 'تاريخ أول جلسة خبير' },
        { key: 'returnedToCourtAt', label: 'تاريخ إعادة الملف للمحكمة' },
        { key: 'reopenedReason', label: 'سبب إعادة فتح ملف الخبراء' },
      ])
    );

    const prevExpSess = prevExp?.sessions || [];
    const nextExpSess = nextExp?.sessions || [];
    const prevExpSessMap = new Map(prevExpSess.map((s) => [s.id, s]));
    const nextExpSessMap = new Map(nextExpSess.map((s) => [s.id, s]));
    const formatExpSess = (s: any) =>
      `${s.date || '—'} (${s.sessionType || 'جلسة خبير'}) — ${s.decisionOrAction || s.location || '—'}`;
    for (const s of nextExpSess) {
      const old = prevExpSessMap.get(s.id);
      if (!old) {
        scalarDiffs.push(
          sanitizeFieldDiff({
            field: `expertSession.${s.id}`,
            label: 'إضافة جلسة خبير',
            before: 'غير موجودة',
            after: formatExpSess(s),
          })
        );
      } else if (JSON.stringify(old) !== JSON.stringify(s)) {
        scalarDiffs.push(
          sanitizeFieldDiff({
            field: `expertSession.${s.id}`,
            label: `تعديل جلسة خبير (${s.date || '—'})`,
            before: formatExpSess(old),
            after: formatExpSess(s),
          })
        );
      }
    }
    for (const old of prevExpSess) {
      if (!nextExpSessMap.has(old.id)) {
        scalarDiffs.push(
          sanitizeFieldDiff({
            field: `expertSession.${old.id}`,
            label: 'حذف جلسة خبير',
            before: formatExpSess(old),
            after: 'تم الحذف',
          })
        );
      }
    }

    const prevExpDocs = prevExp?.documents || [];
    const nextExpDocs = nextExp?.documents || [];
    if (prevExpDocs.length !== nextExpDocs.length) {
      scalarDiffs.push({
        field: 'expertReferral.documents',
        label: 'مستندات الخبراء',
        before: `${prevExpDocs.length} مستند`,
        after: `${nextExpDocs.length} مستند`,
      });
    }

    const prevExpReqs = prevExp?.requests || [];
    const nextExpReqs = nextExp?.requests || [];
    if (JSON.stringify(prevExpReqs) !== JSON.stringify(nextExpReqs)) {
      scalarDiffs.push({
        field: 'expertReferral.requests',
        label: 'طلبات وتكليفات الخبير',
        before: `${prevExpReqs.length} طلب`,
        after: `${nextExpReqs.length} طلب`,
      });
    }

    const prevExpLogs = prevExp?.actionLogs || [];
    const nextExpLogs = nextExp?.actionLogs || [];
    if (nextExpLogs.length > prevExpLogs.length) {
      const newestExpLog = nextExpLogs[0];
      scalarDiffs.push(
        sanitizeFieldDiff({
          field: 'expertReferral.actionLogs',
          label: 'إجراء في ملف الخبراء',
          before: `${prevExpLogs.length} إجراء`,
          after: newestExpLog ? `${newestExpLog.actionTitle}: ${newestExpLog.actionDetails}` : `${nextExpLogs.length} إجراء`,
        })
      );
    }

    if (prevExp?.report || nextExp?.report) {
      scalarDiffs.push(
        ...collectScalarDiffs(prevExp?.report as any, nextExp?.report as any, [
          { key: 'depositDate', label: 'تاريخ إيداع تقرير الخبير' },
          { key: 'resultStatus', label: 'نتيجة تقرير الخبير' },
          { key: 'summary', label: 'ملخص تقرير الخبير' },
          { key: 'pdfName', label: 'ملف تقرير الخبير' },
          { key: 'lawyerNotes', label: 'ملاحظات المحامي على التقرير' },
        ])
      );
    }
  }

  // 4f. File metadata changes (category/name updates on existing files)
  if (addedFiles.length === 0 && removedFiles.length === 0) {
    const prevById = new Map(prevFiles.map((f) => [f.id, f]));
    for (const nf of nextFiles) {
      const pf = prevById.get(nf.id);
      if (pf && (pf.name !== nf.name || pf.category !== nf.category)) {
        scalarDiffs.push(
          sanitizeFieldDiff({
            field: `file.${nf.id}`,
            label: `بيانات مستند (${nf.name})`,
            before: `${pf.name}${pf.category ? ` — ${pf.category}` : ''}`,
            after: `${nf.name}${nf.category ? ` — ${nf.category}` : ''}`,
          })
        );
      }
    }
  }

  // Pure file upload/delete detection
  if (
    addedFiles.length > 0 &&
    scalarDiffs.length === 0 &&
    addedPayments.length === 0 &&
    removedPayments.length === 0 &&
    addedExpenses.length === 0 &&
    removedExpenses.length === 0 &&
    addedNotes.length === 0 &&
    removedNotes.length === 0
  ) {
    const names = addedFiles.map((f) => f.name).join('، ');
    return {
      actionType: 'add',
      actionLabel: 'رفع مستند',
      module: 'المستندات',
      details: `رفع وإرفاق (${addedFiles.length}) مستند في ${caseLabel}: ${names}`,
      changes: [
        {
          field: 'files',
          label: 'المستندات المرفقة',
          before: `${prevFiles.length} مستند`,
          after: `${nextFiles.length} مستند (+ ${names})`,
        },
      ],
    };
  }

  if (
    removedFiles.length > 0 &&
    scalarDiffs.length === 0 &&
    addedPayments.length === 0 &&
    removedPayments.length === 0 &&
    addedExpenses.length === 0 &&
    removedExpenses.length === 0 &&
    addedNotes.length === 0 &&
    removedNotes.length === 0
  ) {
    const names = removedFiles.map((f) => f.name).join('، ');
    return {
      actionType: 'delete',
      actionLabel: 'حذف مستند',
      module: 'المستندات',
      details: `حذف (${removedFiles.length}) مستند من ${caseLabel}: ${names}`,
      changes: [
        {
          field: 'files',
          label: 'المستندات المرفقة',
          before: `${prevFiles.length} مستند (${names})`,
          after: `${nextFiles.length} مستند`,
        },
      ],
    };
  }

  // Payment receipt added
  if (addedPayments.length > 0) {
    const p = addedPayments[0];
    const desc =
      addedPayments.length === 1
        ? `تحصيل دفعة أتعاب بقيمة (${Number(p.amount || 0).toLocaleString('ar-EG')} ج.م) — سند رقم (${p.receiptNumber || '—'}) في ${caseLabel}`
        : `تسجيل (${addedPayments.length}) سندات قبض أتعاب في ${caseLabel}`;
    scalarDiffs.push({
      field: 'payments',
      label: 'سندات قبض الأتعاب',
      before: `${prevPayments.length} سند (${Number(prev.paidFees || 0).toLocaleString('ar-EG')} ج.م)`,
      after: `${nextPayments.length} سند (${Number(next.paidFees || 0).toLocaleString('ar-EG')} ج.م)`,
    });
    return {
      actionType: 'collection',
      actionLabel: 'تحصيل أتعاب',
      module: 'الأتعاب والمالية',
      details: desc,
      changes: scalarDiffs,
    };
  }

  if (removedPayments.length > 0) {
    const p = removedPayments[0];
    scalarDiffs.push({
      field: 'payments',
      label: 'سندات قبض الأتعاب',
      before: `${prevPayments.length} سند (${Number(prev.paidFees || 0).toLocaleString('ar-EG')} ج.م)`,
      after: `${nextPayments.length} سند (${Number(next.paidFees || 0).toLocaleString('ar-EG')} ج.م)`,
    });
    return {
      actionType: 'delete',
      actionLabel: 'حذف سند أتعاب',
      module: 'الأتعاب والمالية',
      details: `حذف سند قبض رقم (${p.receiptNumber || '—'}) بقيمة (${Number(p.amount || 0).toLocaleString('ar-EG')} ج.م) من ${caseLabel}`,
      changes: scalarDiffs,
    };
  }

  // Expense added / removed
  if (addedExpenses.length > 0) {
    const exp = addedExpenses[0];
    const expDesc = exp.reason || exp.title || 'مصروف';
    scalarDiffs.push({
      field: 'expenses',
      label: 'مصروفات القضية',
      before: `${prevExpenses.length} مصروف`,
      after: `${nextExpenses.length} مصروف (+ ${expDesc}: ${Number(exp.amount || 0).toLocaleString('ar-EG')} ج.م)`,
    });
    return {
      actionType: 'expense',
      actionLabel: 'مصروف قضائي',
      module: 'الأتعاب والمالية',
      details: `تسجيل مصروف قضائي (${expDesc}) بقيمة (${Number(exp.amount || 0).toLocaleString('ar-EG')} ج.م) في ${caseLabel}`,
      changes: scalarDiffs,
    };
  }

  if (removedExpenses.length > 0) {
    const exp = removedExpenses[0];
    const expDesc = exp.reason || exp.title || 'مصروف';
    scalarDiffs.push({
      field: 'expenses',
      label: 'مصروفات القضية',
      before: `${prevExpenses.length} مصروف (${expDesc}: ${Number(exp.amount || 0).toLocaleString('ar-EG')} ج.م)`,
      after: `${nextExpenses.length} مصروف`,
    });
    return {
      actionType: 'delete',
      actionLabel: 'حذف مصروف قضائي',
      module: 'الأتعاب والمالية',
      details: `حذف مصروف قضائي (${expDesc}) بقيمة (${Number(exp.amount || 0).toLocaleString('ar-EG')} ج.م) من ${caseLabel}`,
      changes: scalarDiffs,
    };
  }

  // Note added / removed
  if (addedNotes.length > 0 && scalarDiffs.length === 0) {
    const n = addedNotes[0];
    return {
      actionType: 'add',
      actionLabel: 'إضافة ملاحظة قضية',
      module: 'القضايا',
      details: `إضافة ملاحظة جديدة في ${caseLabel}: ${n.text.slice(0, 80)}`,
      changes: [
        {
          field: 'caseNotes',
          label: 'ملاحظات القضية',
          before: `${prevNotes.length} ملاحظات`,
          after: `${nextNotes.length} ملاحظات (${n.text.slice(0, 120)})`,
        },
      ],
    };
  }

  if (removedNotes.length > 0 && scalarDiffs.length === 0) {
    const n = removedNotes[0];
    return {
      actionType: 'delete',
      actionLabel: 'حذف ملاحظة قضية',
      module: 'القضايا',
      details: `حذف ملاحظة من ${caseLabel}`,
      changes: [
        {
          field: 'caseNotes',
          label: 'ملاحظات القضية',
          before: `${prevNotes.length} ملاحظات (${n.text.slice(0, 100)})`,
          after: `${nextNotes.length} ملاحظات`,
        },
      ],
    };
  }

  // Add file / note / auditTrail summary if mixed
  if (addedFiles.length > 0) {
    scalarDiffs.push({
      field: 'filesAdded',
      label: 'ملفات مضافة',
      before: `${prevFiles.length} ملف`,
      after: `${nextFiles.length} ملف (+ ${addedFiles.map((f) => f.name).join('، ')})`,
    });
  }
  if (removedFiles.length > 0) {
    scalarDiffs.push({
      field: 'filesRemoved',
      label: 'ملفات محذوفة',
      before: `${prevFiles.length} ملف`,
      after: `${nextFiles.length} ملف (- ${removedFiles.map((f) => f.name).join('، ')})`,
    });
  }

  // Check auditTrail-only change (no actual business field changed!)
  if (scalarDiffs.length === 0) {
    const prevTrail = ((prev as any).auditTrail || []).length;
    const nextTrail = ((next as any).auditTrail || []).length;
    if (nextTrail > prevTrail) {
      const latestEntry = ((next as any).auditTrail || [])[nextTrail - 1];
      return {
        actionType: 'edit',
        actionLabel: latestEntry?.action || 'إجراء بملف القضية',
        module: 'القضايا',
        details: `${latestEntry?.details || 'تحديث سجل متابعة القضية'} — ${caseLabel}`,
        changes: [],
      };
    }
  }

  const changedFieldLabels = scalarDiffs.slice(0, 4).map((d) => d.label).join('، ');
  return {
    actionType: 'edit',
    actionLabel: 'تعديل قضية',
    module: 'القضايا',
    details:
      scalarDiffs.length > 0
        ? `تعديل ${caseLabel} (${changedFieldLabels}${scalarDiffs.length > 4 ? ` و${scalarDiffs.length - 4} حقول أخرى` : ''})`
        : `تحديث بيانات ${caseLabel}`,
    changes: scalarDiffs,
  };
}

export function diffSessions(
  prev: HearingSession | undefined,
  next: HearingSession
): {
  actionType: AuditActionType;
  actionLabel: string;
  module: string;
  details: string;
  changes: AuditFieldDiff[];
} {
  const label = `جلسة ${next.date || '—'} للقضية رقم (${next.caseNumber || next.caseId || '—'})`;
  if (!prev) {
    return {
      actionType: 'add',
      actionLabel: 'إضافة جلسة',
      module: 'الجلسات والأجندة',
      details: `إضافة ${label} أمام ${next.court || 'المحكمة'}`,
      changes: [],
    };
  }

  const diffs = collectScalarDiffs(prev as any, next as any, [
    { key: 'date', label: 'تاريخ الجلسة' },
    { key: 'time', label: 'وقت الجلسة' },
    { key: 'court', label: 'المحكمة / الجهة' },
    { key: 'circuit', label: 'الدائرة' },
    { key: 'subject', label: 'موضوع الجلسة' },
    {
      key: 'status',
      label: 'حالة الجلسة',
      format: (v) =>
        v === 'completed' ? 'تمت' : v === 'postponed' ? 'مؤجلة' : v === 'pending' ? 'قادمة / قيد الانتظار' : formatDiffValue(v),
    },
    { key: 'decision', label: 'قرار الجلسة' },
    { key: 'nextHearingDate', label: 'تاريخ الجلسة القادمة' },
    { key: 'whatHappened', label: 'ما تم في الجلسة' },
    { key: 'requirements', label: 'المطلوب للجلسة القادمة' },
    { key: 'assignedLawyerName', label: 'المحامي المسؤول' },
    { key: 'notes', label: 'ملاحظات' },
    { key: 'detentionAuthority', label: 'جهة / سلطة التجديد' },
    { key: 'detentionDurationDays', label: 'مدة التجديد (بالأيام)' },
    { key: 'detentionNextAuthority', label: 'جهة التجديد القادمة' },
    { key: 'detentionStartDate', label: 'تاريخ بداية الحبس' },
    { key: 'detentionRenewalNumber', label: 'رقم جلسة التجديد' },
    { key: 'detentionDecisionNumber', label: 'رقم قرار التجديد' },
  ]);

  const isDetSession =
    next.sessionType === 'جلسة تجديد حبس' ||
    prev.sessionType === 'جلسة تجديد حبس' ||
    !!next.isDetentionRenewal ||
    !!prev.isDetentionRenewal;

  const prevDec = typeof prev.decision === 'string' ? prev.decision.trim() : '';
  const nextDec = typeof next.decision === 'string' ? next.decision.trim() : '';
  const recordedDecision = !prevDec && !!nextDec;

  const actionLabel = recordedDecision
    ? 'رصد قرار جلسة'
    : isDetSession
    ? 'تعديل جلسة حبس احتياطي'
    : 'تعديل جلسة';

  const details = recordedDecision
    ? `رصد قرار الجلسة المنعقدة بتاريخ ${next.date} للقضية رقم (${next.caseNumber || '—'}): ${next.decision}`
    : isDetSession
    ? diffs.length > 0
      ? `تعديل جلسة حبس احتياطي (${next.date || '—'}) للقضية رقم (${next.caseNumber || next.caseId || '—'}) (${diffs.slice(0, 4).map((d) => d.label).join('، ')})`
      : `تعديل جلسة حبس احتياطي (${next.date || '—'}) للقضية رقم (${next.caseNumber || next.caseId || '—'})`
    : diffs.length > 0
    ? `تعديل ${label} (${diffs.slice(0, 4).map((d) => d.label).join('، ')})`
    : `تحديث بيانات ${label}`;

  return {
    actionType: 'edit',
    actionLabel,
    module: 'الجلسات والأجندة',
    details,
    changes: diffs,
  };
}

export function diffClients(prev: Client | undefined, next: Client): AuditFieldDiff[] {
  if (!prev) return [];
  return collectScalarDiffs(prev as any, next as any, [
    { key: 'name', label: 'اسم الموكل' },
    { key: 'nationalId', label: 'الرقم القومي' },
    { key: 'phone', label: 'رقم الهاتف' },
    { key: 'secondaryPhone', label: 'هاتف بديل' },
    { key: 'email', label: 'البريد الإلكتروني' },
    { key: 'address', label: 'العنوان' },
    { key: 'job', label: 'المهنة / الصفة' },
    { key: 'notes', label: 'ملاحظات' },
    { key: 'companyId', label: 'الشركة المرتبطة' },
    { key: 'idCardName', label: 'صورة البطاقة' },
    { key: 'powerOfAttorneyName', label: 'التوكيل' },
  ]);
}

export function diffCompanies(prev: Company | undefined, next: Company): AuditFieldDiff[] {
  if (!prev) return [];
  const diffs = collectScalarDiffs(prev as any, next as any, [
    { key: 'name', label: 'اسم الشركة' },
    { key: 'companyType', label: 'نوع الشركة' },
    { key: 'commercialRegister', label: 'السجل التجاري' },
    { key: 'taxCard', label: 'البطاقة الضريبية' },
    { key: 'vatCertificate', label: 'شهادة القيمة المضافة' },
    { key: 'activityType', label: 'النشاط' },
    { key: 'address', label: 'العنوان' },
    { key: 'phone', label: 'الهاتف' },
    { key: 'officeFileNumber', label: 'رقم الملف بالمكتب' },
    {
      key: 'stage',
      label: 'مرحلة الشركة',
      format: (v) => (v === 'post-establishment' ? 'ما بعد التأسيس' : 'تحت التأسيس'),
    },
    { key: 'isArchived', label: 'حالة الأرشفة' },
    { key: 'archiveReason', label: 'سبب الأرشفة' },
  ]);

  const prevPartners = (prev.partners || []).map((p) => p.name).join('، ');
  const nextPartners = (next.partners || []).map((p) => p.name).join('، ');
  if (prevPartners !== nextPartners) {
    diffs.push({
      field: 'partners',
      label: 'الشركاء',
      before: prevPartners || 'لا يوجد',
      after: nextPartners || 'لا يوجد',
    });
  }

  const prevDocs = (prev.documents || []).map((d) => d.name).join('، ');
  const nextDocs = (next.documents || []).map((d) => d.name).join('، ');
  if (prevDocs !== nextDocs) {
    diffs.push({
      field: 'documents',
      label: 'مستندات الشركة',
      before: `${(prev.documents || []).length} مستند (${prevDocs || 'لا يوجد'})`,
      after: `${(next.documents || []).length} مستند (${nextDocs || 'لا يوجد'})`,
    });
  }

  return diffs;
}

export function diffUsers(
  prev: User | undefined,
  next: User
): {
  actionType: AuditActionType;
  actionLabel: string;
  details: string;
  changes: AuditFieldDiff[];
} {
  if (!prev) {
    return {
      actionType: 'add',
      actionLabel: 'إضافة مستخدم',
      details: `إضافة حساب مستخدم جديد: ${next.fullName} (${next.title || getRoleLabelAr(next.role)})`,
      changes: [],
    };
  }

  const profileDiffs = collectScalarDiffs(prev as any, next as any, [
    { key: 'fullName', label: 'الاسم الكامل' },
    { key: 'username', label: 'اسم المستخدم' },
    { key: 'phone', label: 'رقم الهاتف' },
    { key: 'nationalId', label: 'الرقم القومي' },
    { key: 'email', label: 'البريد الإلكتروني' },
    { key: 'role', label: 'الدور الوظيفي', format: (v) => getRoleLabelAr(v) },
    { key: 'title', label: 'المسمى الوظيفي' },
    { key: 'hireDate', label: 'تاريخ التعيين' },
    {
      key: 'status',
      label: 'حالة الحساب',
      format: (v) =>
        v === 'active' ? 'نشط' : v === 'suspended' ? 'موقوف' : v === 'terminated' ? 'منتهي الخدمة' : formatDiffValue(v),
    },
    { key: 'notes', label: 'ملاحظات' },
    { key: 'forcePasswordChange', label: 'طلب تغيير كلمة المرور' },
  ]);

  if ((prev.password || '') !== (next.password || '')) {
    profileDiffs.push({
      field: 'password',
      label: 'كلمة المرور',
      before: '•••••• (محمية)',
      after: '•••••• (تم التحديث)',
    });
  }

  // Compare permissions
  const permDiffs: AuditFieldDiff[] = [];
  const allPermKeys = new Set<string>([
    ...Object.keys(prev.permissions || {}),
    ...Object.keys(next.permissions || {}),
  ]);

  for (const key of allPermKeys) {
    const pKey = key as keyof UserPermissions;
    const beforeVal = Boolean(prev.permissions?.[pKey]);
    const afterVal = Boolean(next.permissions?.[pKey]);
    if (beforeVal !== afterVal) {
      permDiffs.push({
        field: `permissions.${key}`,
        label: `صلاحية: ${PERMISSION_LABELS_AR[pKey] || key}`,
        before: beforeVal ? 'مفعّلة' : 'معطّلة',
        after: afterVal ? 'مفعّلة' : 'معطّلة',
      });
    }
  }

  const allChanges = [...profileDiffs, ...permDiffs];
  const onlyPermsChanged = profileDiffs.length === 0 && permDiffs.length > 0;

  return {
    actionType: onlyPermsChanged ? 'permissions' : 'edit',
    actionLabel: onlyPermsChanged ? 'تعديل صلاحيات' : 'تعديل مستخدم',
    details: onlyPermsChanged
      ? `تعديل صلاحيات حساب (${next.fullName}): تغيير (${permDiffs.length}) صلاحية`
      : allChanges.length > 0
      ? `تعديل بيانات حساب (${next.fullName}) — ${allChanges.slice(0, 3).map((d) => d.label).join('، ')}`
      : `تحديث حساب الزميل (${next.fullName})`,
    changes: allChanges,
  };
}

export function diffTasks(
  prev: LegalTask | undefined,
  next: LegalTask
): {
  actionType: AuditActionType;
  actionLabel: string;
  details: string;
  changes: AuditFieldDiff[];
} {
  const ref = `المهمة (${next.taskNumber || next.id}) — "${next.title}"`;
  if (!prev) {
    return {
      actionType: 'add',
      actionLabel: 'إضافة مهمة',
      details: `إنشاء ${ref} وتكليف: ${next.assignedToName || 'غير محدد'}`,
      changes: [],
    };
  }

  const diffs = collectScalarDiffs(prev as any, next as any, [
    { key: 'title', label: 'عنوان المهمة' },
    { key: 'type', label: 'نوع المهمة' },
    { key: 'priority', label: 'الأولوية' },
    { key: 'status', label: 'حالة المهمة' },
    { key: 'progress', label: 'نسبة الإنجاز %' },
    { key: 'executionDate', label: 'تاريخ التنفيذ' },
    { key: 'executionTime', label: 'وقت التنفيذ' },
    { key: 'dueDate', label: 'تاريخ الاستحقاق' },
    { key: 'assignedToName', label: 'المكلف بالتنفيذ' },
    { key: 'clientName', label: 'الموكل المرتبط' },
    { key: 'caseNumber', label: 'القضية المرتبطة' },
    { key: 'managerDecision', label: 'قرار المدير' },
    { key: 'managerDecisionNotes', label: 'ملاحظات قرار المدير' },
    { key: 'notes', label: 'ملاحظات' },
  ]);

  const prevAtts = prev.attachments || [];
  const nextAtts = next.attachments || [];
  if (prevAtts.length !== nextAtts.length) {
    diffs.push({
      field: 'attachments',
      label: 'مرفقات المهمة',
      before: `${prevAtts.length} مرفق`,
      after: `${nextAtts.length} مرفق`,
    });
  }

  const prevFollow = prev.followUps || [];
  const nextFollow = next.followUps || [];
  if (nextFollow.length > prevFollow.length) {
    const last = nextFollow[nextFollow.length - 1];
    diffs.push({
      field: 'followUps',
      label: 'تحديثات المتابعة',
      before: `${prevFollow.length} متابعة`,
      after: `${nextFollow.length} متابعة (${last?.action || ''})`,
    });
  }

  return {
    actionType: 'edit',
    actionLabel: 'تعديل مهمة',
    details:
      diffs.length > 0
        ? `تحديث ${ref} (${diffs.slice(0, 3).map((d) => d.label).join('، ')})`
        : `تحديث ${ref}`,
    changes: diffs,
  };
}

export function diffRequestNotices(
  prev: RequestNoticeRecord | undefined,
  next: RequestNoticeRecord
): AuditFieldDiff[] {
  if (!prev) return [];
  const diffs = collectScalarDiffs(prev as any, next as any, [
    { key: 'referenceNumber', label: 'رقم القيد / الإجراء' },
    { key: 'issueDate', label: 'تاريخ التحرير' },
    { key: 'subject', label: 'الموضوع' },
    { key: 'description', label: 'التفاصيل / المضمون' },
    { key: 'status', label: 'الحالة' },
    { key: 'requestStatus', label: 'حالة الطلب' },
    { key: 'bailiffStatus', label: 'حالة قلم المحضرين' },
    { key: 'bailiffDeliveryDate', label: 'تاريخ تسليم المحضرين' },
    { key: 'bailiffOffice', label: 'قلم المحضرين' },
    { key: 'bailiffName', label: 'اسم المحضر' },
    { key: 'serviceAddress', label: 'عنوان الإعلان / الإنذار' },
    { key: 'submittedAuthority', label: 'الجهة المقدم إليها' },
    { key: 'submissionDate', label: 'تاريخ التقديم' },
    { key: 'linkedEntityName', label: 'العنصر المرتبط' },
    { key: 'notes', label: 'ملاحظات' },
  ]);

  const prevAtts = prev.attachments || [];
  const nextAtts = next.attachments || [];
  if (prevAtts.length !== nextAtts.length) {
    diffs.push({
      field: 'attachments',
      label: 'المستندات المرفقة',
      before: `${prevAtts.length} مستند`,
      after: `${nextAtts.length} مستند`,
    });
  }
  return diffs;
}

export function diffAgendaTickets(prev: AgendaTicket | undefined, next: AgendaTicket): AuditFieldDiff[] {
  if (!prev) return [];
  return collectScalarDiffs(prev as any, next as any, [
    { key: 'title', label: 'عنوان التذكرة' },
    { key: 'followUpDate', label: 'تاريخ المتابعة' },
    { key: 'status', label: 'حالة التذكرة' },
    { key: 'followUpDetails', label: 'تفاصيل المتابعة' },
    { key: 'workCompleted', label: 'ما تم إنجازه' },
    { key: 'receiptStatus', label: 'حالة الاستلام' },
    { key: 'announcementResult', label: 'نتيجة الإعلان' },
    { key: 'followUpNotes', label: 'ملاحظات التذكرة' },
  ]);
}

export function diffServiceTickets(prev: ServiceTicket | undefined, next: ServiceTicket): AuditFieldDiff[] {
  if (!prev) return [];
  const diffs = collectScalarDiffs(prev as any, next as any, [
    { key: 'ticketNumber', label: 'رقم التذكرة' },
    { key: 'ticketType', label: 'نوع التذكرة' },
    { key: 'title', label: 'عنوان التذكرة' },
    { key: 'linkedEntityName', label: 'الارتباط' },
    { key: 'executionDate', label: 'تاريخ التنفيذ / الحجز' },
    { key: 'executionTime', label: 'ساعة التنفيذ / الحجز' },
    { key: 'executedDate', label: 'تاريخ إثبات التنفيذ' },
    { key: 'previousExecutionDate', label: 'الموعد السابق قبل التأجيل' },
    { key: 'competentAuthority', label: 'الجهة المختصة' },
    { key: 'details', label: 'التفاصيل' },
    { key: 'assigneeName', label: 'المسؤول عن التنفيذ' },
    { key: 'status', label: 'الحالة' },
    { key: 'notes', label: 'الملاحظات' },
  ]);

  const prevHistory = prev.postponementHistory || [];
  const nextHistory = next.postponementHistory || [];
  if (prevHistory.length !== nextHistory.length) {
    diffs.push({
      field: 'postponementHistory',
      label: 'سجل التأجيلات',
      before: `${prevHistory.length} تأجيل`,
      after: `${nextHistory.length} تأجيل`,
    });
  }

  const prevAtts = prev.attachments || [];
  const nextAtts = next.attachments || [];
  if (prevAtts.length !== nextAtts.length) {
    diffs.push({
      field: 'attachments',
      label: 'المرفقات',
      before: `${prevAtts.length} مرفق`,
      after: `${nextAtts.length} مرفق`,
    });
  }
  return diffs;
}

export function diffOfficeSettings(prev: Record<string, any> | undefined, next: Record<string, any>): AuditFieldDiff[] {
  if (!prev) return [];
  return collectScalarDiffs(prev, next, [
    { key: 'officeName', label: 'اسم المؤسسة' },
    { key: 'officeSubtitle', label: 'الوصف الفرعي للمكتب' },
    { key: 'officeAddress', label: 'عنوان المكتب' },
    { key: 'officeWhatsapp', label: 'رقم واتساب المكتب' },
    { key: 'officeEmail', label: 'البريد الإلكتروني للمكتب' },
    { key: 'numberingSystem', label: 'نظام الأرقام' },
    { key: 'tplSession', label: 'قالب رسائل الجلسات' },
    { key: 'tplTask', label: 'قالب رسائل المهام' },
    { key: 'generalDirectorName', label: 'اسم المدير العام' },
    { key: 'generalDirectorTitle', label: 'مسمى المدير العام' },
    { key: 'generalDirectorPhone', label: 'هاتف المدير العام' },
    { key: 'generalDirectorEmail', label: 'بريد المدير العام' },
  ]);
}

export function diffRealEstateEntity(
  kind: 'owner' | 'property' | 'unit' | 'tenant' | 'rent_adjustment',
  prev: any,
  next: any
): AuditFieldDiff[] {
  if (!prev) return [];
  if (kind === 'owner') {
    return collectScalarDiffs(prev as Partial<ReOwner>, next as Partial<ReOwner>, [
      { key: 'name', label: 'اسم المالك' },
      { key: 'phone', label: 'رقم الهاتف' },
      { key: 'email', label: 'البريد الإلكتروني' },
      { key: 'commissionType', label: 'نوع العمولة' },
      { key: 'commissionValue', label: 'قيمة العمولة' },
      { key: 'bankAccount', label: 'الحساب البنكي' },
      { key: 'paymentMethod', label: 'طريقة السداد' },
      { key: 'notes', label: 'ملاحظات' },
    ]);
  }
  if (kind === 'property') {
    return collectScalarDiffs(prev as Partial<ReProperty>, next as Partial<ReProperty>, [
      { key: 'name', label: 'اسم العقار' },
      { key: 'address', label: 'العنوان' },
      { key: 'floorsCount', label: 'عدد الطوابق' },
      { key: 'unitsCount', label: 'عدد الوحدات' },
      { key: 'status', label: 'حالة العقار' },
      { key: 'notes', label: 'ملاحظات' },
    ]);
  }
  if (kind === 'unit') {
    return collectScalarDiffs(prev as Partial<ReUnit>, next as Partial<ReUnit>, [
      { key: 'unitNumber', label: 'رقم الوحدة' },
      { key: 'floor', label: 'الطابق' },
      { key: 'activityType', label: 'نوع النشاط' },
      { key: 'rentValue', label: 'قيمة الإيجار' },
      { key: 'dueDay', label: 'يوم الاستحقاق' },
      { key: 'status', label: 'حالة الوحدة' },
      { key: 'notes', label: 'ملاحظات' },
    ]);
  }
  if (kind === 'rent_adjustment') {
    return collectScalarDiffs(prev as Partial<ReRentAdjustment>, next as Partial<ReRentAdjustment>, [
      { key: 'adjustedRentAmount', label: 'قيمة الإيجار المعدلة' },
      { key: 'notes', label: 'ملاحظات التعديل' },
    ]);
  }
  return collectScalarDiffs(prev as Partial<ReTenant>, next as Partial<ReTenant>, [
    { key: 'fullName', label: 'اسم المستأجر' },
    { key: 'phone', label: 'رقم الهاتف' },
    { key: 'nationalId', label: 'الرقم القومي' },
    { key: 'rentAmount', label: 'الإيجار التعاقدي' },
    { key: 'contractStartDate', label: 'بداية التعاقد' },
    { key: 'contractEndDate', label: 'نهاية التعاقد' },
    { key: 'status', label: 'حالة المستأجر' },
    { key: 'notes', label: 'ملاحظات' },
  ]);
}
