/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ScrollText,
  FileText,
  Megaphone,
  AlertTriangle,
  Plus,
  Search,
  Filter,
  RotateCcw,
  Calendar,
  CheckCircle2,
  AlertCircle,
  X,
  Edit3,
  Link2,
  Briefcase,
  User as UserIcon,
  Building2,
  Save,
  Paperclip,
  Upload,
  Eye,
  Download,
  ExternalLink,
  Trash2,
  File as FileIcon,
  Image as ImageIcon,
  Loader2,
  BookmarkCheck,
  Clock,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Ticket
} from 'lucide-react';
import {
  AgendaTicket,
  AgendaTicketAnnouncementResult,
  AgendaTicketReceiptStatus,
  AgendaTicketStatus,
  BailiffProcedureStatus,
  Case,
  Client,
  Company,
  RequestNoticeAttachment,
  RequestNoticeLinkedEntityType,
  RequestNoticeProcedureType,
  RequestNoticeRecord,
  RequestNoticeTabKey,
  RequestProcedureStatus,
  ServiceTicket,
  User
} from '../types';
import { BaseModal, FormCard, FormField, FormGrid, PrimaryButton, SecondaryButton } from './FormComponents';
import DocumentViewerModal from './DocumentViewerModal';
import ServiceTicketsTab from './ServiceTicketsTab';
import { useBackHandler } from '../utils/navigationManager';
import {
  DeleteRequestNoticeResult,
  fetchRequestNoticeById,
  normalizeRequestNoticeComparable,
  sanitizeRequestNoticeAttachments
} from '../services/dbSync';
import {
  REQUEST_NOTICE_ALLOWED_EXTENSIONS,
  downloadFile,
  getFileFromIndexedDB,
  getProxiedUrl,
  uploadAndVerifyRequestNoticeFile,
  verifyStoredR2File
} from '../utils/fileStorage';
import { recordUserActivity } from '../utils/activityLogger';

export type RequestsSectionTab = RequestNoticeTabKey | 'tickets';

interface RequestsNoticesPanelProps {
  records: RequestNoticeRecord[];
  agendaTickets?: AgendaTicket[];
  serviceTickets?: ServiceTicket[];
  cases: Case[];
  clients: Client[];
  companies: Company[];
  users?: User[];
  currentUser: User | null;
  onSaveRecord: (record: RequestNoticeRecord, isEdit: boolean) => Promise<RequestNoticeRecord>;
  onDeleteRecord?: (
    recordId: string,
    expectedProcedureType?: RequestNoticeProcedureType
  ) => Promise<DeleteRequestNoticeResult | void>;
  onSaveServiceTicket?: (ticket: ServiceTicket, isEdit: boolean) => Promise<ServiceTicket>;
  onDeleteServiceTicket?: (ticketId: string) => Promise<void>;
  onSaveAgendaTicket?: (ticket: AgendaTicket, isEdit: boolean) => Promise<AgendaTicket>;
  onUpdateAgendaTicketStatus?: (params: {
    ticketId: string;
    recordId: string;
    status: AgendaTicketStatus;
  }) => Promise<AgendaTicket>;
  onDeleteAgendaTicket?: (params: {
    ticketId: string;
    recordId: string;
  }) => Promise<void>;
  onUpdateAttachments?: (
    recordId: string,
    procedureType: 'طلب' | 'إنذار',
    attachments: RequestNoticeAttachment[]
  ) => Promise<RequestNoticeRecord>;
  isRecordsLoaded?: boolean;
  isServiceTicketsLoaded?: boolean;
  initialRecordToOpen?: {
    recordId: string;
    procedureType?: RequestNoticeProcedureType;
  } | null;
  onClearInitialRecordToOpen?: () => void;
  initialServiceTicketToOpen?: string | null;
  onClearInitialServiceTicketToOpen?: () => void;
}

interface TabFilterState {
  searchQuery: string;
  statusFilter: string;
  linkTypeFilter: string;
  dateFilter: string;
}

interface TabConfig {
  id: RequestsSectionTab;
  procedureType: RequestNoticeProcedureType;
  label: string;
  shortLabel: string;
  addButtonLabel: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  searchPlaceholder: string;
  emptyTitle: string;
  emptySubtitle: string;
  statuses: string[];
  defaultStatus: string;
  refLabel: string;
}

const REQUEST_STATUSES: RequestProcedureStatus[] = [
  'قيد الإعداد',
  'تم التقديم',
  'تم القبول',
  'تم الرفض',
  'تم الفصل فيه'
];

const BAILIFF_STATUSES: BailiffProcedureStatus[] = [
  'ما زال بقلم المحضرين',
  'تم الاستلام',
  'تم الإعلان',
  'لم يتم الإعلان'
];

const AGENDA_TICKET_STATUSES: AgendaTicketStatus[] = [
  'قيد المتابعة',
  'تم التنفيذ',
  'تم الإلغاء'
];

interface ExtraFollowUpDraft {
  key: string;
  followUpDate: string;
  title: string;
  followUpDetails: string;
}

interface AgendaTicketDraft {
  enabled: boolean;
  editingTicketId: string | null;
  title: string;
  followUpDate: string;
  followUpDetails: string;
  status: AgendaTicketStatus;
  workCompleted: string;
  receiptStatus: AgendaTicketReceiptStatus;
  announcementResult: AgendaTicketAnnouncementResult;
  followUpNotes: string;
  extraFollowUps: ExtraFollowUpDraft[];
}

function createInitialTicketDraft(): AgendaTicketDraft {
  return {
    enabled: false,
    editingTicketId: null,
    title: '',
    followUpDate: getTodayCairoDate(),
    followUpDetails: '',
    status: 'قيد المتابعة',
    workCompleted: '',
    receiptStatus: '',
    announcementResult: '',
    followUpNotes: '',
    extraFollowUps: []
  };
}

