/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileText,
  Filter,
  Image as ImageIcon,
  Link2,
  Loader2,
  MapPin,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Ticket,
  Trash2,
  Upload,
  UserCheck,
  User as UserIcon,
  X
} from 'lucide-react';
import {
  Case,
  Client,
  Company,
  RequestNoticeLinkedEntityType,
  ServiceTicket,
  ServiceTicketAttachment,
  ServiceTicketStatus,
  ServiceTicketTypeOption,
  User
} from '../types';
import { BaseModal, FormCard, FormField, FormGrid, PrimaryButton, SecondaryButton } from './FormComponents';
import DocumentViewerModal from './DocumentViewerModal';
import { useBackHandler } from '../utils/navigationManager';
import {
  fetchServiceTicketById,
  generateNextServiceTicketNumber,
  normalizeRequestNoticeComparable,
  sanitizeServiceTicketAttachments
} from '../services/dbSync';
import {
  buildPostponedServiceTicketUpdate,
  isServiceTicketPostponedStatus,
  normalizeServiceTicketDate,
  sanitizeServiceTicketPostponementHistory
} from '../utils/agendaServiceTicketsSync';
import {
  REQUEST_NOTICE_ALLOWED_EXTENSIONS,
  downloadFile,
  getFileFromIndexedDB,
  getProxiedUrl,
  uploadAndVerifyServiceTicketFile,
  verifyStoredR2File
} from '../utils/fileStorage';
import { ROLE_LABELS_AR, recordUserActivity } from '../utils/activityLogger';

interface ServiceTicketsTabProps {
  tickets: ServiceTicket[];
  cases: Case[];
  clients: Client[];
  companies: Company[];
  users: User[];
  currentUser: User | null;
  onSaveTicket: (ticket: ServiceTicket, isEdit: boolean) => Promise<ServiceTicket>;
  onDeleteTicket?: (ticketId: string) => Promise<void>;
  isTicketsLoaded?: boolean;
  addTicketTrigger?: number;
  initialTicketToOpen?: string | null;
  onClearInitialTicketToOpen?: () => void;
}

const SERVICE_TICKET_TYPE_OPTIONS: ServiceTicketTypeOption[] = [
  'حجز شهر عقاري',
  'حجز موعد',
  'حجز سجل تجاري',
  'أخرى'
];

const SERVICE_TICKET_STATUS_OPTIONS: ServiceTicketStatus[] = [
  'جديدة',
  'قيد التنفيذ',
  'تم الحجز',
  'تم التنفيذ',
  'تم التأجيل',
  'مؤجلة',
  'ملغاة'
];

const LINK_TYPE_LABELS: Record<RequestNoticeLinkedEntityType, string> = {
  '': 'بدون ارتباط',
  case: 'قضية',
  client: 'موكل',
  company: 'شركة'
};

interface TicketFormState {
  ticketNumber: string;
  ticketTypeCategory: ServiceTicketTypeOption;
  customTicketType: string;
  title: string;
  linkedEntityType: RequestNoticeLinkedEntityType;
  linkedEntityId: string;
  linkedEntityName: string;
  linkedEntitySubLabel: string;
  executionDate: string;
  executionTime: string;
  competentAuthority: string;
  details: string;
  assigneeId: string;
  assigneeName: string;
  assigneeTitle: string;
  status: ServiceTicketStatus;
  notes: string;
}

