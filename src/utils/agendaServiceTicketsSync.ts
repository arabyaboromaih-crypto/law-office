/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ServiceTicket, ServiceTicketPostponementRecord, ServiceTicketStatus } from '../types';
import { getTodayDateString } from './hearingSync';

export type AgendaFilterCategory =
  | 'all'
  | 'detention'
  | 'expert'
  | 'regular'
  | 'requests_followup'
  | 'service_tickets';

export function isServiceTicketPostponedStatus(status?: string | null): boolean {
  return status === 'تم التأجيل' || status === 'مؤجلة';
}

export function sanitizeServiceTicketPostponementHistory(
  history?: ServiceTicketPostponementRecord[] | null
): ServiceTicketPostponementRecord[] {
  if (!Array.isArray(history) || history.length === 0) return [];
  const seen = new Set<string>();
  const cleaned: ServiceTicketPostponementRecord[] = [];
  for (const item of history) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || `post_${cleaned.length}_${item.postponedAt || ''}`).trim();
    if (!id || seen.has(id)) continue;
    const newDate = normalizeServiceTicketDate(item.newDate) || String(item.newDate || '').trim();
    if (!newDate) continue;
    seen.add(id);
    cleaned.push({
      id: id.slice(0, 128),
      previousDate: normalizeServiceTicketDate(item.previousDate) || String(item.previousDate || '').trim(),
      previousTime: String(item.previousTime || '').trim().slice(0, 20),
      newDate: newDate.slice(0, 30),
      newTime: String(item.newTime || '').trim().slice(0, 20),
      postponedAt: String(item.postponedAt || '').trim().slice(0, 80),
      postponedById: String(item.postponedById || '').trim().slice(0, 150),
      postponedByName: String(item.postponedByName || '').trim().slice(0, 300),
      reason: String(item.reason || '').trim().slice(0, 500)
    });
  }
  return cleaned.slice(-100);
}

export function buildExecutedServiceTicketUpdate(
  ticket: ServiceTicket,
  actingUser?: { id?: string; fullName?: string } | null
): ServiceTicket {
  const nowIso = new Date().toISOString();
  const todayCairo = getTodayDateString();
  return {
    ...ticket,
    status: 'تم التنفيذ',
    executedDate: todayCairo,
    executedAt: nowIso,
    updatedAt: nowIso,
    updatedById: actingUser?.id || ticket.updatedById || '',
    updatedByName: actingUser?.fullName || ticket.updatedByName || ''
  };
}

export function buildPostponedServiceTicketUpdate(
  ticket: ServiceTicket,
  params: {
    newDate: string;
    newTime?: string;
    reason?: string;
    actingUser?: { id?: string; fullName?: string } | null;
  }
): ServiceTicket {
  const normalizedNewDate = normalizeServiceTicketDate(params.newDate);
  if (!normalizedNewDate) {
    throw new Error('يرجى تحديد الموعد الجديد للتنفيذ.');
  }

  const nowIso = new Date().toISOString();
  const previousDate =
    normalizeServiceTicketDate(ticket.executionDate) || String(ticket.executionDate || '').trim();
  const previousTime = String(ticket.executionTime || '').trim();
  const resolvedNewTime =
    params.newTime !== undefined ? String(params.newTime || '').trim() : previousTime;
  const existingHistory = sanitizeServiceTicketPostponementHistory(ticket.postponementHistory);

  const entry: ServiceTicketPostponementRecord = {
    id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    previousDate,
    previousTime,
    newDate: normalizedNewDate,
    newTime: resolvedNewTime,
    postponedAt: nowIso,
    postponedById: params.actingUser?.id || '',
    postponedByName: params.actingUser?.fullName || '',
    reason: String(params.reason || '').trim()
  };

  return {
    ...ticket,
    status: 'تم التأجيل',
    executionDate: normalizedNewDate,
    executionTime: resolvedNewTime,
    previousExecutionDate: previousDate || ticket.previousExecutionDate || '',
    postponementHistory: [...existingHistory, entry].slice(-100),
    updatedAt: nowIso,
    updatedById: params.actingUser?.id || ticket.updatedById || '',
    updatedByName: params.actingUser?.fullName || ticket.updatedByName || ''
  };
}

