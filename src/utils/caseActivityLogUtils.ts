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
  HearingSession,
  RequestNoticeRecord,
  User,
} from '../types';
import {
  getActionBadgeClass,
  getActionTypeLabelAr,
  getAuditCairoParts,
  getRoleLabelAr,
  sanitizeFieldDiff,
} from './activityLogger';

export type CaseActivityCategory =
  | 'all'
  | 'case_parties'
  | 'sessions'
  | 'experts_detention'
  | 'requests_tickets'
  | 'documents'
  | 'notes_tasks'
  | 'finance';

export const CASE_ACTIVITY_CATEGORIES: Array<{
  id: CaseActivityCategory;
  label: string;
}> = [
  { id: 'all', label: 'جميع الأنشطة' },
  { id: 'case_parties', label: 'بيانات القضية والأطراف' },
  { id: 'sessions', label: 'الجلسات والقرارات' },
  { id: 'experts_detention', label: 'الخبراء والحبس الاحتياطي' },
  { id: 'requests_tickets', label: 'الطلبات والإعلانات والإنذارات' },
  { id: 'documents', label: 'المستندات والمعاينة' },
  { id: 'notes_tasks', label: 'الملاحظات والمهام' },
  { id: 'finance', label: 'المالية والأرصدة' },
];

export const CASE_ACTIVITY_CATEGORY_LABELS: Record<Exclude<CaseActivityCategory, 'all'>, string> = {
  case_parties: 'بيانات القضية والأطراف',
  sessions: 'الجلسات والقرارات',
  experts_detention: 'الخبراء والحبس الاحتياطي',
  requests_tickets: 'الطلبات والإعلانات والإنذارات',
  documents: 'المستندات والمعاينة',
  notes_tasks: 'الملاحظات والمهام',
  finance: 'المالية والأرصدة',
};

export interface NormalizedCaseActivityItem {
  id: string;
  source: 'auditLogs' | 'legacyAuditTrail';
  raw: AuditLog;
  actorKey: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  actorRoleLabel: string;
  actionType: AuditActionType | string;
  actionLabel: string;
  badgeClass: string;
  category: Exclude<CaseActivityCategory, 'all'>;
  categoryLabel: string;
  linkedItemLabel: string;
  cairoYMD: string;
  cairoDateDisplay: string;
  cairoWeekdayAr: string;
  cairoTimeWithSeconds: string;
  epochMs: number;
  safeChanges: AuditFieldDiff[];
  searchBlob: string;
}

export interface CaseActivityContextEntities {
  caseData: Case;
  caseSessions?: HearingSession[];
  linkedRecords?: RequestNoticeRecord[];
  agendaTickets?: AgendaTicket[];
}

export function isAuditLogForCase(
  log: AuditLog,
  ctx: CaseActivityContextEntities
): boolean {
  const caseId = ctx.caseData?.id;
  if (!caseId || !log) return false;

  // 1. Primary strict binding by explicit caseId
  if (typeof log.caseId === 'string' && log.caseId.trim() !== '') {
    return log.caseId.trim() === caseId;
  }

  // 2. Direct entityType === 'case' match
  if (log.entityType === 'case' && log.entityId) {
    return log.entityId === caseId;
  }

  // 3. Direct case_file match when entityId was stored as caseId
  if (log.entityType === 'case_file' && log.entityId === caseId) {
    return true;
  }

  // 4. Match historical logs linked via concrete child entity IDs
  const entityId = typeof log.entityId === 'string' ? log.entityId.trim() : '';
  if (!entityId) return false;

  if (ctx.caseSessions?.some((s) => s.id === entityId)) return true;
  if (ctx.caseData.files?.some((f) => f.id === entityId)) return true;

  const linkedRecs = ctx.linkedRecords || [];
  if (linkedRecs.some((r) => r.id === entityId)) return true;
  if (linkedRecs.some((r) => (r.attachments || []).some((a) => a.id === entityId))) return true;

  const linkedRecIds = new Set(linkedRecs.map((r) => r.id));
  if (
    ctx.agendaTickets?.some(
      (t) =>
        t.id === entityId &&
        ((t.linkedEntityType === 'case' && t.linkedEntityId === caseId) ||
          linkedRecIds.has(t.recordId))
    )
  ) {
    return true;
  }

  return false;
}