function getReceiptBadgeClasses(receiptStatus?: AgendaTicketReceiptStatus | string): string {
  if (receiptStatus === 'تم الاستلام') return 'bg-sky-50 text-sky-800 border-sky-200';
  if (receiptStatus === 'لم يتم الاستلام') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

function getAnnouncementResultBadgeClasses(
  announcementResult?: AgendaTicketAnnouncementResult | string
): string {
  if (announcementResult === 'تم الإعلان') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (announcementResult === 'لم يتم الإعلان') return 'bg-rose-50 text-rose-800 border-rose-200';
  return 'bg-amber-50/70 text-amber-800 border-amber-200';
}

function getTicketStatusBadgeClasses(status: AgendaTicketStatus | string): string {
  switch (status) {
    case 'تم التنفيذ':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'تم الإلغاء':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-teal-50 text-teal-800 border-teal-300';
  }
}

const INITIAL_FILTER_STATE: TabFilterState = {
  searchQuery: '',
  statusFilter: 'الكل',
  linkTypeFilter: 'الكل',
  dateFilter: ''
};

const TAB_CONFIGS: Record<RequestNoticeTabKey, TabConfig> = {
  requests: {
    id: 'requests',
    procedureType: 'طلب',
    label: 'الطلبات',
    shortLabel: 'الطلبات',
    addButtonLabel: 'إضافة طلب جديد',
    description: 'سجل الطلبات القضائية والإدارية المقدمة للجهات والمحاكم المختصة',
    icon: FileText,
    searchPlaceholder: 'ابحث في الطلبات (رقم الطلب، الموضوع، الجهة، العنصر المرتبط)...',
    emptyTitle: 'لا توجد طلبات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'اضغط على زر «إضافة طلب جديد» لتسجيل أول طلب وربطه بالقضية أو الموكل أو الشركة.',
    statuses: REQUEST_STATUSES,
    defaultStatus: 'قيد الإعداد',
    refLabel: 'رقم الطلب'
  },
  announcements: {
    id: 'announcements',
    procedureType: 'إعلان',
    label: 'الإعلانات',
    shortLabel: 'الإعلانات',
    addButtonLabel: 'إضافة إعلان جديد',
    description: 'متابعة الإعلانات القضائية وإعلانات صحف الدعاوى والأحكام عبر قلم المحضرين',
    icon: Megaphone,
    searchPlaceholder: 'ابحث في الإعلانات (رقم الإعلان، الموضوع، قلم المحضرين، المحضر)...',
    emptyTitle: 'لا توجد إعلانات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'اضغط على زر «إضافة إعلان جديد» لتسجيل إعلان جديد ومتابعة تسليمه لقلم المحضرين.',
    statuses: BAILIFF_STATUSES,
    defaultStatus: 'ما زال بقلم المحضرين',
    refLabel: 'رقم الإعلان'
  },
  warnings: {
    id: 'warnings',
    procedureType: 'إنذار',
    label: 'الإنذارات',
    shortLabel: 'الإنذارات',
    addButtonLabel: 'إضافة إنذار جديد',
    description: 'سجل الإنذارات الرسمية على يد محضر ومهل التنفيذ القانونية المقررة',
    icon: AlertTriangle,
    searchPlaceholder: 'ابحث في الإنذارات (رقم الإنذار، الموضوع، قلم المحضرين، العنوان)...',
    emptyTitle: 'لا توجد إنذارات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'اضغط على زر «إضافة إنذار جديد» لتسجيل إنذار رسمي وربطه بالقضية أو الموكل أو الشركة.',
    statuses: BAILIFF_STATUSES,
    defaultStatus: 'ما زال بقلم المحضرين',
    refLabel: 'رقم الإنذار'
  }
};

const TAB_ORDER: RequestsSectionTab[] = ['requests', 'announcements', 'warnings', 'tickets'];

const PROCEDURE_TYPE_TO_TAB: Record<RequestNoticeProcedureType, RequestNoticeTabKey> = {
  'طلب': 'requests',
  'إعلان': 'announcements',
  'إنذار': 'warnings'
};

const LINK_TYPE_LABELS: Record<RequestNoticeLinkedEntityType, string> = {
  '': 'بدون ارتباط',
  case: 'قضية',
  client: 'موكل',
  company: 'شركة'
};

function getTodayCairoDate(): string {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function getRecordTabKey(record: RequestNoticeRecord): RequestNoticeTabKey {
  if (record.tabKey && TAB_CONFIGS[record.tabKey]) {
    return record.tabKey;
  }
  return PROCEDURE_TYPE_TO_TAB[record.procedureType] || 'requests';
}

function getStatusBadgeClasses(status: string): string {
  switch (status) {
    case 'تم القبول':
    case 'تم الإعلان':
    case 'تم الفصل فيه':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'تم الرفض':
    case 'لم يتم الإعلان':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'تم التقديم':
    case 'تم الاستلام':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    default:
      return 'bg-amber-50 text-amber-800 border-amber-200';
  }
}

function getScopedRecordAttachments(record: RequestNoticeRecord): RequestNoticeAttachment[] {
  if (record.procedureType === 'إعلان' || !Array.isArray(record.attachments)) {
    return [];
  }
  const seen = new Set<string>();
  const scoped: RequestNoticeAttachment[] = [];
  for (const att of record.attachments) {
    if (!att || !att.id || seen.has(att.id)) continue;
    const url = String(att.downloadURL || att.fileUrl || '').trim();
    if (!url || url === '#') continue;
    if (att.recordId && att.recordId !== record.id) continue;
    if (att.procedureType && att.procedureType !== record.procedureType) continue;
    seen.add(att.id);
    scoped.push({
      ...att,
      recordId: record.id,
      procedureType: record.procedureType,
      fileUrl: url,
      downloadURL: url
    });
  }
  return scoped;
}

function getAttachmentTypeBadge(type: RequestNoticeAttachment['type']): {
  label: string;
  badgeClass: string;
} {
  switch (type) {
    case 'pdf':
      return { label: 'PDF', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'word':
      return { label: 'Word', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' };
    default:
      return { label: 'صورة', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
}

function getAttachmentOpenHref(att: RequestNoticeAttachment): string {
  const raw = String(att.downloadURL || att.fileUrl || att.storagePath || '').trim();
  if (!raw || raw === '#') return '#';
  const proxied = getProxiedUrl(raw);
  if (!proxied) return raw;
  if (proxied.startsWith('/api/proxy')) {
    const safeName = encodeURIComponent(att.name || 'document');
    return proxied.includes('?') ? `${proxied}&filename=${safeName}` : `${proxied}?filename=${safeName}`;
  }
  return proxied;
}

interface SharedLinkedFields {
  referenceNumber: string;
  issueDate: string;
  subject: string;
  description: string;
  notes: string;
  linkedEntityType: RequestNoticeLinkedEntityType;
  linkedEntityId: string;
  linkedEntityName: string;
  linkedEntitySubLabel: string;
}

interface RequestFormState extends SharedLinkedFields {
  submittedAuthority: string;
  submissionDate: string;
  requestStatus: RequestProcedureStatus | string;
}

interface AnnouncementFormState extends SharedLinkedFields {
  bailiffDeliveryDate: string;
  bailiffOffice: string;
  bailiffName: string;
  serviceAddress: string;
  bailiffStatus: BailiffProcedureStatus | string;
}

interface WarningFormState extends SharedLinkedFields {
  bailiffDeliveryDate: string;
  bailiffOffice: string;
  bailiffName: string;
  serviceAddress: string;
  bailiffStatus: BailiffProcedureStatus | string;
}

function createInitialRequestFormState(): RequestFormState {
  return {
    referenceNumber: '',
    issueDate: getTodayCairoDate(),
    subject: '',
    description: '',
    notes: '',
    linkedEntityType: '',
    linkedEntityId: '',
    linkedEntityName: '',
    linkedEntitySubLabel: '',
    submittedAuthority: '',
    submissionDate: '',
    requestStatus: 'قيد الإعداد'
  };
}

function createRequestFormStateFromRecord(record: RequestNoticeRecord): RequestFormState {
  return {
    referenceNumber: record.referenceNumber || '',
    issueDate: record.issueDate || getTodayCairoDate(),
    subject: record.subject || '',
    description: record.description || '',
    notes: record.notes || '',
    linkedEntityType: record.linkedEntityType || '',
    linkedEntityId: record.linkedEntityId || '',
    linkedEntityName: record.linkedEntityName || '',
    linkedEntitySubLabel: record.linkedEntitySubLabel || '',
    submittedAuthority: record.submittedAuthority || '',
    submissionDate: record.submissionDate || '',
    requestStatus: record.requestStatus || record.status || 'قيد الإعداد'
  };
}

function createInitialAnnouncementFormState(): AnnouncementFormState {
  return {
    referenceNumber: '',
    issueDate: getTodayCairoDate(),
    subject: '',
    description: '',
    notes: '',
    linkedEntityType: '',
    linkedEntityId: '',
    linkedEntityName: '',
    linkedEntitySubLabel: '',
    bailiffDeliveryDate: '',
    bailiffOffice: '',
    bailiffName: '',
    serviceAddress: '',
    bailiffStatus: 'ما زال بقلم المحضرين'
  };
}

function createAnnouncementFormStateFromRecord(record: RequestNoticeRecord): AnnouncementFormState {
  return {
    referenceNumber: record.referenceNumber || '',
    issueDate: record.issueDate || getTodayCairoDate(),
    subject: record.subject || '',
    description: record.description || '',
    notes: record.notes || '',
    linkedEntityType: record.linkedEntityType || '',
    linkedEntityId: record.linkedEntityId || '',
    linkedEntityName: record.linkedEntityName || '',
    linkedEntitySubLabel: record.linkedEntitySubLabel || '',
    bailiffDeliveryDate: record.bailiffDeliveryDate || '',
    bailiffOffice: record.bailiffOffice || '',
    bailiffName: record.bailiffName || '',
    serviceAddress: record.serviceAddress || '',
    bailiffStatus: record.bailiffStatus || record.status || 'ما زال بقلم المحضرين'
  };
}

function createInitialWarningFormState(): WarningFormState {
  return {
    referenceNumber: '',
    issueDate: getTodayCairoDate(),
    subject: '',
    description: '',
    notes: '',
    linkedEntityType: '',
    linkedEntityId: '',
    linkedEntityName: '',
    linkedEntitySubLabel: '',
    bailiffDeliveryDate: '',
    bailiffOffice: '',
    bailiffName: '',
    serviceAddress: '',
    bailiffStatus: 'ما زال بقلم المحضرين'
  };
}

function createWarningFormStateFromRecord(record: RequestNoticeRecord): WarningFormState {
  return {
    referenceNumber: record.referenceNumber || '',
    issueDate: record.issueDate || getTodayCairoDate(),
    subject: record.subject || '',
    description: record.description || '',
    notes: record.notes || '',
    linkedEntityType: record.linkedEntityType || '',
    linkedEntityId: record.linkedEntityId || '',
    linkedEntityName: record.linkedEntityName || '',
    linkedEntitySubLabel: record.linkedEntitySubLabel || '',
    bailiffDeliveryDate: record.bailiffDeliveryDate || '',
    bailiffOffice: record.bailiffOffice || '',
    bailiffName: record.bailiffName || '',
    serviceAddress: record.serviceAddress || '',
    bailiffStatus: record.bailiffStatus || record.status || 'ما زال بقلم المحضرين'
  };
}

export default function RequestsNoticesPanel({
  records,
  agendaTickets = [],
  serviceTickets = [],
  cases,
  clients,
  companies,
  users = [],
  currentUser,
  onSaveRecord,
  onDeleteRecord,
  onSaveServiceTicket,
  onDeleteServiceTicket,
  onSaveAgendaTicket,
  onUpdateAgendaTicketStatus,
  onDeleteAgendaTicket,
  onUpdateAttachments,
  isRecordsLoaded = true,
  isServiceTicketsLoaded = true,
  initialRecordToOpen = null,
  onClearInitialRecordToOpen,
  initialServiceTicketToOpen = null,
  onClearInitialServiceTicketToOpen
}: RequestsNoticesPanelProps) {
  const [activeTab, setActiveTab] = useState<RequestsSectionTab>('requests');
  const [ticketAddTrigger, setTicketAddTrigger] = useState(0);

  // Independent filter & search state for each Requests/Announcements/Warnings tab
  const [filtersByTab, setFiltersByTab] = useState<Record<RequestNoticeTabKey, TabFilterState>>({
    requests: { ...INITIAL_FILTER_STATE },
    announcements: { ...INITIAL_FILTER_STATE },
    warnings: { ...INITIAL_FILTER_STATE }
  });

  // Separate Active Form Modal per section (requests | announcements | warnings)
  const [activeFormModal, setActiveFormModal] = useState<RequestNoticeTabKey | null>(null);
  const [editingRecord, setEditingRecord] = useState<RequestNoticeRecord | null>(null);
  const [formRecordId, setFormRecordId] = useState<string>('');

  // Independent form state for each section
  const [requestFormState, setRequestFormState] = useState<RequestFormState>(
    createInitialRequestFormState
  );
  const [announcementFormState, setAnnouncementFormState] = useState<AnnouncementFormState>(
    createInitialAnnouncementFormState
  );
  const [warningFormState, setWarningFormState] = useState<WarningFormState>(
    createInitialWarningFormState
  );

  // Independent attachments state per section supporting documents ('طلب' & 'إنذار' ONLY)
  const [requestAttachments, setRequestAttachments] = useState<RequestNoticeAttachment[]>([]);
  const [warningAttachments, setWarningAttachments] = useState<RequestNoticeAttachment[]>([]);

  // Agenda Ticket Draft inside active modal (optional per add/edit)
  const [ticketDraft, setTicketDraft] = useState<AgendaTicketDraft>(createInitialTicketDraft);
  const [updatingTicketId, setUpdatingTicketId] = useState<string | null>(null);
  const [ticketInlineMessage, setTicketInlineMessage] = useState<string | null>(null);

  const [entitySearchQuery, setEntitySearchQuery] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isSubmittingRef = useRef(false);
  const tableScrollRef = useRef<HTMLDivElement>(null);

  const logRequestNoticeAttachmentAccess = (
    att: RequestNoticeAttachment,
    mode: 'فتح' | 'تنزيل'
  ) => {
    if (!currentUser) return;
    const parentRecord = records.find((r) => r.id === att.recordId) || editingRecord;
    const linkedCaseId =
      parentRecord?.linkedEntityType === 'case' && parentRecord?.linkedEntityId
        ? parentRecord.linkedEntityId
        : undefined;
    recordUserActivity(
      currentUser,
      mode === 'تنزيل' ? 'export' : 'view',
      `${mode} مرفق (${att.name})${parentRecord ? ` في ${parentRecord.procedureType} رقم ${parentRecord.referenceNumber}` : ''}`,
      {
        module: 'الطلبات والإعلانات والإنذارات',
        actionLabel: mode === 'تنزيل' ? 'تنزيل مرفق طلب/إنذار' : 'فتح مرفق طلب/إنذار',
        entityType: 'request_notice_attachment',
        entityId: att.id,
        entityLabel: parentRecord
          ? `${att.name} (${parentRecord.procedureType} رقم ${parentRecord.referenceNumber})`
          : att.name,
        ...(linkedCaseId ? { caseId: linkedCaseId } : {}),
        dedupeKey: `${mode}-rn-att-${currentUser.id}-${att.id}`
      }
    ).catch(() => {});
  };

  const scrollTableHorizontally = (direction: 'right' | 'left') => {
    const el = tableScrollRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.55));
    el.scrollBy({
      left: direction === 'right' ? step : -step,
      behavior: 'smooth'
    });
  };

  // Scoped Form Upload Status
  const [isUploadingFormFiles, setIsUploadingFormFiles] = useState(false);
  const [formUploadError, setFormUploadError] = useState<string | null>(null);
  const [formUploadSuccess, setFormUploadSuccess] = useState<string | null>(null);
  const requestFormFileInputRef = useRef<HTMLInputElement>(null);
  const warningFormFileInputRef = useRef<HTMLInputElement>(null);

  // Dedicated Documents Management Modal State (for saved requests / warnings)
  const [docsModalRecordId, setDocsModalRecordId] = useState<string | null>(null);
  const [isUploadingDocsModal, setIsUploadingDocsModal] = useState(false);
  const [isUpdatingDocsModal, setIsUpdatingDocsModal] = useState(false);
  const [docsModalError, setDocsModalError] = useState<string | null>(null);
  const [docsModalSuccess, setDocsModalSuccess] = useState<string | null>(null);
  const docsModalFileInputRef = useRef<HTMLInputElement>(null);

  // Non-blocking per-attachment R2 verification & single-attachment re-upload state
  const [attachmentVerificationMap, setAttachmentVerificationMap] = useState<
    Record<string, { status: 'checking' | 'verified' | 'warning'; message?: string }>
  >({});
  const [reuploadingAttachmentTarget, setReuploadingAttachmentTarget] = useState<{
    attachmentId: string;
    recordId: string;
    procedureType: 'طلب' | 'إنذار';
    source: 'form' | 'docs_modal' | 'details';
  } | null>(null);
  const reuploadFileInputRef = useRef<HTMLInputElement>(null);

  // Document Preview Modal State
  const [previewAttachment, setPreviewAttachment] = useState<RequestNoticeAttachment | null>(null);

  // Confirmed database save success banner (shown ONLY after confirmed Firestore save)
  const [confirmedSuccessMessage, setConfirmedSuccessMessage] = useState<string | null>(null);
  const [deepLinkError, setDeepLinkError] = useState<string | null>(null);

  // Record Details Modal State
  const [detailsRecordId, setDetailsRecordId] = useState<string | null>(null);
  const [deepLinkedFallbackRecord, setDeepLinkedFallbackRecord] = useState<RequestNoticeRecord | null>(null);

  // Dedicated Add / Edit Follow-up Ticket Modal State (opened via «إضافة تذكرة للأجندة» or «تعديل التذكرة»)
  const [ticketModalRecordId, setTicketModalRecordId] = useState<string | null>(null);
  const [editingStandaloneTicket, setEditingStandaloneTicket] = useState<AgendaTicket | null>(null);
  const [ticketModalTitle, setTicketModalTitle] = useState('');
  const [ticketModalDate, setTicketModalDate] = useState(() => getTodayCairoDate());
  const [ticketModalDetails, setTicketModalDetails] = useState('');
  const [ticketModalStatus, setTicketModalStatus] = useState<AgendaTicketStatus>('قيد المتابعة');
  const [ticketModalWorkCompleted, setTicketModalWorkCompleted] = useState('');
  const [ticketModalReceiptStatus, setTicketModalReceiptStatus] =
    useState<AgendaTicketReceiptStatus>('');
  const [ticketModalAnnouncementResult, setTicketModalAnnouncementResult] =
    useState<AgendaTicketAnnouncementResult>('');
  const [ticketModalNotes, setTicketModalNotes] = useState('');
  const [ticketModalExtraDates, setTicketModalExtraDates] = useState<ExtraFollowUpDraft[]>([]);
  const [ticketModalError, setTicketModalError] = useState<string | null>(null);
  const [isSavingTicketModal, setIsSavingTicketModal] = useState(false);

  // Isolated Ticket Deletion Confirmation Modal State
  const [ticketPendingDelete, setTicketPendingDelete] = useState<AgendaTicket | null>(null);
  const [isDeletingTicket, setIsDeletingTicket] = useState(false);
  const [ticketDeleteError, setTicketDeleteError] = useState<string | null>(null);

  // Isolated Record Deletion Confirmation Modal State (Requests / Announcements / Warnings)
  const [recordPendingDelete, setRecordPendingDelete] = useState<RequestNoticeRecord | null>(null);
  const [isDeletingRecord, setIsDeletingRecord] = useState(false);
  const [recordDeleteError, setRecordDeleteError] = useState<string | null>(null);

  // Feedback message inside Details Modal
  const [detailsFeedbackMessage, setDetailsFeedbackMessage] = useState<string | null>(null);
  const [detailsErrorMessage, setDetailsErrorMessage] = useState<string | null>(null);

  const ticketsByRecordId = useMemo(() => {
    const map = new Map<string, AgendaTicket[]>();
    const sorted = [...(agendaTickets || [])].sort((a, b) => {
      const dateCmp = (a.followUpDate || '').localeCompare(b.followUpDate || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
    });
    for (const ticket of sorted) {
      if (!ticket.recordId) continue;
      const list = map.get(ticket.recordId) || [];
      list.push(ticket);
      map.set(ticket.recordId, list);
    }
    return map;
  }, [agendaTickets]);

  const detailsRecord = useMemo(() => {
    if (!detailsRecordId) return null;
    return (
      records.find((r) => r.id === detailsRecordId) ||
      (deepLinkedFallbackRecord?.id === detailsRecordId ? deepLinkedFallbackRecord : null)
    );
  }, [records, detailsRecordId, deepLinkedFallbackRecord]);

  const ticketModalRecord = useMemo(() => {
    if (!ticketModalRecordId) return null;
    return (
      records.find((r) => r.id === ticketModalRecordId) ||
      (deepLinkedFallbackRecord?.id === ticketModalRecordId ? deepLinkedFallbackRecord : null)
    );
  }, [records, ticketModalRecordId, deepLinkedFallbackRecord]);

  const docsModalRecord = useMemo(() => {
    if (!docsModalRecordId) return null;
    const found =
      records.find((r) => r.id === docsModalRecordId) ||
      (deepLinkedFallbackRecord?.id === docsModalRecordId ? deepLinkedFallbackRecord : null);
    if (!found || found.procedureType === 'إعلان') return null;
    return found;
  }, [records, docsModalRecordId, deepLinkedFallbackRecord]);

  useEffect(() => {
    if (!initialRecordToOpen || !initialRecordToOpen.recordId) return;
    if (isRecordsLoaded === false) return;

    let cancelled = false;
    const targetId = initialRecordToOpen.recordId;
    const targetProc = initialRecordToOpen.procedureType;
    const matched = (records || []).find((r) => r.id === targetId);

    setActiveFormModal(null);
    setEditingRecord(null);
    setFormRecordId('');
    setDocsModalRecordId(null);
    setTicketModalRecordId(null);
    setEditingStandaloneTicket(null);
    setTicketPendingDelete(null);
    setRecordPendingDelete(null);
    setRecordDeleteError(null);
    setPreviewAttachment(null);
    setDetailsFeedbackMessage(null);
    setDetailsErrorMessage(null);

    if (matched) {
      setDeepLinkedFallbackRecord(null);
      setDeepLinkError(null);
      setActiveTab(getRecordTabKey(matched));
      setDetailsRecordId(matched.id);
      onClearInitialRecordToOpen?.();
      return;
    }

    // Fallback: verify directly against Firestore server in case snapshot cache hasn't hydrated yet
    void (async () => {
      const serverRecord = await fetchRequestNoticeById(targetId);
      if (cancelled) return;

      if (serverRecord) {
        setDeepLinkedFallbackRecord(serverRecord);
        setDeepLinkError(null);
        setActiveTab(getRecordTabKey(serverRecord));
        setDetailsRecordId(serverRecord.id);
      } else {
        if (targetProc && PROCEDURE_TYPE_TO_TAB[targetProc]) {
          setActiveTab(PROCEDURE_TYPE_TO_TAB[targetProc]);
        }
        setDetailsRecordId(null);
        setDeepLinkError(
          `تعذر العثور على ${
            targetProc || 'السجل'
          } المرتبط بالتذكرة في قاعدة البيانات (المعرّف: ${targetId}).`
        );
      }

      onClearInitialRecordToOpen?.();
    })();

    return () => {
      cancelled = true;
    };
  }, [initialRecordToOpen, records, isRecordsLoaded, onClearInitialRecordToOpen]);

  // Switch automatically to Tab 4 («التذاكر») when deep-linking to an original ServiceTicket from Agenda
  useEffect(() => {
    if (!initialServiceTicketToOpen) return;
    setActiveFormModal(null);
    setEditingRecord(null);
    setFormRecordId('');
    setDocsModalRecordId(null);
    setTicketModalRecordId(null);
    setEditingStandaloneTicket(null);
    setTicketPendingDelete(null);
    setRecordPendingDelete(null);
    setRecordDeleteError(null);
    setDetailsRecordId(null);
    setPreviewAttachment(null);
    setActiveTab('tickets');
  }, [initialServiceTicketToOpen]);

  useEffect(() => {
    if (!activeFormModal || !editingRecord) return;
    if (isSaving || isUploadingFormFiles || isUpdatingDocsModal) return;
    const latest = (records || []).find((r) => r.id === editingRecord.id);
    if (!latest || latest === editingRecord) return;
    setEditingRecord(latest);
    if (latest.procedureType === 'طلب') {
      setRequestAttachments(getScopedRecordAttachments(latest));
    } else if (latest.procedureType === 'إنذار') {
      setWarningAttachments(getScopedRecordAttachments(latest));
    }
  }, [records, activeFormModal, editingRecord, isSaving, isUploadingFormFiles, isUpdatingDocsModal]);

  // Non-blocking background verification of existing attachments when opening/editing/viewing a record
  useEffect(() => {
    const activeAttachments: RequestNoticeAttachment[] = [];
    if (activeFormModal === 'requests') {
      activeAttachments.push(...requestAttachments);
    } else if (activeFormModal === 'warnings') {
      activeAttachments.push(...warningAttachments);
    }
    if (docsModalRecord) {
      activeAttachments.push(...getScopedRecordAttachments(docsModalRecord));
    }
    if (detailsRecord && detailsRecord.procedureType !== 'إعلان') {
      activeAttachments.push(...getScopedRecordAttachments(detailsRecord));
    }

    if (activeAttachments.length === 0) return;

    let cancelled = false;
    const uniqueById = new Map<string, RequestNoticeAttachment>();
    for (const att of activeAttachments) {
      if (att?.id && !uniqueById.has(att.id)) {
        uniqueById.set(att.id, att);
      }
    }

    const toCheck = Array.from(uniqueById.values()).filter((att) => {
      const current = attachmentVerificationMap[att.id];
      return !current;
    });

    if (toCheck.length === 0) return;

    setAttachmentVerificationMap((prev) => {
      const next = { ...prev };
      for (const att of toCheck) {
        next[att.id] = { status: 'checking' };
      }
      return next;
    });

    void (async () => {
      for (const att of toCheck) {
        if (cancelled) return;
        const result = await verifyStoredR2File({
          key: att.storagePath,
          url: att.downloadURL || att.fileUrl,
          filename: att.name
        });
        if (cancelled) return;

        if (result.accessible) {
          setAttachmentVerificationMap((prev) => ({
            ...prev,
            [att.id]: { status: 'verified' }
          }));
        } else {
          let hasLocalBlob = false;
          try {
            hasLocalBlob = Boolean(await getFileFromIndexedDB(att.id));
          } catch {
            hasLocalBlob = false;
          }
          if (cancelled) return;

          const fallbackMessage =
            result.reason ||
            (hasLocalBlob
              ? 'تعذر التحقق من وجود الملف في Cloudflare R2؛ يتوفر حفظ محلي مؤقت على هذا الجهاز ويُنصح بإعادة الرفع.'
              : 'تعذر التحقق من وجود الملف في Cloudflare R2 أو الوصول إلى رابطه عبر الخادم. يمكنك إعادة رفع الملف.');

          setAttachmentVerificationMap((prev) => ({
            ...prev,
            [att.id]: {
              status: 'warning',
              message: fallbackMessage
            }
          }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeFormModal, requestAttachments, warningAttachments, docsModalRecord, detailsRecord, attachmentVerificationMap]);

  const handleCloseModal = () => {
    if (
      isSaving ||
      isUploadingFormFiles ||
      isUpdatingDocsModal ||
      ticketModalRecordId ||
      ticketPendingDelete ||
      recordPendingDelete ||
      isDeletingRecord
    ) {
      return;
    }
    setActiveFormModal(null);
    setEditingRecord(null);
    setFormRecordId('');
    setTicketDraft(createInitialTicketDraft());
    setTicketInlineMessage(null);
    setFormError(null);
    setFormUploadError(null);
    setFormUploadSuccess(null);
    setEntitySearchQuery('');
  };

  const handleCloseDocsModal = () => {
    if (isUploadingDocsModal || isUpdatingDocsModal) return;
    setDocsModalRecordId(null);
    setDocsModalError(null);
    setDocsModalSuccess(null);
  };

  const handleCloseDetailsModal = () => {
    if (
      ticketModalRecordId ||
      ticketPendingDelete ||
      recordPendingDelete ||
      isDeletingRecord ||
      previewAttachment ||
      docsModalRecordId
    ) {
      return;
    }
    setDetailsRecordId(null);
    setDetailsFeedbackMessage(null);
    setDetailsErrorMessage(null);
  };

  const handleCloseTicketModal = () => {
    if (isSavingTicketModal) return;
    setTicketModalRecordId(null);
    setEditingStandaloneTicket(null);
    setTicketModalError(null);
    setTicketModalExtraDates([]);
  };

  const handleCloseDeleteTicketModal = () => {
    if (isDeletingTicket) return;
    setTicketPendingDelete(null);
    setTicketDeleteError(null);
  };

  const handleCloseDeleteRecordModal = () => {
    if (isDeletingRecord) return;
    setRecordPendingDelete(null);
    setRecordDeleteError(null);
  };

  useBackHandler(
    Boolean(activeFormModal) &&
      !ticketModalRecordId &&
      !ticketPendingDelete &&
      !recordPendingDelete &&
      !previewAttachment,
    handleCloseModal
  );
  useBackHandler(Boolean(docsModalRecord) && !previewAttachment && !recordPendingDelete, handleCloseDocsModal);
  useBackHandler(
    Boolean(detailsRecord) &&
      !ticketModalRecordId &&
      !ticketPendingDelete &&
      !recordPendingDelete &&
      !previewAttachment &&
      !docsModalRecord,
    handleCloseDetailsModal
  );
  useBackHandler(Boolean(ticketModalRecord), handleCloseTicketModal);
  useBackHandler(Boolean(ticketPendingDelete), handleCloseDeleteTicketModal);
  useBackHandler(Boolean(recordPendingDelete), handleCloseDeleteRecordModal);

  // Partition saved records per tab cleanly
  const recordsByTab = useMemo(() => {
    const grouped: Record<RequestNoticeTabKey, RequestNoticeRecord[]> = {
      requests: [],
      announcements: [],
      warnings: []
    };

    const sorted = [...(records || [])].sort((a, b) => {
      const timeA = a.updatedAt || a.createdAt || a.issueDate || '';
      const timeB = b.updatedAt || b.createdAt || b.issueDate || '';
      return timeB.localeCompare(timeA);
    });

    for (const rec of sorted) {
      const key = getRecordTabKey(rec);
      grouped[key].push(rec);
    }
    return grouped;
  }, [records]);

  const activeRecordTab: RequestNoticeTabKey = activeTab === 'tickets' ? 'requests' : activeTab;
  const currentConfig = TAB_CONFIGS[activeRecordTab];
  const currentFilters = filtersByTab[activeRecordTab];
  const currentRawRecords = recordsByTab[activeRecordTab];

  const updateCurrentTabFilter = (patch: Partial<TabFilterState>) => {
    setFiltersByTab((prev) => ({
      ...prev,
      [activeRecordTab]: {
        ...prev[activeRecordTab],
        ...patch
      }
    }));
  };

  const resetCurrentTabFilters = () => {
    setFiltersByTab((prev) => ({
      ...prev,
      [activeRecordTab]: { ...INITIAL_FILTER_STATE }
    }));
  };

  const hasActiveFilters =
    currentFilters.searchQuery.trim() !== '' ||
    currentFilters.statusFilter !== 'الكل' ||
    currentFilters.linkTypeFilter !== 'الكل' ||
    currentFilters.dateFilter !== '';

  const filteredRecords = useMemo(() => {
    const q = normalizeRequestNoticeComparable(currentFilters.searchQuery);
    return currentRawRecords.filter((rec) => {
      const scopedAttachmentNames =
        rec.procedureType === 'إعلان'
          ? ''
          : getScopedRecordAttachments(rec)
              .map((a) => a.name)
              .join(' ');

      const searchableFields = [
        rec.referenceNumber,
        rec.subject,
        rec.description,
        rec.notes,
        rec.linkedEntityName,
        rec.linkedEntitySubLabel,
        rec.submittedAuthority,
        rec.bailiffOffice,
        rec.bailiffName,
        rec.serviceAddress,
        rec.status,
        scopedAttachmentNames
      ]
        .filter(Boolean)
        .join(' ');

      const matchesSearch = !q || normalizeRequestNoticeComparable(searchableFields).includes(q);
      const matchesStatus = currentFilters.statusFilter === 'الكل' || rec.status === currentFilters.statusFilter;
      const matchesLinkType =
        currentFilters.linkTypeFilter === 'الكل' ||
        (currentFilters.linkTypeFilter === 'none'
          ? !rec.linkedEntityType
          : rec.linkedEntityType === currentFilters.linkTypeFilter);
      const matchesDate = !currentFilters.dateFilter || rec.issueDate === currentFilters.dateFilter;

      return matchesSearch && matchesStatus && matchesLinkType && matchesDate;
    });
  }, [currentRawRecords, currentFilters]);

  const activeLinkedEntityType: RequestNoticeLinkedEntityType =
    activeFormModal === 'requests'
      ? requestFormState.linkedEntityType
      : activeFormModal === 'announcements'
      ? announcementFormState.linkedEntityType
      : activeFormModal === 'warnings'
      ? warningFormState.linkedEntityType
      : '';

  // Searchable registered entities for whichever dedicated modal is active
  const linkableEntities = useMemo(() => {
    const q = normalizeRequestNoticeComparable(entitySearchQuery);

    if (activeLinkedEntityType === 'case') {
      const items = (cases || []).map((c) => {
        const num = c.caseNumberFirstInstance || c.investigationNumber || c.totalCaseNumber || 'بدون رقم';
        const yr = c.caseYearFirstInstance || c.investigationYear || '';
        const caseLabel = yr ? `قضية رقم ${num} لسنة ${yr}` : `قضية رقم ${num}`;
        const clientLabel = c.clientName ? ` - ${c.clientName}` : '';
        const oppLabel = c.opponent?.name ? ` ضد ${c.opponent.name}` : '';
        const subLabel = [c.type, c.court, c.circuit, c.isArchived ? 'مؤرشفة' : ''].filter(Boolean).join(' • ');
        const searchBlob = normalizeRequestNoticeComparable(
          `${c.id} ${c.officeFileNo || ''} ${num} ${yr} ${c.caseNumberSecondInstance || ''} ${c.cassationNumber || ''} ${c.clientName || ''} ${c.opponent?.name || ''} ${c.court || ''} ${c.subject || ''} ${c.type || ''}`
        );
        return {
          id: c.id,
          name: `${caseLabel}${clientLabel}`,
          subLabel: `${subLabel}${oppLabel}`,
          isArchived: Boolean(c.isArchived),
          searchBlob
        };
      });
      return items
        .filter((item) => !q || item.searchBlob.includes(q))
        .sort((a, b) => Number(a.isArchived) - Number(b.isArchived));
    }

    if (activeLinkedEntityType === 'client') {
      const items = (clients || []).map((cl) => {
        const subLabel = [
          cl.phone ? `هاتف: ${cl.phone}` : '',
          cl.nationalId ? `قومي: ${cl.nationalId}` : '',
          cl.address || ''
        ]
          .filter(Boolean)
          .join(' • ');
        const searchBlob = normalizeRequestNoticeComparable(
          `${cl.id} ${cl.name} ${cl.phone || ''} ${cl.secondaryPhone || ''} ${cl.nationalId || ''} ${cl.address || ''}`
        );
        return {
          id: cl.id,
          name: cl.name,
          subLabel,
          isArchived: false,
          searchBlob
        };
      });
      return items.filter((item) => !q || item.searchBlob.includes(q));
    }

    if (activeLinkedEntityType === 'company') {
      const items = (companies || []).map((co) => {
        const subLabel = [
          co.commercialRegister ? `س.ت: ${co.commercialRegister}` : '',
          co.taxCard ? `ب.ض: ${co.taxCard}` : '',
          co.activityType || '',
          co.isArchived ? 'مؤرشفة' : ''
        ]
          .filter(Boolean)
          .join(' • ');
        const searchBlob = normalizeRequestNoticeComparable(
          `${co.id} ${co.name} ${co.commercialRegister || ''} ${co.taxCard || ''} ${co.officeFileNumber || ''} ${co.phone || ''} ${co.activityType || ''}`
        );
        return {
          id: co.id,
          name: co.name,
          subLabel,
          isArchived: Boolean(co.isArchived),
          searchBlob
        };
      });
      return items
        .filter((item) => !q || item.searchBlob.includes(q))
        .sort((a, b) => Number(a.isArchived) - Number(b.isArchived));
    }

    return [];
  }, [activeLinkedEntityType, entitySearchQuery, cases, clients, companies]);

  const handleTabSwitch = (tabId: RequestsSectionTab) => {
    setActiveTab(tabId);
  };

  const resetModalSessionFeedback = () => {
    setEntitySearchQuery('');
    setFormError(null);
    setFormUploadError(null);
    setFormUploadSuccess(null);
    setConfirmedSuccessMessage(null);
    setTicketDraft(createInitialTicketDraft());
    setTicketInlineMessage(null);
  };

  // 1. Dedicated opener for Requests ONLY
  const handleOpenAddRequestModal = () => {
    const newDraftId = `rn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setEditingRecord(null);
    setFormRecordId(newDraftId);
    setRequestFormState(createInitialRequestFormState());
    setRequestAttachments([]);
    resetModalSessionFeedback();
    setActiveFormModal('requests');
  };

  // 2. Dedicated opener for Announcements ONLY
  const handleOpenAddAnnouncementModal = () => {
    const newDraftId = `rn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setEditingRecord(null);
    setFormRecordId(newDraftId);
    setAnnouncementFormState(createInitialAnnouncementFormState());
    resetModalSessionFeedback();
    setActiveFormModal('announcements');
  };

  // 3. Dedicated opener for Warnings ONLY
  const handleOpenAddWarningModal = () => {
    const newDraftId = `rn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setEditingRecord(null);
    setFormRecordId(newDraftId);
    setWarningFormState(createInitialWarningFormState());
    setWarningAttachments([]);
    resetModalSessionFeedback();
    setActiveFormModal('warnings');
  };

  const handleOpenEditModal = (record: RequestNoticeRecord) => {
    const tabKey = getRecordTabKey(record);
    setEditingRecord(record);
    setFormRecordId(record.id);
    resetModalSessionFeedback();

    if (tabKey === 'requests') {
      setRequestFormState(createRequestFormStateFromRecord(record));
      setRequestAttachments(getScopedRecordAttachments(record));
      setActiveFormModal('requests');
      return;
    }

    if (tabKey === 'announcements') {
      setAnnouncementFormState(createAnnouncementFormStateFromRecord(record));
      setActiveFormModal('announcements');
      return;
    }

    setWarningFormState(createWarningFormStateFromRecord(record));
    setWarningAttachments(getScopedRecordAttachments(record));
    setActiveFormModal('warnings');
  };

  const handleOpenDocsModal = (record: RequestNoticeRecord) => {
    if (record.procedureType === 'إعلان') return;
    setDocsModalRecordId(record.id);
    setDocsModalError(null);
    setDocsModalSuccess(null);
  };

  const handleOpenDetailsModal = (record: RequestNoticeRecord) => {
    setDetailsFeedbackMessage(null);
    setDetailsErrorMessage(null);
    setDetailsRecordId(record.id);
  };

  const buildDefaultTicketSubject = (record: RequestNoticeRecord) => {
    return `متابعة ${record.procedureType}${record.referenceNumber ? ` رقم ${record.referenceNumber}` : ''}${
      record.subject ? ` - ${record.subject}` : ''
    }`;
  };

  const handleOpenAddTicketModalForRecord = (record: RequestNoticeRecord, initialExtraRow = false) => {
    setEditingStandaloneTicket(null);
    setTicketModalTitle(buildDefaultTicketSubject(record));
    setTicketModalDate(getTodayCairoDate());
    setTicketModalDetails('');
    setTicketModalStatus('قيد المتابعة');
    // Always start with clean, independent fields (never copy outcomes/notes from previous tickets)
    setTicketModalWorkCompleted('');
    setTicketModalReceiptStatus('');
    setTicketModalAnnouncementResult('');
    setTicketModalNotes('');
    setTicketModalExtraDates(
      initialExtraRow
        ? [
            {
              key: `extra_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              followUpDate: '',
              title: '',
              followUpDetails: ''
            }
          ]
        : []
    );
    setTicketModalError(null);
    setTicketModalRecordId(record.id);
  };

  const handleOpenEditTicketModal = (ticket: AgendaTicket, record: RequestNoticeRecord) => {
    const isRequest = record.procedureType === 'طلب';
    const receipt: AgendaTicketReceiptStatus = !isRequest ? ticket.receiptStatus || '' : '';
    const annResult: AgendaTicketAnnouncementResult =
      !isRequest && receipt === 'تم الاستلام' ? ticket.announcementResult || '' : '';
    setEditingStandaloneTicket(ticket);
    setTicketModalTitle(ticket.title);
    setTicketModalDate(ticket.followUpDate);
    setTicketModalDetails(ticket.followUpDetails || '');
    setTicketModalStatus(ticket.status || 'قيد المتابعة');
    setTicketModalWorkCompleted(isRequest ? ticket.workCompleted || '' : '');
    setTicketModalReceiptStatus(receipt);
    setTicketModalAnnouncementResult(annResult);
    setTicketModalNotes(ticket.followUpNotes || '');
    setTicketModalExtraDates([]);
    setTicketModalError(null);
    setTicketModalRecordId(record.id);
  };

  const handleAddExtraDateToTicketModal = () => {
    setTicketModalError(null);
    setTicketModalExtraDates((prev) => [
      ...prev,
      {
        key: `extra_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        followUpDate: '',
        title: '',
        followUpDetails: ''
      }
    ]);
  };

  const handleSaveTicketModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveAgendaTicket || !ticketModalRecord || isSavingTicketModal) return;

    const mainTitle = ticketModalTitle.trim();
    const mainDate = ticketModalDate.trim();
    const mainDetails = ticketModalDetails.trim();

    if (!mainTitle) {
      setTicketModalError('يرجى إدخال موضوع التذكرة.');
      return;
    }
    if (!mainDate) {
      setTicketModalError('يرجى تحديد تاريخ المتابعة.');
      return;
    }

    const existingForRecord = ticketsByRecordId.get(ticketModalRecord.id) || [];

    // Edit existing ticket mode
    if (editingStandaloneTicket) {
      const normTitle = normalizeRequestNoticeComparable(mainTitle);
      const normDate = normalizeRequestNoticeComparable(mainDate);
      const dup = existingForRecord.find(
        (t) =>
          t.id !== editingStandaloneTicket.id &&
          normalizeRequestNoticeComparable(t.title) === normTitle &&
          normalizeRequestNoticeComparable(t.followUpDate) === normDate
      );
      if (dup) {
        setTicketModalError(
          `توجد تذكرة متابعة أخرى مسجلة مسبقاً بنفس الموضوع وتاريخ المتابعة (${mainDate}).`
        );
        return;
      }

      setIsSavingTicketModal(true);
      setTicketModalError(null);
      try {
        const nowIso = new Date().toISOString();
        const isReq = ticketModalRecord.procedureType === 'طلب';
        const scopedReceipt: AgendaTicketReceiptStatus = !isReq ? ticketModalReceiptStatus : '';
        const scopedAnnResult: AgendaTicketAnnouncementResult =
          !isReq && scopedReceipt === 'تم الاستلام' ? ticketModalAnnouncementResult : '';
        const updatedPayload: AgendaTicket = {
          ...editingStandaloneTicket,
          recordId: ticketModalRecord.id,
          tabKey: ticketModalRecord.tabKey,
          procedureType: ticketModalRecord.procedureType,
          referenceNumber: ticketModalRecord.referenceNumber,
          linkedEntityType: ticketModalRecord.linkedEntityType,
          linkedEntityId: ticketModalRecord.linkedEntityId,
          linkedEntityName: ticketModalRecord.linkedEntityName,
          linkedEntitySubLabel: ticketModalRecord.linkedEntitySubLabel || '',
          title: mainTitle,
          followUpDate: mainDate,
          followUpDetails: mainDetails,
          status: ticketModalStatus,
          workCompleted: isReq ? ticketModalWorkCompleted.trim() : '',
          receiptStatus: scopedReceipt,
          announcementResult: scopedAnnResult,
          followUpNotes: ticketModalNotes.trim(),
          executedAt:
            ticketModalStatus === 'تم التنفيذ'
              ? editingStandaloneTicket.executedAt || nowIso
              : editingStandaloneTicket.executedAt || '',
          cancelledAt:
            ticketModalStatus === 'تم الإلغاء'
              ? editingStandaloneTicket.cancelledAt || nowIso
              : editingStandaloneTicket.cancelledAt || '',
          updatedAt: nowIso,
          updatedById: currentUser?.id || '',
          updatedByName: currentUser?.fullName || ''
        };

        const saved = await onSaveAgendaTicket(updatedPayload, true);
        setTicketModalRecordId(null);
        setEditingStandaloneTicket(null);
        setTicketModalExtraDates([]);
        const msg = `تم تعديل تذكرة المتابعة «${saved.title}» بتاريخ (${saved.followUpDate}) وتأكيد الحفظ في قاعدة البيانات.`;
        setDetailsFeedbackMessage(msg);
        setTicketInlineMessage(msg);
        setConfirmedSuccessMessage(msg);
      } catch (err: any) {
        setTicketModalError(err?.message || 'تعذر حفظ تعديلات تذكرة المتابعة في قاعدة البيانات.');
      } finally {
        setIsSavingTicketModal(false);
      }
      return;
    }

    // Add new ticket(s) mode (supports 1 primary ticket + optional independent extra follow-up dates)
    const pendingEntries: Array<{
      title: string;
      followUpDate: string;
      followUpDetails: string;
      isPrimary: boolean;
    }> = [
      { title: mainTitle, followUpDate: mainDate, followUpDetails: mainDetails, isPrimary: true }
    ];

    for (let i = 0; i < ticketModalExtraDates.length; i++) {
      const extra = ticketModalExtraDates[i];
      const extraDate = extra.followUpDate.trim();
      const extraTitle = extra.title.trim() || mainTitle;
      const extraDetails = extra.followUpDetails.trim();
      if (!extraDate) {
        setTicketModalError(`يرجى تحديد التاريخ في خانة «تاريخ متابعة آخر #${i + 1}» أو إزالتها قبل الحفظ.`);
        return;
      }
      pendingEntries.push({
        title: extraTitle,
        followUpDate: extraDate,
        followUpDetails: extraDetails,
        isPrimary: false
      });
    }

    // Check duplicates against existing tickets and among batch entries
    const seenKeys = new Set<string>();
    for (const entry of pendingEntries) {
      const compKey = `${normalizeRequestNoticeComparable(entry.title)}__${normalizeRequestNoticeComparable(
        entry.followUpDate
      )}`;
      if (seenKeys.has(compKey)) {
        setTicketModalError(
          `توجد تواريخ متابعة مكررة بنفس الموضوع (${entry.title}) والتاريخ (${entry.followUpDate}). يرجى تحديد تاريخ مختلف لكل تذكرة.`
        );
        return;
      }
      seenKeys.add(compKey);

      const dupExisting = existingForRecord.find(
        (t) =>
          normalizeRequestNoticeComparable(t.title) === normalizeRequestNoticeComparable(entry.title) &&
          normalizeRequestNoticeComparable(t.followUpDate) ===
            normalizeRequestNoticeComparable(entry.followUpDate)
      );
      if (dupExisting) {
        setTicketModalError(
          `توجد تذكرة متابعة مسجلة مسبقاً لهذا السجل بنفس الموضوع وتاريخ المتابعة (${entry.followUpDate}).`
        );
        return;
      }
    }

    setIsSavingTicketModal(true);
    setTicketModalError(null);
    try {
      const isReq = ticketModalRecord.procedureType === 'طلب';
      const primaryReceipt: AgendaTicketReceiptStatus = !isReq ? ticketModalReceiptStatus : '';
      const primaryAnnResult: AgendaTicketAnnouncementResult =
        !isReq && primaryReceipt === 'تم الاستلام' ? ticketModalAnnouncementResult : '';

      const savedTickets: AgendaTicket[] = [];
      for (let i = 0; i < pendingEntries.length; i++) {
        const entry = pendingEntries[i];
        const nowIso = new Date().toISOString();
        const uniqueId = `ag_tkt_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 8)}`;
        const ticketStatus: AgendaTicketStatus = entry.isPrimary ? ticketModalStatus : 'قيد المتابعة';
        const ticketPayload: AgendaTicket = {
          id: uniqueId,
          recordId: ticketModalRecord.id,
          tabKey: ticketModalRecord.tabKey,
          procedureType: ticketModalRecord.procedureType,
          referenceNumber: ticketModalRecord.referenceNumber,
          title: entry.title,
          linkedEntityType: ticketModalRecord.linkedEntityType,
          linkedEntityId: ticketModalRecord.linkedEntityId,
          linkedEntityName: ticketModalRecord.linkedEntityName,
          linkedEntitySubLabel: ticketModalRecord.linkedEntitySubLabel || '',
          followUpDate: entry.followUpDate,
          followUpDetails: entry.followUpDetails,
          status: ticketStatus,
          // Outcomes & notes apply strictly to their own ticket (never carried into extra independent tickets)
          workCompleted: entry.isPrimary && isReq ? ticketModalWorkCompleted.trim() : '',
          receiptStatus: entry.isPrimary && !isReq ? primaryReceipt : '',
          announcementResult: entry.isPrimary && !isReq ? primaryAnnResult : '',
          followUpNotes: entry.isPrimary ? ticketModalNotes.trim() : '',
          executedAt: ticketStatus === 'تم التنفيذ' ? nowIso : '',
          cancelledAt: ticketStatus === 'تم الإلغاء' ? nowIso : '',
          createdAt: nowIso,
          updatedAt: nowIso,
          createdById: currentUser?.id || '',
          createdByName: currentUser?.fullName || '',
          updatedById: currentUser?.id || '',
          updatedByName: currentUser?.fullName || ''
        };
        const saved = await onSaveAgendaTicket(ticketPayload, false);
        savedTickets.push(saved);
      }

      setTicketModalRecordId(null);
      setEditingStandaloneTicket(null);
      setTicketModalExtraDates([]);
      const msg =
        savedTickets.length === 1
          ? `تم حفظ تذكرة المتابعة «${savedTickets[0].title}» بتاريخ (${savedTickets[0].followUpDate}) وتأكيد ظهورها في الأجندة.`
          : `تم حفظ (${savedTickets.length}) تذاكر متابعة مستقلة للـ${ticketModalRecord.procedureType} رقم (${ticketModalRecord.referenceNumber}) وتأكيد حفظها في قاعدة البيانات.`;
      setDetailsFeedbackMessage(msg);
      setTicketInlineMessage(msg);
      setConfirmedSuccessMessage(msg);
    } catch (err: any) {
      setTicketModalError(err?.message || 'تعذر حفظ تذكرة المتابعة في قاعدة البيانات.');
    } finally {
      setIsSavingTicketModal(false);
    }
  };

  const handleConfirmDeleteTicket = async () => {
    if (!ticketPendingDelete || !onDeleteAgendaTicket || isDeletingTicket) return;
    setTicketDeleteError(null);
    setIsDeletingTicket(true);
    try {
      await onDeleteAgendaTicket({
        ticketId: ticketPendingDelete.id,
        recordId: ticketPendingDelete.recordId
      });
      const deletedTitle = ticketPendingDelete.title;
      const deletedDate = ticketPendingDelete.followUpDate;
      setTicketPendingDelete(null);
      const msg = `تم حذف تذكرة المتابعة «${deletedTitle}» (${deletedDate}) فقط، مع الإبقاء على السجل الأصلي وباقي التذاكر دون تأثر.`;
      setDetailsFeedbackMessage(msg);
      setTicketInlineMessage(msg);
      setConfirmedSuccessMessage(msg);
    } catch (err: any) {
      setTicketDeleteError(err?.message || 'تعذر حذف تذكرة المتابعة من قاعدة البيانات.');
    } finally {
      setIsDeletingTicket(false);
    }
  };

  const handleConfirmDeleteRecord = async () => {
    if (!recordPendingDelete || !onDeleteRecord || isDeletingRecord) return;
    setRecordDeleteError(null);
    setIsDeletingRecord(true);
    try {
      const deletedId = recordPendingDelete.id;
      const deletedProc = recordPendingDelete.procedureType;
      const deletedRef = recordPendingDelete.referenceNumber;
      const deletedSubject = recordPendingDelete.subject;
      const deletedArticle =
        deletedProc === 'طلب'
          ? 'الطلب'
          : deletedProc === 'إعلان'
          ? 'الإعلان'
          : 'الإنذار';

      await onDeleteRecord(deletedId, deletedProc);

      setRecordPendingDelete(null);
      if (detailsRecordId === deletedId) {
        setDetailsRecordId(null);
        setDetailsFeedbackMessage(null);
        setDetailsErrorMessage(null);
      }
      if (docsModalRecordId === deletedId) {
        setDocsModalRecordId(null);
        setDocsModalError(null);
        setDocsModalSuccess(null);
      }
      if (editingRecord?.id === deletedId) {
        setActiveFormModal(null);
        setEditingRecord(null);
        setFormRecordId('');
      }
      if (deepLinkedFallbackRecord?.id === deletedId) {
        setDeepLinkedFallbackRecord(null);
      }
      if (ticketModalRecordId === deletedId) {
        setTicketModalRecordId(null);
        setEditingStandaloneTicket(null);
        setTicketModalExtraDates([]);
      }

      setConfirmedSuccessMessage(
        `تم حذف ${deletedArticle} رقم (${deletedRef} — ${deletedSubject}) نهائياً من قاعدة البيانات وإزالته من الأجندة والارتباطات.`
      );
    } catch (err: any) {
      setRecordDeleteError(
        err?.message || `تعذر حذف ${recordPendingDelete.procedureType} من قاعدة البيانات.`
      );
    } finally {
      setIsDeletingRecord(false);
    }
  };

  const handleFormFileSelection = async (
    kind: 'طلب' | 'إنذار',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files: File[] = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    if (isUploadingFormFiles || isUpdatingDocsModal || isSaving) return;

    const currentRecordId = editingRecord?.id || formRecordId;
    if (!currentRecordId) {
      setFormUploadError('تعذر تحديد معرّف السجل لربط المستندات.');
      return;
    }

    setFormUploadError(null);
    setFormUploadSuccess(null);
    setIsUploadingFormFiles(true);

    try {
      const uploadedItems: RequestNoticeAttachment[] = [];
      const failedErrors: string[] = [];

      for (const file of files) {
        try {
          const attachment = await uploadAndVerifyRequestNoticeFile(file, {
            recordId: currentRecordId,
            procedureType: kind,
            uploadedById: currentUser?.id,
            uploadedBy: currentUser?.fullName
          });
          uploadedItems.push(attachment);
        } catch (err: any) {
          failedErrors.push(`${file.name}: ${err?.message || 'فشل الرفع أو التحقق من الرابط.'}`);
        }
      }

      if (uploadedItems.length > 0) {
        const currentList = kind === 'طلب' ? requestAttachments : warningAttachments;
        const merged = sanitizeRequestNoticeAttachments(currentRecordId, kind, [
          ...currentList,
          ...uploadedItems
        ]);

        if (editingRecord) {
          try {
            const saved = onUpdateAttachments
              ? await onUpdateAttachments(editingRecord.id, kind, merged)
              : await onSaveRecord(
                  {
                    ...editingRecord,
                    attachments: merged,
                    updatedAt: new Date().toISOString()
                  },
                  true
                );

            const verifiedAttachments = getScopedRecordAttachments(saved);
            const verifiedIds = new Set(verifiedAttachments.map((a) => a.id));
            for (const item of uploadedItems) {
              if (!verifiedIds.has(item.id)) {
                throw new Error('لم يتم تأكيد حفظ جميع روابط المستندات المرفوعة في قاعدة البيانات.');
              }
            }

            setEditingRecord(saved);
            if (kind === 'طلب') {
              setRequestAttachments(verifiedAttachments);
            } else {
              setWarningAttachments(verifiedAttachments);
            }

            const hasUnverifiedUploads = uploadedItems.some(
              (a) => a.verificationStatus === 'unverified'
            );

            if (failedErrors.length > 0) {
              setFormUploadError(
                `تم رفع وحفظ (${uploadedItems.length}) مستندات في السحابة وقاعدة البيانات، وتعذر رفع: ${failedErrors.join(' | ')}`
              );
            } else if (hasUnverifiedUploads) {
              setFormUploadSuccess(
                `تم حفظ المستندات في قاعدة البيانات، مع تنبيه: تعذر تأكيد التحقق المباشر عبر الخادم لأحد الملفات؛ يمكنك المتابعة أو استخدام زر «إعادة رفع الملف» إذا لزم الأمر.`
              );
            } else {
              setFormUploadSuccess(
                `تم رفع ${
                  uploadedItems.length === 1 ? 'المستند' : `(${uploadedItems.length}) مستندات`
                } إلى Cloudflare R2 وتأكيد حفظ الربط في قاعدة البيانات بنجاح.`
              );
            }
          } catch (saveErr: any) {
            setFormUploadError(
              saveErr?.message ||
                'تم رفع الملف إلى التخزين السحابي، لكن تعذر تأكيد حفظ رابطه في قاعدة البيانات. لم يتم اعتماد الحفظ.'
            );
          }
        } else {
          if (kind === 'طلب') {
            setRequestAttachments(merged);
          } else {
            setWarningAttachments(merged);
          }

          if (failedErrors.length > 0) {
            setFormUploadError(
              `تم رفع (${uploadedItems.length}) مستندات إلى Cloudflare R2، وتعذر رفع: ${failedErrors.join(' | ')}`
            );
          } else {
            const hasUnverifiedUploads = uploadedItems.some(
              (a) => a.verificationStatus === 'unverified'
            );
            setFormUploadSuccess(
              hasUnverifiedUploads
                ? `تم رفع المستند مع تنبيه غير معطّل: تعذر تأكيد التحقق المباشر عبر الخادم حالياً. اضغط على «حفظ ${
                    kind === 'طلب' ? 'الطلب' : 'الإنذار'
                  }» لحفظ السجل، أو استخدم «إعادة رفع الملف».`
                : `تم رفع ${
                    uploadedItems.length === 1 ? 'المستند' : `(${uploadedItems.length}) مستندات`
                  } إلى Cloudflare R2 والتحقق من الرابط بنجاح. اضغط على «حفظ ${
                    kind === 'طلب' ? 'الطلب' : 'الإنذار'
                  }» لتثبيت السجل ومستنداته في قاعدة البيانات.`
            );
          }
        }
      } else if (failedErrors.length > 0) {
        setFormUploadError(failedErrors.join(' | '));
      }
    } finally {
      setIsUploadingFormFiles(false);
    }
  };

  const triggerReuploadAttachment = (params: {
    attachmentId: string;
    recordId: string;
    procedureType: 'طلب' | 'إنذار';
    source: 'form' | 'docs_modal' | 'details';
  }) => {
    if (isUploadingFormFiles || isUploadingDocsModal || isUpdatingDocsModal || isSaving) return;
    setReuploadingAttachmentTarget(params);
    reuploadFileInputRef.current?.click();
  };

  const handleReuploadFileSelection = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = reuploadingAttachmentTarget;
    setReuploadingAttachmentTarget(null);
    if (!file || !target) return;

    if (target.source === 'form') {
      setFormUploadError(null);
      setFormUploadSuccess(null);
      setIsUploadingFormFiles(true);
    } else if (target.source === 'docs_modal') {
      setDocsModalError(null);
      setDocsModalSuccess(null);
      setIsUploadingDocsModal(true);
    } else {
      setDetailsErrorMessage(null);
      setDetailsFeedbackMessage(null);
      setIsUploadingDocsModal(true);
    }

    try {
      const freshAttachment = await uploadAndVerifyRequestNoticeFile(file, {
        recordId: target.recordId,
        procedureType: target.procedureType,
        uploadedById: currentUser?.id,
        uploadedBy: currentUser?.fullName
      });

      const parentRecord =
        records.find((r) => r.id === target.recordId) ||
        (editingRecord?.id === target.recordId ? editingRecord : null) ||
        (docsModalRecord?.id === target.recordId ? docsModalRecord : null) ||
        (detailsRecord?.id === target.recordId ? detailsRecord : null);

      if (parentRecord) {
        const currentList =
          target.source === 'form'
            ? target.procedureType === 'طلب'
              ? requestAttachments
              : warningAttachments
            : getScopedRecordAttachments(parentRecord);

        const replacedList = sanitizeRequestNoticeAttachments(
          target.recordId,
          target.procedureType,
          currentList.map((att) => (att.id === target.attachmentId ? freshAttachment : att))
        );

        const saved = onUpdateAttachments
          ? await onUpdateAttachments(target.recordId, target.procedureType, replacedList)
          : await onSaveRecord(
              {
                ...parentRecord,
                attachments: replacedList,
                updatedAt: new Date().toISOString()
              },
              true
            );

        const synced = getScopedRecordAttachments(saved);
        if (editingRecord?.id === saved.id) {
          setEditingRecord(saved);
          if (target.procedureType === 'طلب') {
            setRequestAttachments(synced);
          } else {
            setWarningAttachments(synced);
          }
        }
      } else {
        // Draft record not yet saved in Firestore
        const currentList = target.procedureType === 'طلب' ? requestAttachments : warningAttachments;
        const replaced = sanitizeRequestNoticeAttachments(
          target.recordId,
          target.procedureType,
          currentList.map((att) => (att.id === target.attachmentId ? freshAttachment : att))
        );
        if (target.procedureType === 'طلب') {
          setRequestAttachments(replaced);
        } else {
          setWarningAttachments(replaced);
        }
      }

      setAttachmentVerificationMap((prev) => {
        const next = { ...prev };
        delete next[target.attachmentId];
        next[freshAttachment.id] = {
          status: freshAttachment.verificationStatus === 'unverified' ? 'warning' : 'verified',
          message: freshAttachment.verificationWarning
        };
        return next;
      });

      const okMsg = `تمت إعادة رفع الملف «${freshAttachment.name}» وتحديث رابطه في قاعدة البيانات بنجاح.`;
      if (target.source === 'form') {
        setFormUploadSuccess(okMsg);
      } else if (target.source === 'docs_modal') {
        setDocsModalSuccess(okMsg);
      } else {
        setDetailsFeedbackMessage(okMsg);
      }
    } catch (err: any) {
      const errMsg = err?.message || 'تعذر إعادة رفع الملف إلى Cloudflare R2.';
      if (target.source === 'form') {
        setFormUploadError(errMsg);
      } else if (target.source === 'docs_modal') {
        setDocsModalError(errMsg);
      } else {
        setDetailsErrorMessage(errMsg);
      }
    } finally {
      setIsUploadingFormFiles(false);
      setIsUploadingDocsModal(false);
    }
  };

  const handleRemoveFormAttachment = async (kind: 'طلب' | 'إنذار', attachmentId: string) => {
    if (isUploadingFormFiles || isUpdatingDocsModal || isSaving) return;
    setFormUploadError(null);
    setFormUploadSuccess(null);

    const currentList = kind === 'طلب' ? requestAttachments : warningAttachments;
    const remaining = currentList.filter((att) => att.id !== attachmentId);

    if (!editingRecord) {
      if (kind === 'طلب') {
        setRequestAttachments(remaining);
      } else {
        setWarningAttachments(remaining);
      }
      setFormUploadSuccess('تمت إزالة المستند المحدد من المسودة بنجاح.');
      return;
    }

    setIsUpdatingDocsModal(true);
    try {
      const saved = onUpdateAttachments
        ? await onUpdateAttachments(editingRecord.id, kind, remaining)
        : await onSaveRecord(
            {
              ...editingRecord,
              attachments: remaining,
              updatedAt: new Date().toISOString()
            },
            true
          );

      const verifiedAttachments = getScopedRecordAttachments(saved);
      if (verifiedAttachments.some((a) => a.id === attachmentId)) {
        throw new Error('لم يتم تأكيد حذف المستند من قاعدة البيانات.');
      }

      setEditingRecord(saved);
      if (kind === 'طلب') {
        setRequestAttachments(verifiedAttachments);
      } else {
        setWarningAttachments(verifiedAttachments);
      }
      setFormUploadSuccess(
        'تم حذف المستند وتأكيد تحديث القائمة في قاعدة البيانات بنجاح دون التأثير على باقي المستندات.'
      );
    } catch (err: any) {
      setFormUploadError(err?.message || 'تعذر حذف المستند من قاعدة البيانات.');
    } finally {
      setIsUpdatingDocsModal(false);
    }
  };

  const handleDocsModalUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !docsModalRecord || docsModalRecord.procedureType === 'إعلان') return;
    if (isUploadingDocsModal || isUpdatingDocsModal) return;

    const targetId = docsModalRecord.id;
    const targetType: 'طلب' | 'إنذار' = docsModalRecord.procedureType;

    setDocsModalError(null);
    setDocsModalSuccess(null);
    setIsUploadingDocsModal(true);

    try {
      const uploadedItems: RequestNoticeAttachment[] = [];
      const failedErrors: string[] = [];

      for (const file of files) {
        try {
          const attachment = await uploadAndVerifyRequestNoticeFile(file, {
            recordId: targetId,
            procedureType: targetType,
            uploadedById: currentUser?.id,
            uploadedBy: currentUser?.fullName
          });
          uploadedItems.push(attachment);
        } catch (err: any) {
          failedErrors.push(`${file.name}: ${err?.message || 'فشل الرفع أو التحقق من الرابط.'}`);
        }
      }

      if (uploadedItems.length > 0) {
        const existing = getScopedRecordAttachments(docsModalRecord);
        const merged = sanitizeRequestNoticeAttachments(targetId, targetType, [
          ...existing,
          ...uploadedItems
        ]);
        try {
          const saved = onUpdateAttachments
            ? await onUpdateAttachments(targetId, targetType, merged)
            : await onSaveRecord(
                {
                  ...docsModalRecord,
                  attachments: merged,
                  updatedAt: new Date().toISOString()
                },
                true
              );

          const verifiedIds = new Set(getScopedRecordAttachments(saved).map((a) => a.id));
          for (const item of uploadedItems) {
            if (!verifiedIds.has(item.id)) {
              throw new Error('لم يتم تأكيد حفظ جميع روابط المستندات المرفوعة في قاعدة البيانات.');
            }
          }

          if (failedErrors.length > 0) {
            setDocsModalError(
              `تم حفظ (${uploadedItems.length}) مستندات، وتعذر رفع: ${failedErrors.join(' | ')}`
            );
          } else {
            setDocsModalSuccess(
              `تم رفع ${
                uploadedItems.length === 1 ? 'المستند' : `(${uploadedItems.length}) مستندات`
              } إلى Cloudflare R2 وتأكيد حفظ روابطها في قاعدة البيانات بنجاح.`
            );
          }
        } catch (saveErr: any) {
          setDocsModalError(
            saveErr?.message ||
              'تم رفع الملف لكن تعذر تأكيد حفظ رابطه في قاعدة البيانات. لم يتم اعتماد الحفظ.'
          );
        }
      } else if (failedErrors.length > 0) {
        setDocsModalError(failedErrors.join(' | '));
      }
    } finally {
      setIsUploadingDocsModal(false);
    }
  };

  const handleDocsModalDelete = async (attachmentId: string) => {
    if (!docsModalRecord || docsModalRecord.procedureType === 'إعلان') return;
    if (isUploadingDocsModal || isUpdatingDocsModal) return;

    const targetId = docsModalRecord.id;
    const targetType: 'طلب' | 'إنذار' = docsModalRecord.procedureType;
    const remaining = getScopedRecordAttachments(docsModalRecord).filter((a) => a.id !== attachmentId);

    setDocsModalError(null);
    setDocsModalSuccess(null);
    setIsUpdatingDocsModal(true);

    try {
      const saved = onUpdateAttachments
        ? await onUpdateAttachments(targetId, targetType, remaining)
        : await onSaveRecord(
            {
              ...docsModalRecord,
              attachments: remaining,
              updatedAt: new Date().toISOString()
            },
            true
          );

      if (getScopedRecordAttachments(saved).some((a) => a.id === attachmentId)) {
        throw new Error('لم يتم تأكيد حذف المستند من قاعدة البيانات.');
      }
      setDocsModalSuccess('تم حذف المستند وتأكيد تحديث القائمة في قاعدة البيانات بنجاح.');
    } catch (err: any) {
      setDocsModalError(err?.message || 'تعذر حذف المستند من قاعدة البيانات.');
    } finally {
      setIsUpdatingDocsModal(false);
    }
  };

  const validateTicketDraftBeforeSubmit = (targetRecordId: string): string | null => {
    if (!ticketDraft.enabled) return null;
    const trimmedTitle = ticketDraft.title.trim();
    const trimmedDate = ticketDraft.followUpDate.trim();
    if (!trimmedTitle) {
      return 'عند تفعيل «تذكرة الأجندة»، يرجى إدخال موضوع التذكرة.';
    }
    if (!trimmedDate) {
      return 'عند تفعيل «تذكرة الأجندة»، يرجى تحديد تاريخ المتابعة.';
    }

    const entries = [
      { title: trimmedTitle, followUpDate: trimmedDate },
      ...ticketDraft.extraFollowUps.map((ex, idx) => ({
        idx,
        title: ex.title.trim() || trimmedTitle,
        followUpDate: ex.followUpDate.trim()
      }))
    ];

    for (let i = 0; i < ticketDraft.extraFollowUps.length; i++) {
      if (!ticketDraft.extraFollowUps[i].followUpDate.trim()) {
        return `يرجى تحديد التاريخ في خانة «تاريخ متابعة آخر #${i + 1}» أو إزالتها قبل الحفظ.`;
      }
    }

    const existingForRecord = ticketsByRecordId.get(targetRecordId) || [];
    const seen = new Set<string>();
    for (const entry of entries) {
      const normTitle = normalizeRequestNoticeComparable(entry.title);
      const normDate = normalizeRequestNoticeComparable(entry.followUpDate);
      const key = `${normTitle}__${normDate}`;
      if (seen.has(key)) {
        return `لا يمكن تكرار نفس موضوع التذكرة وتاريخ المتابعة (${entry.followUpDate}).`;
      }
      seen.add(key);

      const dup = existingForRecord.find(
        (t) =>
          t.id !== ticketDraft.editingTicketId &&
          normalizeRequestNoticeComparable(t.title) === normTitle &&
          normalizeRequestNoticeComparable(t.followUpDate) === normDate
      );
      if (dup) {
        return `توجد تذكرة متابعة مسجلة مسبقاً لهذا السجل بنفس العنوان وتاريخ المتابعة (${entry.followUpDate}). لا يمكن تكرار التذكرة.`;
      }
    }
    return null;
  };

  const handleInlineUpdateTicketStatus = async (
    ticket: AgendaTicket,
    nextStatus: AgendaTicketStatus
  ) => {
    if (!onUpdateAgendaTicketStatus || updatingTicketId || ticket.status === nextStatus) return;
    setFormError(null);
    setDetailsErrorMessage(null);
    setTicketInlineMessage(null);
    setDetailsFeedbackMessage(null);
    setUpdatingTicketId(ticket.id);
    try {
      const updated = await onUpdateAgendaTicketStatus({
        ticketId: ticket.id,
        recordId: ticket.recordId,
        status: nextStatus
      });
      const msg = `تم تحديث حالة تذكرة «${updated.title}» إلى «${updated.status}» والاحتفاظ بها في السجل التاريخي.`;
      setTicketInlineMessage(msg);
      setDetailsFeedbackMessage(msg);
    } catch (err: any) {
      const errMsg = err?.message || 'تعذر تحديث حالة تذكرة الأجندة.';
      setFormError(errMsg);
      setDetailsErrorMessage(errMsg);
    } finally {
      setUpdatingTicketId(null);
    }
  };

  const persistRecordStrictly = async (recordToSave: RequestNoticeRecord) => {
    isSubmittingRef.current = true;
    setIsSaving(true);
    const wasEdit = Boolean(editingRecord);

    try {
      const saved = await onSaveRecord(recordToSave, wasEdit);

      if (
        recordToSave.procedureType !== 'إعلان' &&
        Array.isArray(recordToSave.attachments) &&
        recordToSave.attachments.length > 0
      ) {
        const savedAttachmentIds = new Set(
          getScopedRecordAttachments(saved).map((att) => att.id)
        );
        for (const expectedAtt of recordToSave.attachments) {
          if (!savedAttachmentIds.has(expectedAtt.id)) {
            throw new Error(
              'تم حفظ السجل لكن لم يتم تأكيد حفظ جميع المستندات المرفقة به في قاعدة البيانات.'
            );
          }
        }
      }

      const savedTicketTitles: string[] = [];
      if (ticketDraft.enabled && onSaveAgendaTicket) {
        try {
          const isEditingExistingTicket = Boolean(ticketDraft.editingTicketId);
          const existingTicket = isEditingExistingTicket
            ? (ticketsByRecordId.get(saved.id) || []).find(
                (t) => t.id === ticketDraft.editingTicketId
              )
            : undefined;

          const nowIso = new Date().toISOString();
          const mainTicketId =
            existingTicket?.id ||
            `ag_tkt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const isReq = saved.procedureType === 'طلب';
          const mainReceipt: AgendaTicketReceiptStatus = !isReq ? ticketDraft.receiptStatus : '';
          const mainAnnResult: AgendaTicketAnnouncementResult =
            !isReq && mainReceipt === 'تم الاستلام' ? ticketDraft.announcementResult : '';

          const mainPayload: AgendaTicket = {
            id: mainTicketId,
            recordId: saved.id,
            tabKey: saved.tabKey,
            procedureType: saved.procedureType,
            referenceNumber: saved.referenceNumber,
            title: ticketDraft.title.trim(),
            linkedEntityType: saved.linkedEntityType,
            linkedEntityId: saved.linkedEntityId,
            linkedEntityName: saved.linkedEntityName,
            linkedEntitySubLabel: saved.linkedEntitySubLabel || '',
            followUpDate: ticketDraft.followUpDate,
            followUpDetails: ticketDraft.followUpDetails.trim(),
            status: ticketDraft.status || 'قيد المتابعة',
            workCompleted: isReq ? ticketDraft.workCompleted.trim() : '',
            receiptStatus: mainReceipt,
            announcementResult: mainAnnResult,
            followUpNotes: ticketDraft.followUpNotes.trim(),
            executedAt:
              ticketDraft.status === 'تم التنفيذ'
                ? existingTicket?.executedAt || nowIso
                : existingTicket?.executedAt || '',
            cancelledAt:
              ticketDraft.status === 'تم الإلغاء'
                ? existingTicket?.cancelledAt || nowIso
                : existingTicket?.cancelledAt || '',
            createdAt: existingTicket?.createdAt || nowIso,
            updatedAt: nowIso,
            createdById: existingTicket?.createdById || currentUser?.id || '',
            createdByName: existingTicket?.createdByName || currentUser?.fullName || '',
            updatedById: currentUser?.id || '',
            updatedByName: currentUser?.fullName || ''
          };

          const savedMain = await onSaveAgendaTicket(mainPayload, isEditingExistingTicket);
          savedTicketTitles.push(savedMain.title);

          // Save any extra follow-up dates added as independent tickets (never carry over outcomes/notes)
          if (!isEditingExistingTicket && ticketDraft.extraFollowUps.length > 0) {
            for (let i = 0; i < ticketDraft.extraFollowUps.length; i++) {
              const ex = ticketDraft.extraFollowUps[i];
              const exNowIso = new Date().toISOString();
              const exPayload: AgendaTicket = {
                id: `ag_tkt_${Date.now()}_ex${i}_${Math.random().toString(36).slice(2, 7)}`,
                recordId: saved.id,
                tabKey: saved.tabKey,
                procedureType: saved.procedureType,
                referenceNumber: saved.referenceNumber,
                title: ex.title.trim() || ticketDraft.title.trim(),
                linkedEntityType: saved.linkedEntityType,
                linkedEntityId: saved.linkedEntityId,
                linkedEntityName: saved.linkedEntityName,
                linkedEntitySubLabel: saved.linkedEntitySubLabel || '',
                followUpDate: ex.followUpDate.trim(),
                followUpDetails: ex.followUpDetails.trim(),
                status: 'قيد المتابعة',
                workCompleted: '',
                receiptStatus: '',
                announcementResult: '',
                followUpNotes: '',
                executedAt: '',
                cancelledAt: '',
                createdAt: exNowIso,
                updatedAt: exNowIso,
                createdById: currentUser?.id || '',
                createdByName: currentUser?.fullName || '',
                updatedById: currentUser?.id || '',
                updatedByName: currentUser?.fullName || ''
              };
              const savedEx = await onSaveAgendaTicket(exPayload, false);
              savedTicketTitles.push(savedEx.title);
            }
          }
        } catch (ticketErr: any) {
          // Keep newly saved parent record as editingRecord so retrying ticket does not re-create parent
          setEditingRecord(saved);
          setFormRecordId(saved.id);
          setFormError(
            `تم حفظ ${saved.procedureType} رقم (${saved.referenceNumber})، لكن تعذر حفظ تذكرة المتابعة: ${
              ticketErr?.message || 'حدث خطأ غير متوقع.'
            }`
          );
          return;
        }
      }

      setActiveFormModal(null);
      setEditingRecord(null);
      setFormRecordId('');
      setTicketDraft(createInitialTicketDraft());
      setTicketInlineMessage(null);
      setFormUploadError(null);
      setFormUploadSuccess(null);
      setEntitySearchQuery('');
      setActiveTab(getRecordTabKey(saved));
      setConfirmedSuccessMessage(
        savedTicketTitles.length > 0
          ? `${
              wasEdit ? 'تم حفظ تعديلات' : 'تم تسجيل'
            } ${saved.procedureType} رقم (${saved.referenceNumber}) وحفظ ${
              savedTicketTitles.length === 1
                ? `تذكرة المتابعة «${savedTicketTitles[0]}»`
                : `(${savedTicketTitles.length}) تذاكر متابعة بالأجندة`
            } وتأكيد الحفظ في قاعدة البيانات بنجاح.`
          : wasEdit
          ? `تم حفظ تعديلات ${saved.procedureType} رقم (${saved.referenceNumber}) وتأكيد تحديثها في قاعدة البيانات بنجاح.`
          : `تم حفظ ${saved.procedureType} رقم (${saved.referenceNumber}) وتأكيد تسجيله في قاعدة البيانات بنجاح.`
      );
    } catch (err: any) {
      setFormError(
        err?.message || 'حدث خطأ أثناء الحفظ في قاعدة البيانات، لم يتم تأكيد الحفظ. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      isSubmittingRef.current = false;
      setIsSaving(false);
    }
  };

  // Dedicated Submit Handler 1: Requests ONLY ('طلب' -> 'requests')
  const handleSubmitRequestForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSaving || isUploadingFormFiles || isUpdatingDocsModal) return;

    setFormError(null);
    const trimmedRef = requestFormState.referenceNumber.trim();
    const trimmedSubject = requestFormState.subject.trim();
    const trimmedAuthority = requestFormState.submittedAuthority.trim();

    if (!trimmedRef) {
      setFormError('يرجى إدخال رقم الطلب.');
      return;
    }
    if (!trimmedSubject) {
      setFormError('يرجى إدخال موضوع الطلب.');
      return;
    }
    if (requestFormState.linkedEntityType && !requestFormState.linkedEntityId) {
      setFormError(
        `تم اختيار ربط الطلب بـ«${LINK_TYPE_LABELS[requestFormState.linkedEntityType]}»، يرجى اختيار العنصر المطلوب من القائمة أو اختيار «بدون ارتباط».`
      );
      return;
    }
    if (!trimmedAuthority) {
      setFormError('يرجى إدخال الجهة المقدَّم إليها الطلب.');
      return;
    }

    const targetId = editingRecord
      ? editingRecord.id
      : formRecordId || `rn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const ticketValidationErr = validateTicketDraftBeforeSubmit(targetId);
    if (ticketValidationErr) {
      setFormError(ticketValidationErr);
      return;
    }

    const normNewRef = normalizeRequestNoticeComparable(trimmedRef);
    const localDuplicate = records.find(
      (r) =>
        r.id !== targetId &&
        r.procedureType === 'طلب' &&
        normalizeRequestNoticeComparable(r.referenceNumber) === normNewRef
    );
    if (localDuplicate) {
      setFormError(
        `يوجد طلب محفوظ مسبقاً بنفس رقم القيد (${trimmedRef}). لا يمكن تكرار حفظ نفس السجل.`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const resolvedStatus = requestFormState.requestStatus || 'قيد الإعداد';
    const resolvedIssueDate =
      requestFormState.issueDate || editingRecord?.issueDate || getTodayCairoDate();

    const recordToSave: RequestNoticeRecord = {
      id: targetId,
      tabKey: 'requests',
      procedureType: 'طلب',
      referenceNumber: trimmedRef,
      issueDate: resolvedIssueDate,
      subject: trimmedSubject,
      description: requestFormState.description.trim(),
      notes: requestFormState.notes.trim(),
      linkedEntityType: requestFormState.linkedEntityType,
      linkedEntityId: requestFormState.linkedEntityType ? requestFormState.linkedEntityId : '',
      linkedEntityName: requestFormState.linkedEntityType ? requestFormState.linkedEntityName : '',
      linkedEntitySubLabel: requestFormState.linkedEntityType ? requestFormState.linkedEntitySubLabel : '',
      bailiffDeliveryDate: '',
      bailiffOffice: '',
      bailiffName: '',
      serviceAddress: '',
      bailiffStatus: '',
      submittedAuthority: trimmedAuthority,
      submissionDate: requestFormState.submissionDate,
      requestStatus: resolvedStatus,
      status: resolvedStatus,
      attachments: sanitizeRequestNoticeAttachments(targetId, 'طلب', requestAttachments),
      createdAt: editingRecord?.createdAt || nowIso,
      updatedAt: nowIso,
      createdById: editingRecord?.createdById || currentUser?.id || '',
      createdByName: editingRecord?.createdByName || currentUser?.fullName || '',
      updatedById: currentUser?.id || '',
      updatedByName: currentUser?.fullName || ''
    };

    await persistRecordStrictly(recordToSave);
  };

  // Dedicated Submit Handler 2: Announcements ONLY ('إعلان' -> 'announcements')
  const handleSubmitAnnouncementForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSaving) return;

    setFormError(null);
    const trimmedRef = announcementFormState.referenceNumber.trim();
    const trimmedSubject = announcementFormState.subject.trim();

    if (!trimmedRef) {
      setFormError('يرجى إدخال رقم الإعلان.');
      return;
    }
    if (!trimmedSubject) {
      setFormError('يرجى إدخال موضوع الإعلان.');
      return;
    }
    if (announcementFormState.linkedEntityType && !announcementFormState.linkedEntityId) {
      setFormError(
        `تم اختيار ربط الإعلان بـ«${LINK_TYPE_LABELS[announcementFormState.linkedEntityType]}»، يرجى اختيار العنصر المطلوب من القائمة أو اختيار «بدون ارتباط».`
      );
      return;
    }

    const targetId = editingRecord
      ? editingRecord.id
      : formRecordId || `rn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const ticketValidationErr = validateTicketDraftBeforeSubmit(targetId);
    if (ticketValidationErr) {
      setFormError(ticketValidationErr);
      return;
    }

    const normNewRef = normalizeRequestNoticeComparable(trimmedRef);
    const localDuplicate = records.find(
      (r) =>
        r.id !== targetId &&
        r.procedureType === 'إعلان' &&
        normalizeRequestNoticeComparable(r.referenceNumber) === normNewRef
    );
    if (localDuplicate) {
      setFormError(
        `يوجد إعلان محفوظ مسبقاً بنفس رقم القيد (${trimmedRef}). لا يمكن تكرار حفظ نفس السجل.`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const resolvedStatus = announcementFormState.bailiffStatus || 'ما زال بقلم المحضرين';
    const resolvedIssueDate =
      announcementFormState.issueDate || editingRecord?.issueDate || getTodayCairoDate();

    const recordToSave: RequestNoticeRecord = {
      id: targetId,
      tabKey: 'announcements',
      procedureType: 'إعلان',
      referenceNumber: trimmedRef,
      issueDate: resolvedIssueDate,
      subject: trimmedSubject,
      description: announcementFormState.description.trim(),
      notes: announcementFormState.notes.trim(),
      linkedEntityType: announcementFormState.linkedEntityType,
      linkedEntityId: announcementFormState.linkedEntityType ? announcementFormState.linkedEntityId : '',
      linkedEntityName: announcementFormState.linkedEntityType ? announcementFormState.linkedEntityName : '',
      linkedEntitySubLabel: announcementFormState.linkedEntityType
        ? announcementFormState.linkedEntitySubLabel
        : '',
      bailiffDeliveryDate: announcementFormState.bailiffDeliveryDate,
      bailiffOffice: announcementFormState.bailiffOffice.trim(),
      bailiffName: announcementFormState.bailiffName.trim(),
      serviceAddress: announcementFormState.serviceAddress.trim(),
      bailiffStatus: resolvedStatus,
      submittedAuthority: '',
      submissionDate: '',
      requestStatus: '',
      status: resolvedStatus,
      attachments: [],
      createdAt: editingRecord?.createdAt || nowIso,
      updatedAt: nowIso,
      createdById: editingRecord?.createdById || currentUser?.id || '',
      createdByName: editingRecord?.createdByName || currentUser?.fullName || '',
      updatedById: currentUser?.id || '',
      updatedByName: currentUser?.fullName || ''
    };

    await persistRecordStrictly(recordToSave);
  };

  // Dedicated Submit Handler 3: Warnings ONLY ('إنذار' -> 'warnings')
  const handleSubmitWarningForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSaving || isUploadingFormFiles || isUpdatingDocsModal) return;

    setFormError(null);
    const trimmedRef = warningFormState.referenceNumber.trim();
    const trimmedSubject = warningFormState.subject.trim();

    if (!trimmedRef) {
      setFormError('يرجى إدخال رقم الإنذار.');
      return;
    }
    if (!trimmedSubject) {
      setFormError('يرجى إدخال موضوع الإنذار.');
      return;
    }
    if (warningFormState.linkedEntityType && !warningFormState.linkedEntityId) {
      setFormError(
        `تم اختيار ربط الإنذار بـ«${LINK_TYPE_LABELS[warningFormState.linkedEntityType]}»، يرجى اختيار العنصر المطلوب من القائمة أو اختيار «بدون ارتباط».`
      );
      return;
    }

    const targetId = editingRecord
      ? editingRecord.id
      : formRecordId || `rn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const ticketValidationErr = validateTicketDraftBeforeSubmit(targetId);
    if (ticketValidationErr) {
      setFormError(ticketValidationErr);
      return;
    }

    const normNewRef = normalizeRequestNoticeComparable(trimmedRef);
    const localDuplicate = records.find(
      (r) =>
        r.id !== targetId &&
        r.procedureType === 'إنذار' &&
        normalizeRequestNoticeComparable(r.referenceNumber) === normNewRef
    );
    if (localDuplicate) {
      setFormError(
        `يوجد إنذار محفوظ مسبقاً بنفس رقم القيد (${trimmedRef}). لا يمكن تكرار حفظ نفس السجل.`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const resolvedStatus = warningFormState.bailiffStatus || 'ما زال بقلم المحضرين';
    const resolvedIssueDate =
      warningFormState.issueDate || editingRecord?.issueDate || getTodayCairoDate();

    const recordToSave: RequestNoticeRecord = {
      id: targetId,
      tabKey: 'warnings',
      procedureType: 'إنذار',
      referenceNumber: trimmedRef,
      issueDate: resolvedIssueDate,
      subject: trimmedSubject,
      description: warningFormState.description.trim(),
      notes: warningFormState.notes.trim(),
      linkedEntityType: warningFormState.linkedEntityType,
      linkedEntityId: warningFormState.linkedEntityType ? warningFormState.linkedEntityId : '',
      linkedEntityName: warningFormState.linkedEntityType ? warningFormState.linkedEntityName : '',
      linkedEntitySubLabel: warningFormState.linkedEntityType ? warningFormState.linkedEntitySubLabel : '',
      bailiffDeliveryDate: warningFormState.bailiffDeliveryDate,
      bailiffOffice: warningFormState.bailiffOffice.trim(),
      bailiffName: warningFormState.bailiffName.trim(),
      serviceAddress: warningFormState.serviceAddress.trim(),
      bailiffStatus: resolvedStatus,
      submittedAuthority: '',
      submissionDate: '',
      requestStatus: '',
      status: resolvedStatus,
      attachments: sanitizeRequestNoticeAttachments(targetId, 'إنذار', warningAttachments),
      createdAt: editingRecord?.createdAt || nowIso,
      updatedAt: nowIso,
      createdById: editingRecord?.createdById || currentUser?.id || '',
      createdByName: editingRecord?.createdByName || currentUser?.fullName || '',
      updatedById: currentUser?.id || '',
      updatedByName: currentUser?.fullName || ''
    };

    await persistRecordStrictly(recordToSave);
  };

  // Dedicated add opener matching the active tab (no generic add handler)
  const openAddForTab = (tab: RequestsSectionTab) => {
    if (tab === 'tickets') {
      setTicketAddTrigger((prev) => prev + 1);
      return;
    }
    if (tab === 'requests') {
      handleOpenAddRequestModal();
    } else if (tab === 'announcements') {
      handleOpenAddAnnouncementModal();
    } else {
      handleOpenAddWarningModal();
    }
  };

  // Isolated entity-linker card renderer bound explicitly to a single form's state
  const renderEntityLinkerCard = (
    sectionTitle: string,
    sectionSubtitle: string,
    state: SharedLinkedFields,
    onSelectLinkType: (nextType: RequestNoticeLinkedEntityType) => void,
    onSelectItem: (item: { id: string; name: string; subLabel: string }) => void,
    onClearSelection: () => void
  ) => (
    <FormCard title={sectionTitle} subtitle={sectionSubtitle} icon={Link2}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { key: '', label: 'بدون ارتباط', icon: X },
              { key: 'case', label: 'قضية', icon: Briefcase },
              { key: 'client', label: 'موكل', icon: UserIcon },
              { key: 'company', label: 'شركة', icon: Building2 }
            ] as const
          ).map((item) => {
            const active = state.linkedEntityType === item.key;
            const Icon = item.icon;
            return (
              <button
                key={item.key || 'none'}
                type="button"
                onClick={() => {
                  setFormError(null);
                  setEntitySearchQuery('');
                  onSelectLinkType(item.key);
                }}
                className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {state.linkedEntityType && state.linkedEntityId && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-[11px] font-black text-amber-800">
                العنصر المرتبط المحدد ({LINK_TYPE_LABELS[state.linkedEntityType]})
              </div>
              <div className="text-xs sm:text-sm font-black text-slate-900">
                {state.linkedEntityName}
              </div>
              {state.linkedEntitySubLabel && (
                <div className="text-[11px] text-slate-600">{state.linkedEntitySubLabel}</div>
              )}
              <div className="text-[10px] font-mono text-slate-500">
                ID: {state.linkedEntityId}
              </div>
            </div>
            <button
              type="button"
              onClick={onClearSelection}
              className="px-2.5 py-1 bg-white border border-amber-300 text-amber-900 rounded-lg text-[11px] font-bold hover:bg-amber-100 cursor-pointer shrink-0"
            >
              تغيير
            </button>
          </div>
        )}

        {state.linkedEntityType && (
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/70">
            <div className="p-2.5 bg-white border-b border-slate-200 relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={entitySearchQuery}
                onChange={(e) => setEntitySearchQuery(e.target.value)}
                placeholder={
                  state.linkedEntityType === 'case'
                    ? 'ابحث في القضايا (رقم القضية، السنة، الموكل، الخصم، المحكمة)...'
                    : state.linkedEntityType === 'client'
                    ? 'ابحث في الموكلين (الاسم، الهاتف، الرقم القومي)...'
                    : 'ابحث في الشركات (اسم الشركة، السجل التجاري، النشاط)...'
                }
                className="w-full min-h-[38px] pr-8 pl-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="max-h-52 overflow-y-auto divide-y divide-slate-200/70">
              {linkableEntities.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500 font-semibold">
                  لا توجد بيانات مسجلة مطابقة للبحث في {LINK_TYPE_LABELS[state.linkedEntityType]}.
                </div>
              ) : (
                linkableEntities.map((item) => {
                  const isSelected = state.linkedEntityId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        onSelectItem(item);
                      }}
                      className={`w-full text-right p-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-amber-50/90 text-slate-950'
                          : 'bg-white hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {item.name}
                        </div>
                        {item.subLabel && (
                          <div className="text-[11px] text-slate-500 truncate">
                            {item.subLabel}
                          </div>
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 ${
                          isSelected
                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {isSelected ? 'محدد' : 'اختيار'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </FormCard>
  );

  // Scoped attachments card ONLY for 'طلب' and 'إنذار' (never called by Announcements modal)
  const renderFormAttachmentsCard = (
    kind: 'طلب' | 'إنذار',
    attachments: RequestNoticeAttachment[],
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const sectionTitle = kind === 'طلب' ? 'مستندات الطلب' : 'مستندات الإنذار';
    const sectionSubtitle =
      kind === 'طلب'
        ? 'إرفاق ملفات PDF أو Word أو الصور الخاصة بهذا الطلب ومعاينتها وتنزيلها'
        : 'إرفاق ملفات PDF أو Word أو الصور الخاصة بهذا الإنذار ومعاينتها وتنزيلها';

    return (
      <FormCard title={sectionTitle} subtitle={sectionSubtitle} icon={Paperclip}>
        <div className="space-y-3.5">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={REQUEST_NOTICE_ALLOWED_EXTENSIONS.join(',')}
            onChange={(e) => void handleFormFileSelection(kind, e)}
            className="hidden"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 border border-dashed border-slate-300 rounded-xl">
            <div className="space-y-0.5">
              <div className="text-xs font-black text-slate-800">
                إرفاق ملف واحد أو عدة ملفات ({sectionTitle})
              </div>
              <div className="text-[11px] text-slate-500">
                الصيغ المدعومة: PDF و Word (.doc / .docx) والصور • مربوط بالمعرّف:{' '}
                <span className="font-mono text-slate-700">{formRecordId}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={isUploadingFormFiles || isUpdatingDocsModal || isSaving}
              onClick={() => inputRef.current?.click()}
              className="min-h-[40px] px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-slate-950 font-black text-xs rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 transition-colors"
            >
              {isUploadingFormFiles ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الرفع والتحقق...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>اختيار وإرفاق ملفات</span>
                </>
              )}
            </button>
          </div>

          {formUploadError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{formUploadError}</span>
            </div>
          )}

          {formUploadSuccess && (
            <div
              role="status"
              className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{formUploadSuccess}</span>
            </div>
          )}

          {attachments.length === 0 ? (
            <div className="text-center py-4 px-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-500">
              لا توجد مستندات مرفقة حالياً ضمن {sectionTitle}.
            </div>
          ) : (
            <div className="space-y-2">
              {attachments.map((att) => {
                const badge = getAttachmentTypeBadge(att.type);
                const AttachmentTypeIcon =
                  att.type === 'image' ? ImageIcon : att.type === 'pdf' ? FileText : FileIcon;
                const verifyInfo = attachmentVerificationMap[att.id];
                const showWarning =
                  verifyInfo?.status === 'warning' ||
                  (att.verificationStatus === 'unverified' && verifyInfo?.status !== 'verified');
                const warningText =
                  verifyInfo?.message ||
                  att.verificationWarning ||
                  'تعذر التحقق من وجود الملف في Cloudflare R2 أو الوصول إلى رابطه عبر الخادم.';

                return (
                  <div
                    key={att.id}
                    className={`bg-white border rounded-xl p-3 space-y-2.5 ${
                      showWarning ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
                          <AttachmentTypeIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-900 break-all">
                              {att.name}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-black ${badge.badgeClass}`}
                            >
                              {badge.label}
                            </span>
                            {verifyInfo?.status === 'checking' && (
                              <span className="text-[10px] font-bold text-slate-500 inline-flex items-center gap-1">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>جاري الفحص...</span>
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                            <span>{att.size}</span>
                            <span>•</span>
                            <span className="font-mono">{att.uploadDate}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewAttachment(att)}
                          className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>معاينة</span>
                        </button>
                        <a
                          href={getAttachmentOpenHref(att)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => logRequestNoticeAttachmentAccess(att, 'فتح')}
                          className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>فتح</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            logRequestNoticeAttachmentAccess(att, 'تنزيل');
                            void downloadFile(att);
                          }}
                          className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>تنزيل</span>
                        </button>
                        <button
                          type="button"
                          disabled={isUploadingFormFiles || isUpdatingDocsModal || isSaving}
                          onClick={() =>
                            triggerReuploadAttachment({
                              attachmentId: att.id,
                              recordId: editingRecord?.id || formRecordId,
                              procedureType: kind,
                              source: 'form'
                            })
                          }
                          className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 border ${
                            showWarning
                              ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 border-amber-500'
                              : 'bg-slate-100 hover:bg-amber-50 text-slate-800 border-slate-200 hover:border-amber-300'
                          }`}
                          title="إعادة رفع واستبدال هذا الملف في Cloudflare R2"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>إعادة رفع</span>
                        </button>
                        <button
                          type="button"
                          disabled={isUploadingFormFiles || isUpdatingDocsModal || isSaving}
                          onClick={() => void handleRemoveFormAttachment(kind, att.id)}
                          className="min-h-[32px] px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>

                    {showWarning && (
                      <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-bold">
                        <div className="flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>{warningText}</span>
                        </div>
                        <button
                          type="button"
                          disabled={isUploadingFormFiles || isUpdatingDocsModal || isSaving}
                          onClick={() =>
                            triggerReuploadAttachment({
                              attachmentId: att.id,
                              recordId: editingRecord?.id || formRecordId,
                              procedureType: kind,
                              source: 'form'
                            })
                          }
                          className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0 self-start sm:self-center"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>إعادة رفع الملف</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </FormCard>
    );
  };

  // Agenda Follow-up Ticket card renderer inside Add/Edit Record Modal
  const renderAgendaTicketCard = (
    procedureType: RequestNoticeProcedureType,
    referenceNumber: string,
    subject: string,
    linkedState: SharedLinkedFields,
    sectionTitle: string
  ) => {
    const existingTickets = editingRecord ? ticketsByRecordId.get(editingRecord.id) || [] : [];
    const linkedSummary =
      linkedState.linkedEntityType && linkedState.linkedEntityId
        ? `${LINK_TYPE_LABELS[linkedState.linkedEntityType]}: ${linkedState.linkedEntityName}`
        : 'بدون ارتباط';

    const handleToggleDraft = (checked: boolean) => {
      setFormError(null);
      if (checked) {
        const autoTitle =
          ticketDraft.title.trim() ||
          `متابعة ${procedureType}${referenceNumber.trim() ? ` رقم ${referenceNumber.trim()}` : ''}${
            subject.trim() ? ` - ${subject.trim()}` : ''
          }`;
        setTicketDraft((p) => ({
          ...p,
          enabled: true,
          title: autoTitle,
          followUpDate: p.followUpDate || getTodayCairoDate(),
          status: p.status || 'قيد المتابعة'
        }));
      } else {
        setTicketDraft(createInitialTicketDraft());
      }
    };

    return (
      <FormCard
        title={sectionTitle}
        subtitle="جدولة تذاكر متابعة مستقلة في أجندة المكتب (دون إنشاء جلسة محكمة أو جلسة خبير)"
        icon={BookmarkCheck}
      >
        <div className="space-y-4">
          {ticketInlineMessage && (
            <div
              role="status"
              className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{ticketInlineMessage}</span>
            </div>
          )}

          {/* Dedicated «إضافة تذكرة للأجندة» toolbar when editing an already-saved record */}
          {editingRecord && onSaveAgendaTicket && (
            <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-black text-teal-950">
                  إدارة تذاكر المتابعة لهذا {procedureType}
                </div>
                <div className="text-[11px] text-teal-800/85">
                  أضف تذكرة متابعة جديدة أو تاريخ متابعة إضافي مع الاحتفاظ بجميع التذاكر السابقة
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleOpenAddTicketModalForRecord(editingRecord, false)}
                  className="min-h-[38px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <CalendarPlus className="w-4 h-4" />
                  <span>إضافة تذكرة للأجندة</span>
                </button>
                {existingTickets.length > 0 && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleOpenAddTicketModalForRecord(editingRecord, false)}
                    className="min-h-[38px] px-3 py-1.5 bg-white hover:bg-teal-50 border border-teal-300 text-teal-900 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة تاريخ متابعة آخر</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Historical & active linked tickets when editing */}
          {editingRecord && existingTickets.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-black text-slate-800 flex items-center justify-between gap-2">
                <span>تذاكر المتابعة المسجلة ({existingTickets.length})</span>
                <span className="text-[11px] font-semibold text-teal-700">
                  تظهر كل تذكرة في يومها المحدد بالأجندة
                </span>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                {existingTickets.map((t) => {
                  const isBusy = updatingTicketId === t.id;
                  return (
                    <div
                      key={t.id}
                      className="bg-white border border-teal-200 rounded-xl p-3 space-y-2"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-900">{t.title}</span>
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${getTicketStatusBadgeClasses(
                                t.status
                              )}`}
                            >
                              {t.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 flex items-center gap-2 flex-wrap">
                            <span className="font-mono tabular-nums font-bold text-teal-800">
                              تاريخ المتابعة: {t.followUpDate}
                            </span>
                            {t.executedAt && t.status === 'تم التنفيذ' && (
                              <>
                                <span>•</span>
                                <span className="text-emerald-700 font-semibold font-mono tabular-nums">
                                  تم التنفيذ: {t.executedAt.slice(0, 10)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                          {AGENDA_TICKET_STATUSES.map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={isBusy || isSaving || t.status === st}
                              onClick={() => void handleInlineUpdateTicketStatus(t, st)}
                              className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-55 ${
                                t.status === st
                                  ? getTicketStatusBadgeClasses(st)
                                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                          {onSaveAgendaTicket && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleOpenEditTicketModal(t, editingRecord)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 text-slate-800 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>تعديل التذكرة</span>
                            </button>
                          )}
                          {onDeleteAgendaTicket && (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => {
                                setTicketDeleteError(null);
                                setTicketPendingDelete(t);
                              }}
                              className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>حذف التذكرة</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {t.followUpDetails && (
                        <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5 leading-relaxed">
                          {t.followUpDetails}
                        </div>
                      )}

                      {t.procedureType === 'طلب' ? (
                        (t.workCompleted || t.followUpNotes) && (
                          <div className="space-y-1.5 pt-0.5 text-[11px]">
                            {t.workCompleted && (
                              <div className="bg-sky-50/70 border border-sky-200 rounded-lg px-2.5 py-1.5 text-slate-800">
                                <span className="font-black text-sky-900">ما تم إنجازه من عمل: </span>
                                <span className="whitespace-pre-line">{t.workCompleted}</span>
                              </div>
                            )}
                            {t.followUpNotes && (
                              <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700">
                                <span className="font-black text-slate-800">ملاحظات: </span>
                                <span className="whitespace-pre-line">{t.followUpNotes}</span>
                              </div>
                            )}
                          </div>
                        )
                      ) : (
                        (t.receiptStatus || t.announcementResult || t.followUpNotes) && (
                          <div className="space-y-1.5 pt-0.5 text-[11px]">
                            {(t.receiptStatus || t.announcementResult) && (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {t.receiptStatus && (
                                  <span
                                    className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${getReceiptBadgeClasses(
                                      t.receiptStatus
                                    )}`}
                                  >
                                    الاستلام: {t.receiptStatus}
                                  </span>
                                )}
                                {t.receiptStatus === 'تم الاستلام' && (
                                  <span
                                    className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${getAnnouncementResultBadgeClasses(
                                      t.announcementResult
                                    )}`}
                                  >
                                    الإعلان: {t.announcementResult || 'لم تُحدد النتيجة بعد'}
                                  </span>
                                )}
                              </div>
                            )}
                            {t.followUpNotes && (
                              <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700">
                                <span className="font-black text-slate-800">ملاحظات: </span>
                                <span className="whitespace-pre-line">{t.followUpNotes}</span>
                              </div>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Inline draft toggle for new records (or quick inline add when creating) */}
          {!editingRecord && (
            <>
              <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={ticketDraft.enabled}
                    onChange={(e) => handleToggleDraft(e.target.checked)}
                    className="w-4 h-4 accent-teal-600 rounded cursor-pointer"
                  />
                  <div>
                    <div className="text-xs sm:text-sm font-black text-teal-950">
                      إضافة تذكرة للأجندة مع حفظ السجل
                    </div>
                    <div className="text-[11px] text-teal-800/80">
                      تظهر في تصنيف «تذاكر المتابعة» بتاريخها المحدد ويمكن إضافة أكثر من تاريخ متابعة
                    </div>
                  </div>
                </label>
              </div>

              {ticketDraft.enabled && (
                <div className="bg-white border border-teal-200 rounded-xl p-4 space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-[11px] text-slate-500 block">نوع الإجراء المرتبط</span>
                      <strong className="font-black text-teal-800">{procedureType}</strong>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">رقم الإجراء</span>
                      <strong className="font-mono tabular-nums font-bold text-slate-900">
                        {referenceNumber.trim() || 'يُربط برقم الإجراء أعلاه'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">الجهة / العنصر المرتبط</span>
                      <strong className="font-bold text-slate-800 block truncate">{linkedSummary}</strong>
                    </div>
                  </div>

                  <FormField
                    label="موضوع التذكرة"
                    required
                    value={ticketDraft.title}
                    onChange={(e) =>
                      setTicketDraft((p) => ({ ...p, title: e.target.value }))
                    }
                    placeholder={`مثال: متابعة ${procedureType} واستلام الرد / الصورة الرسمية`}
                  />

                  <FormGrid cols={2}>
                    <FormField
                      label="تاريخ المتابعة"
                      type="date"
                      required
                      value={ticketDraft.followUpDate}
                      onChange={(e) =>
                        setTicketDraft((p) => ({ ...p, followUpDate: e.target.value }))
                      }
                    />

                    <FormField label="حالة التذكرة" required>
                      <select
                        value={ticketDraft.status}
                        onChange={(e) =>
                          setTicketDraft((p) => ({
                            ...p,
                            status: e.target.value as AgendaTicketStatus
                          }))
                        }
                        className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                      >
                        {AGENDA_TICKET_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </FormField>
                  </FormGrid>

                  <FormField label="تفاصيل ما يجب متابعته">
                    <textarea
                      rows={2}
                      value={ticketDraft.followUpDetails}
                      onChange={(e) =>
                        setTicketDraft((p) => ({ ...p, followUpDetails: e.target.value }))
                      }
                      placeholder="حدد الإجراء المطلوب متابعته في الموعد المحدد..."
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                    />
                  </FormField>

                  {/* حقول متابعة التذكرة وفق نوع الإجراء (معزولة تماماً بين الطلبات والإعلانات/الإنذارات) */}
                  {procedureType === 'طلب' ? (
                    <div className="space-y-3 bg-sky-50/50 border border-sky-200 rounded-xl p-3.5">
                      <div className="text-xs font-black text-sky-950">
                        بيانات متابعة تذكرة الطلب
                      </div>
                      <FormField label="ما تم إنجازه من عمل">
                        <textarea
                          rows={2}
                          value={ticketDraft.workCompleted}
                          onChange={(e) =>
                            setTicketDraft((p) => ({ ...p, workCompleted: e.target.value }))
                          }
                          placeholder="سجّل ما تم اتخاذه من إجراءات أو إنجازه بشأن الطلب..."
                          className="w-full px-3.5 py-2 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                        />
                      </FormField>
                      <FormField label="ملاحظات (اختياري)">
                        <textarea
                          rows={2}
                          value={ticketDraft.followUpNotes}
                          onChange={(e) =>
                            setTicketDraft((p) => ({ ...p, followUpNotes: e.target.value }))
                          }
                          placeholder="أي ملاحظات إضافية تخص متابعة الطلب..."
                          className="w-full px-3.5 py-2 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                        />
                      </FormField>
                    </div>
                  ) : (
                    <div className="space-y-3 bg-teal-50/40 border border-teal-200 rounded-xl p-3.5">
                      <div className="text-xs font-black text-teal-950">
                        {procedureType === 'إعلان'
                          ? 'متابعة استلام ونتيجة الإعلان'
                          : 'متابعة استلام ونتيجة الإنذار'}
                      </div>
                      <FormGrid cols={ticketDraft.receiptStatus === 'تم الاستلام' ? 2 : 1}>
                        <FormField label="حالة الاستلام">
                          <select
                            value={ticketDraft.receiptStatus}
                            onChange={(e) => {
                              const nextReceipt = e.target.value as AgendaTicketReceiptStatus;
                              setTicketDraft((p) => ({
                                ...p,
                                receiptStatus: nextReceipt,
                                announcementResult:
                                  nextReceipt === 'تم الاستلام' ? p.announcementResult : ''
                              }));
                            }}
                            className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                          >
                            <option value="">-- لم تُحدد حالة الاستلام بعد --</option>
                            <option value="تم الاستلام">تم الاستلام</option>
                            <option value="لم يتم الاستلام">لم يتم الاستلام</option>
                          </select>
                        </FormField>

                        {ticketDraft.receiptStatus === 'تم الاستلام' && (
                          <FormField label="نتيجة الإعلان (مستقلة عن الاستلام)">
                            <select
                              value={ticketDraft.announcementResult}
                              onChange={(e) =>
                                setTicketDraft((p) => ({
                                  ...p,
                                  announcementResult: e.target.value as AgendaTicketAnnouncementResult
                                }))
                              }
                              className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                            >
                              <option value="">-- حدد نتيجة الإعلان --</option>
                              <option value="تم الإعلان">تم الإعلان</option>
                              <option value="لم يتم الإعلان">لم يتم الإعلان</option>
                            </select>
                          </FormField>
                        )}
                      </FormGrid>

                      <FormField label="ملاحظات">
                        <textarea
                          rows={2}
                          value={ticketDraft.followUpNotes}
                          onChange={(e) =>
                            setTicketDraft((p) => ({ ...p, followUpNotes: e.target.value }))
                          }
                          placeholder={
                            procedureType === 'إعلان'
                              ? 'سجّل أي تفاصيل تخص الإعلان أو المحضر أو سبب عدم الإعلان...'
                              : 'سجّل تفاصيل الإنذار وما تم بشأنه...'
                          }
                          className="w-full px-3.5 py-2 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                        />
                      </FormField>
                    </div>
                  )}

                  {/* Extra follow-up dates inside new-record ticket draft */}
                  {ticketDraft.extraFollowUps.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-200">
                      {ticketDraft.extraFollowUps.map((ex, idx) => (
                        <div
                          key={ex.key}
                          className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-teal-900">
                              تاريخ متابعة إضافي #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setTicketDraft((p) => ({
                                  ...p,
                                  extraFollowUps: p.extraFollowUps.filter((row) => row.key !== ex.key)
                                }))
                              }
                              className="p-1 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="إزالة هذا الموعد"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                          <FormGrid cols={2}>
                            <FormField
                              label="تاريخ المتابعة"
                              type="date"
                              required
                              value={ex.followUpDate}
                              onChange={(e) =>
                                setTicketDraft((p) => ({
                                  ...p,
                                  extraFollowUps: p.extraFollowUps.map((row) =>
                                    row.key === ex.key
                                      ? { ...row, followUpDate: e.target.value }
                                      : row
                                  )
                                }))
                              }
                            />
                            <FormField
                              label="موضوع التذكرة (اختياري)"
                              value={ex.title}
                              onChange={(e) =>
                                setTicketDraft((p) => ({
                                  ...p,
                                  extraFollowUps: p.extraFollowUps.map((row) =>
                                    row.key === ex.key ? { ...row, title: e.target.value } : row
                                  )
                                }))
                              }
                              placeholder="يستخدم نفس الموضوع الرئيسي إذا تُرك فارغاً"
                            />
                          </FormGrid>
                          <FormField label="تفاصيل المتابعة لهذا التاريخ">
                            <input
                              type="text"
                              value={ex.followUpDetails}
                              onChange={(e) =>
                                setTicketDraft((p) => ({
                                  ...p,
                                  extraFollowUps: p.extraFollowUps.map((row) =>
                                    row.key === ex.key
                                      ? { ...row, followUpDetails: e.target.value }
                                      : row
                                  )
                                }))
                              }
                              placeholder="تفاصيل المطلوب متابعته في هذا التاريخ..."
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-500"
                            />
                          </FormField>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pt-1 flex justify-start">
                    <button
                      type="button"
                      onClick={() =>
                        setTicketDraft((p) => ({
                          ...p,
                          extraFollowUps: [
                            ...p.extraFollowUps,
                            {
                              key: `ex_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                              followUpDate: '',
                              title: '',
                              followUpDetails: ''
                            }
                          ]
                        }))
                      }
                      className="min-h-[36px] px-3.5 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة تاريخ متابعة آخر</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </FormCard>
    );
  };

  const CurrentTabIcon = currentConfig.icon;

  return (
    <div className="space-y-4 animate-fadeIn" dir="rtl">
      <input
        ref={reuploadFileInputRef}
        type="file"
        accept={REQUEST_NOTICE_ALLOWED_EXTENSIONS.join(',')}
        onChange={(e) => void handleReuploadFileSelection(e)}
        className="hidden"
      />
      {/* Compact Section Header */}
      <div className="re-dark-panel bg-slate-900 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-4 sm:p-5 text-white shadow-lg border border-slate-800 relative overflow-hidden">
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-amber-500/20 border border-amber-500/35 rounded-xl flex items-center justify-center text-amber-400 shrink-0">
              <ScrollText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-xl font-black tracking-tight text-white">
                الطلبات والإعلانات والإنذارات
              </h2>
              <p className="text-xs text-slate-300 font-medium mt-0.5 leading-relaxed">
                متابعة وإدارة الطلبات القضائية والإعلانات والإنذارات الرسمية من مكان واحد
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openAddForTab(activeTab)}
            className="min-h-[42px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm px-4 py-2 rounded-xl inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{activeTab === 'tickets' ? 'إضافة تذكرة جديدة' : currentConfig.addButtonLabel}</span>
          </button>
        </div>
      </div>

      {/* Confirmed Save Success Banner (Shown ONLY after confirmed DB write) */}
      {confirmedSuccessMessage && (
        <div
          role="status"
          className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-center justify-between gap-3 text-xs sm:text-sm text-emerald-900 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="font-bold">{confirmedSuccessMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setConfirmedSuccessMessage(null)}
            aria-label="إغلاق رسالة النجاح"
            className="p-1.5 text-emerald-700 hover:bg-emerald-100 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {deepLinkError && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 flex items-center justify-between gap-3 text-xs sm:text-sm text-rose-900 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            <span className="font-bold">{deepLinkError}</span>
          </div>
          <button
            type="button"
            onClick={() => setDeepLinkError(null)}
            aria-label="إغلاق التنبيه"
            className="p-1.5 text-rose-700 hover:bg-rose-100 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Unified Navigation Tabs + Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 shadow-xs space-y-3.5">
        <div
          role="tablist"
          aria-label="أقسام الطلبات والإعلانات والإنذارات والتذاكر"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
        >
          {TAB_ORDER.map((tabId) => {
            const isTickets = tabId === 'tickets';
            const cfg = isTickets ? null : TAB_CONFIGS[tabId];
            const Icon = isTickets ? Ticket : cfg!.icon;
            const label = isTickets ? 'التذاكر' : cfg!.label;
            const isActive = activeTab === tabId;
            const count = isTickets ? serviceTickets.length : recordsByTab[tabId].length;

            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                id={`tab-btn-${tabId}`}
                aria-selected={isActive}
                aria-controls={`tab-panel-${tabId}`}
                onClick={() => handleTabSwitch(tabId)}
                className={`min-h-[44px] px-2.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 sm:gap-2 transition-all cursor-pointer whitespace-nowrap border ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm font-black'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-950' : 'text-slate-500'}`} />
                <span className="truncate">{label}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] font-black ${
                    isActive ? 'text-slate-950/80' : 'text-slate-500'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        {activeTab !== 'tickets' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center pt-1 border-t border-slate-100">
            {/* Search Input */}
            <div className="lg:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={currentFilters.searchQuery}
                onChange={(e) => updateCurrentTabFilter({ searchQuery: e.target.value })}
                placeholder={currentConfig.searchPlaceholder}
                aria-label={`بحث داخل ${currentConfig.label}`}
                className="w-full min-h-[40px] pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
              />
            </div>

            {/* Linked Entity Filter */}
            <div className="lg:col-span-3 relative">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={currentFilters.linkTypeFilter}
                onChange={(e) => updateCurrentTabFilter({ linkTypeFilter: e.target.value })}
                aria-label={`تصفية حسب الارتباط في ${currentConfig.label}`}
                className="w-full min-h-[40px] pr-8 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <option value="الكل">كل الارتباطات</option>
                <option value="case">مرتبط بقضية</option>
                <option value="client">مرتبط بموكل</option>
                <option value="company">مرتبط بشركة</option>
                <option value="none">بدون ارتباط</option>
              </select>
            </div>

            {/* Status Filter */}
            <div className="lg:col-span-2">
              <select
                value={currentFilters.statusFilter}
                onChange={(e) => updateCurrentTabFilter({ statusFilter: e.target.value })}
                aria-label={`تصفية حسب حالة ${currentConfig.label}`}
                className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <option value="الكل">كل الحالات</option>
                {currentConfig.statuses.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            {/* Date Filter + Reset */}
            <div className="lg:col-span-2 flex items-center gap-2">
              <div className="relative flex-1">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={currentFilters.dateFilter}
                  onChange={(e) => updateCurrentTabFilter({ dateFilter: e.target.value })}
                  aria-label={`تصفية حسب تاريخ ${currentConfig.label}`}
                  className="w-full min-h-[40px] pr-8 pl-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums text-slate-800"
                />
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetCurrentTabFilters}
                  title="إعادة ضبط البحث والتصفية"
                  className="min-h-[40px] min-w-[40px] px-2.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Active Tab Panel */}
      <section
        id={`tab-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-btn-${activeTab}`}
        className="space-y-4"
      >
        {activeTab === 'tickets' ? (
          <ServiceTicketsTab
            tickets={serviceTickets}
            cases={cases}
            clients={clients}
            companies={companies}
            users={users}
            currentUser={currentUser}
            onSaveTicket={async (ticket, isEdit) => {
              if (!onSaveServiceTicket) {
                throw new Error('خدمة حفظ التذاكر غير مفعّلة حالياً.');
              }
              return onSaveServiceTicket(ticket, isEdit);
            }}
            onDeleteTicket={onDeleteServiceTicket}
            isTicketsLoaded={isServiceTicketsLoaded}
            addTicketTrigger={ticketAddTrigger}
            initialTicketToOpen={initialServiceTicketToOpen}
            onClearInitialTicketToOpen={onClearInitialServiceTicketToOpen}
          />
        ) : (
        <div className="rn-scroll-board rounded-2xl overflow-hidden">
          <div className="rn-scroll-board-header px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
                <CurrentTabIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs sm:text-sm font-black text-white whitespace-nowrap">
                    جدول {currentConfig.label}
                  </h4>
                  <span className="font-mono tabular-nums text-[11px] font-black px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-amber-200">
                    {filteredRecords.length}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 hidden sm:block truncate">
                  {currentConfig.description}
                </p>
              </div>
            </div>

            {/* Horizontal Scroll Controls for Mobile & Desktop */}
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] text-amber-200/90 font-semibold hidden md:inline ml-1">
                مرّر أفقيًا للتنقل بين الأعمدة
              </span>
              <button
                type="button"
                onClick={() => scrollTableHorizontally('right')}
                title="تمرير لليمين"
                aria-label="تمرير الجدول لليمين"
                className="rn-scroll-board-nav-btn min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span>يمين</span>
              </button>
              <button
                type="button"
                onClick={() => scrollTableHorizontally('left')}
                title="تمرير لليسار"
                aria-label="تمرير الجدول لليسار"
                className="rn-scroll-board-nav-btn min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>يسار</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div ref={tableScrollRef} className="rn-scroll-board-scroll">
            <table
              className={`w-full text-right ${
                activeTab === 'announcements' ? 'min-w-[980px]' : 'min-w-[1160px]'
              }`}
            >
              <thead>
                <tr className="text-xs font-extrabold">
                  <th className="py-3.5 px-4 whitespace-nowrap min-w-[115px]">{currentConfig.refLabel}</th>
                  <th className="py-3.5 px-4 whitespace-nowrap min-w-[115px]">تاريخ التحرير</th>
                  <th className="py-3.5 px-4 whitespace-nowrap min-w-[210px]">موضوع الإجراء</th>
                  {activeTab === 'requests' ? (
                    <>
                      <th className="py-3.5 px-4 whitespace-nowrap min-w-[175px]">الجهة المقدَّم إليها</th>
                      <th className="py-3.5 px-4 whitespace-nowrap min-w-[125px]">تاريخ التقديم</th>
                    </>
                  ) : (
                    <>
                      <th className="py-3.5 px-4 whitespace-nowrap min-w-[175px]">قلم المحضرين / المحضر</th>
                      <th className="py-3.5 px-4 whitespace-nowrap min-w-[175px]">التسليم والعنوان</th>
                    </>
                  )}
                  <th className="py-3.5 px-4 whitespace-nowrap min-w-[180px]">الارتباط</th>
                  <th className="py-3.5 px-4 whitespace-nowrap min-w-[140px]">الحالة</th>
                  <th className="py-3.5 px-4 whitespace-nowrap min-w-[195px]">ملاحظات</th>
                  {activeTab === 'requests' && (
                    <th className="py-3.5 px-4 whitespace-nowrap min-w-[260px]">مستندات الطلب</th>
                  )}
                  {activeTab === 'warnings' && (
                    <th className="py-3.5 px-4 whitespace-nowrap min-w-[260px]">مستندات الإنذار</th>
                  )}
                  <th className="py-3.5 px-4 whitespace-nowrap text-center min-w-[265px]">إجراء</th>
                </tr>
              </thead>
              <tbody className="text-xs sm:text-[13px] text-slate-800">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={activeTab === 'announcements' ? 9 : 10} className="py-12 px-4 text-center">
                      <div className="max-w-md mx-auto space-y-3">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 mx-auto">
                          <CurrentTabIcon className="w-6 h-6" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-black text-slate-900">
                            {hasActiveFilters
                              ? `لا توجد نتائج مطابقة للبحث أو التصفية في ${currentConfig.label}`
                              : currentConfig.emptyTitle}
                          </p>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {hasActiveFilters
                              ? 'يمكنك تعديل كلمات البحث أو إعادة ضبط فلاتر التصفية لعرض جميع السجلات.'
                              : currentConfig.emptySubtitle}
                          </p>
                        </div>
                        <div className="pt-1 flex items-center justify-center gap-2">
                          {hasActiveFilters ? (
                            <button
                              type="button"
                              onClick={resetCurrentTabFilters}
                              className="min-h-[40px] px-4 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>إعادة ضبط التصفية</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openAddForTab(activeTab)}
                              className="min-h-[40px] px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{currentConfig.addButtonLabel}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((record) => (
                    <tr key={record.id} className="align-top">
                      <td className="py-3.5 px-4 font-mono tabular-nums font-black text-slate-950 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenDetailsModal(record)}
                          className="hover:text-amber-700 underline-offset-4 hover:underline cursor-pointer text-right"
                        >
                          {record.referenceNumber}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                        {record.issueDate || '-'}
                      </td>
                      <td className="py-3.5 px-4 min-w-[210px] max-w-[280px]">
                        <button
                          type="button"
                          onClick={() => handleOpenDetailsModal(record)}
                          className="font-black text-slate-950 hover:text-amber-800 leading-relaxed text-right cursor-pointer break-words"
                        >
                          {record.subject}
                        </button>
                        {record.description && (
                          <div className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                            {record.description}
                          </div>
                        )}
                      </td>

                      {activeTab === 'requests' ? (
                        <>
                          <td className="py-3.5 px-4 min-w-[175px] max-w-[240px] text-slate-800 font-semibold leading-relaxed">
                            {record.submittedAuthority || '-'}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                            {record.submissionDate || '-'}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-3.5 px-4 min-w-[175px] max-w-[230px] text-slate-800">
                            <div className="font-bold text-slate-900 leading-relaxed">{record.bailiffOffice || '-'}</div>
                            {record.bailiffName && (
                              <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                                المحضر: {record.bailiffName}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 min-w-[175px] max-w-[230px] text-slate-700">
                            <div className="font-mono tabular-nums font-semibold">
                              {record.bailiffDeliveryDate || '-'}
                            </div>
                            {record.serviceAddress && (
                              <div className="text-[11px] text-slate-600 mt-0.5 line-clamp-2 leading-relaxed">
                                {record.serviceAddress}
                              </div>
                            )}
                          </td>
                        </>
                      )}

                      <td className="py-3.5 px-4 min-w-[180px] max-w-[240px]">
                        {record.linkedEntityType && record.linkedEntityId ? (
                          <div className="space-y-1">
                            <span className="inline-block text-[10px] font-black text-amber-900 bg-amber-100/80 border border-amber-300 px-2 py-0.5 rounded-md">
                              {LINK_TYPE_LABELS[record.linkedEntityType]}
                            </span>
                            <div className="font-bold text-slate-900 text-[11.5px] leading-relaxed break-words">
                              {record.linkedEntityName || record.linkedEntityId}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500 text-xs">بدون ارتباط</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[11px] font-black ${getStatusBadgeClasses(
                            record.status
                          )}`}
                        >
                          {record.status}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 min-w-[195px] max-w-[260px] text-slate-700">
                        <div className="space-y-1.5">
                          <span className="line-clamp-2 block leading-relaxed">{record.notes || '-'}</span>
                          {(() => {
                            const recTickets = ticketsByRecordId.get(record.id) || [];
                            if (recTickets.length === 0) return null;
                            const activeCount = recTickets.filter((t) => t.status === 'قيد المتابعة').length;
                            return (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-teal-300 bg-teal-50 text-teal-900 text-[10px] font-black whitespace-nowrap">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>
                                  {activeCount > 0
                                    ? `${activeCount} تذكرة قيد المتابعة`
                                    : `${recTickets.length} تذكرة بالأجندة`}
                                </span>
                              </span>
                            );
                          })()}
                        </div>
                      </td>

                      {activeTab !== 'announcements' && (() => {
                        const rowAttachments = getScopedRecordAttachments(record);
                        return (
                          <td className="py-3.5 px-4 min-w-[260px] max-w-[330px]">
                            <div className="space-y-2">
                              {rowAttachments.length > 0 ? (
                                <div className="space-y-1.5">
                                  {rowAttachments.map((att) => {
                                    const badge = getAttachmentTypeBadge(att.type);
                                    return (
                                      <div
                                        key={att.id}
                                        className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                                      >
                                        <div className="min-w-0 flex-1 flex items-center gap-1.5">
                                          <span
                                            className={`px-1.5 py-0.5 rounded border text-[9px] font-black shrink-0 ${badge.badgeClass}`}
                                          >
                                            {badge.label}
                                          </span>
                                          <span
                                            className="text-[11px] font-bold text-slate-900 truncate"
                                            title={att.name}
                                          >
                                            {att.name}
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => setPreviewAttachment(att)}
                                            title="معاينة"
                                            className="p-1.5 rounded bg-white hover:bg-amber-50 border border-slate-200 text-slate-700 hover:text-amber-700 cursor-pointer"
                                          >
                                            <Eye className="w-3.5 h-3.5" />
                                          </button>
                                          <a
                                            href={getAttachmentOpenHref(att)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={() => logRequestNoticeAttachmentAccess(att, 'فتح')}
                                            title="فتح"
                                            className="p-1.5 rounded bg-white hover:bg-blue-50 border border-slate-200 text-slate-700 hover:text-blue-700 inline-flex items-center justify-center"
                                          >
                                            <ExternalLink className="w-3.5 h-3.5" />
                                          </a>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              logRequestNoticeAttachmentAccess(att, 'تنزيل');
                                              void downloadFile(att);
                                            }}
                                            title="تنزيل"
                                            className="p-1.5 rounded bg-white hover:bg-emerald-50 border border-slate-200 text-slate-700 hover:text-emerald-700 cursor-pointer"
                                          >
                                            <Download className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-500">لا توجد مستندات مرفقة</div>
                              )}

                              <button
                                type="button"
                                onClick={() => handleOpenDocsModal(record)}
                                className="min-h-[32px] px-2.5 py-1 bg-white hover:bg-amber-50 border border-slate-300 hover:border-amber-400 text-slate-800 hover:text-amber-900 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Paperclip className="w-3.5 h-3.5" />
                                <span>
                                  {rowAttachments.length > 0
                                    ? `إدارة المستندات (${rowAttachments.length})`
                                    : 'إرفاق مستندات'}
                                </span>
                              </button>
                            </div>
                          </td>
                        );
                      })()}

                      <td className="py-3.5 px-4 text-center whitespace-nowrap min-w-[265px]">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDetailsModal(record)}
                            className="min-h-[36px] px-3 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-950 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>التفاصيل والتذاكر</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(record)}
                            className="min-h-[36px] px-3 py-1.5 bg-slate-100 hover:bg-amber-50 border border-slate-300 hover:border-amber-400 text-slate-800 hover:text-amber-900 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>تعديل</span>
                          </button>
                          {onDeleteRecord && (
                            <button
                              type="button"
                              onClick={() => {
                                setRecordDeleteError(null);
                                setRecordPendingDelete(record);
                              }}
                              className="min-h-[36px] px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        )}
      </section>

      {/* ١. نموذج مستقل ومخصص لقسم الطلبات فقط */}
      <BaseModal
        isOpen={activeFormModal === 'requests'}
        onClose={handleCloseModal}
        title={
          editingRecord
            ? `تعديل الطلب (${editingRecord.referenceNumber})`
            : 'إضافة طلب جديد'
        }
        description={
          editingRecord
            ? 'تحديث بيانات الطلب مع الحفاظ على معرّفه وارتباطاته ومستنداته'
            : 'أدخل بيانات الطلب واربطه بالقضية أو الموكل أو الشركة'
        }
        icon={FileText}
        size="2xl"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton
              type="button"
              onClick={handleCloseModal}
              disabled={isSaving || isUploadingFormFiles || isUpdatingDocsModal}
            >
              إلغاء
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="request-only-form"
              icon={Save}
              isLoading={isSaving}
              disabled={isSaving || isUploadingFormFiles || isUpdatingDocsModal}
            >
              {isSaving ? 'جاري الحفظ والتأكيد...' : 'حفظ الطلب'}
            </PrimaryButton>
          </div>
        }
      >
        <form id="request-only-form" onSubmit={handleSubmitRequestForm} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3.5 flex items-start gap-2.5 text-xs sm:text-sm font-bold"
            >
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{formError}</span>
            </div>
          )}

          {/* البيانات الأساسية للطلب */}
          <FormCard
            title="البيانات الأساسية للطلب"
            subtitle="رقم القيد والموضوع والتفاصيل"
            icon={FileText}
          >
            <div className="space-y-4">
              <FormGrid cols={2}>
                <FormField
                  label="رقم الطلب"
                  required
                  value={requestFormState.referenceNumber}
                  onChange={(e) =>
                    setRequestFormState((p) => ({ ...p, referenceNumber: e.target.value }))
                  }
                  placeholder="أدخل رقم الطلب"
                />
                <FormField
                  label="موضوع الطلب"
                  required
                  value={requestFormState.subject}
                  onChange={(e) =>
                    setRequestFormState((p) => ({ ...p, subject: e.target.value }))
                  }
                  placeholder="أدخل موضوع الطلب"
                />
              </FormGrid>

              <FormField label="وصف الطلب أو مضمونه">
                <textarea
                  rows={3}
                  value={requestFormState.description}
                  onChange={(e) =>
                    setRequestFormState((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="اكتب وصفاً تفصيلياً لمضمون الطلب..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>

              <FormField label="ملاحظات إضافية">
                <textarea
                  rows={2}
                  value={requestFormState.notes}
                  onChange={(e) =>
                    setRequestFormState((p) => ({ ...p, notes: e.target.value }))
                  }
                  placeholder="أي ملاحظات إضافية تتعلق بالطلب..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>
            </div>
          </FormCard>

          {/* بيانات تقديم الطلب */}
          <FormCard
            title="بيانات تقديم الطلب"
            subtitle="الجهة المقدَّم إليها وتاريخ التقديم وحالته"
            icon={ScrollText}
          >
            <div className="space-y-4">
              <FormField
                label="الجهة المقدَّم إليها الطلب"
                required
                value={requestFormState.submittedAuthority}
                onChange={(e) =>
                  setRequestFormState((p) => ({ ...p, submittedAuthority: e.target.value }))
                }
                placeholder="مثال: محكمة جنوب القاهرة / نيابة المعادي / مصلحة الشهر العقاري"
              />

              <FormGrid cols={2}>
                <FormField
                  label="تاريخ تقديم الطلب"
                  type="date"
                  value={requestFormState.submissionDate}
                  onChange={(e) =>
                    setRequestFormState((p) => ({ ...p, submissionDate: e.target.value }))
                  }
                />
                <FormField label="حالة الطلب" required>
                  <select
                    value={requestFormState.requestStatus}
                    onChange={(e) =>
                      setRequestFormState((p) => ({ ...p, requestStatus: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                  >
                    {REQUEST_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </FormField>
              </FormGrid>
            </div>
          </FormCard>

          {/* ربط الطلب */}
          {renderEntityLinkerCard(
            'ربط الطلب',
            'اربط الطلب بقضية أو موكل أو شركة مسجلة',
            requestFormState,
            (nextType) =>
              setRequestFormState((p) =>
                p.linkedEntityType === nextType
                  ? p
                  : {
                      ...p,
                      linkedEntityType: nextType,
                      linkedEntityId: '',
                      linkedEntityName: '',
                      linkedEntitySubLabel: ''
                    }
              ),
            (item) =>
              setRequestFormState((p) => ({
                ...p,
                linkedEntityId: item.id,
                linkedEntityName: item.name,
                linkedEntitySubLabel: item.subLabel
              })),
            () =>
              setRequestFormState((p) => ({
                ...p,
                linkedEntityId: '',
                linkedEntityName: '',
                linkedEntitySubLabel: ''
              }))
          )}

          {/* مستندات الطلب */}
          {renderFormAttachmentsCard('طلب', requestAttachments, requestFormFileInputRef)}

          {/* تذكرة الأجندة */}
          {renderAgendaTicketCard(
            'طلب',
            requestFormState.referenceNumber,
            requestFormState.subject,
            requestFormState,
            'تذكرة الأجندة'
          )}
        </form>
      </BaseModal>

      {/* ٢. نموذج مستقل ومخصص لقسم الإعلانات فقط */}
      <BaseModal
        isOpen={activeFormModal === 'announcements'}
        onClose={handleCloseModal}
        title={
          editingRecord
            ? `تعديل الإعلان (${editingRecord.referenceNumber})`
            : 'إضافة إعلان جديد'
        }
        description={
          editingRecord
            ? 'تحديث بيانات الإعلان مع الحفاظ على معرّفه وارتباطاته المسجلة'
            : 'أدخل بيانات الإعلان وتفاصيل قلم المحضرين'
        }
        icon={Megaphone}
        size="2xl"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton type="button" onClick={handleCloseModal} disabled={isSaving}>
              إلغاء
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="announcement-only-form"
              icon={Save}
              isLoading={isSaving}
              disabled={isSaving}
            >
              {isSaving ? 'جاري الحفظ والتأكيد...' : 'حفظ الإعلان'}
            </PrimaryButton>
          </div>
        }
      >
        <form id="announcement-only-form" onSubmit={handleSubmitAnnouncementForm} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3.5 flex items-start gap-2.5 text-xs sm:text-sm font-bold"
            >
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{formError}</span>
            </div>
          )}

          {/* البيانات الأساسية للإعلان */}
          <FormCard
            title="البيانات الأساسية للإعلان"
            subtitle="رقم القيد والموضوع والتفاصيل"
            icon={Megaphone}
          >
            <div className="space-y-4">
              <FormGrid cols={2}>
                <FormField
                  label="رقم الإعلان"
                  required
                  value={announcementFormState.referenceNumber}
                  onChange={(e) =>
                    setAnnouncementFormState((p) => ({ ...p, referenceNumber: e.target.value }))
                  }
                  placeholder="أدخل رقم الإعلان"
                />
                <FormField
                  label="موضوع الإعلان"
                  required
                  value={announcementFormState.subject}
                  onChange={(e) =>
                    setAnnouncementFormState((p) => ({ ...p, subject: e.target.value }))
                  }
                  placeholder="أدخل موضوع الإعلان"
                />
              </FormGrid>

              <FormField label="وصف الإعلان أو مضمونه">
                <textarea
                  rows={3}
                  value={announcementFormState.description}
                  onChange={(e) =>
                    setAnnouncementFormState((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="اكتب وصفاً تفصيلياً لمضمون الإعلان..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>

              <FormField label="ملاحظات إضافية">
                <textarea
                  rows={2}
                  value={announcementFormState.notes}
                  onChange={(e) =>
                    setAnnouncementFormState((p) => ({ ...p, notes: e.target.value }))
                  }
                  placeholder="أي ملاحظات إضافية تتعلق بالإعلان..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>
            </div>
          </FormCard>

          {/* بيانات الإعلان والمحضرين */}
          <FormCard
            title="بيانات الإعلان والمحضرين"
            subtitle="قلم المحضرين وعنوان المعلن إليه وحالة الإعلان"
            icon={Megaphone}
          >
            <div className="space-y-4">
              <FormGrid cols={2}>
                <FormField
                  label="تاريخ تسليم الإعلان للمحضرين"
                  type="date"
                  value={announcementFormState.bailiffDeliveryDate}
                  onChange={(e) =>
                    setAnnouncementFormState((p) => ({ ...p, bailiffDeliveryDate: e.target.value }))
                  }
                />
                <FormField
                  label="قلم المحضرين المختص"
                  value={announcementFormState.bailiffOffice}
                  onChange={(e) =>
                    setAnnouncementFormState((p) => ({ ...p, bailiffOffice: e.target.value }))
                  }
                  placeholder="مثال: قلم محضرين المعادي"
                />
              </FormGrid>

              <FormGrid cols={2}>
                <FormField
                  label="اسم المحضر المختص"
                  value={announcementFormState.bailiffName}
                  onChange={(e) =>
                    setAnnouncementFormState((p) => ({ ...p, bailiffName: e.target.value }))
                  }
                  placeholder="اسم المحضر المسؤول عن الإعلان"
                />
                <FormField label="حالة الإعلان" required>
                  <select
                    value={announcementFormState.bailiffStatus}
                    onChange={(e) =>
                      setAnnouncementFormState((p) => ({ ...p, bailiffStatus: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                  >
                    {BAILIFF_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </FormField>
              </FormGrid>

              <FormField
                label="عنوان الإعلان"
                value={announcementFormState.serviceAddress}
                onChange={(e) =>
                  setAnnouncementFormState((p) => ({ ...p, serviceAddress: e.target.value }))
                }
                placeholder="أدخل عنوان المعلن إليه بالتفصيل"
              />
            </div>
          </FormCard>

          {/* ربط الإعلان */}
          {renderEntityLinkerCard(
            'ربط الإعلان',
            'اربط الإعلان بقضية أو موكل أو شركة مسجلة',
            announcementFormState,
            (nextType) =>
              setAnnouncementFormState((p) =>
                p.linkedEntityType === nextType
                  ? p
                  : {
                      ...p,
                      linkedEntityType: nextType,
                      linkedEntityId: '',
                      linkedEntityName: '',
                      linkedEntitySubLabel: ''
                    }
              ),
            (item) =>
              setAnnouncementFormState((p) => ({
                ...p,
                linkedEntityId: item.id,
                linkedEntityName: item.name,
                linkedEntitySubLabel: item.subLabel
              })),
            () =>
              setAnnouncementFormState((p) => ({
                ...p,
                linkedEntityId: '',
                linkedEntityName: '',
                linkedEntitySubLabel: ''
              }))
          )}

          {/* تذكرة الأجندة */}
          {renderAgendaTicketCard(
            'إعلان',
            announcementFormState.referenceNumber,
            announcementFormState.subject,
            announcementFormState,
            'تذكرة الأجندة'
          )}
        </form>
      </BaseModal>

      {/* ٣. نموذج مستقل ومخصص لقسم الإنذارات فقط */}
      <BaseModal
        isOpen={activeFormModal === 'warnings'}
        onClose={handleCloseModal}
        title={
          editingRecord
            ? `تعديل الإنذار (${editingRecord.referenceNumber})`
            : 'إضافة إنذار جديد'
        }
        description={
          editingRecord
            ? 'تحديث بيانات الإنذار مع الحفاظ على معرّفه وارتباطاته ومستنداته'
            : 'أدخل بيانات الإنذار وتفاصيل قلم المحضرين'
        }
        icon={AlertTriangle}
        size="2xl"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton
              type="button"
              onClick={handleCloseModal}
              disabled={isSaving || isUploadingFormFiles || isUpdatingDocsModal}
            >
              إلغاء
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="warning-only-form"
              icon={Save}
              isLoading={isSaving}
              disabled={isSaving || isUploadingFormFiles || isUpdatingDocsModal}
            >
              {isSaving ? 'جاري الحفظ والتأكيد...' : 'حفظ الإنذار'}
            </PrimaryButton>
          </div>
        }
      >
        <form id="warning-only-form" onSubmit={handleSubmitWarningForm} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3.5 flex items-start gap-2.5 text-xs sm:text-sm font-bold"
            >
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{formError}</span>
            </div>
          )}

          {/* البيانات الأساسية للإنذار */}
          <FormCard
            title="البيانات الأساسية للإنذار"
            subtitle="رقم القيد والموضوع والتفاصيل"
            icon={AlertTriangle}
          >
            <div className="space-y-4">
              <FormGrid cols={2}>
                <FormField
                  label="رقم الإنذار"
                  required
                  value={warningFormState.referenceNumber}
                  onChange={(e) =>
                    setWarningFormState((p) => ({ ...p, referenceNumber: e.target.value }))
                  }
                  placeholder="أدخل رقم الإنذار"
                />
                <FormField
                  label="موضوع الإنذار"
                  required
                  value={warningFormState.subject}
                  onChange={(e) =>
                    setWarningFormState((p) => ({ ...p, subject: e.target.value }))
                  }
                  placeholder="أدخل موضوع الإنذار"
                />
              </FormGrid>

              <FormField label="وصف الإنذار أو مضمونه">
                <textarea
                  rows={3}
                  value={warningFormState.description}
                  onChange={(e) =>
                    setWarningFormState((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="اكتب وصفاً تفصيلياً لمضمون الإنذار..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>

              <FormField label="ملاحظات إضافية">
                <textarea
                  rows={2}
                  value={warningFormState.notes}
                  onChange={(e) =>
                    setWarningFormState((p) => ({ ...p, notes: e.target.value }))
                  }
                  placeholder="أي ملاحظات إضافية تتعلق بالإنذار..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>
            </div>
          </FormCard>

          {/* بيانات الإنذار والمحضرين */}
          <FormCard
            title="بيانات الإنذار والمحضرين"
            subtitle="قلم المحضرين وعنوان المنذر إليه وحالة الإنذار"
            icon={AlertTriangle}
          >
            <div className="space-y-4">
              <FormGrid cols={2}>
                <FormField
                  label="تاريخ تسليم الإنذار للمحضرين"
                  type="date"
                  value={warningFormState.bailiffDeliveryDate}
                  onChange={(e) =>
                    setWarningFormState((p) => ({ ...p, bailiffDeliveryDate: e.target.value }))
                  }
                />
                <FormField
                  label="قلم المحضرين المختص"
                  value={warningFormState.bailiffOffice}
                  onChange={(e) =>
                    setWarningFormState((p) => ({ ...p, bailiffOffice: e.target.value }))
                  }
                  placeholder="مثال: قلم محضرين المعادي"
                />
              </FormGrid>

              <FormGrid cols={2}>
                <FormField
                  label="اسم المحضر المختص"
                  value={warningFormState.bailiffName}
                  onChange={(e) =>
                    setWarningFormState((p) => ({ ...p, bailiffName: e.target.value }))
                  }
                  placeholder="اسم المحضر المسؤول عن تنفيذ الإنذار"
                />
                <FormField label="حالة الإنذار" required>
                  <select
                    value={warningFormState.bailiffStatus}
                    onChange={(e) =>
                      setWarningFormState((p) => ({ ...p, bailiffStatus: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                  >
                    {BAILIFF_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </FormField>
              </FormGrid>

              <FormField
                label="عنوان الإنذار"
                value={warningFormState.serviceAddress}
                onChange={(e) =>
                  setWarningFormState((p) => ({ ...p, serviceAddress: e.target.value }))
                }
                placeholder="أدخل عنوان المنذر إليه بالتفصيل"
              />
            </div>
          </FormCard>

          {/* ربط الإنذار */}
          {renderEntityLinkerCard(
            'ربط الإنذار',
            'اربط الإنذار بقضية أو موكل أو شركة مسجلة',
            warningFormState,
            (nextType) =>
              setWarningFormState((p) =>
                p.linkedEntityType === nextType
                  ? p
                  : {
                      ...p,
                      linkedEntityType: nextType,
                      linkedEntityId: '',
                      linkedEntityName: '',
                      linkedEntitySubLabel: ''
                    }
              ),
            (item) =>
              setWarningFormState((p) => ({
                ...p,
                linkedEntityId: item.id,
                linkedEntityName: item.name,
                linkedEntitySubLabel: item.subLabel
              })),
            () =>
              setWarningFormState((p) => ({
                ...p,
                linkedEntityId: '',
                linkedEntityName: '',
                linkedEntitySubLabel: ''
              }))
          )}

          {/* مستندات الإنذار */}
          {renderFormAttachmentsCard('إنذار', warningAttachments, warningFormFileInputRef)}

          {/* تذكرة الأجندة */}
          {renderAgendaTicketCard(
            'إنذار',
            warningFormState.referenceNumber,
            warningFormState.subject,
            warningFormState,
            'تذكرة الأجندة'
          )}
        </form>
      </BaseModal>

      {/* Dedicated Documents Management Modal for Saved Requests / Warnings (Never for Announcements) */}
      <BaseModal
        isOpen={Boolean(docsModalRecord)}
        onClose={handleCloseDocsModal}
        zIndexClass="z-[70]"
        title={docsModalRecord?.procedureType === 'طلب' ? 'مستندات الطلب' : 'مستندات الإنذار'}
        description={
          docsModalRecord
            ? `${docsModalRecord.procedureType} رقم (${docsModalRecord.referenceNumber}) • ${docsModalRecord.subject} • ID: ${docsModalRecord.id}`
            : ''
        }
        icon={Paperclip}
        size="xl"
        footerActions={
          <div className="w-full flex items-center justify-end">
            <SecondaryButton
              type="button"
              onClick={handleCloseDocsModal}
              disabled={isUploadingDocsModal || isUpdatingDocsModal}
            >
              إغلاق
            </SecondaryButton>
          </div>
        }
      >
        {docsModalRecord && docsModalRecord.procedureType !== 'إعلان' && (() => {
          const modalAttachments = getScopedRecordAttachments(docsModalRecord);
          const modalSectionTitle =
            docsModalRecord.procedureType === 'طلب' ? 'مستندات الطلب' : 'مستندات الإنذار';

          return (
            <div className="space-y-4">
              <input
                ref={docsModalFileInputRef}
                type="file"
                multiple
                accept={REQUEST_NOTICE_ALLOWED_EXTENSIONS.join(',')}
                onChange={handleDocsModalUpload}
                className="hidden"
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl">
                <div className="space-y-0.5">
                  <div className="text-xs sm:text-sm font-black text-slate-900">
                    إضافة مستندات جديدة إلى {modalSectionTitle}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    يدعم ملفات PDF وWord والصور • يتم الحفظ الفوري في التخزين السحابي وقاعدة البيانات برقم السجل:{' '}
                    <span className="font-mono text-slate-700">{docsModalRecord.id}</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isUploadingDocsModal || isUpdatingDocsModal}
                  onClick={() => docsModalFileInputRef.current?.click()}
                  className="min-h-[42px] px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-slate-950 font-black text-xs rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  {isUploadingDocsModal ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جاري الرفع والحفظ...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      <span>رفع مستندات جديدة</span>
                    </>
                  )}
                </button>
              </div>

              {docsModalError && (
                <div
                  role="alert"
                  className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3.5 flex items-start gap-2.5 text-xs font-bold"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{docsModalError}</span>
                </div>
              )}

              {docsModalSuccess && (
                <div
                  role="status"
                  className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3.5 flex items-start gap-2.5 text-xs font-bold"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{docsModalSuccess}</span>
                </div>
              )}

              {modalAttachments.length === 0 ? (
                <div className="py-8 px-4 text-center bg-white border border-slate-200 rounded-xl text-xs text-slate-500 font-semibold">
                  لا توجد مستندات مرفقة حالياً في {modalSectionTitle}. استخدم زر «رفع مستندات جديدة» أعلاه لإرفاق ملف واحد أو عدة ملفات.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {modalAttachments.map((att) => {
                    const badge = getAttachmentTypeBadge(att.type);
                    const AttachmentTypeIcon =
                      att.type === 'image' ? ImageIcon : att.type === 'pdf' ? FileText : FileIcon;
                    const verifyInfo = attachmentVerificationMap[att.id];
                    const showWarning =
                      verifyInfo?.status === 'warning' ||
                      (att.verificationStatus === 'unverified' && verifyInfo?.status !== 'verified');
                    const warningText =
                      verifyInfo?.message ||
                      att.verificationWarning ||
                      'تعذر التحقق من وجود الملف في Cloudflare R2 أو الوصول إلى رابطه عبر الخادم.';

                    return (
                      <div
                        key={att.id}
                        className={`bg-white border rounded-xl p-3.5 space-y-2.5 ${
                          showWarning ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start sm:items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
                              <AttachmentTypeIcon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs sm:text-sm font-black text-slate-900 break-all">
                                  {att.name}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded border text-[10px] font-black ${badge.badgeClass}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                                <span>{att.size}</span>
                                <span>•</span>
                                <span className="font-mono">{att.uploadDate}</span>
                                {att.uploadedBy && (
                                  <>
                                    <span>•</span>
                                    <span>{att.uploadedBy}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment(att)}
                              className="min-h-[34px] px-3 py-1.5 bg-slate-100 hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-800 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>معاينة</span>
                            </button>
                            <a
                              href={getAttachmentOpenHref(att)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => logRequestNoticeAttachmentAccess(att, 'فتح')}
                              className="min-h-[34px] px-3 py-1.5 bg-slate-100 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>فتح</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                logRequestNoticeAttachmentAccess(att, 'تنزيل');
                                void downloadFile(att);
                              }}
                              className="min-h-[34px] px-3 py-1.5 bg-slate-100 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-800 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>تنزيل</span>
                            </button>
                            <button
                              type="button"
                              disabled={isUploadingDocsModal || isUpdatingDocsModal}
                              onClick={() =>
                                triggerReuploadAttachment({
                                  attachmentId: att.id,
                                  recordId: docsModalRecord.id,
                                  procedureType: docsModalRecord.procedureType as 'طلب' | 'إنذار',
                                  source: 'docs_modal'
                                })
                              }
                              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 border ${
                                showWarning
                                  ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 border-amber-500'
                                  : 'bg-slate-100 hover:bg-amber-50 text-slate-800 border-slate-200 hover:border-amber-300'
                              }`}
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>إعادة رفع</span>
                            </button>
                            <button
                              type="button"
                              disabled={isUploadingDocsModal || isUpdatingDocsModal}
                              onClick={() => void handleDocsModalDelete(att.id)}
                              className="min-h-[34px] px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        </div>

                        {showWarning && (
                          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-bold">
                            <div className="flex items-start gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span>{warningText}</span>
                            </div>
                            <button
                              type="button"
                              disabled={isUploadingDocsModal || isUpdatingDocsModal}
                              onClick={() =>
                                triggerReuploadAttachment({
                                  attachmentId: att.id,
                                  recordId: docsModalRecord.id,
                                  procedureType: docsModalRecord.procedureType as 'طلب' | 'إنذار',
                                  source: 'docs_modal'
                                })
                              }
                              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0 self-start sm:self-center"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>إعادة رفع الملف</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </BaseModal>

      {/* Record Details Modal (عرض تفاصيل الطلب/الإعلان/الإنذار وتذاكر المتابعة) */}
      <BaseModal
        isOpen={Boolean(detailsRecord)}
        onClose={handleCloseDetailsModal}
        zIndexClass="z-[60]"
        title={
          detailsRecord
            ? `تفاصيل ${detailsRecord.procedureType} رقم (${detailsRecord.referenceNumber})`
            : ''
        }
        description={detailsRecord?.subject || ''}
        icon={
          detailsRecord?.procedureType === 'طلب'
            ? FileText
            : detailsRecord?.procedureType === 'إعلان'
            ? Megaphone
            : AlertTriangle
        }
        size="2xl"
        footerActions={
          detailsRecord ? (
            <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                {onSaveAgendaTicket && (
                  <button
                    type="button"
                    onClick={() => handleOpenAddTicketModalForRecord(detailsRecord, false)}
                    className="min-h-[40px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <CalendarPlus className="w-4 h-4" />
                    <span>إضافة تذكرة للأجندة</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const rec = detailsRecord;
                    setDetailsRecordId(null);
                    handleOpenEditModal(rec);
                  }}
                  className="min-h-[40px] px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>تعديل السجل</span>
                </button>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {onDeleteRecord && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecordDeleteError(null);
                      setRecordPendingDelete(detailsRecord);
                    }}
                    className="min-h-[40px] px-3.5 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      حذف{' '}
                      {detailsRecord.procedureType === 'طلب'
                        ? 'الطلب'
                        : detailsRecord.procedureType === 'إعلان'
                        ? 'الإعلان'
                        : 'الإنذار'}
                    </span>
                  </button>
                )}
                <SecondaryButton type="button" onClick={handleCloseDetailsModal}>
                  إغلاق
                </SecondaryButton>
              </div>
            </div>
          ) : null
        }
      >
        {detailsRecord && (() => {
          const recTickets = ticketsByRecordId.get(detailsRecord.id) || [];
          const recAttachments =
            detailsRecord.procedureType === 'إعلان' ? [] : getScopedRecordAttachments(detailsRecord);

          return (
            <div className="space-y-4">
              {detailsErrorMessage && (
                <div
                  role="alert"
                  className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{detailsErrorMessage}</span>
                </div>
              )}

              {detailsFeedbackMessage && (
                <div
                  role="status"
                  className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{detailsFeedbackMessage}</span>
                </div>
              )}

              {/* 1. Core Record Metadata */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <span className="text-xs font-black text-slate-900">
                    البيانات الأساسية للـ{detailsRecord.procedureType}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-black ${getStatusBadgeClasses(
                      detailsRecord.status
                    )}`}
                  >
                    {detailsRecord.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">نوع الإجراء</span>
                    <strong className="font-black text-slate-900">{detailsRecord.procedureType}</strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">رقم القيد</span>
                    <strong className="font-mono tabular-nums font-black text-slate-900">
                      {detailsRecord.referenceNumber}
                    </strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">تاريخ التحرير</span>
                    <strong className="font-mono tabular-nums font-bold text-slate-800">
                      {detailsRecord.issueDate}
                    </strong>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                  <div>
                    <span className="text-[10px] text-slate-500 block">موضوع الإجراء</span>
                    <strong className="font-black text-slate-900">{detailsRecord.subject}</strong>
                  </div>
                  {detailsRecord.description && (
                    <div className="pt-1.5 border-t border-slate-200/80">
                      <span className="text-[10px] text-slate-500 block">الوصف / المضمون</span>
                      <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                        {detailsRecord.description}
                      </p>
                    </div>
                  )}
                  {detailsRecord.notes && (
                    <div className="pt-1.5 border-t border-slate-200/80">
                      <span className="text-[10px] text-slate-500 block">ملاحظات</span>
                      <p className="text-slate-600 leading-relaxed whitespace-pre-line">
                        {detailsRecord.notes}
                      </p>
                    </div>
                  )}
                </div>

                {detailsRecord.procedureType === 'طلب' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-500 block">الجهة المقدَّم إليها الطلب</span>
                      <strong className="font-bold text-slate-900">
                        {detailsRecord.submittedAuthority || '-'}
                      </strong>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-500 block">تاريخ التقديم</span>
                      <strong className="font-mono tabular-nums font-bold text-slate-800">
                        {detailsRecord.submissionDate || '-'}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-500 block">قلم المحضرين المختص</span>
                      <strong className="font-bold text-slate-900">
                        {detailsRecord.bailiffOffice || '-'}
                      </strong>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-500 block">اسم المحضر المختص</span>
                      <strong className="font-bold text-slate-900">
                        {detailsRecord.bailiffName || '-'}
                      </strong>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-500 block">تاريخ التسليم للمحضرين</span>
                      <strong className="font-mono tabular-nums font-bold text-slate-800">
                        {detailsRecord.bailiffDeliveryDate || '-'}
                      </strong>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <span className="text-[10px] text-slate-500 block">العنوان</span>
                      <strong className="font-bold text-slate-800">
                        {detailsRecord.serviceAddress || '-'}
                      </strong>
                    </div>
                  </div>
                )}

                {detailsRecord.linkedEntityType && detailsRecord.linkedEntityId && (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-xs">
                    <div className="text-[10px] font-black text-amber-800">
                      مرتبط بـ{LINK_TYPE_LABELS[detailsRecord.linkedEntityType]}
                    </div>
                    <div className="font-black text-slate-900 mt-0.5">
                      {detailsRecord.linkedEntityName}
                    </div>
                    {detailsRecord.linkedEntitySubLabel && (
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {detailsRecord.linkedEntitySubLabel}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 2. Follow-up Tickets Section inside Record Details */}
              <div className="bg-white border border-teal-200 rounded-2xl p-4 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-teal-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                      <BookmarkCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-slate-900">
                        تذاكر المتابعة بالأجندة ({recTickets.length})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        تظهر كل تذكرة في يومها المحدد داخل أجندة المكتب والتقويم
                      </p>
                    </div>
                  </div>

                  {onSaveAgendaTicket && (
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenAddTicketModalForRecord(detailsRecord, false)}
                        className="min-h-[38px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <CalendarPlus className="w-4 h-4" />
                        <span>إضافة تذكرة للأجندة</span>
                      </button>
                      {recTickets.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenAddTicketModalForRecord(detailsRecord, false)}
                          className="min-h-[38px] px-3 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>إضافة تاريخ متابعة آخر</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {recTickets.length === 0 ? (
                  <div className="text-center py-6 px-4 bg-slate-50 border border-dashed border-slate-200 rounded-xl space-y-2.5">
                    <p className="text-xs font-bold text-slate-600">
                      لا توجد تذاكر متابعة مسجلة لهذا {detailsRecord.procedureType} حالياً.
                    </p>
                    {onSaveAgendaTicket && (
                      <button
                        type="button"
                        onClick={() => handleOpenAddTicketModalForRecord(detailsRecord, false)}
                        className="min-h-[38px] px-4 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <CalendarPlus className="w-4 h-4" />
                        <span>إضافة تذكرة للأجندة</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {recTickets.map((t) => {
                      const isBusy = updatingTicketId === t.id;
                      return (
                        <div
                          key={t.id}
                          className="bg-teal-50/40 border border-teal-200 rounded-xl p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs sm:text-sm font-black text-slate-900">
                                  {t.title}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${getTicketStatusBadgeClasses(
                                    t.status
                                  )}`}
                                >
                                  {t.status}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 flex items-center gap-2 flex-wrap">
                                <span className="font-mono tabular-nums font-black text-teal-800 bg-white border border-teal-200 px-2 py-0.5 rounded-md">
                                  تاريخ المتابعة: {t.followUpDate}
                                </span>
                                {t.executedAt && t.status === 'تم التنفيذ' && (
                                  <span className="text-emerald-700 font-semibold font-mono tabular-nums">
                                    نُفذت: {t.executedAt.slice(0, 10)}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                              {onSaveAgendaTicket && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditTicketModal(t, detailsRecord)}
                                  className="min-h-[32px] px-2.5 py-1 bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>تعديل التذكرة</span>
                                </button>
                              )}
                              {onDeleteAgendaTicket && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTicketDeleteError(null);
                                    setTicketPendingDelete(t);
                                  }}
                                  className="min-h-[32px] px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>حذف التذكرة</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {t.followUpDetails && (
                            <div className="bg-white border border-teal-100 rounded-lg px-3 py-2 text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                              {t.followUpDetails}
                            </div>
                          )}

                          {t.procedureType === 'طلب' ? (
                            (t.workCompleted || t.followUpNotes) && (
                              <div className="space-y-1.5 text-xs">
                                {t.workCompleted && (
                                  <div className="bg-sky-50/80 border border-sky-200 rounded-lg px-3 py-2 text-slate-800">
                                    <span className="font-black text-sky-900 block text-[11px] mb-0.5">
                                      ما تم إنجازه من عمل:
                                    </span>
                                    <span className="whitespace-pre-line leading-relaxed">
                                      {t.workCompleted}
                                    </span>
                                  </div>
                                )}
                                {t.followUpNotes && (
                                  <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700">
                                    <span className="font-black text-slate-800 block text-[11px] mb-0.5">
                                      ملاحظات:
                                    </span>
                                    <span className="whitespace-pre-line leading-relaxed">
                                      {t.followUpNotes}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )
                          ) : (
                            (t.receiptStatus || t.announcementResult || t.followUpNotes) && (
                              <div className="space-y-1.5 text-xs">
                                {(t.receiptStatus || t.announcementResult) && (
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {t.receiptStatus && (
                                      <span
                                        className={`px-2.5 py-0.5 rounded-md border text-[11px] font-black ${getReceiptBadgeClasses(
                                          t.receiptStatus
                                        )}`}
                                      >
                                        الاستلام: {t.receiptStatus}
                                      </span>
                                    )}
                                    {t.receiptStatus === 'تم الاستلام' && (
                                      <span
                                        className={`px-2.5 py-0.5 rounded-md border text-[11px] font-black ${getAnnouncementResultBadgeClasses(
                                          t.announcementResult
                                        )}`}
                                      >
                                        نتيجة الإعلان: {t.announcementResult || 'لم تُحدد بعد'}
                                      </span>
                                    )}
                                  </div>
                                )}
                                {t.followUpNotes && (
                                  <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700">
                                    <span className="font-black text-slate-800 block text-[11px] mb-0.5">
                                      ملاحظات:
                                    </span>
                                    <span className="whitespace-pre-line leading-relaxed">
                                      {t.followUpNotes}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )
                          )}

                          {onUpdateAgendaTicketStatus && (
                            <div className="flex items-center gap-1.5 flex-wrap pt-1">
                              <span className="text-[11px] font-bold text-slate-500 ml-1">الحالة:</span>
                              {AGENDA_TICKET_STATUSES.map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={isBusy || t.status === st}
                                  onClick={() => void handleInlineUpdateTicketStatus(t, st)}
                                  className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-55 ${
                                    t.status === st
                                      ? getTicketStatusBadgeClasses(st)
                                      : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 3. Scoped Attachments for Requests & Warnings ONLY */}
              {detailsRecord.procedureType !== 'إعلان' && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-black text-slate-900">
                      {detailsRecord.procedureType === 'طلب' ? 'مستندات الطلب' : 'مستندات الإنذار'} ({recAttachments.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleOpenDocsModal(detailsRecord)}
                      className="min-h-[34px] px-3 py-1 bg-slate-100 hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>إدارة المستندات</span>
                    </button>
                  </div>

                  {recAttachments.length === 0 ? (
                    <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3 text-center">
                      لا توجد مستندات مرفقة حالياً.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {recAttachments.map((att) => {
                        const verifyInfo = attachmentVerificationMap[att.id];
                        const showWarning =
                          verifyInfo?.status === 'warning' ||
                          (att.verificationStatus === 'unverified' && verifyInfo?.status !== 'verified');
                        const warningText =
                          verifyInfo?.message ||
                          att.verificationWarning ||
                          'تعذر التحقق من وجود الملف في Cloudflare R2 أو الوصول إلى رابطه عبر الخادم.';

                        return (
                          <div
                            key={att.id}
                            className={`border rounded-xl p-2.5 space-y-2 text-xs ${
                              showWarning ? 'bg-amber-50/40 border-amber-300' : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <span className="font-bold text-slate-900 truncate">{att.name}</span>
                              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachment(att)}
                                  className="px-2.5 py-1 bg-white hover:bg-amber-50 border border-slate-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>معاينة</span>
                                </button>
                                <a
                                  href={getAttachmentOpenHref(att)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => logRequestNoticeAttachmentAccess(att, 'فتح')}
                                  className="px-2.5 py-1 bg-white hover:bg-blue-50 border border-slate-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>فتح</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() => {
                                    logRequestNoticeAttachmentAccess(att, 'تنزيل');
                                    void downloadFile(att);
                                  }}
                                  className="px-2.5 py-1 bg-white hover:bg-emerald-50 border border-slate-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>تنزيل</span>
                                </button>
                              </div>
                            </div>
                            {showWarning && (
                              <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-bold">
                                <span className="inline-flex items-center gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  <span>{warningText}</span>
                                </span>
                                <button
                                  type="button"
                                  disabled={isUploadingDocsModal || isUpdatingDocsModal}
                                  onClick={() =>
                                    triggerReuploadAttachment({
                                      attachmentId: att.id,
                                      recordId: detailsRecord.id,
                                      procedureType: detailsRecord.procedureType as 'طلب' | 'إنذار',
                                      source: 'details'
                                    })
                                  }
                                  className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0 self-start sm:self-center"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>إعادة رفع الملف</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </BaseModal>

      {/* Dedicated Add / Edit Follow-up Ticket Modal («إضافة تذكرة للأجندة» / «تعديل التذكرة») */}
      <BaseModal
        isOpen={Boolean(ticketModalRecord)}
        onClose={handleCloseTicketModal}
        zIndexClass="z-[80]"
        title={
          editingStandaloneTicket
            ? 'تعديل تذكرة المتابعة'
            : 'إضافة تذكرة للأجندة'
        }
        description={
          ticketModalRecord
            ? `${ticketModalRecord.procedureType} رقم (${ticketModalRecord.referenceNumber}) • ${ticketModalRecord.subject}`
            : ''
        }
        icon={CalendarPlus}
        size="lg"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton
              type="button"
              onClick={handleCloseTicketModal}
              disabled={isSavingTicketModal}
            >
              إلغاء
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="standalone-agenda-ticket-form"
              icon={Save}
              isLoading={isSavingTicketModal}
              disabled={isSavingTicketModal}
            >
              {isSavingTicketModal
                ? 'جاري الحفظ...'
                : editingStandaloneTicket
                ? 'حفظ تعديل التذكرة'
                : 'حفظ التذكرة'}
            </PrimaryButton>
          </div>
        }
      >
        {ticketModalRecord && (
          <form
            id="standalone-agenda-ticket-form"
            onSubmit={handleSaveTicketModal}
            className="space-y-4"
          >
            {ticketModalError && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{ticketModalError}</span>
              </div>
            )}

            <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div>
                <span className="text-[10px] text-slate-500 block">نوع الإجراء المرتبط</span>
                <strong className="font-black text-teal-800">{ticketModalRecord.procedureType}</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">رقم الإجراء</span>
                <strong className="font-mono tabular-nums font-bold text-slate-900">
                  {ticketModalRecord.referenceNumber}
                </strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">العنصر المرتبط</span>
                <strong className="font-bold text-slate-800 block truncate">
                  {ticketModalRecord.linkedEntityType && ticketModalRecord.linkedEntityName
                    ? `${LINK_TYPE_LABELS[ticketModalRecord.linkedEntityType]}: ${ticketModalRecord.linkedEntityName}`
                    : 'بدون ارتباط'}
                </strong>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
              <FormField
                label="موضوع التذكرة"
                required
                value={ticketModalTitle}
                onChange={(e) => setTicketModalTitle(e.target.value)}
                placeholder={`مثال: متابعة ${ticketModalRecord.procedureType} واستلام النتيجة`}
              />

              <FormGrid cols={2}>
                <FormField
                  label="تاريخ المتابعة"
                  type="date"
                  required
                  value={ticketModalDate}
                  onChange={(e) => setTicketModalDate(e.target.value)}
                />

                <FormField label="حالة التذكرة" required>
                  <select
                    value={ticketModalStatus}
                    onChange={(e) =>
                      setTicketModalStatus(e.target.value as AgendaTicketStatus)
                    }
                    className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                  >
                    {AGENDA_TICKET_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </FormField>
              </FormGrid>

              <FormField label="تفاصيل ما يجب متابعته">
                <textarea
                  rows={2}
                  value={ticketModalDetails}
                  onChange={(e) => setTicketModalDetails(e.target.value)}
                  placeholder="اكتب تفاصيل ما يجب متابعته في الموعد المحدد..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>

              {/* حقول التنفيذ والملاحظات وفق نوع الإجراء */}
              {ticketModalRecord.procedureType === 'طلب' ? (
                <div className="space-y-3 bg-sky-50/50 border border-sky-200 rounded-xl p-3.5">
                  <div className="text-xs font-black text-sky-950">
                    متابعة تنفيذ الطلب
                  </div>
                  <FormField label="ما تم إنجازه من عمل">
                    <textarea
                      rows={3}
                      value={ticketModalWorkCompleted}
                      onChange={(e) => setTicketModalWorkCompleted(e.target.value)}
                      placeholder="اكتب ما تم اتخاذه من إجراءات أو ما تم إنجازه بشأن الطلب..."
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                    />
                  </FormField>
                  <FormField label="ملاحظات (اختياري)">
                    <textarea
                      rows={2}
                      value={ticketModalNotes}
                      onChange={(e) => setTicketModalNotes(e.target.value)}
                      placeholder="أي ملاحظات إضافية تتعلق بهذه المتابعة..."
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                    />
                  </FormField>
                </div>
              ) : (
                <div className="space-y-3 bg-teal-50/40 border border-teal-200 rounded-xl p-3.5">
                  <div className="text-xs font-black text-teal-950">
                    {ticketModalRecord.procedureType === 'إعلان'
                      ? 'متابعة استلام ونتيجة الإعلان'
                      : 'متابعة استلام ونتيجة الإنذار'}
                  </div>
                  <FormGrid cols={ticketModalReceiptStatus === 'تم الاستلام' ? 2 : 1}>
                    <FormField label="حالة الاستلام">
                      <select
                        value={ticketModalReceiptStatus}
                        onChange={(e) => {
                          const nextReceipt = e.target.value as AgendaTicketReceiptStatus;
                          setTicketModalReceiptStatus(nextReceipt);
                          if (nextReceipt !== 'تم الاستلام') {
                            setTicketModalAnnouncementResult('');
                          }
                        }}
                        className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                      >
                        <option value="">-- لم تُحدد حالة الاستلام بعد --</option>
                        <option value="تم الاستلام">تم الاستلام</option>
                        <option value="لم يتم الاستلام">لم يتم الاستلام</option>
                      </select>
                    </FormField>

                    {ticketModalReceiptStatus === 'تم الاستلام' && (
                      <FormField label="نتيجة الإعلان">
                        <select
                          value={ticketModalAnnouncementResult}
                          onChange={(e) =>
                            setTicketModalAnnouncementResult(
                              e.target.value as AgendaTicketAnnouncementResult
                            )
                          }
                          className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                        >
                          <option value="">-- حدد نتيجة الإعلان --</option>
                          <option value="تم الإعلان">تم الإعلان</option>
                          <option value="لم يتم الإعلان">لم يتم الإعلان</option>
                        </select>
                      </FormField>
                    )}
                  </FormGrid>

                  {ticketModalReceiptStatus === 'تم الاستلام' && (
                    <p className="text-[11px] text-teal-800/85 font-semibold">
                      تنبيه: استلام الإجراء لا يعني إتمام الإعلان؛ يرجى تحديد ما إذا كان قد «تم الإعلان» أو «لم يتم الإعلان».
                    </p>
                  )}

                  <FormField label="ملاحظات">
                    <textarea
                      rows={2}
                      value={ticketModalNotes}
                      onChange={(e) => setTicketModalNotes(e.target.value)}
                      placeholder={
                        ticketModalRecord.procedureType === 'إعلان'
                          ? 'سجّل أي تفاصيل تخص الإعلان أو المحضر أو سبب عدم الإعلان...'
                          : 'سجّل تفاصيل الإنذار وما تم بشأنه...'
                      }
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                    />
                  </FormField>
                </div>
              )}
            </div>

            {!editingStandaloneTicket && (
              <div className="bg-white border border-teal-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-black text-slate-900">
                      تواريخ متابعة إضافية لنفس {ticketModalRecord.procedureType}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      تُحفظ كل متابعة كتذكرة مستقلة في يومها المحدد دون استبدال التذاكر السابقة
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddExtraDateToTicketModal}
                    className="min-h-[38px] px-3.5 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة تاريخ متابعة آخر</span>
                  </button>
                </div>

                {ticketModalExtraDates.length > 0 && (
                  <div className="space-y-3 pt-1">
                    {ticketModalExtraDates.map((ex, idx) => (
                      <div
                        key={ex.key}
                        className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-teal-900">
                            موعد متابعة آخر #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setTicketModalExtraDates((prev) =>
                                prev.filter((row) => row.key !== ex.key)
                              )
                            }
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            title="إزالة هذا الموعد"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <FormGrid cols={2}>
                          <FormField
                            label="تاريخ المتابعة"
                            type="date"
                            required
                            value={ex.followUpDate}
                            onChange={(e) =>
                              setTicketModalExtraDates((prev) =>
                                prev.map((row) =>
                                  row.key === ex.key
                                    ? { ...row, followUpDate: e.target.value }
                                    : row
                                )
                              )
                            }
                          />
                          <FormField
                            label="موضوع التذكرة (اختياري)"
                            value={ex.title}
                            onChange={(e) =>
                              setTicketModalExtraDates((prev) =>
                                prev.map((row) =>
                                  row.key === ex.key ? { ...row, title: e.target.value } : row
                                )
                              )
                            }
                            placeholder="يستخدم الموضوع الرئيسي إذا تُرك فارغاً"
                          />
                        </FormGrid>

                        <FormField label="تفاصيل ما يجب متابعته لهذا التاريخ">
                          <input
                            type="text"
                            value={ex.followUpDetails}
                            onChange={(e) =>
                              setTicketModalExtraDates((prev) =>
                                prev.map((row) =>
                                  row.key === ex.key
                                    ? { ...row, followUpDetails: e.target.value }
                                    : row
                                )
                              )
                            }
                            placeholder="تفاصيل مستقلة لهذا الموعد (أو يُنسخ الوصف الرئيسي)..."
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-500"
                          />
                        </FormField>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </BaseModal>

      {/* Isolated Ticket Deletion Confirmation Modal */}
      <BaseModal
        isOpen={Boolean(ticketPendingDelete)}
        onClose={handleCloseDeleteTicketModal}
        zIndexClass="z-[90]"
        title="تأكيد حذف تذكرة المتابعة"
        description="سيتم حذف تذكرة المتابعة المحددة فقط دون التأثير على الطلب أو الإعلان أو الإنذار أو أي تذاكر أخرى"
        icon={Trash2}
        size="sm"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton
              type="button"
              onClick={handleCloseDeleteTicketModal}
              disabled={isDeletingTicket}
            >
              إلغاء
            </SecondaryButton>
            <button
              type="button"
              disabled={isDeletingTicket}
              onClick={() => void handleConfirmDeleteTicket()}
              className="min-h-[40px] px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-black text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {isDeletingTicket ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الحذف...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>تأكيد حذف التذكرة</span>
                </>
              )}
            </button>
          </div>
        }
      >
        {ticketPendingDelete && (
          <div className="space-y-3 text-xs">
            {ticketDeleteError && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 flex items-start gap-2 font-bold"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{ticketDeleteError}</span>
              </div>
            )}
            <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 space-y-1.5 text-slate-800">
              <p className="font-black text-rose-950">
                هل أنت متأكد من حذف تذكرة المتابعة التالية؟
              </p>
              <div className="font-bold text-slate-900">{ticketPendingDelete.title}</div>
              <div className="font-mono tabular-nums text-slate-600">
                تاريخ المتابعة: {ticketPendingDelete.followUpDate}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              تأكيد: لن يتم حذف السجل الأصلي ({ticketPendingDelete.procedureType} رقم{' '}
              {ticketPendingDelete.referenceNumber}) أو أي تذاكر متابعة أخرى مرتبطة به.
            </p>
          </div>
        )}
      </BaseModal>

      {/* Isolated Confirmation Modal for Deleting a Request / Announcement / Warning */}
      {recordPendingDelete && (() => {
        const deleteNoun =
          recordPendingDelete.procedureType === 'طلب'
            ? 'الطلب'
            : recordPendingDelete.procedureType === 'إعلان'
            ? 'الإعلان'
            : 'الإنذار';
        const linkedTicketsCount = (ticketsByRecordId.get(recordPendingDelete.id) || []).length;
        return (
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
            onClick={() => {
              if (!isDeletingRecord) handleCloseDeleteRecordModal();
            }}
          >
            <div
              className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-rose-200 p-5 space-y-4 text-right"
              onClick={(e) => e.stopPropagation()}
              dir="rtl"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-black text-slate-900">تأكيد حذف {deleteNoun}</h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    هل أنت متأكد من حذف {deleteNoun} رقم ({recordPendingDelete.referenceNumber}) — «
                    {recordPendingDelete.subject}»
                    {recordPendingDelete.issueDate
                      ? ` المحرر بتاريخ (${recordPendingDelete.issueDate})`
                      : ''}
                    ؟
                  </p>
                </div>
              </div>

              <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3 text-[11px] text-rose-900 font-semibold leading-relaxed">
                سيتم حذف {deleteNoun} نهائياً من قاعدة البيانات
                {linkedTicketsCount > 0
                  ? ` وإزالة (${linkedTicketsCount}) تذكرة متابعة خاصة به من الأجندة`
                  : ' وتحديث الأجندة والارتباطات'}
                ، مع الإبقاء على جميع القضايا والموكلين والشركات والجلسات وأي مستندات أو سجلات أخرى دون أي مساس.
              </div>

              {recordDeleteError && (
                <div
                  role="alert"
                  className="bg-rose-50 border border-rose-300 text-rose-800 rounded-xl p-2.5 text-xs font-bold flex items-center gap-1.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{recordDeleteError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDeletingRecord}
                  onClick={handleCloseDeleteRecordModal}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isDeletingRecord}
                  onClick={() => void handleConfirmDeleteRecord()}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isDeletingRecord ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>جاري الحذف...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>تأكيد حذف {deleteNoun}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Attachment Preview Modal (rendered last so it stacks cleanly above BaseModal) */}
      {previewAttachment && (() => {
        const parentRecordForPreview = records.find((r) => r.id === previewAttachment.recordId);
        const linkedCaseId =
          parentRecordForPreview?.linkedEntityType === 'case' && parentRecordForPreview?.linkedEntityId
            ? parentRecordForPreview.linkedEntityId
            : undefined;
        return (
          <DocumentViewerModal
            file={{
              id: previewAttachment.id,
              name: previewAttachment.name,
              type: previewAttachment.type,
              category:
                previewAttachment.procedureType === 'طلب' ? 'مستندات الطلب' : 'مستندات الإنذار',
              size: previewAttachment.size,
              uploadDate: previewAttachment.uploadDate,
              uploadedBy: previewAttachment.uploadedBy,
              fileUrl: previewAttachment.fileUrl,
              downloadURL: previewAttachment.downloadURL
            }}
            currentUser={currentUser}
            entityContext={{
              module: 'الطلبات والإعلانات والإنذارات',
              entityType: 'request_notice_attachment',
              entityId: previewAttachment.id,
              entityLabel: parentRecordForPreview
                ? `${previewAttachment.name} (${parentRecordForPreview.procedureType} رقم ${parentRecordForPreview.referenceNumber})`
                : previewAttachment.name,
              ...(linkedCaseId ? { caseId: linkedCaseId } : {})
            }}
            onClose={() => setPreviewAttachment(null)}
          />
        );
      })()}
    </div>
  );
}