function convertArabicIndicDigits(value: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const easternArabic = '۰۱۲۳۴۵۶۷۸۹';
  return value.replace(/[٠-٩۰-۹]/g, (ch) => {
    const idx1 = arabicIndic.indexOf(ch);
    if (idx1 !== -1) return String(idx1);
    const idx2 = easternArabic.indexOf(ch);
    if (idx2 !== -1) return String(idx2);
    return ch;
  });
}

/**
 * Normalizes a ServiceTicket's executionDate to canonical YYYY-MM-DD so date matching
 * across Agenda views (daily / weekly / monthly / yearly) is deterministic.
 */
export function normalizeServiceTicketDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  const cleaned = convertArabicIndicDigits(String(dateStr)).trim();
  if (!cleaned) return '';

  // Direct ISO prefix YYYY-MM-DD (or YYYY-M-D)
  const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Day-first DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  return cleaned;
}

/**
 * Deduplicates service tickets strictly by each ticket's independent `id`,
 * preferring the most recently updated entry when overlapping updates occur.
 */
export function deduplicateServiceTickets(
  tickets: ServiceTicket[] | undefined | null
): ServiceTicket[] {
  if (!Array.isArray(tickets) || tickets.length === 0) return [];
  const byId = new Map<string, ServiceTicket>();

  for (const ticket of tickets) {
    if (!ticket || !ticket.id) continue;
    const normalizedDate = normalizeServiceTicketDate(ticket.executionDate);
    const normalizedTicket: ServiceTicket =
      normalizedDate !== (ticket.executionDate || '')
        ? { ...ticket, executionDate: normalizedDate }
        : ticket;

    const existing = byId.get(ticket.id);
    if (!existing) {
      byId.set(ticket.id, normalizedTicket);
      continue;
    }

    const existingStamp = existing.updatedAt || existing.createdAt || '';
    const incomingStamp = normalizedTicket.updatedAt || normalizedTicket.createdAt || '';
    if (incomingStamp >= existingStamp) {
      byId.set(ticket.id, normalizedTicket);
    }
  }

  return Array.from(byId.values());
}

/**
 * Filters and sorts service tickets for display inside AgendaPanel under the
 * independent "التذاكر" category without ever creating or modifying HearingSession records.
 */