export function classifyCaseActivityCategory(
  log: AuditLog
): Exclude<CaseActivityCategory, 'all'> {
  const changeFields = (log.changes || []).map((c) => c.field || '').join(' ');
  const textBlob = `${log.details || ''} ${log.actionLabel || ''} ${log.entityLabel || ''} ${log.module || ''} ${changeFields}`;

  // 1. Finance
  if (
    log.actionType === 'collection' ||
    log.actionType === 'payout' ||
    log.actionType === 'expense' ||
    log.module === 'الأتعاب والمالية' ||
    /(totalFees|paidFees|remainingFees|payments|expenses)/.test(changeFields) ||
    /(سند قبض|أتعاب|مصروف قضائي|دفعة مالية)/.test(textBlob)
  ) {
    return 'finance';
  }

  // 2. Requests, Announcements, Warnings, and Agenda Tickets
  if (
    log.entityType === 'request_notice' ||
    log.entityType === 'agenda_ticket' ||
    log.module === 'الطلبات والإعلانات والإنذارات'
  ) {
    if (log.entityType === 'request_notice_attachment' || log.actionType === 'view') {
      return 'documents';
    }
    return 'requests_tickets';
  }

  // 3. Documents & previews
  if (
    log.entityType === 'case_file' ||
    log.entityType === 'request_notice_attachment' ||
    log.entityType === 'task_attachment' ||
    log.module === 'المستندات' ||
    log.actionType === 'view' ||
    /(^|\s)(files|filesAdded|filesRemoved)(\s|$)/.test(changeFields) ||
    /(مستند|مرفق|معاينة المستند)/.test(textBlob)
  ) {
    return 'documents';
  }

  // 4. Experts & Detention Renewals / Investigations
  if (
    /(detentionRenewal|investigationProcedure|expert|isReferredToExperts|isInvestigationActive|isReferredToCourt|investigationDefendantStatus)/.test(
      changeFields
    ) ||
    /(خبير|الخبراء|تجديد حبس|حبس احتياطي|الحبس الاحتياطي|إجراء تحقيق|محضر التحقيق|غرفة المشورة)/.test(textBlob)
  ) {
    return 'experts_detention';
  }

  // 5. Court Sessions & Decisions
  if (
    log.entityType === 'session' ||
    log.module === 'الجلسات والأجندة' ||
    /(^|\s)(nextHearingDate|nextHearingTime|noUpcomingHearing)(\s|$)/.test(changeFields) ||
    /(جلسة|قرار الجلسة|تأجيل)/.test(textBlob)
  ) {
    return 'sessions';
  }

  // 6. Notes & Tasks
  if (
    log.entityType === 'task' ||
    log.module === 'المهام' ||
    changeFields.includes('caseNotes') ||
    /(ملاحظة|مهمة|تكليف)/.test(textBlob)
  ) {
    return 'notes_tasks';
  }

  // 7. Default: Case Core Data & Parties
  return 'case_parties';
}

function getLinkedEntityBadge(log: AuditLog): string {
  if (log.entityLabel && log.entityLabel.trim()) return log.entityLabel.trim();
  switch (log.entityType) {
    case 'session':
      return 'جلسة قضائية';
    case 'request_notice':
      return 'طلب / إعلان / إنذار';
    case 'agenda_ticket':
      return 'تذكرة متابعة';
    case 'case_file':
    case 'request_notice_attachment':
    case 'task_attachment':
      return 'مستند';
    case 'task':
      return 'مهمة قانونية';
    case 'case':
      return 'ملف القضية';
    default:
      return log.module || 'إجراء مرتبط بالقضية';
  }
}

function formatArabicWeekday(isoOrDate?: string): string {
  if (!isoOrDate) return '';
  try {
    const d = new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('ar-EG', {
      timeZone: 'Africa/Cairo',
      weekday: 'long',
    });
  } catch {
    return '';
  }
}

function inferActionTypeFromLegacyTrail(actionText: string, detailsText: string): AuditActionType {
  const combined = `${actionText} ${detailsText}`;
  if (/سند قبض|تحصيل|دفعة/.test(combined)) return 'collection';
  if (/مصروف/.test(combined)) return 'expense';
  if (/حذف/.test(combined)) return 'delete';
  if (/أرشف/.test(combined)) return 'archive';
  if (/استعاد/.test(combined)) return 'restore';
  if (/مشارك|نسخ|تصدير/.test(combined)) return 'export';
  if (/معاين|اطلاع|عرض/.test(combined)) return 'view';
  if (/إضاف|إرفاق|رفع|جدول/.test(combined)) return 'add';
  return 'edit';
}

