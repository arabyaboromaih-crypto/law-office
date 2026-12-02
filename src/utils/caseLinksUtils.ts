import {
  AgendaTicket,
  RequestNoticeProcedureType,
  RequestNoticeRecord
} from '../types';

export interface AccomplishedWorkItem {
  id: string;
  label: string;
  date?: string;
  ticketStatus?: string;
}

export interface RecordAccomplishedSummary {
  workItems: AccomplishedWorkItem[];
  notesList: string[];
}

function getRecordSortTimestamp(record: RequestNoticeRecord): number {
  const candidates = [
    record.updatedAt,
    record.createdAt,
    record.submissionDate,
    record.bailiffDeliveryDate,
    record.issueDate
  ];
  for (const val of candidates) {
    if (!val) continue;
    const ms = new Date(val).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
}

function getTicketSortTimestamp(ticket: AgendaTicket): number {
  const candidates = [ticket.updatedAt, ticket.createdAt, ticket.followUpDate];
  for (const val of candidates) {
    if (!val) continue;
    const ms = new Date(val).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
}

/**
 * Strictly filters RequestNoticeRecord items linked exclusively to the specified caseId.
 * Never leaks records linked to other cases, clients, companies, or unlinked records.
 */
export function filterLinkedRequestsNoticesForCase(
  records: RequestNoticeRecord[] | undefined | null,
  caseId: string | undefined | null
): RequestNoticeRecord[] {
  const normalizedCaseId = String(caseId || '').trim();
  if (!normalizedCaseId || !Array.isArray(records) || records.length === 0) {
    return [];
  }

  return records
    .filter(
      (rec) =>
        Boolean(rec) &&
        rec.linkedEntityType === 'case' &&
        String(rec.linkedEntityId || '').trim() === normalizedCaseId
    )
    .sort((a, b) => getRecordSortTimestamp(b) - getRecordSortTimestamp(a));
}

/**
 * Strictly matches AgendaTicket records belonging to a specific RequestNoticeRecord ID.
 */
export function getAgendaTicketsForRecord(
  agendaTickets: AgendaTicket[] | undefined | null,
  recordId: string | undefined | null
): AgendaTicket[] {
  const normalizedRecordId = String(recordId || '').trim();
  if (!normalizedRecordId || !Array.isArray(agendaTickets) || agendaTickets.length === 0) {
    return [];
  }

  return agendaTickets
    .filter(
      (ticket) =>
        Boolean(ticket) &&
        String(ticket.recordId || '').trim() === normalizedRecordId
    )
    .sort((a, b) => getTicketSortTimestamp(b) - getTicketSortTimestamp(a));
}

/**
 * Extracts structured accomplishment entries ("ما تم إنجازه") and notes ("الملاحظات")
 * from a RequestNoticeRecord and its linked AgendaTickets.
 */
export function extractRecordAccomplishedSummary(
  record: RequestNoticeRecord,
  linkedTickets: AgendaTicket[]
): RecordAccomplishedSummary {
  const workItems: AccomplishedWorkItem[] = [];
  const notesSet = new Set<string>();

  if (record.notes && record.notes.trim()) {
    notesSet.add(record.notes.trim());
  }

  for (const ticket of linkedTickets) {
    if (ticket.followUpNotes && ticket.followUpNotes.trim()) {
      notesSet.add(ticket.followUpNotes.trim());
    }

    const parts: string[] = [];

    if (record.procedureType === 'طلب') {
      if (ticket.workCompleted && ticket.workCompleted.trim()) {
        parts.push(ticket.workCompleted.trim());
      } else if (ticket.status === 'تم التنفيذ' && ticket.followUpDetails?.trim()) {
        parts.push(ticket.followUpDetails.trim());
      }
    } else {
      if (ticket.receiptStatus && ticket.receiptStatus.trim()) {
        const receiptPart =
          ticket.receiptStatus === 'تم الاستلام' && ticket.announcementResult
            ? `${ticket.receiptStatus} — ${ticket.announcementResult}`
            : ticket.receiptStatus;
        parts.push(receiptPart);
      } else if (ticket.status === 'تم التنفيذ' && ticket.followUpDetails?.trim()) {
        parts.push(ticket.followUpDetails.trim());
      }
    }

    if (parts.length > 0) {
      workItems.push({
        id: ticket.id,
        label: parts.join(' | '),
        date: ticket.followUpDate || undefined,
        ticketStatus: ticket.status
      });
    }
  }

  return {
    workItems,
    notesList: Array.from(notesSet)
  };
}

export function getOpenRecordButtonLabel(
  procedureType: RequestNoticeProcedureType
): string {
  if (procedureType === 'طلب') return 'فتح الطلب';
  if (procedureType === 'إعلان') return 'فتح الإعلان';
  return 'فتح الإنذار';
}

export function getPrimaryRecordDateInfo(record: RequestNoticeRecord): {
  label: string;
  value: string;
} {
  if (record.procedureType === 'طلب') {
    if (record.submissionDate) {
      return { label: 'تاريخ التقديم', value: record.submissionDate };
    }
    return { label: 'تاريخ التحرير', value: record.issueDate || 'غير محدد' };
  }

  if (record.bailiffDeliveryDate) {
    return { label: 'تاريخ التسليم للمحضرين', value: record.bailiffDeliveryDate };
  }
  return { label: 'تاريخ التحرير', value: record.issueDate || 'غير محدد' };
}