export function filterServiceTicketsForAgenda(
  tickets: ServiceTicket[] | undefined | null,
  options: {
    filterCategory: AgendaFilterCategory;
    searchQuery?: string;
    filterLawyer?: string;
    statusFilter?: 'all' | ServiceTicketStatus;
  }
): ServiceTicket[] {
  const {
    filterCategory,
    searchQuery = '',
    filterLawyer = 'الكل',
    statusFilter = 'all'
  } = options;

  if (
    filterCategory === 'detention' ||
    filterCategory === 'expert' ||
    filterCategory === 'regular' ||
    filterCategory === 'requests_followup'
  ) {
    return [];
  }

  const uniqueTickets = deduplicateServiceTickets(tickets);
  const q = convertArabicIndicDigits(searchQuery).toLowerCase().trim();

  return uniqueTickets
    .filter((ticket) => {
      if (statusFilter !== 'all') {
        if (isServiceTicketPostponedStatus(statusFilter)) {
          if (!isServiceTicketPostponedStatus(ticket.status)) return false;
        } else if (ticket.status !== statusFilter) {
          return false;
        }
      }

      if (filterLawyer && filterLawyer !== 'الكل') {
        if (ticket.assigneeId !== filterLawyer) {
          return false;
        }
      }

      if (!q) return true;

      const blob = convertArabicIndicDigits(
        [
          ticket.id,
          ticket.ticketNumber,
          ticket.ticketType,
          ticket.ticketTypeCategory,
          ticket.customTicketType,
          ticket.title,
          ticket.competentAuthority,
          ticket.assigneeName,
          ticket.assigneeTitle,
          ticket.linkedEntityName,
          ticket.linkedEntitySubLabel,
          ticket.details,
          ticket.notes,
          ticket.status,
          ticket.executionDate,
          ticket.executionTime,
          ticket.executedDate,
          ticket.previousExecutionDate
        ]
          .filter(Boolean)
          .join(' ')
      ).toLowerCase();

      return blob.includes(q);
    })
    .sort((a, b) => {
      const dateA = normalizeServiceTicketDate(a.executionDate) || '9999-99-99';
      const dateB = normalizeServiceTicketDate(b.executionDate) || '9999-99-99';
      const dateCmp = dateA.localeCompare(dateB);
      if (dateCmp !== 0) return dateCmp;

      const timeA = String(a.executionTime || '99:99').trim();
      const timeB = String(b.executionTime || '99:99').trim();
      const timeCmp = timeA.localeCompare(timeB);
      if (timeCmp !== 0) return timeCmp;

      return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
    });
}

export function getServiceTicketsForDate(
  tickets: ServiceTicket[] | undefined | null,
  dateStr: string
): ServiceTicket[] {
  const targetDate = normalizeServiceTicketDate(dateStr);
  if (!targetDate || !Array.isArray(tickets) || tickets.length === 0) return [];
  return tickets.filter(
    (ticket) => normalizeServiceTicketDate(ticket.executionDate) === targetDate
  );
}

export function formatServiceTicketTimeAr(timeStr?: string): string {
  const clean = convertArabicIndicDigits(String(timeStr || '')).trim();
  if (!clean) return '';
  const match = clean.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return clean;
  const h = parseInt(match[1], 10);
  const m = match[2];
  if (!Number.isFinite(h)) return clean;
  const period = h >= 12 ? 'م' : 'ص';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${m} ${period}`;
}

export function getServiceTicketAgendaStatusMeta(status: ServiceTicketStatus | string): {
  badgeClass: string;
  cardAccent: string;
  chipClass: string;
} {
  switch (status) {
    case 'تم التنفيذ':
      return {
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        cardAccent: 'bg-emerald-50/35 border-emerald-200 hover:border-emerald-300',
        chipClass: 'bg-emerald-100 hover:bg-emerald-200 text-emerald-950 border-emerald-300'
      };
    case 'تم الحجز':
      return {
        badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
        cardAccent: 'bg-sky-50/35 border-sky-200 hover:border-sky-400',
        chipClass: 'bg-sky-100 hover:bg-sky-200 text-sky-950 border-sky-300'
      };
    case 'قيد التنفيذ':
      return {
        badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
        cardAccent: 'bg-white border-sky-200 hover:border-blue-400',
        chipClass: 'bg-blue-100 hover:bg-blue-200 text-blue-950 border-blue-300'
      };
    case 'مؤجلة':
    case 'تم التأجيل':
      return {
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
        cardAccent: 'bg-amber-50/30 border-amber-200 hover:border-amber-400',
        chipClass: 'bg-amber-100 hover:bg-amber-200 text-amber-950 border-amber-300'
      };
    case 'ملغاة':
      return {
        badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
        cardAccent: 'bg-rose-50/25 border-rose-200 opacity-85',
        chipClass: 'bg-rose-100 hover:bg-rose-200 text-rose-950 border-rose-300'
      };
    default:
      return {
        badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
        cardAccent: 'bg-white border-sky-200 hover:border-sky-400',
        chipClass: 'bg-violet-100 hover:bg-violet-200 text-violet-950 border-violet-300'
      };
  }
}