export function mergeAuditLogsWithSources(
  propLogs: AuditLog[] = [],
  scopedLogs: AuditLog[] = []
): AuditLog[] {
  const byId = new Map<string, AuditLog>();
  for (const log of propLogs || []) {
    if (log && log.id) byId.set(log.id, log);
  }
  for (const log of scopedLogs || []) {
    if (log && log.id) byId.set(log.id, log);
  }
  return Array.from(byId.values());
}

export function buildCaseActivityFeed(params: {
  caseData: Case;
  auditLogs?: AuditLog[];
  users?: User[];
  caseSessions?: HearingSession[];
  linkedRecords?: RequestNoticeRecord[];
  agendaTickets?: AgendaTicket[];
}): NormalizedCaseActivityItem[] {
  const {
    caseData,
    auditLogs = [],
    users = [],
    caseSessions = [],
    linkedRecords = [],
    agendaTickets = [],
  } = params;

  const userById = new Map<string, User>();
  const userByUsername = new Map<string, User>();
  for (const u of users) {
    if (u?.id) userById.set(u.id, u);
    if (u?.username) userByUsername.set(u.username.trim().toLowerCase(), u);
  }

  const matchedLogs = (auditLogs || []).filter((log) =>
    isAuditLogForCase(log, {
      caseData,
      caseSessions,
      linkedRecords,
      agendaTickets,
    })
  );

  const normalized: NormalizedCaseActivityItem[] = matchedLogs.map((log) => {
    const rawUserId = typeof log.userId === 'string' ? log.userId.trim() : '';
    const hasRealId = Boolean(rawUserId) && rawUserId !== 'system';
    const matchedUser = hasRealId
      ? userById.get(rawUserId)
      : log.username
      ? userByUsername.get(log.username.trim().toLowerCase())
      : undefined;

    const isGenericName =
      log.fullName === 'مستخدم النظام' || log.fullName === 'المستخدم الحالي';
    const actorName = (
      (!isGenericName && log.fullName ? log.fullName : matchedUser?.fullName) ||
      log.username ||
      'عضو مكتب'
    ).trim();
    const actorUsername = (log.username || matchedUser?.username || '').trim();
    const actorRoleLabel =
      (log.userTitle && log.userTitle.trim()) ||
      (log.userRole ? getRoleLabelAr(log.userRole) : '') ||
      matchedUser?.title ||
      getRoleLabelAr(matchedUser?.role);

    const parts = getAuditCairoParts(log.timestamp);
    const cairoYMD =
      log.cairoDate && /^\d{4}-\d{2}-\d{2}$/.test(log.cairoDate)
        ? log.cairoDate
        : parts.cairoDateYMD;
    const cairoDateDisplay = parts.dateDisplayAr || cairoYMD;
    const cairoTimeWithSeconds =
      log.cairoTime && log.cairoTime.trim() ? log.cairoTime.trim() : parts.timeWithSecondsAr;
    const cairoWeekdayAr = formatArabicWeekday(log.timestamp);

    const category = classifyCaseActivityCategory(log);
    const categoryLabel = CASE_ACTIVITY_CATEGORY_LABELS[category];
    const actionLabel = getActionTypeLabelAr(log.actionType, log.actionLabel);
    const badgeClass = getActionBadgeClass(log.actionType);
    const safeChanges = Array.isArray(log.changes)
      ? log.changes.map(sanitizeFieldDiff)
      : [];
    const linkedItemLabel = getLinkedEntityBadge(log);
    const actorKey = matchedUser?.id || (hasRealId ? rawUserId : actorUsername || actorName);

    const changesBlob = safeChanges.map((c) => `${c.label} ${c.before} ${c.after}`).join(' ');
    const searchBlob = [
      actorName,
      actorUsername,
      actorRoleLabel,
      actionLabel,
      categoryLabel,
      linkedItemLabel,
      log.details || '',
      log.deviceInfo || '',
      cairoYMD,
      cairoDateDisplay,
      cairoWeekdayAr,
      cairoTimeWithSeconds,
      changesBlob,
    ]
      .join(' ')
      .toLowerCase();

    return {
      id: log.id,
      source: 'auditLogs',
      raw: log,
      actorKey,
      actorId: matchedUser?.id || rawUserId || actorKey,
      actorName,
      actorUsername,
      actorRoleLabel,
      actionType: log.actionType,
      actionLabel,
      badgeClass,
      category,
      categoryLabel,
      linkedItemLabel,
      cairoYMD,
      cairoDateDisplay,
      cairoWeekdayAr,
      cairoTimeWithSeconds,
      epochMs: parts.epochMs,
      safeChanges,
      searchBlob,
    };
  });

  // Merge legacy in-case auditTrail entries ONLY if not already present in immutable auditLogs
  const legacyTrail: any[] = Array.isArray((caseData as any).auditTrail)
    ? (caseData as any).auditTrail
    : [];
  for (let i = 0; i < legacyTrail.length; i++) {
    const entry = legacyTrail[i];
    if (!entry || !entry.timestamp) continue;
    const parts = getAuditCairoParts(entry.timestamp);
    const alreadyInImmutable = normalized.some(
      (n) =>
        Math.abs(n.epochMs - parts.epochMs) <= 15000 &&
        ((entry.userId && n.actorId === entry.userId) ||
          (entry.fullName && n.actorName === entry.fullName))
    );
    if (alreadyInImmutable) continue;

    const actionType = inferActionTypeFromLegacyTrail(
      String(entry.action || ''),
      String(entry.details || '')
    );
    const rawUserId = typeof entry.userId === 'string' ? entry.userId.trim() : '';
    const matchedUser = rawUserId ? userById.get(rawUserId) : undefined;
    const actorName = String(
      matchedUser?.fullName || entry.fullName || entry.username || 'عضو مكتب'
    ).trim();
    const actorUsername = String(matchedUser?.username || entry.username || '').trim();
    const actorRoleLabel =
      matchedUser?.title || getRoleLabelAr(entry.userRole || matchedUser?.role);

    const syntheticRaw: AuditLog = {
      id: `legacy-trail-${caseData.id}-${i}-${parts.epochMs}`,
      userId: rawUserId || undefined,
      username: actorUsername || actorName,
      fullName: actorName,
      userRole: entry.userRole || matchedUser?.role,
      userTitle: matchedUser?.title,
      timestamp: entry.timestamp,
      cairoDate: parts.cairoDateYMD,
      cairoTime: parts.timeWithSecondsAr,
      deviceInfo: 'سجل تاريخي بملف القضية',
      actionType,
      actionLabel: String(entry.action || getActionTypeLabelAr(actionType)),
      module: 'القضايا',
      entityType: 'case',
      entityId: caseData.id,
      caseId: caseData.id,
      entityLabel: String(entry.action || 'إجراء بالملف'),
      details: String(entry.details || entry.action || 'إجراء مسجل بملف القضية'),
    };

    const category = classifyCaseActivityCategory(syntheticRaw);
    const categoryLabel = CASE_ACTIVITY_CATEGORY_LABELS[category];
    const cairoWeekdayAr = formatArabicWeekday(entry.timestamp);
    const actorKey = matchedUser?.id || rawUserId || actorUsername || actorName;

    normalized.push({
      id: syntheticRaw.id,
      source: 'legacyAuditTrail',
      raw: syntheticRaw,
      actorKey,
      actorId: matchedUser?.id || rawUserId || actorKey,
      actorName,
      actorUsername,
      actorRoleLabel,
      actionType,
      actionLabel: syntheticRaw.actionLabel || getActionTypeLabelAr(actionType),
      badgeClass: getActionBadgeClass(actionType),
      category,
      categoryLabel,
      linkedItemLabel: syntheticRaw.entityLabel || 'ملف القضية',
      cairoYMD: parts.cairoDateYMD,
      cairoDateDisplay: parts.dateDisplayAr,
      cairoWeekdayAr,
      cairoTimeWithSeconds: parts.timeWithSecondsAr,
      epochMs: parts.epochMs,
      safeChanges: [],
      searchBlob: [
        actorName,
        actorUsername,
        actorRoleLabel,
        syntheticRaw.actionLabel || '',
        categoryLabel,
        syntheticRaw.details,
        parts.cairoDateYMD,
        parts.dateDisplayAr,
        cairoWeekdayAr,
        parts.timeWithSecondsAr,
      ]
        .join(' ')
        .toLowerCase(),
    });
  }

  // Strictly sort newest to oldest
  normalized.sort((a, b) => {
    if (b.epochMs !== a.epochMs) return b.epochMs - a.epochMs;
    return b.id.localeCompare(a.id);
  });

  return normalized;
}