function getTodayCairoDate(): string {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function createInitialTicketFormState(existingTickets: ServiceTicket[]): TicketFormState {
  return {
    ticketNumber: generateNextServiceTicketNumber(existingTickets),
    ticketTypeCategory: 'حجز شهر عقاري',
    customTicketType: '',
    title: '',
    linkedEntityType: '',
    linkedEntityId: '',
    linkedEntityName: '',
    linkedEntitySubLabel: '',
    executionDate: getTodayCairoDate(),
    executionTime: '',
    competentAuthority: '',
    details: '',
    assigneeId: '',
    assigneeName: '',
    assigneeTitle: '',
    status: 'جديدة',
    notes: ''
  };
}

function createFormStateFromTicket(ticket: ServiceTicket): TicketFormState {
  const category: ServiceTicketTypeOption = SERVICE_TICKET_TYPE_OPTIONS.includes(ticket.ticketTypeCategory)
    ? ticket.ticketTypeCategory
    : 'أخرى';

  return {
    ticketNumber: ticket.ticketNumber || '',
    ticketTypeCategory: category,
    customTicketType:
      category === 'أخرى' ? ticket.customTicketType || ticket.ticketType || '' : '',
    title: ticket.title || '',
    linkedEntityType: ticket.linkedEntityType || '',
    linkedEntityId: ticket.linkedEntityId || '',
    linkedEntityName: ticket.linkedEntityName || '',
    linkedEntitySubLabel: ticket.linkedEntitySubLabel || '',
    executionDate: ticket.executionDate || '',
    executionTime: ticket.executionTime || '',
    competentAuthority: ticket.competentAuthority || '',
    details: ticket.details || '',
    assigneeId: ticket.assigneeId || '',
    assigneeName: ticket.assigneeName || '',
    assigneeTitle: ticket.assigneeTitle || '',
    status: SERVICE_TICKET_STATUS_OPTIONS.includes(ticket.status) ? ticket.status : 'جديدة',
    notes: ticket.notes || ''
  };
}

function getServiceTicketStatusBadgeClasses(status: ServiceTicketStatus | string): string {
  switch (status) {
    case 'تم التنفيذ':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'تم الحجز':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'قيد التنفيذ':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'مؤجلة':
    case 'تم التأجيل':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'ملغاة':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-violet-50 text-violet-700 border-violet-200';
  }
}

function getAttachmentTypeBadge(type: ServiceTicketAttachment['type']): {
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

function getTicketAttachmentOpenHref(att: ServiceTicketAttachment): string {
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

function formatTicketTime(timeStr?: string): string {
  const clean = String(timeStr || '').trim();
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

export default function ServiceTicketsTab({
  tickets,
  cases,
  clients,
  companies,
  users,
  currentUser,
  onSaveTicket,
  onDeleteTicket,
  isTicketsLoaded = true,
  addTicketTrigger = 0,
  initialTicketToOpen = null,
  onClearInitialTicketToOpen
}: ServiceTicketsTabProps) {
  // Filters state (strictly scoped to Tickets tab)
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('الكل');
  const [typeFilter, setTypeFilter] = useState<string>('الكل');
  const [linkTypeFilter, setLinkTypeFilter] = useState<string>('الكل');
  const [dateFilter, setDateFilter] = useState<string>('');

  // Form modal state (Add / Edit)
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingTicket, setEditingTicket] = useState<ServiceTicket | null>(null);
  const [formTicketId, setFormTicketId] = useState<string>('');
  const [formState, setFormState] = useState<TicketFormState>(() =>
    createInitialTicketFormState(tickets)
  );
  const [formAttachments, setFormAttachments] = useState<ServiceTicketAttachment[]>([]);
  const [entitySearchQuery, setEntitySearchQuery] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formUploadError, setFormUploadError] = useState<string | null>(null);
  const [formUploadSuccess, setFormUploadSuccess] = useState<string | null>(null);
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const isSubmittingRef = useRef(false);

  // View / Details modal & deep-link state
  const [viewingTicketId, setViewingTicketId] = useState<string | null>(null);
  const [deepLinkedFallbackTicket, setDeepLinkedFallbackTicket] = useState<ServiceTicket | null>(null);
  const [deepLinkError, setDeepLinkError] = useState<string | null>(null);

  // Isolated Delete confirmation state
  const [ticketPendingDelete, setTicketPendingDelete] = useState<ServiceTicket | null>(null);
  const [isDeletingTicket, setIsDeletingTicket] = useState(false);
  const [ticketDeleteError, setTicketDeleteError] = useState<string | null>(null);

  // Attachment preview & R2 verification state
  const [previewAttachment, setPreviewAttachment] = useState<ServiceTicketAttachment | null>(null);
  const [attachmentVerificationMap, setAttachmentVerificationMap] = useState<
    Record<string, { status: 'checking' | 'verified' | 'warning'; message?: string }>
  >({});
  const [confirmedSuccessMessage, setConfirmedSuccessMessage] = useState<string | null>(null);
  const [reuploadTargetAttachmentId, setReuploadTargetAttachmentId] = useState<string | null>(null);

  const formFileInputRef = useRef<HTMLInputElement>(null);
  const reuploadFileInputRef = useRef<HTMLInputElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const lastAddTriggerRef = useRef<number>(addTicketTrigger);

  const sortedTickets = useMemo(() => {
    return [...(tickets || [])].sort((a, b) => {
      const timeA = a.updatedAt || a.createdAt || a.executionDate || '';
      const timeB = b.updatedAt || b.createdAt || b.executionDate || '';
      return timeB.localeCompare(timeA);
    });
  }, [tickets]);

  const viewingTicket = useMemo(() => {
    if (!viewingTicketId) return null;
    return (
      sortedTickets.find((t) => t.id === viewingTicketId) ||
      (deepLinkedFallbackTicket?.id === viewingTicketId ? deepLinkedFallbackTicket : null)
    );
  }, [sortedTickets, viewingTicketId, deepLinkedFallbackTicket]);

  // Support direct opening of original ticket when navigated from AgendaPanel
  useEffect(() => {
    if (!initialTicketToOpen) return;
    if (isTicketsLoaded === false) return;

    let cancelled = false;
    const targetId = initialTicketToOpen;
    const matched = (tickets || []).find((t) => t.id === targetId);

    setIsFormModalOpen(false);
    setEditingTicket(null);
    setFormTicketId('');
    setPreviewAttachment(null);
    setTicketPendingDelete(null);

    if (matched) {
      setDeepLinkedFallbackTicket(null);
      setDeepLinkError(null);
      setViewingTicketId(matched.id);
      onClearInitialTicketToOpen?.();
      return;
    }

    void (async () => {
      const serverTicket = await fetchServiceTicketById(targetId);
      if (cancelled) return;

      if (serverTicket) {
        setDeepLinkedFallbackTicket(serverTicket);
        setDeepLinkError(null);
        setViewingTicketId(serverTicket.id);
      } else {
        setViewingTicketId(null);
        setDeepLinkError(
          `تعذر العثور على التذكرة الأصلية في قاعدة البيانات (المعرّف: ${targetId}). ربما تم حذفها مسبقاً.`
        );
      }

      onClearInitialTicketToOpen?.();
    })();

    return () => {
      cancelled = true;
    };
  }, [initialTicketToOpen, tickets, isTicketsLoaded, onClearInitialTicketToOpen]);

  const activeUsersForSelect = useMemo(() => {
    return [...(users || [])].sort((a, b) => {
      const aActive = a.status === 'active';
      const bActive = b.status === 'active';
      if (aActive !== bActive) return aActive ? -1 : 1;
      return (a.fullName || '').localeCompare(b.fullName || '', 'ar');
    });
  }, [users]);

  // Linkable items when selecting case / client / company
  const linkableEntities = useMemo(() => {
    const q = normalizeRequestNoticeComparable(entitySearchQuery);

    if (formState.linkedEntityType === 'case') {
      const items = (cases || []).map((c) => {
        const num = c.caseNumberFirstInstance || c.investigationNumber || c.totalCaseNumber || 'بدون رقم';
        const yr = c.caseYearFirstInstance || c.investigationYear || '';
        const caseLabel = yr ? `قضية رقم ${num} لسنة ${yr}` : `قضية رقم ${num}`;
        const clientLabel = c.clientName ? ` - ${c.clientName}` : '';
        const oppLabel = c.opponent?.name ? ` ضد ${c.opponent.name}` : '';
        const subLabel = [c.type, c.court, c.circuit, c.isArchived ? 'مؤرشفة' : '']
          .filter(Boolean)
          .join(' • ');
        const searchBlob = normalizeRequestNoticeComparable(
          `${c.id} ${c.officeFileNo || ''} ${num} ${yr} ${c.caseNumberSecondInstance || ''} ${
            c.cassationNumber || ''
          } ${c.clientName || ''} ${c.opponent?.name || ''} ${c.court || ''} ${c.subject || ''} ${
            c.type || ''
          }`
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

    if (formState.linkedEntityType === 'client') {
      const items = (clients || []).map((cl) => {
        const subLabel = [
          cl.phone ? `هاتف: ${cl.phone}` : '',
          cl.nationalId ? `قومي: ${cl.nationalId}` : '',
          cl.address || ''
        ]
          .filter(Boolean)
          .join(' • ');
        const searchBlob = normalizeRequestNoticeComparable(
          `${cl.id} ${cl.name} ${cl.phone || ''} ${cl.secondaryPhone || ''} ${cl.nationalId || ''} ${
            cl.address || ''
          }`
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

    if (formState.linkedEntityType === 'company') {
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
          `${co.id} ${co.name} ${co.commercialRegister || ''} ${co.taxCard || ''} ${
            co.officeFileNumber || ''
          } ${co.phone || ''} ${co.activityType || ''}`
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
  }, [formState.linkedEntityType, entitySearchQuery, cases, clients, companies]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'الكل' ||
    typeFilter !== 'الكل' ||
    linkTypeFilter !== 'الكل' ||
    dateFilter !== '';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('الكل');
    setTypeFilter('الكل');
    setLinkTypeFilter('الكل');
    setDateFilter('');
  };

  const filteredTickets = useMemo(() => {
    const q = normalizeRequestNoticeComparable(searchQuery);
    return sortedTickets.filter((ticket) => {
      const attachmentNames = (ticket.attachments || []).map((a) => a.name).join(' ');
      const searchableFields = [
        ticket.id,
        ticket.ticketNumber,
        ticket.ticketType,
        ticket.ticketTypeCategory,
        ticket.customTicketType,
        ticket.title,
        ticket.competentAuthority,
        ticket.details,
        ticket.assigneeName,
        ticket.linkedEntityName,
        ticket.linkedEntitySubLabel,
        ticket.status,
        ticket.notes,
        attachmentNames
      ]
        .filter(Boolean)
        .join(' ');

      const matchesSearch = !q || normalizeRequestNoticeComparable(searchableFields).includes(q);
      const matchesStatus = statusFilter === 'الكل' || ticket.status === statusFilter;
      const matchesType =
        typeFilter === 'الكل' || ticket.ticketTypeCategory === typeFilter;
      const matchesLinkType =
        linkTypeFilter === 'الكل' ||
        (linkTypeFilter === 'none'
          ? !ticket.linkedEntityType
          : ticket.linkedEntityType === linkTypeFilter);
      const matchesDate = !dateFilter || ticket.executionDate === dateFilter;

      return matchesSearch && matchesStatus && matchesType && matchesLinkType && matchesDate;
    });
  }, [sortedTickets, searchQuery, statusFilter, typeFilter, linkTypeFilter, dateFilter]);

  const verifyAttachmentsNonBlocking = async (attachments: ServiceTicketAttachment[]) => {
    if (!attachments || attachments.length === 0) return;

    for (const att of attachments) {
      if (!att || !att.id) continue;
      setAttachmentVerificationMap((prev) => ({
        ...prev,
        [att.id]: { status: 'checking' }
      }));

      let localCached = false;
      try {
        const localBlob = await getFileFromIndexedDB(att.id);
        localCached = Boolean(localBlob);
      } catch {
        localCached = false;
      }

      const verifyRes = await verifyStoredR2File({
        key: att.storagePath,
        url: att.downloadURL || att.fileUrl,
        filename: att.name
      });

      if (verifyRes.accessible) {
        setAttachmentVerificationMap((prev) => ({
          ...prev,
          [att.id]: { status: 'verified' }
        }));
      } else {
        setAttachmentVerificationMap((prev) => ({
          ...prev,
          [att.id]: {
            status: 'warning',
            message: localCached
              ? `${verifyRes.reason || 'تعذر التحقق من وجود الملف في Cloudflare R2.'} تتوفر نسخة محلية مؤقتة على هذا الجهاز ويمكنك إعادة الرفع لتثبيتها سحابياً.`
              : `${verifyRes.reason || 'تعذر التحقق من وجود الملف في Cloudflare R2 أو الوصول إلى رابطه عبر الخادم.'} يمكنك استخدام زر «إعادة رفع الملف».`
          }
        }));
      }
    }
  };

  useEffect(() => {
    if (!viewingTicket) return;
    const atts = sanitizeServiceTicketAttachments(viewingTicket.id, viewingTicket.attachments);
    if (atts.length > 0) {
      void verifyAttachmentsNonBlocking(atts);
    }
  }, [viewingTicket?.id]);

  useEffect(() => {
    if (!isFormModalOpen || !editingTicket) return;
    const atts = sanitizeServiceTicketAttachments(editingTicket.id, editingTicket.attachments);
    if (atts.length > 0) {
      void verifyAttachmentsNonBlocking(atts);
    }
  }, [isFormModalOpen, editingTicket?.id]);

  const handleOpenAddModal = () => {
    const newId = `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setEditingTicket(null);
    setFormTicketId(newId);
    setFormState(createInitialTicketFormState(tickets));
    setFormAttachments([]);
    setEntitySearchQuery('');
    setFormError(null);
    setFormUploadError(null);
    setFormUploadSuccess(null);
    setConfirmedSuccessMessage(null);
    setIsFormModalOpen(true);
  };

  // Support external header CTA button ("إضافة تذكرة جديدة") from RequestsNoticesPanel
  useEffect(() => {
    if (addTicketTrigger > lastAddTriggerRef.current) {
      lastAddTriggerRef.current = addTicketTrigger;
      handleOpenAddModal();
    }
  }, [addTicketTrigger]);

  const handleOpenEditModal = (ticket: ServiceTicket) => {
    setViewingTicketId(null);
    setEditingTicket(ticket);
    setFormTicketId(ticket.id);
    setFormState(createFormStateFromTicket(ticket));
    setFormAttachments(sanitizeServiceTicketAttachments(ticket.id, ticket.attachments));
    setEntitySearchQuery('');
    setFormError(null);
    setFormUploadError(null);
    setFormUploadSuccess(null);
    setIsFormModalOpen(true);
  };

  const handleCloseFormModal = () => {
    if (isSaving || isUploadingFiles) return;
    setIsFormModalOpen(false);
    setEditingTicket(null);
    setFormTicketId('');
    setFormError(null);
    setFormUploadError(null);
    setFormUploadSuccess(null);
    setEntitySearchQuery('');
  };

  const handleCloseViewModal = () => {
    setViewingTicketId(null);
  };

  useBackHandler(Boolean(ticketPendingDelete), () => {
    if (!isDeletingTicket) setTicketPendingDelete(null);
  });
  useBackHandler(Boolean(previewAttachment) && !ticketPendingDelete, () => setPreviewAttachment(null));
  useBackHandler(isFormModalOpen && !previewAttachment && !ticketPendingDelete, handleCloseFormModal);
  useBackHandler(
    Boolean(viewingTicket) && !isFormModalOpen && !previewAttachment && !ticketPendingDelete,
    handleCloseViewModal
  );

  const logTicketAttachmentAccess = (
    ticketRef: { id: string; ticketNumber?: string; title?: string } | null | undefined,
    att: ServiceTicketAttachment,
    mode: 'فتح' | 'تنزيل'
  ) => {
    if (!currentUser) return;
    const detailText = `${mode} مرفق التذكرة "${att.name}"${
      ticketRef?.ticketNumber ? ` (${ticketRef.ticketNumber})` : ''
    }`;
    void recordUserActivity(currentUser, 'view', detailText, {
      module: 'الطلبات والإعلانات والإنذارات',
      actionLabel: `${mode} مرفق تذكرة`,
      entityType: 'service_ticket_attachment',
      entityId: att.id,
      entityLabel: att.name
    });
  };

  const handleFormFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    e.target.value = '';
    if (!fileList || fileList.length === 0) return;

    const targetTicketId = editingTicket?.id || formTicketId;
    if (!targetTicketId) {
      setFormUploadError('تعذر تحديد معرّف التذكرة لربط المرفقات.');
      return;
    }

    setFormUploadError(null);
    setFormUploadSuccess(null);
    setIsUploadingFiles(true);

    const filesArray: File[] = Array.from(fileList);
    const uploadedItems: ServiceTicketAttachment[] = [];
    const failedErrors: string[] = [];

    try {
      for (const file of filesArray) {
        try {
          const uploaded = await uploadAndVerifyServiceTicketFile(file, {
            ticketId: targetTicketId,
            uploadedById: currentUser?.id,
            uploadedBy: currentUser?.fullName
          });
          uploadedItems.push(uploaded);
        } catch (err: any) {
          failedErrors.push(`${file.name}: ${err?.message || 'تعذر الرفع'}`);
        }
      }

      if (uploadedItems.length > 0) {
        setFormAttachments((prev) =>
          sanitizeServiceTicketAttachments(targetTicketId, [...prev, ...uploadedItems])
        );
        const hasUnverified = uploadedItems.some((a) => a.verificationStatus === 'unverified');
        setFormUploadSuccess(
          hasUnverified
            ? `تم رفع ${uploadedItems.length === 1 ? 'المرفق' : `(${uploadedItems.length}) مرفقات`} مع تنبيه غير معطّل؛ اضغط على «حفظ التذكرة» لتأكيد الحفظ.`
            : `تم رفع ${uploadedItems.length === 1 ? 'المرفق' : `(${uploadedItems.length}) مرفقات`} إلى Cloudflare R2 بنجاح. اضغط على «حفظ التذكرة» لحفظها في قاعدة البيانات.`
        );
      }

      if (failedErrors.length > 0) {
        setFormUploadError(failedErrors.join(' | '));
      }
    } finally {
      setIsUploadingFiles(false);
    }
  };

  const triggerReuploadAttachment = (attachmentId: string) => {
    if (isUploadingFiles || isSaving) return;
    setReuploadTargetAttachmentId(attachmentId);
    reuploadFileInputRef.current?.click();
  };

  const handleReuploadFileSelection = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetAttId = reuploadTargetAttachmentId;
    setReuploadTargetAttachmentId(null);
    if (!file || !targetAttId) return;

    const targetTicketId = editingTicket?.id || formTicketId;
    if (!targetTicketId) return;

    setFormUploadError(null);
    setFormUploadSuccess(null);
    setIsUploadingFiles(true);

    try {
      const freshAttachment = await uploadAndVerifyServiceTicketFile(file, {
        ticketId: targetTicketId,
        uploadedById: currentUser?.id,
        uploadedBy: currentUser?.fullName
      });

      setFormAttachments((prev) => {
        const replaced = prev.map((a) => (a.id === targetAttId ? freshAttachment : a));
        if (!replaced.some((a) => a.id === freshAttachment.id)) {
          replaced.push(freshAttachment);
        }
        return sanitizeServiceTicketAttachments(targetTicketId, replaced);
      });

      setAttachmentVerificationMap((prev) => ({
        ...prev,
        [freshAttachment.id]: {
          status: freshAttachment.verificationStatus === 'unverified' ? 'warning' : 'verified',
          message: freshAttachment.verificationWarning
        }
      }));

      setFormUploadSuccess(`تم استبدال وإعادة رفع الملف "${freshAttachment.name}" بنجاح.`);
    } catch (err: any) {
      setFormUploadError(err?.message || 'تعذر إعادة رفع الملف إلى Cloudflare R2.');
    } finally {
      setIsUploadingFiles(false);
    }
  };

  const handleRemoveFormAttachment = (attachmentId: string) => {
    const removed = formAttachments.find((a) => a.id === attachmentId);
    setFormAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
    setFormUploadError(null);
    if (removed) {
      setFormUploadSuccess(`تمت إزالة "${removed.name}" من المرفقات (يتم الحفظ النهائي عند الضغط على حفظ التذكرة).`);
    }
  };

  const handleAssigneeChange = (selectedUserId: string) => {
    setFormError(null);
    if (!selectedUserId) {
      setFormState((prev) => ({
        ...prev,
        assigneeId: '',
        assigneeName: '',
        assigneeTitle: ''
      }));
      return;
    }
    const foundUser = (users || []).find((u) => u.id === selectedUserId);
    if (!foundUser) {
      setFormState((prev) => ({
        ...prev,
        assigneeId: selectedUserId
      }));
      return;
    }
    setFormState((prev) => ({
      ...prev,
      assigneeId: foundUser.id,
      assigneeName: foundUser.fullName,
      assigneeTitle: foundUser.title || ROLE_LABELS_AR[foundUser.role] || ''
    }));
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSaving || isUploadingFiles) return;

    const trimmedNumber = formState.ticketNumber.trim();
    const trimmedTitle = formState.title.trim();
    const resolvedCustomType =
      formState.ticketTypeCategory === 'أخرى' ? formState.customTicketType.trim() : '';
    const resolvedTicketType =
      formState.ticketTypeCategory === 'أخرى' ? resolvedCustomType : formState.ticketTypeCategory;

    if (!trimmedNumber) {
      setFormError('يرجى إدخال رقم التذكرة.');
      return;
    }

    if (formState.ticketTypeCategory === 'أخرى' && !resolvedCustomType) {
      setFormError('يرجى كتابة نوع التذكرة يدويًا عند اختيار "أخرى".');
      return;
    }

    if (!trimmedTitle) {
      setFormError('يرجى إدخال عنوان التذكرة.');
      return;
    }

    if (formState.linkedEntityType && !formState.linkedEntityId) {
      setFormError(
        `يرجى اختيار ${LINK_TYPE_LABELS[formState.linkedEntityType]} محدد من القائمة أو تحديد "بدون ارتباط".`
      );
      return;
    }

    const targetId = editingTicket?.id || formTicketId || `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const duplicateNumber = (tickets || []).find(
      (t) =>
        t.id !== targetId &&
        normalizeRequestNoticeComparable(t.ticketNumber) ===
          normalizeRequestNoticeComparable(trimmedNumber)
    );
    if (duplicateNumber) {
      setFormError(`رقم التذكرة (${trimmedNumber}) مسجل مسبقاً لتذكرة أخرى.`);
      return;
    }

    const nowIso = new Date().toISOString();
    const normExecutionDate = normalizeServiceTicketDate(formState.executionDate);
    const prevExecutionDate = normalizeServiceTicketDate(editingTicket?.executionDate);
    const isCompletedStatus = formState.status === 'تم التنفيذ';
    const isPostponedStatus = isServiceTicketPostponedStatus(formState.status);

    let ticketToSave: ServiceTicket = {
      id: targetId,
      ticketNumber: trimmedNumber,
      ticketTypeCategory: formState.ticketTypeCategory,
      ticketType: resolvedTicketType,
      customTicketType: resolvedCustomType,
      title: trimmedTitle,
      linkedEntityType: formState.linkedEntityType,
      linkedEntityId: formState.linkedEntityType ? formState.linkedEntityId : '',
      linkedEntityName: formState.linkedEntityType ? formState.linkedEntityName : '',
      linkedEntitySubLabel: formState.linkedEntityType ? formState.linkedEntitySubLabel : '',
      executionDate: normExecutionDate,
      executionTime: formState.executionTime.trim(),
      executedDate: isCompletedStatus
        ? editingTicket?.executedDate || getTodayCairoDate()
        : editingTicket?.executedDate || '',
      executedAt: isCompletedStatus
        ? editingTicket?.executedAt || nowIso
        : editingTicket?.executedAt || '',
      previousExecutionDate: editingTicket?.previousExecutionDate || '',
      postponementHistory: sanitizeServiceTicketPostponementHistory(
        editingTicket?.postponementHistory
      ),
      competentAuthority: formState.competentAuthority.trim(),
      details: formState.details.trim(),
      assigneeId: formState.assigneeId,
      assigneeName: formState.assigneeName.trim(),
      assigneeTitle: formState.assigneeTitle.trim(),
      status: formState.status,
      notes: formState.notes.trim(),
      attachments: sanitizeServiceTicketAttachments(targetId, formAttachments),
      createdAt: editingTicket?.createdAt || nowIso,
      updatedAt: nowIso,
      createdById: editingTicket?.createdById || currentUser?.id || '',
      createdByName: editingTicket?.createdByName || currentUser?.fullName || '',
      updatedById: currentUser?.id || '',
      updatedByName: currentUser?.fullName || ''
    };

    if (
      editingTicket &&
      isPostponedStatus &&
      normExecutionDate &&
      normExecutionDate !== prevExecutionDate
    ) {
      ticketToSave = buildPostponedServiceTicketUpdate(
        {
          ...ticketToSave,
          executionDate: editingTicket.executionDate || prevExecutionDate,
          executionTime: editingTicket.executionTime || ''
        },
        {
          newDate: normExecutionDate,
          newTime: formState.executionTime.trim(),
          actingUser: currentUser
        }
      );
      ticketToSave.status = formState.status;
    }

    isSubmittingRef.current = true;
    setIsSaving(true);
    setFormError(null);

    try {
      const saved = await onSaveTicket(ticketToSave, Boolean(editingTicket));
      setIsFormModalOpen(false);
      setEditingTicket(null);
      setFormTicketId('');
      setConfirmedSuccessMessage(
        editingTicket
          ? `تم تحديث التذكرة (${saved.ticketNumber} — ${saved.title}) وحفظها في قاعدة البيانات بنجاح.`
          : `تم حفظ التذكرة الجديدة (${saved.ticketNumber} — ${saved.title}) في قاعدة البيانات بنجاح.`
      );
    } catch (err: any) {
      setFormError(err?.message || 'تعذر حفظ التذكرة في قاعدة البيانات. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsSaving(false);
      isSubmittingRef.current = false;
    }
  };

  const scrollTableHorizontally = (direction: 'right' | 'left') => {
    const el = tableScrollRef.current;
    if (!el) return;
    const distance = direction === 'right' ? 320 : -320;
    el.scrollBy({ left: distance, behavior: 'smooth' });
  };

  const handleConfirmDeleteTicket = async () => {
    if (!ticketPendingDelete || !onDeleteTicket || isDeletingTicket) return;
    setTicketDeleteError(null);
    setIsDeletingTicket(true);
    try {
      const deletedNum = ticketPendingDelete.ticketNumber;
      const deletedTitle = ticketPendingDelete.title;
      const deletedId = ticketPendingDelete.id;
      await onDeleteTicket(deletedId);
      setTicketPendingDelete(null);
      if (viewingTicketId === deletedId) {
        setViewingTicketId(null);
      }
      if (deepLinkedFallbackTicket?.id === deletedId) {
        setDeepLinkedFallbackTicket(null);
      }
      setConfirmedSuccessMessage(
        `تم حذف التذكرة (${deletedNum} — ${deletedTitle}) نهائياً من قاعدة البيانات وإزالتها من الأجندة.`
      );
    } catch (err: any) {
      setTicketDeleteError(err?.message || 'تعذر حذف التذكرة من قاعدة البيانات.');
    } finally {
      setIsDeletingTicket(false);
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={reuploadFileInputRef}
        type="file"
        accept={REQUEST_NOTICE_ALLOWED_EXTENSIONS.join(',')}
        onChange={(e) => void handleReuploadFileSelection(e)}
        className="hidden"
      />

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

      {/* Search & Filters Toolbar for Tickets */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
          {/* Search Input */}
          <div className="lg:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث في التذاكر (رقم التذكرة، العنوان، الجهة، المسؤول، الارتباط)..."
              aria-label="بحث داخل التذاكر"
              className="w-full min-h-[40px] pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
            />
          </div>

          {/* Ticket Type Filter */}
          <div className="lg:col-span-2 relative">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="تصفية حسب نوع التذكرة"
              className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <option value="الكل">كل الأنواع</option>
              {SERVICE_TICKET_TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {/* Linked Entity Filter */}
          <div className="lg:col-span-2 relative">
            <Filter className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={linkTypeFilter}
              onChange={(e) => setLinkTypeFilter(e.target.value)}
              aria-label="تصفية حسب الارتباط في التذاكر"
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
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="تصفية حسب حالة التذكرة"
              className="w-full min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <option value="الكل">كل الحالات</option>
              {SERVICE_TICKET_STATUS_OPTIONS.map((st) => (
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
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="تصفية حسب موعد التنفيذ أو الحجز"
                className="w-full min-h-[40px] pr-8 pl-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums text-slate-800"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="إعادة ضبط البحث والتصفية"
                className="min-h-[40px] min-w-[40px] px-2.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Tickets Board */}
      <div className="rn-scroll-board rounded-2xl overflow-hidden">
        <div className="rn-scroll-board-header px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <Ticket className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-sm font-black text-white whitespace-nowrap">
                  جدول التذاكر والحجوزات
                </h4>
                <span className="font-mono tabular-nums text-[11px] font-black px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-amber-200">
                  {filteredTickets.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 hidden sm:block truncate">
                سجل مستقل لتذاكر الحجوزات والمواعيد الإدارية (الشهر العقاري، السجل التجاري، الجهات المختصة)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="min-h-[34px] px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة تذكرة جديدة</span>
            </button>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => scrollTableHorizontally('right')}
                title="تمرير لليمين"
                aria-label="تمرير جدول التذاكر لليمين"
                className="rn-scroll-board-nav-btn min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span>يمين</span>
              </button>
              <button
                type="button"
                onClick={() => scrollTableHorizontally('left')}
                title="تمرير لليسار"
                aria-label="تمرير جدول التذاكر لليسار"
                className="rn-scroll-board-nav-btn min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>يسار</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div ref={tableScrollRef} className="rn-scroll-board-scroll">
          <table className="w-full text-right min-w-[1180px]">
            <thead>
              <tr className="text-xs font-extrabold">
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[130px]">رقم التذكرة</th>
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[140px]">نوع التذكرة</th>
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[210px]">عنوان التذكرة</th>
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[155px]">موعد التنفيذ / الحجز</th>
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[165px]">الجهة المختصة</th>
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[155px]">المسؤول عن التنفيذ</th>
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[175px]">الارتباط</th>
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[125px]">الحالة</th>
                <th className="py-3.5 px-4 whitespace-nowrap min-w-[155px]">المرفقات</th>
                <th className="py-3.5 px-4 whitespace-nowrap text-center min-w-[175px]">إجراء</th>
              </tr>
            </thead>
            <tbody className="text-xs sm:text-[13px] text-slate-800">
              {!isTicketsLoaded && sortedTickets.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 px-4 text-center text-xs text-slate-500">
                    <div className="inline-flex items-center gap-2 font-bold">
                      <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                      <span>جاري تحميل التذاكر...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredTickets.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 px-4 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 mx-auto">
                        <Ticket className="w-6 h-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-black text-slate-900">
                          {hasActiveFilters
                            ? 'لا توجد تذاكر مطابقة للبحث أو التصفية الحالية'
                            : 'لا توجد تذاكر مسجلة في هذا التبويب حالياً'}
                        </p>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {hasActiveFilters
                            ? 'يمكنك تعديل كلمات البحث أو إعادة ضبط فلاتر التصفية لعرض جميع التذاكر.'
                            : 'اضغط على زر «إضافة تذكرة جديدة» لإنشاء تذكرة حجز أو موعد مستقل برقم ومعرّف خاص.'}
                        </p>
                      </div>
                      <div className="pt-1 flex items-center justify-center gap-2">
                        {hasActiveFilters ? (
                          <button
                            type="button"
                            onClick={resetFilters}
                            className="min-h-[40px] px-4 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>إعادة ضبط التصفية</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleOpenAddModal}
                            className="min-h-[40px] px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>إضافة تذكرة جديدة</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredTickets.map((ticket) => {
                  const atts = sanitizeServiceTicketAttachments(ticket.id, ticket.attachments);
                  const formattedTime = formatTicketTime(ticket.executionTime);
                  return (
                    <tr key={ticket.id} className="hover:bg-amber-50/40 transition-colors">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums font-black text-slate-950">
                          {ticket.ticketNumber}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate max-w-[120px]">
                          {ticket.id}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 text-[11px] font-bold">
                          {ticket.ticketType || ticket.ticketTypeCategory}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 max-w-[260px]">
                        <div className="font-bold text-slate-900 line-clamp-2">{ticket.title}</div>
                        {ticket.details && (
                          <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                            {ticket.details}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {ticket.executionDate || formattedTime || ticket.previousExecutionDate ? (
                          <div className="space-y-0.5">
                            {ticket.executionDate && (
                              <div className="font-mono tabular-nums text-xs font-bold text-slate-800 flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <span>{ticket.executionDate}</span>
                              </div>
                            )}
                            {formattedTime && (
                              <div className="font-mono tabular-nums text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{formattedTime}</span>
                              </div>
                            )}
                            {ticket.previousExecutionDate && (
                              <div className="font-mono tabular-nums text-[10px] font-bold text-amber-800">
                                السابق: {ticket.previousExecutionDate}
                              </div>
                            )}
                            {ticket.status === 'تم التنفيذ' && ticket.executedDate && (
                              <div className="font-mono tabular-nums text-[10px] font-bold text-emerald-700">
                                نُفّذ في: {ticket.executedDate}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">غير محدد</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 max-w-[200px]">
                        <div className="text-xs font-semibold text-slate-800 line-clamp-2">
                          {ticket.competentAuthority || '—'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {ticket.assigneeName ? (
                          <div className="space-y-0.5">
                            <div className="text-xs font-bold text-slate-900">
                              {ticket.assigneeName}
                            </div>
                            {ticket.assigneeTitle && (
                              <div className="text-[10px] text-slate-500">
                                {ticket.assigneeTitle}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">غير معيّن</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 max-w-[220px]">
                        {ticket.linkedEntityType && ticket.linkedEntityId ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-black">
                              {LINK_TYPE_LABELS[ticket.linkedEntityType]}
                            </span>
                            <div className="text-xs font-bold text-slate-900 line-clamp-1">
                              {ticket.linkedEntityName}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400 font-semibold">بدون ارتباط</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[11px] font-black ${getServiceTicketStatusBadgeClasses(
                            ticket.status
                          )}`}
                        >
                          {ticket.status}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {atts.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setViewingTicketId(ticket.id)}
                            className="min-h-[32px] px-2.5 py-1 bg-white hover:bg-amber-50 border border-slate-300 hover:border-amber-400 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Paperclip className="w-3.5 h-3.5 text-amber-600" />
                            <span>{atts.length} مرفق</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-semibold">
                            لا توجد مرفقات
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingTicketId(ticket.id)}
                            className="min-h-[36px] px-3 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-950 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>استعراض</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(ticket)}
                            className="min-h-[36px] px-3 py-1.5 bg-slate-100 hover:bg-amber-50 border border-slate-300 hover:border-amber-400 text-slate-800 hover:text-amber-900 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>تعديل</span>
                          </button>
                          {onDeleteTicket && (
                            <button
                              type="button"
                              onClick={() => {
                                setTicketDeleteError(null);
                                setTicketPendingDelete(ticket);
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Independent Ticket Modal */}
      <BaseModal
        isOpen={isFormModalOpen}
        onClose={handleCloseFormModal}
        title={
          editingTicket
            ? `تعديل التذكرة (${editingTicket.ticketNumber})`
            : 'إضافة تذكرة جديدة'
        }
        description={
          editingTicket
            ? 'تحديث بيانات التذكرة المستقلة وموعد التنفيذ والمسؤول والمرفقات'
            : 'أدخل بيانات التذكرة الجديدة برقم ومعرّف مستقل في قاعدة البيانات'
        }
        icon={Ticket}
        size="2xl"
        footerActions={
          <div className="w-full flex items-center justify-between gap-2.5 flex-wrap">
            <div className="text-[11px] font-mono text-slate-500">
              ID: {editingTicket?.id || formTicketId}
            </div>
            <div className="flex items-center gap-2.5 mr-auto">
              <SecondaryButton
                type="button"
                onClick={handleCloseFormModal}
                disabled={isSaving || isUploadingFiles}
              >
                إلغاء
              </SecondaryButton>
              <PrimaryButton
                type="submit"
                form="service-ticket-form"
                icon={Save}
                isLoading={isSaving}
                disabled={isUploadingFiles}
              >
                {editingTicket ? 'حفظ تعديلات التذكرة' : 'حفظ التذكرة'}
              </PrimaryButton>
            </div>
          </div>
        }
      >
        <form id="service-ticket-form" onSubmit={(e) => void handleSubmitForm(e)} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3.5 flex items-start gap-2.5 text-xs font-bold"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{formError}</span>
            </div>
          )}

          {/* 1. Identity, Type & Title */}
          <FormCard
            title="بيانات التذكرة الأساسية"
            subtitle="رقم التذكرة المستقل، نوع التذكرة، العنوان، والحالة"
            icon={Ticket}
          >
            <FormGrid cols={3}>
              <FormField
                label="رقم التذكرة"
                required
                isMono
                value={formState.ticketNumber}
                onChange={(e) => {
                  setFormError(null);
                  setFormState((prev) => ({ ...prev, ticketNumber: e.target.value }));
                }}
                placeholder="مثال: TK-0001"
              />

              <FormField label="نوع التذكرة" required>
                <select
                  value={formState.ticketTypeCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as ServiceTicketTypeOption;
                    setFormError(null);
                    setFormState((prev) => ({
                      ...prev,
                      ticketTypeCategory: nextCat,
                      customTicketType: nextCat === 'أخرى' ? prev.customTicketType : ''
                    }));
                  }}
                  className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-amber-500 cursor-pointer"
                >
                  {SERVICE_TICKET_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="الحالة" required>
                <select
                  value={formState.status}
                  onChange={(e) => {
                    setFormError(null);
                    setFormState((prev) => ({
                      ...prev,
                      status: e.target.value as ServiceTicketStatus
                    }));
                  }}
                  className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-amber-500 cursor-pointer"
                >
                  {SERVICE_TICKET_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </FormField>
            </FormGrid>

            {formState.ticketTypeCategory === 'أخرى' && (
              <FormField
                label="اكتب نوع التذكرة يدويًا"
                required
                value={formState.customTicketType}
                onChange={(e) => {
                  setFormError(null);
                  setFormState((prev) => ({ ...prev, customTicketType: e.target.value }));
                }}
                placeholder="مثال: استخراج شهادة رسمية / توثيق توكيل / حجز نيابة..."
              />
            )}

            <FormField
              label="عنوان التذكرة"
              required
              value={formState.title}
              onChange={(e) => {
                setFormError(null);
                setFormState((prev) => ({ ...prev, title: e.target.value }));
              }}
              placeholder="مثال: حجز توكيل رسمي عام بمأمورية شهر عقاري..."
            />
          </FormCard>

          {/* 2. Execution Time, Competent Authority & Assignee */}
          <FormCard
            title="موعد التنفيذ والجهة والمسؤول"
            subtitle="تحديد التاريخ والساعة، الجهة المختصة، والمسؤول المكلف بالتنفيذ"
            icon={Calendar}
          >
            <FormGrid cols={2}>
              <FormField
                label="تاريخ التنفيذ أو الحجز"
                type="date"
                value={formState.executionDate}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, executionDate: e.target.value }))
                }
              />

              <FormField
                label="ساعة التنفيذ أو الحجز"
                type="time"
                value={formState.executionTime}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, executionTime: e.target.value }))
                }
              />
            </FormGrid>

            <FormGrid cols={2}>
              <FormField
                label="الجهة المختصة"
                value={formState.competentAuthority}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, competentAuthority: e.target.value }))
                }
                placeholder="مثال: مكتب توثيق الشهر العقاري / مصلحة السجل التجاري..."
              />

              <FormField label="المسؤول عن التنفيذ">
                <select
                  value={formState.assigneeId}
                  onChange={(e) => handleAssigneeChange(e.target.value)}
                  className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="">-- اختر المسؤول عن التنفيذ --</option>
                  {activeUsersForSelect.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                      {u.title
                        ? ` (${u.title})`
                        : ROLE_LABELS_AR[u.role]
                        ? ` (${ROLE_LABELS_AR[u.role]})`
                        : ''}
                      {u.status !== 'active' ? ' [غير نشط]' : ''}
                    </option>
                  ))}
                  {formState.assigneeId &&
                    !activeUsersForSelect.some((u) => u.id === formState.assigneeId) && (
                      <option value={formState.assigneeId}>
                        {formState.assigneeName || formState.assigneeId}
                      </option>
                    )}
                </select>
              </FormField>
            </FormGrid>
          </FormCard>

          {/* 3. Optional Entity Linker (Case / Client / Company / Unlinked) */}
          <FormCard
            title="الارتباط (اختياري)"
            subtitle="ربط التذكرة بقضية أو موكل أو شركة أو تركها دون ارتباط"
            icon={Link2}
          >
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
                  const active = formState.linkedEntityType === item.key;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.key || 'none'}
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setEntitySearchQuery('');
                        setFormState((prev) => ({
                          ...prev,
                          linkedEntityType: item.key,
                          linkedEntityId: '',
                          linkedEntityName: '',
                          linkedEntitySubLabel: ''
                        }));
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

              {formState.linkedEntityType && formState.linkedEntityId && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[11px] font-black text-amber-800">
                      العنصر المرتبط المحدد ({LINK_TYPE_LABELS[formState.linkedEntityType]})
                    </div>
                    <div className="text-xs sm:text-sm font-black text-slate-900">
                      {formState.linkedEntityName}
                    </div>
                    {formState.linkedEntitySubLabel && (
                      <div className="text-[11px] text-slate-600">
                        {formState.linkedEntitySubLabel}
                      </div>
                    )}
                    <div className="text-[10px] font-mono text-slate-500">
                      ID: {formState.linkedEntityId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState((prev) => ({
                        ...prev,
                        linkedEntityId: '',
                        linkedEntityName: '',
                        linkedEntitySubLabel: ''
                      }))
                    }
                    className="px-2.5 py-1 bg-white border border-amber-300 text-amber-900 rounded-lg text-[11px] font-bold hover:bg-amber-100 cursor-pointer shrink-0"
                  >
                    تغيير
                  </button>
                </div>
              )}

              {formState.linkedEntityType && (
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/70">
                  <div className="p-2.5 bg-white border-b border-slate-200 relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={entitySearchQuery}
                      onChange={(e) => setEntitySearchQuery(e.target.value)}
                      placeholder={
                        formState.linkedEntityType === 'case'
                          ? 'ابحث في القضايا (رقم القضية، السنة، الموكل، الخصم، المحكمة)...'
                          : formState.linkedEntityType === 'client'
                          ? 'ابحث في الموكلين (الاسم، الهاتف، الرقم القومي)...'
                          : 'ابحث في الشركات (اسم الشركة، السجل التجاري، النشاط)...'
                      }
                      className="w-full min-h-[38px] pr-8 pl-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-200/70">
                    {linkableEntities.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500 font-semibold">
                        لا توجد بيانات مسجلة مطابقة للبحث في {LINK_TYPE_LABELS[formState.linkedEntityType]}.
                      </div>
                    ) : (
                      linkableEntities.map((item) => {
                        const isSelected = formState.linkedEntityId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setFormError(null);
                              setFormState((prev) => ({
                                ...prev,
                                linkedEntityId: item.id,
                                linkedEntityName: item.name,
                                linkedEntitySubLabel: item.subLabel
                              }));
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

          {/* 4. Details & Notes */}
          <FormCard
            title="التفاصيل والملاحظات"
            subtitle="وصف المطلوب تنفيذه وأي تعليمات أو ملاحظات إضافية"
            icon={FileText}
          >
            <FormField label="التفاصيل">
              <textarea
                rows={3}
                value={formState.details}
                onChange={(e) => setFormState((prev) => ({ ...prev, details: e.target.value }))}
                placeholder="اكتب تفاصيل التذكرة والمطلوب تنفيذه في الجهة المختصة..."
                className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:border-amber-500 resize-y"
              />
            </FormField>

            <FormField label="الملاحظات">
              <textarea
                rows={2}
                value={formState.notes}
                onChange={(e) => setFormState((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="ملاحظات إضافية أو أرقام مرجعية للحجز..."
                className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:border-amber-500 resize-y"
              />
            </FormField>
          </FormCard>

          {/* 5. Multi-Document Attachments (Cloudflare R2) */}
          <FormCard
            title="المرفقات"
            subtitle="إمكانية رفع عدة مستندات (PDF و Word والصور) وحفظها سحابياً"
            icon={Paperclip}
          >
            <div className="space-y-3.5">
              <input
                ref={formFileInputRef}
                type="file"
                multiple
                accept={REQUEST_NOTICE_ALLOWED_EXTENSIONS.join(',')}
                onChange={(e) => void handleFormFilesSelected(e)}
                className="hidden"
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 border border-dashed border-slate-300 rounded-xl">
                <div className="space-y-0.5">
                  <div className="text-xs font-black text-slate-800">
                    إرفاق ملف واحد أو عدة ملفات بالتذكرة
                  </div>
                  <div className="text-[11px] text-slate-500">
                    الصيغ المدعومة: PDF و Word (.doc / .docx) والصور • مربوط بمعرّف التذكرة:{' '}
                    <span className="font-mono text-slate-700">
                      {editingTicket?.id || formTicketId}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isUploadingFiles || isSaving}
                  onClick={() => formFileInputRef.current?.click()}
                  className="min-h-[40px] px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-slate-950 font-black text-xs rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 transition-colors"
                >
                  {isUploadingFiles ? (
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

              {formAttachments.length === 0 ? (
                <div className="text-center py-4 px-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-500">
                  لا توجد مرفقات مضافة لهذه التذكرة حالياً.
                </div>
              ) : (
                <div className="space-y-2">
                  {formAttachments.map((att) => {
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
                              href={getTicketAttachmentOpenHref(att)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                logTicketAttachmentAccess(
                                  {
                                    id: editingTicket?.id || formTicketId,
                                    ticketNumber: formState.ticketNumber,
                                    title: formState.title
                                  },
                                  att,
                                  'فتح'
                                )
                              }
                              className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>فتح</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                logTicketAttachmentAccess(
                                  {
                                    id: editingTicket?.id || formTicketId,
                                    ticketNumber: formState.ticketNumber,
                                    title: formState.title
                                  },
                                  att,
                                  'تنزيل'
                                );
                                void downloadFile(att);
                              }}
                              className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>تنزيل</span>
                            </button>
                            <button
                              type="button"
                              disabled={isUploadingFiles || isSaving}
                              onClick={() => triggerReuploadAttachment(att.id)}
                              className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 border ${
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
                              disabled={isUploadingFiles || isSaving}
                              onClick={() => handleRemoveFormAttachment(att.id)}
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
                              disabled={isUploadingFiles || isSaving}
                              onClick={() => triggerReuploadAttachment(att.id)}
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
        </form>
      </BaseModal>

      {/* Independent Ticket View / Details Modal */}
      <BaseModal
        isOpen={Boolean(viewingTicket)}
        onClose={handleCloseViewModal}
        title={
          viewingTicket
            ? `استعراض التذكرة (${viewingTicket.ticketNumber})`
            : 'تفاصيل التذكرة'
        }
        description={
          viewingTicket
            ? `${viewingTicket.ticketType || viewingTicket.ticketTypeCategory} • ${viewingTicket.title}`
            : ''
        }
        icon={Ticket}
        size="2xl"
        footerActions={
          viewingTicket ? (
            <div className="w-full flex items-center justify-between gap-2.5 flex-wrap">
              <div className="text-[11px] font-mono text-slate-500">
                ID: {viewingTicket.id}
              </div>
              <div className="flex items-center gap-2 mr-auto flex-wrap">
                {onDeleteTicket && (
                  <button
                    type="button"
                    onClick={() => {
                      setTicketDeleteError(null);
                      setTicketPendingDelete(viewingTicket);
                    }}
                    className="min-h-[40px] px-3.5 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف التذكرة</span>
                  </button>
                )}
                <SecondaryButton type="button" onClick={handleCloseViewModal}>
                  إغلاق
                </SecondaryButton>
                <PrimaryButton
                  type="button"
                  icon={Edit3}
                  onClick={() => handleOpenEditModal(viewingTicket)}
                >
                  تعديل التذكرة
                </PrimaryButton>
              </div>
            </div>
          ) : undefined
        }
      >
        {viewingTicket && (() => {
          const ticketAtts = sanitizeServiceTicketAttachments(
            viewingTicket.id,
            viewingTicket.attachments
          );
          const formattedTime = formatTicketTime(viewingTicket.executionTime);
          return (
            <div className="space-y-4">
              {/* Top Summary Banner */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono tabular-nums text-xs font-black px-2.5 py-1 rounded-lg bg-slate-900 text-amber-300">
                      {viewingTicket.ticketNumber}
                    </span>
                    <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-800">
                      {viewingTicket.ticketType || viewingTicket.ticketTypeCategory}
                    </span>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-lg border text-xs font-black ${getServiceTicketStatusBadgeClasses(
                      viewingTicket.status
                    )}`}
                  >
                    {viewingTicket.status}
                  </span>
                </div>

                <h4 className="text-sm sm:text-base font-black text-slate-950">
                  {viewingTicket.title}
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 text-xs">
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 space-y-0.5">
                    <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-amber-600" />
                      <span>موعد التنفيذ / الحجز</span>
                    </div>
                    <div className="font-mono tabular-nums font-black text-slate-900">
                      {viewingTicket.executionDate || 'غير محدد'}
                      {formattedTime ? ` • ${formattedTime}` : ''}
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 space-y-0.5">
                    <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-amber-600" />
                      <span>الجهة المختصة</span>
                    </div>
                    <div className="font-bold text-slate-900">
                      {viewingTicket.competentAuthority || 'غير محددة'}
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 space-y-0.5">
                    <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 text-amber-600" />
                      <span>المسؤول عن التنفيذ</span>
                    </div>
                    <div className="font-bold text-slate-900">
                      {viewingTicket.assigneeName || 'غير معيّن'}
                      {viewingTicket.assigneeTitle ? (
                        <span className="block text-[10px] text-slate-500 font-semibold">
                          {viewingTicket.assigneeTitle}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {viewingTicket.status === 'تم التنفيذ' && viewingTicket.executedDate && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-black text-emerald-900 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>تاريخ إثبات التنفيذ الفعلي:</span>
                    </span>
                    <span className="font-mono tabular-nums font-black text-emerald-950">
                      {viewingTicket.executedDate}
                    </span>
                  </div>
                )}

                {Array.isArray(viewingTicket.postponementHistory) &&
                  viewingTicket.postponementHistory.length > 0 && (
                    <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2 text-xs">
                      <div className="font-black text-amber-950 flex items-center justify-between gap-2">
                        <span>سجل التأجيلات والمواعيد السابقة</span>
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900">
                          {viewingTicket.postponementHistory.length}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {viewingTicket.postponementHistory.map((item) => (
                          <div
                            key={item.id}
                            className="bg-white/90 border border-amber-200/80 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="font-mono tabular-nums font-bold text-slate-800">
                              السابق: {item.previousDate || 'غير محدد'} ← الجديد: {item.newDate}
                            </span>
                            {item.postponedByName && (
                              <span className="text-slate-500 font-semibold">
                                بواسطة: {item.postponedByName}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              </div>

              {/* Linked Entity */}
              <FormCard title="الارتباط" icon={Link2}>
                {viewingTicket.linkedEntityType && viewingTicket.linkedEntityId ? (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-1">
                    <div className="text-[11px] font-black text-amber-900">
                      {LINK_TYPE_LABELS[viewingTicket.linkedEntityType]}
                    </div>
                    <div className="text-xs sm:text-sm font-black text-slate-900">
                      {viewingTicket.linkedEntityName}
                    </div>
                    {viewingTicket.linkedEntitySubLabel && (
                      <div className="text-[11px] text-slate-600">
                        {viewingTicket.linkedEntitySubLabel}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-slate-500">
                    هذه التذكرة غير مرتبطة بقضية أو موكل أو شركة (بدون ارتباط).
                  </div>
                )}
              </FormCard>

              {/* Details & Notes */}
              {(viewingTicket.details || viewingTicket.notes) && (
                <FormCard title="التفاصيل والملاحظات" icon={FileText}>
                  {viewingTicket.details && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-500">التفاصيل</div>
                      <p className="text-xs sm:text-sm text-slate-900 whitespace-pre-wrap leading-relaxed bg-slate-50 border border-slate-200/80 rounded-xl p-3">
                        {viewingTicket.details}
                      </p>
                    </div>
                  )}
                  {viewingTicket.notes && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-500">الملاحظات</div>
                      <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed bg-amber-50/40 border border-amber-200/70 rounded-xl p-3">
                        {viewingTicket.notes}
                      </p>
                    </div>
                  )}
                </FormCard>
              )}

              {/* Attachments */}
              <FormCard
                title={`المرفقات (${ticketAtts.length})`}
                subtitle="معاينة وتنزيل المستندات المرفقة بالتذكرة"
                icon={Paperclip}
              >
                {ticketAtts.length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-3">
                    لا توجد مرفقات مسجلة لهذه التذكرة.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {ticketAtts.map((att) => {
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
                          className={`bg-white border rounded-xl p-3 space-y-2 ${
                            showWarning ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
                                <AttachmentTypeIcon className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-black text-slate-900 break-all">
                                    {att.name}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-black ${badge.badgeClass}`}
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
                                className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>معاينة</span>
                              </button>
                              <a
                                href={getTicketAttachmentOpenHref(att)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => logTicketAttachmentAccess(viewingTicket, att, 'فتح')}
                                className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>فتح</span>
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  logTicketAttachmentAccess(viewingTicket, att, 'تنزيل');
                                  void downloadFile(att);
                                }}
                                className="min-h-[32px] px-2.5 py-1 bg-slate-100 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>تنزيل</span>
                              </button>
                            </div>
                          </div>

                          {showWarning && (
                            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-bold">
                              <div className="flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                <span>{warningText}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(viewingTicket)}
                                className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[11px] font-black shrink-0 cursor-pointer"
                              >
                                تعديل وإعادة الرفع
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </FormCard>

              {/* Metadata Footer */}
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 px-1">
                <span>
                  أُنشئت بواسطة:{' '}
                  <strong className="text-slate-700">{viewingTicket.createdByName || 'غير محدد'}</strong>
                </span>
                <span>
                  آخر تحديث:{' '}
                  <strong className="text-slate-700">{viewingTicket.updatedByName || 'غير محدد'}</strong>
                </span>
              </div>
            </div>
          );
        })()}
      </BaseModal>

      {/* Attachment Preview Modal (Zero caseId so SmartCaseFile stays untouched) */}
      {previewAttachment && (() => {
        const parentTicket =
          sortedTickets.find((t) => t.id === previewAttachment.ticketId) ||
          editingTicket ||
          viewingTicket;
        return (
          <DocumentViewerModal
            file={{
              id: previewAttachment.id,
              name: previewAttachment.name,
              type: previewAttachment.type,
              category: 'مرفقات التذاكر',
              size: previewAttachment.size,
              uploadDate: previewAttachment.uploadDate,
              uploadedBy: previewAttachment.uploadedBy,
              fileUrl: previewAttachment.fileUrl,
              downloadURL: previewAttachment.downloadURL
            }}
            currentUser={currentUser}
            entityContext={{
              module: 'الطلبات والإعلانات والإنذارات',
              entityType: 'service_ticket_attachment',
              entityId: previewAttachment.id,
              entityLabel: parentTicket
                ? `${previewAttachment.name} (${parentTicket.ticketNumber} — ${parentTicket.title})`
                : previewAttachment.name
            }}
            onClose={() => setPreviewAttachment(null)}
          />
        );
      })()}

      {/* Isolated Confirmation Modal for Deleting a Service Ticket */}
      {ticketPendingDelete && (
        <div
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingTicket) setTicketPendingDelete(null);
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
                <h4 className="text-sm font-black text-slate-900">تأكيد حذف التذكرة</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  هل أنت متأكد من حذف التذكرة ({ticketPendingDelete.ticketNumber}) — «{ticketPendingDelete.title}»
                  {ticketPendingDelete.executionDate
                    ? ` المجدولة بتاريخ (${ticketPendingDelete.executionDate})`
                    : ''}
                  ؟
                </p>
              </div>
            </div>

            <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3 text-[11px] text-rose-900 font-semibold leading-relaxed">
              سيتم حذف التذكرة نهائياً من قاعدة البيانات وإزالتها فوراً من الأجندة دون المساس بأي قضية أو موكل أو شركة أو جلسات قائمة.
            </div>

            {ticketDeleteError && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-300 text-rose-800 rounded-xl p-2.5 text-xs font-bold flex items-center gap-1.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{ticketDeleteError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingTicket}
                onClick={() => setTicketPendingDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isDeletingTicket}
                onClick={() => void handleConfirmDeleteTicket()}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isDeletingTicket ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري الحذف...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>تأكيد حذف التذكرة</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
