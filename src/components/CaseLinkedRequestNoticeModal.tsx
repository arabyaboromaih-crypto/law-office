/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookmarkCheck,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Megaphone,
  Paperclip,
  Plus,
  RefreshCw,
  Save,
  ScrollText,
  Trash2,
  Upload
} from 'lucide-react';
import {
  AgendaTicket,
  AgendaTicketAnnouncementResult,
  AgendaTicketReceiptStatus,
  AgendaTicketStatus,
  BailiffProcedureStatus,
  RequestNoticeAttachment,
  RequestNoticeProcedureType,
  RequestNoticeRecord,
  RequestProcedureStatus,
  User
} from '../types';
import { BaseModal, FormCard, FormField, FormGrid, PrimaryButton, SecondaryButton } from './FormComponents';
import DocumentViewerModal from './DocumentViewerModal';
import { useBackHandler } from '../utils/navigationManager';
import {
  fetchRequestNoticeById,
  sanitizeRequestNoticeAttachments,
  saveAgendaTicketDoc,
  saveRequestNoticeAttachmentsDoc,
  saveRequestNoticeDoc,
  updateAgendaTicketStatusDoc,
  deleteAgendaTicketDoc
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

interface CaseLinkedRequestNoticeModalProps {
  isOpen: boolean;
  recordId: string | null;
  procedureTypeHint?: RequestNoticeProcedureType;
  caseId: string;
  records: RequestNoticeRecord[];
  agendaTickets: AgendaTicket[];
  currentUser: User;
  onClose: () => void;
  onSaveRecord?: (record: RequestNoticeRecord, isEdit: boolean) => Promise<RequestNoticeRecord>;
  onUpdateAttachments?: (
    recordId: string,
    procedureType: 'طلب' | 'إنذار',
    attachments: RequestNoticeAttachment[]
  ) => Promise<RequestNoticeRecord>;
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

const LINK_TYPE_LABELS: Record<string, string> = {
  case: 'قضية',
  client: 'موكل',
  company: 'شركة'
};

function getTodayCairoDate(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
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

function getScopedAttachments(record: RequestNoticeRecord): RequestNoticeAttachment[] {
  return sanitizeRequestNoticeAttachments(record.id, record.procedureType, record.attachments);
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

interface EditDraftState {
  referenceNumber: string;
  issueDate: string;
  subject: string;
  description: string;
  notes: string;
  // Request specific
  submittedAuthority: string;
  submissionDate: string;
  requestStatus: RequestProcedureStatus | string;
  // Bailiff (Announcement & Warning) specific
  bailiffDeliveryDate: string;
  bailiffOffice: string;
  bailiffName: string;
  serviceAddress: string;
  bailiffStatus: BailiffProcedureStatus | string;
}

function createEditDraftFromRecord(record: RequestNoticeRecord): EditDraftState {
  return {
    referenceNumber: record.referenceNumber || '',
    issueDate: record.issueDate || getTodayCairoDate(),
    subject: record.subject || '',
    description: record.description || '',
    notes: record.notes || '',
    submittedAuthority: record.submittedAuthority || '',
    submissionDate: record.submissionDate || '',
    requestStatus: record.requestStatus || record.status || 'قيد الإعداد',
    bailiffDeliveryDate: record.bailiffDeliveryDate || '',
    bailiffOffice: record.bailiffOffice || '',
    bailiffName: record.bailiffName || '',
    serviceAddress: record.serviceAddress || '',
    bailiffStatus: record.bailiffStatus || record.status || 'ما زال بقلم المحضرين'
  };
}

export default function CaseLinkedRequestNoticeModal({
  isOpen,
  recordId,
  procedureTypeHint,
  caseId,
  records,
  agendaTickets,
  currentUser,
  onClose,
  onSaveRecord,
  onUpdateAttachments,
  onSaveAgendaTicket,
  onUpdateAgendaTicketStatus,
  onDeleteAgendaTicket
}: CaseLinkedRequestNoticeModalProps) {
  const isAdmin = currentUser?.role === 'admin';
  const canEditRecord = isAdmin || currentUser?.permissions?.editCase !== false;
  const canUploadDoc = isAdmin || currentUser?.permissions?.uploadDoc !== false;
  const canDownloadDoc = isAdmin || currentUser?.permissions?.downloadDoc !== false;
  const canDeleteDoc = isAdmin || Boolean(currentUser?.permissions?.deleteDoc);
  const canManageTickets =
    canEditRecord && (isAdmin || currentUser?.permissions?.viewAgenda !== false);

  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const [fallbackRecord, setFallbackRecord] = useState<RequestNoticeRecord | null>(null);
  const [isLoadingFallback, setIsLoadingFallback] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editDraft, setEditDraft] = useState<EditDraftState | null>(null);
  const [isSavingRecord, setIsSavingRecord] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Attachment management & verification state
  const [isUploadingAttachments, setIsUploadingAttachments] = useState(false);
  const [isMutatingAttachment, setIsMutatingAttachment] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<RequestNoticeAttachment | null>(null);
  const [attachmentPendingDelete, setAttachmentPendingDelete] =
    useState<RequestNoticeAttachment | null>(null);
  const [attachmentVerificationMap, setAttachmentVerificationMap] = useState<
    Record<string, { status: 'checking' | 'verified' | 'warning'; message?: string }>
  >({});
  const [reuploadAttachmentTarget, setReuploadAttachmentTarget] =
    useState<RequestNoticeAttachment | null>(null);

  const uploadFileInputRef = useRef<HTMLInputElement>(null);
  const reuploadFileInputRef = useRef<HTMLInputElement>(null);

  // Follow-up Ticket Modal State
  const [isTicketModalOpen, setIsTicketModalOpen] = useState(false);
  const [editingTicket, setEditingTicket] = useState<AgendaTicket | null>(null);
  const [ticketTitle, setTicketTitle] = useState('');
  const [ticketDate, setTicketDate] = useState(() => getTodayCairoDate());
  const [ticketDetails, setTicketDetails] = useState('');
  const [ticketStatus, setTicketStatus] = useState<AgendaTicketStatus>('قيد المتابعة');
  const [ticketWorkCompleted, setTicketWorkCompleted] = useState('');
  const [ticketReceiptStatus, setTicketReceiptStatus] = useState<AgendaTicketReceiptStatus>('');
  const [ticketAnnouncementResult, setTicketAnnouncementResult] =
    useState<AgendaTicketAnnouncementResult>('');
  const [ticketNotes, setTicketNotes] = useState('');
  const [ticketModalError, setTicketModalError] = useState<string | null>(null);
  const [isSavingTicket, setIsSavingTicket] = useState(false);
  const [updatingTicketId, setUpdatingTicketId] = useState<string | null>(null);

  // Ticket Delete Confirmation State
  const [ticketPendingDelete, setTicketPendingDelete] = useState<AgendaTicket | null>(null);
  const [isDeletingTicket, setIsDeletingTicket] = useState(false);
  const [ticketDeleteError, setTicketDeleteError] = useState<string | null>(null);

  const liveRecord = useMemo(() => {
    if (!isOpen || !recordId) return null;
    return (
      records.find((r) => r.id === recordId) ||
      (fallbackRecord?.id === recordId ? fallbackRecord : null)
    );
  }, [isOpen, recordId, records, fallbackRecord]);

  const recordTickets = useMemo(() => {
    if (!liveRecord) return [];
    return [...(agendaTickets || [])]
      .filter((t) => t && t.recordId === liveRecord.id)
      .sort((a, b) => {
        const d = (a.followUpDate || '').localeCompare(b.followUpDate || '');
        if (d !== 0) return d;
        return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
      });
  }, [agendaTickets, liveRecord]);

  const scopedAttachments = useMemo(() => {
    if (!liveRecord || liveRecord.procedureType === 'إعلان') return [];
    return getScopedAttachments(liveRecord);
  }, [liveRecord]);

  const hasLocalRecord = useMemo(
    () => Boolean(isOpen && recordId && records.some((r) => r.id === recordId)),
    [isOpen, recordId, records]
  );

  // Reset modal internal states only when opening/closing or switching to a different recordId
  useEffect(() => {
    setMode('view');
    setEditDraft(null);
    setFallbackRecord(null);
    setIsLoadingFallback(false);
    setLoadError(null);
    setFeedbackMessage(null);
    setErrorMessage(null);
    setPreviewAttachment(null);
    setAttachmentPendingDelete(null);
    setIsTicketModalOpen(false);
    setEditingTicket(null);
    setTicketPendingDelete(null);
    setAttachmentVerificationMap({});
  }, [isOpen, recordId]);

  // Fetch record from Firestore only when not present in live records list
  useEffect(() => {
    if (!isOpen || !recordId) return;

    if (hasLocalRecord) {
      setFallbackRecord(null);
      setIsLoadingFallback(false);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setIsLoadingFallback(true);
    void (async () => {
      try {
        const fetched = await fetchRequestNoticeById(recordId);
        if (cancelled) return;
        if (fetched) {
          setFallbackRecord(fetched);
          setLoadError(null);
        } else {
          setFallbackRecord(null);
          setLoadError(
            `تعذر العثور على ${procedureTypeHint || 'السجل'} المطلوب في قاعدة البيانات.`
          );
        }
      } catch {
        if (!cancelled) {
          setLoadError('حدث خطأ أثناء تحميل بيانات السجل من قاعدة البيانات.');
        }
      } finally {
        if (!cancelled) {
          setIsLoadingFallback(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, recordId, procedureTypeHint, hasLocalRecord]);

  // Non-blocking background verification of existing R2 attachments
  useEffect(() => {
    if (!isOpen || scopedAttachments.length === 0) return;

    let cancelled = false;
    const toCheck = scopedAttachments.filter((att) => att?.id && !attachmentVerificationMap[att.id]);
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

          setAttachmentVerificationMap((prev) => ({
            ...prev,
            [att.id]: {
              status: 'warning',
              message:
                result.reason ||
                (hasLocalBlob
                  ? 'تعذر التحقق من وجود الملف في Cloudflare R2؛ يتوفر حفظ محلي مؤقت ويُنصح بإعادة الرفع.'
                  : 'تعذر التحقق من وجود الملف في Cloudflare R2 أو الوصول إلى رابطه عبر الخادم.')
            }
          }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, scopedAttachments, attachmentVerificationMap]);

  const isAnyBusy =
    isSavingRecord || isUploadingAttachments || isMutatingAttachment || isSavingTicket || isDeletingTicket;

  const handleCloseMainModal = () => {
    if (
      isAnyBusy ||
      Boolean(previewAttachment) ||
      isTicketModalOpen ||
      Boolean(ticketPendingDelete) ||
      Boolean(attachmentPendingDelete)
    ) {
      return;
    }
    if (mode === 'edit') {
      setMode('view');
      setEditDraft(null);
      setErrorMessage(null);
      return;
    }
    onClose();
  };

  useBackHandler(
    isOpen &&
      !previewAttachment &&
      !isTicketModalOpen &&
      !ticketPendingDelete &&
      !attachmentPendingDelete,
    handleCloseMainModal
  );
  useBackHandler(isTicketModalOpen, () => {
    if (!isSavingTicket) {
      setIsTicketModalOpen(false);
      setEditingTicket(null);
      setTicketModalError(null);
    }
  });
  useBackHandler(Boolean(ticketPendingDelete), () => {
    if (!isDeletingTicket) {
      setTicketPendingDelete(null);
      setTicketDeleteError(null);
    }
  });
  useBackHandler(Boolean(attachmentPendingDelete), () => {
    if (!isMutatingAttachment) {
      setAttachmentPendingDelete(null);
    }
  });

  const handleEnterEditMode = () => {
    if (!liveRecord || !canEditRecord) return;
    setErrorMessage(null);
    setFeedbackMessage(null);
    setEditDraft(createEditDraftFromRecord(liveRecord));
    setMode('edit');
  };

  const handleCancelEditMode = () => {
    if (isSavingRecord) return;
    setErrorMessage(null);
    setEditDraft(null);
    setMode('view');
  };

  const persistAttachments = async (
    targetRecord: RequestNoticeRecord,
    nextAttachments: RequestNoticeAttachment[]
  ): Promise<RequestNoticeRecord> => {
    const kind = targetRecord.procedureType as 'طلب' | 'إنذار';
    if (onUpdateAttachments) {
      return await onUpdateAttachments(targetRecord.id, kind, nextAttachments);
    }
    return await saveRequestNoticeAttachmentsDoc({
      recordId: targetRecord.id,
      procedureType: kind,
      attachments: nextAttachments,
      updatedById: currentUser?.id,
      updatedByName: currentUser?.fullName
    });
  };

  const handleSaveEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveRecord || !editDraft || !canEditRecord || isSavingRecord) return;

    setErrorMessage(null);
    setFeedbackMessage(null);

    const refNum = editDraft.referenceNumber.trim();
    const subject = editDraft.subject.trim();
    const issueDate = editDraft.issueDate.trim() || liveRecord.issueDate || getTodayCairoDate();
    const description = editDraft.description.trim();
    const notes = editDraft.notes.trim();

    if (!refNum) {
      setErrorMessage(`يرجى إدخال رقم الـ${liveRecord.procedureType}.`);
      return;
    }
    if (!subject) {
      setErrorMessage(`يرجى إدخال موضوع الـ${liveRecord.procedureType}.`);
      return;
    }
    if (liveRecord.procedureType === 'طلب' && !editDraft.submittedAuthority.trim()) {
      setErrorMessage('يرجى إدخال الجهة المقدَّم إليها الطلب.');
      return;
    }

    const isRequest = liveRecord.procedureType === 'طلب';
    const nextStatus = isRequest
      ? String(editDraft.requestStatus || liveRecord.status || 'قيد الإعداد')
      : String(editDraft.bailiffStatus || liveRecord.status || 'ما زال بقلم المحضرين');

    const payload: RequestNoticeRecord = {
      ...liveRecord,
      referenceNumber: refNum,
      issueDate,
      subject,
      description,
      notes,
      status: nextStatus,
      submittedAuthority: isRequest ? editDraft.submittedAuthority.trim() : '',
      submissionDate: isRequest ? editDraft.submissionDate.trim() : '',
      requestStatus: isRequest ? (nextStatus as RequestProcedureStatus) : '',
      bailiffDeliveryDate: isRequest ? '' : editDraft.bailiffDeliveryDate.trim(),
      bailiffOffice: isRequest ? '' : editDraft.bailiffOffice.trim(),
      bailiffName: isRequest ? '' : editDraft.bailiffName.trim(),
      serviceAddress: isRequest ? '' : editDraft.serviceAddress.trim(),
      bailiffStatus: isRequest ? '' : (nextStatus as BailiffProcedureStatus),
      attachments:
        liveRecord.procedureType === 'إعلان'
          ? []
          : getScopedAttachments(liveRecord),
      updatedAt: new Date().toISOString(),
      updatedById: currentUser?.id || liveRecord.updatedById || '',
      updatedByName: currentUser?.fullName || liveRecord.updatedByName || ''
    };

    setIsSavingRecord(true);
    try {
      const saved = onSaveRecord
        ? await onSaveRecord(payload, true)
        : await saveRequestNoticeDoc(payload, { isEdit: true });

      setFallbackRecord(saved);
      setEditDraft(null);
      setMode('view');
      setFeedbackMessage(
        `تم حفظ تعديلات ${saved.procedureType} رقم (${saved.referenceNumber}) وتأكيد تحديثها في قاعدة البيانات بنجاح.`
      );
    } catch (err: any) {
      setErrorMessage(
        err?.message || 'تعذر حفظ التعديلات في قاعدة البيانات. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setIsSavingRecord(false);
    }
  };

  const handleUploadAttachments = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !liveRecord || liveRecord.procedureType === 'إعلان') return;
    if (!canUploadDoc || isUploadingAttachments || isMutatingAttachment || isSavingRecord) return;

    const targetType = liveRecord.procedureType as 'طلب' | 'إنذار';
    setErrorMessage(null);
    setFeedbackMessage(null);
    setIsUploadingAttachments(true);

    try {
      const uploadedItems: RequestNoticeAttachment[] = [];
      const failedErrors: string[] = [];

      for (const file of files) {
        try {
          const att = await uploadAndVerifyRequestNoticeFile(file, {
            recordId: liveRecord.id,
            procedureType: targetType,
            uploadedById: currentUser?.id,
            uploadedBy: currentUser?.fullName
          });
          uploadedItems.push(att);
        } catch (err: any) {
          failedErrors.push(`${file.name}: ${err?.message || 'فشل الرفع أو التحقق من الرابط.'}`);
        }
      }

      if (uploadedItems.length > 0) {
        const merged = sanitizeRequestNoticeAttachments(liveRecord.id, targetType, [
          ...getScopedAttachments(liveRecord),
          ...uploadedItems
        ]);
        const saved = await persistAttachments(liveRecord, merged);
        setFallbackRecord(saved);

        setAttachmentVerificationMap((prev) => {
          const next = { ...prev };
          for (const item of uploadedItems) {
            next[item.id] = {
              status: item.verificationStatus === 'unverified' ? 'warning' : 'verified',
              message: item.verificationWarning
            };
          }
          return next;
        });

        if (failedErrors.length > 0) {
          setErrorMessage(
            `تم حفظ (${uploadedItems.length}) مستندات، وتعذر رفع: ${failedErrors.join(' | ')}`
          );
        } else {
          setFeedbackMessage(
            `تم رفع ${
              uploadedItems.length === 1 ? 'المستند' : `(${uploadedItems.length}) مستندات`
            } وتأكيد حفظها في قاعدة البيانات بنجاح.`
          );
        }
      } else if (failedErrors.length > 0) {
        setErrorMessage(failedErrors.join(' | '));
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر حفظ المستندات المرفوعة في قاعدة البيانات.');
    } finally {
      setIsUploadingAttachments(false);
    }
  };

  const handleReuploadSelection = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetAtt = reuploadAttachmentTarget;
    setReuploadAttachmentTarget(null);
    if (!file || !targetAtt || !liveRecord || liveRecord.procedureType === 'إعلان') return;
    if (!canUploadDoc) return;

    const targetType = liveRecord.procedureType as 'طلب' | 'إنذار';
    setErrorMessage(null);
    setFeedbackMessage(null);
    setIsUploadingAttachments(true);

    try {
      const freshAtt = await uploadAndVerifyRequestNoticeFile(file, {
        recordId: liveRecord.id,
        procedureType: targetType,
        uploadedById: currentUser?.id,
        uploadedBy: currentUser?.fullName
      });

      const replaced = sanitizeRequestNoticeAttachments(
        liveRecord.id,
        targetType,
        getScopedAttachments(liveRecord).map((att) =>
          att.id === targetAtt.id ? freshAtt : att
        )
      );

      const saved = await persistAttachments(liveRecord, replaced);
      setFallbackRecord(saved);

      setAttachmentVerificationMap((prev) => {
        const next = { ...prev };
        delete next[targetAtt.id];
        next[freshAtt.id] = {
          status: freshAtt.verificationStatus === 'unverified' ? 'warning' : 'verified',
          message: freshAtt.verificationWarning
        };
        return next;
      });

      setFeedbackMessage(`تمت إعادة رفع الملف «${freshAtt.name}» وتحديثه في قاعدة البيانات بنجاح.`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر إعادة رفع الملف.');
    } finally {
      setIsUploadingAttachments(false);
    }
  };

  const handleConfirmDeleteAttachment = async () => {
    if (!attachmentPendingDelete || !liveRecord || liveRecord.procedureType === 'إعلان') return;
    if (!canDeleteDoc || isMutatingAttachment) return;

    const remaining = getScopedAttachments(liveRecord).filter(
      (a) => a.id !== attachmentPendingDelete.id
    );
    setErrorMessage(null);
    setFeedbackMessage(null);
    setIsMutatingAttachment(true);

    try {
      const saved = await persistAttachments(liveRecord, remaining);
      setFallbackRecord(saved);
      const removedName = attachmentPendingDelete.name;
      setAttachmentPendingDelete(null);
      setFeedbackMessage(`تم حذف المستند «${removedName}» وتحديث السجل بنجاح.`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر حذف المستند من قاعدة البيانات.');
    } finally {
      setIsMutatingAttachment(false);
    }
  };

  const logAttachmentAccess = (att: RequestNoticeAttachment, accessType: 'فتح' | 'تنزيل') => {
    if (!liveRecord) return;
    recordUserActivity(
      currentUser,
      accessType === 'تنزيل' ? 'export' : 'view',
      `${accessType} مرفق (${att.name}) في ${liveRecord.procedureType} رقم (${liveRecord.referenceNumber})`,
      {
        module: 'الطلبات والإعلانات والإنذارات',
        actionLabel: accessType === 'تنزيل' ? 'تنزيل مرفق' : 'فتح مرفق',
        entityType: 'request_notice_attachment',
        entityId: att.id,
        entityLabel: `${att.name} (${liveRecord.procedureType} رقم ${liveRecord.referenceNumber})`,
        caseId: liveRecord.linkedEntityType === 'case' ? liveRecord.linkedEntityId : caseId,
        dedupeKey: `${accessType}-case-rn-att-${currentUser.id}-${att.id}`
      }
    ).catch(() => {});
  };

  // Follow-up Ticket Handlers
  const openAddTicketModal = () => {
    if (!liveRecord || !canManageTickets) return;
    setEditingTicket(null);
    setTicketTitle(
      `متابعة ${liveRecord.procedureType}${
        liveRecord.referenceNumber ? ` رقم ${liveRecord.referenceNumber}` : ''
      }${liveRecord.subject ? ` - ${liveRecord.subject}` : ''}`
    );
    setTicketDate(getTodayCairoDate());
    setTicketDetails('');
    setTicketStatus('قيد المتابعة');
    setTicketWorkCompleted('');
    setTicketReceiptStatus('');
    setTicketAnnouncementResult('');
    setTicketNotes('');
    setTicketModalError(null);
    setIsTicketModalOpen(true);
  };

  const openEditTicketModal = (ticket: AgendaTicket) => {
    if (!liveRecord || !canManageTickets) return;
    const isReq = liveRecord.procedureType === 'طلب';
    const receipt: AgendaTicketReceiptStatus = !isReq ? ticket.receiptStatus || '' : '';
    const annResult: AgendaTicketAnnouncementResult =
      !isReq && receipt === 'تم الاستلام' ? ticket.announcementResult || '' : '';
    setEditingTicket(ticket);
    setTicketTitle(ticket.title);
    setTicketDate(ticket.followUpDate);
    setTicketDetails(ticket.followUpDetails || '');
    setTicketStatus(ticket.status || 'قيد المتابعة');
    setTicketWorkCompleted(isReq ? ticket.workCompleted || '' : '');
    setTicketReceiptStatus(receipt);
    setTicketAnnouncementResult(annResult);
    setTicketNotes(ticket.followUpNotes || '');
    setTicketModalError(null);
    setIsTicketModalOpen(true);
  };

  const handleSaveTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveRecord || !canManageTickets || isSavingTicket) return;

    const cleanTitle = ticketTitle.trim();
    const cleanDate = ticketDate.trim();
    if (!cleanTitle) {
      setTicketModalError('يرجى إدخال موضوع التذكرة.');
      return;
    }
    if (!cleanDate) {
      setTicketModalError('يرجى تحديد تاريخ المتابعة.');
      return;
    }

    const isReq = liveRecord.procedureType === 'طلب';
    const receipt: AgendaTicketReceiptStatus = !isReq ? ticketReceiptStatus : '';
    const annResult: AgendaTicketAnnouncementResult =
      !isReq && receipt === 'تم الاستلام' ? ticketAnnouncementResult : '';
    const nowIso = new Date().toISOString();

    const payload: AgendaTicket = {
      id:
        editingTicket?.id ||
        `ag_tkt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      recordId: liveRecord.id,
      tabKey: liveRecord.tabKey,
      procedureType: liveRecord.procedureType,
      referenceNumber: liveRecord.referenceNumber,
      title: cleanTitle,
      linkedEntityType: liveRecord.linkedEntityType,
      linkedEntityId: liveRecord.linkedEntityId,
      linkedEntityName: liveRecord.linkedEntityName,
      linkedEntitySubLabel: liveRecord.linkedEntitySubLabel || '',
      followUpDate: cleanDate,
      followUpDetails: ticketDetails.trim(),
      status: ticketStatus,
      workCompleted: isReq ? ticketWorkCompleted.trim() : '',
      receiptStatus: receipt,
      announcementResult: annResult,
      followUpNotes: ticketNotes.trim(),
      executedAt:
        ticketStatus === 'تم التنفيذ'
          ? editingTicket?.executedAt || nowIso
          : editingTicket?.executedAt || '',
      cancelledAt:
        ticketStatus === 'تم الإلغاء'
          ? editingTicket?.cancelledAt || nowIso
          : editingTicket?.cancelledAt || '',
      createdAt: editingTicket?.createdAt || nowIso,
      updatedAt: nowIso,
      createdById: editingTicket?.createdById || currentUser?.id || '',
      createdByName: editingTicket?.createdByName || currentUser?.fullName || '',
      updatedById: currentUser?.id || '',
      updatedByName: currentUser?.fullName || ''
    };

    setTicketModalError(null);
    setIsSavingTicket(true);
    try {
      const saved = onSaveAgendaTicket
        ? await onSaveAgendaTicket(payload, Boolean(editingTicket))
        : await saveAgendaTicketDoc(payload, { isEdit: Boolean(editingTicket) });

      setIsTicketModalOpen(false);
      setEditingTicket(null);
      setFeedbackMessage(
        editingTicket
          ? `تم حفظ تعديل تذكرة المتابعة «${saved.title}» بنجاح.`
          : `تمت إضافة تذكرة المتابعة «${saved.title}» للأجندة بنجاح.`
      );
    } catch (err: any) {
      setTicketModalError(err?.message || 'تعذر حفظ تذكرة المتابعة.');
    } finally {
      setIsSavingTicket(false);
    }
  };

  const handleInlineTicketStatus = async (ticket: AgendaTicket, status: AgendaTicketStatus) => {
    if (!canManageTickets || updatingTicketId || ticket.status === status) return;
    setErrorMessage(null);
    setFeedbackMessage(null);
    setUpdatingTicketId(ticket.id);
    try {
      const updated = onUpdateAgendaTicketStatus
        ? await onUpdateAgendaTicketStatus({
            ticketId: ticket.id,
            recordId: ticket.recordId,
            status
          })
        : await updateAgendaTicketStatusDoc({
            ticketId: ticket.id,
            recordId: ticket.recordId,
            status,
            updatedById: currentUser?.id,
            updatedByName: currentUser?.fullName
          });
      setFeedbackMessage(`تم تحديث حالة التذكرة «${updated.title}» إلى «${updated.status}».`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر تحديث حالة تذكرة المتابعة.');
    } finally {
      setUpdatingTicketId(null);
    }
  };

  const handleConfirmDeleteTicket = async () => {
    if (!ticketPendingDelete || !canManageTickets || isDeletingTicket) return;
    setTicketDeleteError(null);
    setIsDeletingTicket(true);
    try {
      if (onDeleteAgendaTicket) {
        await onDeleteAgendaTicket({
          ticketId: ticketPendingDelete.id,
          recordId: ticketPendingDelete.recordId
        });
      } else {
        await deleteAgendaTicketDoc({
          ticketId: ticketPendingDelete.id,
          recordId: ticketPendingDelete.recordId
        });
      }
      const deletedTitle = ticketPendingDelete.title;
      setTicketPendingDelete(null);
      setFeedbackMessage(`تم حذف تذكرة المتابعة «${deletedTitle}» بنجاح.`);
    } catch (err: any) {
      setTicketDeleteError(err?.message || 'تعذر حذف تذكرة المتابعة.');
    } finally {
      setIsDeletingTicket(false);
    }
  };

  const procType = liveRecord?.procedureType || procedureTypeHint || 'طلب';
  const HeaderIcon =
    procType === 'طلب' ? FileText : procType === 'إعلان' ? Megaphone : AlertTriangle;

  const modalTitle = liveRecord
    ? mode === 'edit'
      ? `تعديل ${liveRecord.procedureType} رقم (${liveRecord.referenceNumber})`
      : `تفاصيل ${liveRecord.procedureType} رقم (${liveRecord.referenceNumber})`
    : `فتح ${procType}`;

  const modalDescription = liveRecord
    ? liveRecord.subject || `${liveRecord.procedureType} مرتبط بملف القضية`
    : 'استعراض السجل فوق ملف القضية الشامل دون مغادرة الصفحة';

  return (
    <>
      <BaseModal
        isOpen={isOpen}
        onClose={handleCloseMainModal}
        zIndexClass="z-[90]"
        title={modalTitle}
        description={modalDescription}
        icon={HeaderIcon}
        size="2xl"
        footerActions={
          liveRecord ? (
            mode === 'edit' ? (
              <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
                <SecondaryButton
                  type="button"
                  onClick={handleCancelEditMode}
                  disabled={isSavingRecord}
                >
                  رجوع للتفاصيل
                </SecondaryButton>
                <div className="flex items-center gap-2">
                  <SecondaryButton
                    type="button"
                    onClick={() => {
                      if (!isSavingRecord) {
                        setMode('view');
                        setEditDraft(null);
                        onClose();
                      }
                    }}
                    disabled={isSavingRecord}
                  >
                    إغلاق والعودة للقضية
                  </SecondaryButton>
                  <PrimaryButton
                    type="submit"
                    form="case-linked-record-edit-form"
                    icon={Save}
                    isLoading={isSavingRecord}
                    disabled={isSavingRecord}
                  >
                    {isSavingRecord ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                  </PrimaryButton>
                </div>
              </div>
            ) : (
              <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  {canManageTickets && (
                    <button
                      type="button"
                      onClick={openAddTicketModal}
                      className="min-h-[40px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <CalendarPlus className="w-4 h-4" />
                      <span>إضافة تذكرة للأجندة</span>
                    </button>
                  )}
                  {canEditRecord ? (
                    <button
                      type="button"
                      onClick={handleEnterEditMode}
                      className="min-h-[40px] px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Edit3 className="w-4 h-4" />
                      <span>تعديل السجل</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-bold">
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                      <span>وضع العرض فقط وفق صلاحيات الحساب</span>
                    </span>
                  )}
                </div>

                <SecondaryButton type="button" onClick={onClose}>
                  إغلاق والعودة للقضية
                </SecondaryButton>
              </div>
            )
          ) : (
            <div className="w-full flex items-center justify-end">
              <SecondaryButton type="button" onClick={onClose}>
                إغلاق
              </SecondaryButton>
            </div>
          )
        }
      >
        <input
          ref={uploadFileInputRef}
          type="file"
          multiple
          accept={REQUEST_NOTICE_ALLOWED_EXTENSIONS.join(',')}
          onChange={handleUploadAttachments}
          className="hidden"
        />
        <input
          ref={reuploadFileInputRef}
          type="file"
          accept={REQUEST_NOTICE_ALLOWED_EXTENSIONS.join(',')}
          onChange={handleReuploadSelection}
          className="hidden"
        />

        {isLoadingFallback && !liveRecord ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-600">
            <Loader2 className="w-7 h-7 animate-spin text-amber-600" />
            <span className="text-xs font-bold">جاري تحميل بيانات السجل من قاعدة البيانات...</span>
          </div>
        ) : loadError && !liveRecord ? (
          <div
            role="alert"
            className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-4 flex items-start gap-2.5 text-xs font-bold"
          >
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <span>{loadError}</span>
          </div>
        ) : !liveRecord ? (
          <div className="py-8 text-center text-xs font-bold text-slate-500">
            لا توجد بيانات متاحة لهذا السجل.
          </div>
        ) : mode === 'edit' && editDraft ? (
          <form
            id="case-linked-record-edit-form"
            onSubmit={handleSaveEditSubmit}
            className="space-y-4"
          >
            {errorMessage && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {feedbackMessage && (
              <div
                role="status"
                className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{feedbackMessage}</span>
              </div>
            )}

            <FormCard
              title={`البيانات الأساسية للـ${liveRecord.procedureType}`}
              subtitle="رقم القيد والتاريخ والموضوع والملاحظات"
              icon={HeaderIcon}
            >
              <div className="space-y-4">
                <FormGrid cols={3}>
                  <FormField
                    label={`رقم ${liveRecord.procedureType}`}
                    required
                    value={editDraft.referenceNumber}
                    onChange={(e) =>
                      setEditDraft((p) => (p ? { ...p, referenceNumber: e.target.value } : p))
                    }
                    placeholder={`أدخل رقم ${liveRecord.procedureType}`}
                  />
                  <FormField
                    label="تاريخ التحرير"
                    type="date"
                    required
                    value={editDraft.issueDate}
                    onChange={(e) =>
                      setEditDraft((p) => (p ? { ...p, issueDate: e.target.value } : p))
                    }
                  />
                  <FormField label={`حالة ${liveRecord.procedureType}`} required>
                    <select
                      value={
                        liveRecord.procedureType === 'طلب'
                          ? editDraft.requestStatus
                          : editDraft.bailiffStatus
                      }
                      onChange={(e) =>
                        setEditDraft((p) =>
                          p
                            ? liveRecord.procedureType === 'طلب'
                              ? { ...p, requestStatus: e.target.value }
                              : { ...p, bailiffStatus: e.target.value }
                            : p
                        )
                      }
                      className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                    >
                      {(liveRecord.procedureType === 'طلب'
                        ? REQUEST_STATUSES
                        : BAILIFF_STATUSES
                      ).map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </FormGrid>

                <FormField
                  label={`موضوع ${liveRecord.procedureType}`}
                  required
                  value={editDraft.subject}
                  onChange={(e) =>
                    setEditDraft((p) => (p ? { ...p, subject: e.target.value } : p))
                  }
                  placeholder={`أدخل موضوع ${liveRecord.procedureType}`}
                />

                <FormField label="الوصف / المضمون">
                  <textarea
                    rows={3}
                    value={editDraft.description}
                    onChange={(e) =>
                      setEditDraft((p) => (p ? { ...p, description: e.target.value } : p))
                    }
                    placeholder="اكتب الوصف التفصيلي للإجراء..."
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                  />
                </FormField>

                <FormField label="ملاحظات">
                  <textarea
                    rows={2}
                    value={editDraft.notes}
                    onChange={(e) =>
                      setEditDraft((p) => (p ? { ...p, notes: e.target.value } : p))
                    }
                    placeholder="أي ملاحظات إضافية..."
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                  />
                </FormField>
              </div>
            </FormCard>

            {liveRecord.procedureType === 'طلب' ? (
              <FormCard
                title="بيانات تقديم الطلب"
                subtitle="الجهة المقدَّم إليها وتاريخ التقديم"
                icon={ScrollText}
              >
                <FormGrid cols={2}>
                  <FormField
                    label="الجهة المقدَّم إليها الطلب"
                    required
                    value={editDraft.submittedAuthority}
                    onChange={(e) =>
                      setEditDraft((p) =>
                        p ? { ...p, submittedAuthority: e.target.value } : p
                      )
                    }
                    placeholder="مثال: محكمة جنوب القاهرة / النيابة المختصة"
                  />
                  <FormField
                    label="تاريخ تقديم الطلب"
                    type="date"
                    value={editDraft.submissionDate}
                    onChange={(e) =>
                      setEditDraft((p) => (p ? { ...p, submissionDate: e.target.value } : p))
                    }
                  />
                </FormGrid>
              </FormCard>
            ) : (
              <FormCard
                title={
                  liveRecord.procedureType === 'إعلان'
                    ? 'بيانات الإعلان والمحضرين'
                    : 'بيانات الإنذار والمحضرين'
                }
                subtitle="قلم المحضرين والعنوان وتاريخ التسليم"
                icon={HeaderIcon}
              >
                <div className="space-y-4">
                  <FormGrid cols={2}>
                    <FormField
                      label="تاريخ التسليم للمحضرين"
                      type="date"
                      value={editDraft.bailiffDeliveryDate}
                      onChange={(e) =>
                        setEditDraft((p) =>
                          p ? { ...p, bailiffDeliveryDate: e.target.value } : p
                        )
                      }
                    />
                    <FormField
                      label="قلم المحضرين المختص"
                      value={editDraft.bailiffOffice}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, bailiffOffice: e.target.value } : p))
                      }
                      placeholder="اسم قلم المحضرين"
                    />
                  </FormGrid>
                  <FormGrid cols={2}>
                    <FormField
                      label="اسم المحضر المختص"
                      value={editDraft.bailiffName}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, bailiffName: e.target.value } : p))
                      }
                      placeholder="اسم المحضر"
                    />
                    <FormField
                      label={
                        liveRecord.procedureType === 'إعلان'
                          ? 'عنوان الإعلان'
                          : 'عنوان الإنذار'
                      }
                      value={editDraft.serviceAddress}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, serviceAddress: e.target.value } : p))
                      }
                      placeholder="العنوان بالتفصيل"
                    />
                  </FormGrid>
                </div>
              </FormCard>
            )}
          </form>
        ) : (
          <div className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {feedbackMessage && (
              <div
                role="status"
                className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{feedbackMessage}</span>
              </div>
            )}

            {/* 1. Core Record Metadata */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <span className="text-xs font-black text-slate-900">
                  البيانات الأساسية للـ{liveRecord.procedureType}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-black ${getStatusBadgeClasses(
                    liveRecord.status
                  )}`}
                >
                  {liveRecord.status}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-500 block">نوع الإجراء</span>
                  <strong className="font-black text-slate-900">{liveRecord.procedureType}</strong>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-500 block">رقم القيد</span>
                  <strong className="font-mono tabular-nums font-black text-slate-900">
                    {liveRecord.referenceNumber}
                  </strong>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-500 block">تاريخ التحرير</span>
                  <strong className="font-mono tabular-nums font-bold text-slate-800">
                    {liveRecord.issueDate || '-'}
                  </strong>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                <div>
                  <span className="text-[10px] text-slate-500 block">موضوع الإجراء</span>
                  <strong className="font-black text-slate-900">{liveRecord.subject}</strong>
                </div>
                {liveRecord.description && (
                  <div className="pt-1.5 border-t border-slate-200/80">
                    <span className="text-[10px] text-slate-500 block">الوصف / المضمون</span>
                    <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                      {liveRecord.description}
                    </p>
                  </div>
                )}
                <div className="pt-1.5 border-t border-slate-200/80">
                  <span className="text-[10px] text-slate-500 block">الملاحظات</span>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                    {liveRecord.notes && liveRecord.notes.trim()
                      ? liveRecord.notes
                      : 'لا توجد ملاحظات مسجلة'}
                  </p>
                </div>
              </div>

              {liveRecord.procedureType === 'طلب' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">
                      الجهة المقدَّم إليها الطلب
                    </span>
                    <strong className="font-bold text-slate-900">
                      {liveRecord.submittedAuthority || '-'}
                    </strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">تاريخ التقديم</span>
                    <strong className="font-mono tabular-nums font-bold text-slate-800">
                      {liveRecord.submissionDate || '-'}
                    </strong>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">قلم المحضرين المختص</span>
                    <strong className="font-bold text-slate-900">
                      {liveRecord.bailiffOffice || '-'}
                    </strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">اسم المحضر المختص</span>
                    <strong className="font-bold text-slate-900">
                      {liveRecord.bailiffName || '-'}
                    </strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">
                      تاريخ التسليم للمحضرين
                    </span>
                    <strong className="font-mono tabular-nums font-bold text-slate-800">
                      {liveRecord.bailiffDeliveryDate || '-'}
                    </strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <span className="text-[10px] text-slate-500 block">العنوان</span>
                    <strong className="font-bold text-slate-800">
                      {liveRecord.serviceAddress || '-'}
                    </strong>
                  </div>
                </div>
              )}

              {liveRecord.linkedEntityType && liveRecord.linkedEntityId && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-xs">
                  <div className="text-[10px] font-black text-amber-800">
                    مرتبط بـ{LINK_TYPE_LABELS[liveRecord.linkedEntityType] || 'السجل'}
                  </div>
                  <div className="font-black text-slate-900 mt-0.5">
                    {liveRecord.linkedEntityName}
                  </div>
                  {liveRecord.linkedEntitySubLabel && (
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      {liveRecord.linkedEntitySubLabel}
                    </div>
                  )}
                </div>
              )}

              {(liveRecord.createdByName || liveRecord.updatedByName) && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  {liveRecord.createdByName && (
                    <span>
                      أُنشئ بواسطة:{' '}
                      <strong className="text-slate-700">{liveRecord.createdByName}</strong>
                    </span>
                  )}
                  {liveRecord.updatedByName && (
                    <span>
                      آخر تحديث بواسطة:{' '}
                      <strong className="text-slate-700">{liveRecord.updatedByName}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* 2. Follow-up Tickets Section */}
            <div className="bg-white border border-teal-200 rounded-2xl p-4 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-teal-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                    <BookmarkCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-slate-900">
                      تذاكر المتابعة بالأجندة ({recordTickets.length})
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      عرض وتحديث تذاكر المتابعة المرتبطة بهذا {liveRecord.procedureType}
                    </p>
                  </div>
                </div>

                {canManageTickets && (
                  <button
                    type="button"
                    onClick={openAddTicketModal}
                    className="min-h-[36px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                  >
                    <CalendarPlus className="w-4 h-4" />
                    <span>إضافة تذكرة للأجندة</span>
                  </button>
                )}
              </div>

              {recordTickets.length === 0 ? (
                <div className="text-center py-5 px-4 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-xs font-bold text-slate-500">
                  لا توجد تذاكر متابعة مسجلة لهذا {liveRecord.procedureType} حالياً.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {recordTickets.map((t) => {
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
                              <span className="font-mono tabular-nums font-black text-teal-800 bg-white border border-teal-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                <span>تاريخ المتابعة: {t.followUpDate}</span>
                              </span>
                              {t.executedAt && t.status === 'تم التنفيذ' && (
                                <span className="text-emerald-700 font-semibold font-mono tabular-nums">
                                  نُفذت: {t.executedAt.slice(0, 10)}
                                </span>
                              )}
                            </div>
                          </div>

                          {canManageTickets && (
                            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                              <button
                                type="button"
                                onClick={() => openEditTicketModal(t)}
                                className="min-h-[32px] px-2.5 py-1 bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>تعديل التذكرة</span>
                              </button>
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
                            </div>
                          )}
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

                        {canManageTickets && (
                          <div className="flex items-center gap-1.5 flex-wrap pt-1">
                            <span className="text-[11px] font-bold text-slate-500 ml-1">
                              الحالة:
                            </span>
                            {AGENDA_TICKET_STATUSES.map((st) => (
                              <button
                                key={st}
                                type="button"
                                disabled={isBusy || t.status === st}
                                onClick={() => void handleInlineTicketStatus(t, st)}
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

            {/* 3. Scoped Attachments for Requests & Warnings */}
            {liveRecord.procedureType !== 'إعلان' && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-black text-slate-900">
                    {liveRecord.procedureType === 'طلب' ? 'مستندات الطلب' : 'مستندات الإنذار'} (
                    {scopedAttachments.length})
                  </span>
                  {canUploadDoc && (
                    <button
                      type="button"
                      disabled={isUploadingAttachments || isMutatingAttachment}
                      onClick={() => uploadFileInputRef.current?.click()}
                      className="min-h-[36px] px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {isUploadingAttachments ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>جاري الرفع...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5" />
                          <span>رفع مستندات جديدة</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {scopedAttachments.length === 0 ? (
                  <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4 text-center font-semibold">
                    لا توجد مستندات مرفقة حالياً.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {scopedAttachments.map((att) => {
                      const badge = getAttachmentTypeBadge(att.type);
                      const AttachmentIcon =
                        att.type === 'image'
                          ? ImageIcon
                          : att.type === 'pdf'
                          ? FileText
                          : FileIcon;
                      const verifyInfo = attachmentVerificationMap[att.id];
                      const showWarning =
                        verifyInfo?.status === 'warning' ||
                        (att.verificationStatus === 'unverified' &&
                          verifyInfo?.status !== 'verified');
                      const warningText =
                        verifyInfo?.message ||
                        att.verificationWarning ||
                        'تعذر التحقق من وجود الملف في Cloudflare R2 أو الوصول إلى رابطه عبر الخادم.';

                      return (
                        <div
                          key={att.id}
                          className={`border rounded-xl p-3 space-y-2 text-xs ${
                            showWarning
                              ? 'bg-amber-50/40 border-amber-300'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
                                <AttachmentIcon className="w-4 h-4" />
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-black text-slate-900 break-all">
                                    {att.name}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-black ${badge.badgeClass}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                                  {att.size && <span>{att.size}</span>}
                                  {att.uploadDate && (
                                    <>
                                      <span>•</span>
                                      <span className="font-mono">{att.uploadDate}</span>
                                    </>
                                  )}
                                  {att.uploadedBy && (
                                    <>
                                      <span>•</span>
                                      <span>{att.uploadedBy}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setPreviewAttachment(att)}
                                className="px-2.5 py-1.5 bg-white hover:bg-amber-50 border border-slate-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>معاينة</span>
                              </button>

                              {canDownloadDoc && (
                                <>
                                  <a
                                    href={getAttachmentOpenHref(att)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => logAttachmentAccess(att, 'فتح')}
                                    className="px-2.5 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>فتح</span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      logAttachmentAccess(att, 'تنزيل');
                                      void downloadFile(att);
                                    }}
                                    className="px-2.5 py-1.5 bg-white hover:bg-emerald-50 border border-slate-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>تنزيل</span>
                                  </button>
                                </>
                              )}

                              {canDeleteDoc && (
                                <button
                                  type="button"
                                  disabled={isMutatingAttachment || isUploadingAttachments}
                                  onClick={() => setAttachmentPendingDelete(att)}
                                  className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>حذف</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {showWarning && (
                            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-bold">
                              <span className="inline-flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <span>{warningText}</span>
                              </span>
                              {canUploadDoc && (
                                <button
                                  type="button"
                                  disabled={isUploadingAttachments || isMutatingAttachment}
                                  onClick={() => {
                                    setReuploadAttachmentTarget(att);
                                    reuploadFileInputRef.current?.click();
                                  }}
                                  className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0 self-start sm:self-center"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>إعادة رفع الملف</span>
                                </button>
                              )}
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
        )}
      </BaseModal>

      {/* Nested Follow-up Ticket Add/Edit Modal */}
      <BaseModal
        isOpen={isTicketModalOpen && Boolean(liveRecord)}
        onClose={() => {
          if (!isSavingTicket) {
            setIsTicketModalOpen(false);
            setEditingTicket(null);
            setTicketModalError(null);
          }
        }}
        zIndexClass="z-[100]"
        title={editingTicket ? 'تعديل تذكرة المتابعة' : 'إضافة تذكرة للأجندة'}
        description={
          liveRecord
            ? `${liveRecord.procedureType} رقم (${liveRecord.referenceNumber}) • ${liveRecord.subject}`
            : ''
        }
        icon={CalendarPlus}
        size="lg"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton
              type="button"
              onClick={() => {
                if (!isSavingTicket) {
                  setIsTicketModalOpen(false);
                  setEditingTicket(null);
                  setTicketModalError(null);
                }
              }}
              disabled={isSavingTicket}
            >
              إلغاء
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="case-linked-record-ticket-form"
              icon={Save}
              isLoading={isSavingTicket}
              disabled={isSavingTicket}
            >
              {isSavingTicket
                ? 'جاري الحفظ...'
                : editingTicket
                ? 'حفظ تعديل التذكرة'
                : 'حفظ التذكرة'}
            </PrimaryButton>
          </div>
        }
      >
        {liveRecord && (
          <form
            id="case-linked-record-ticket-form"
            onSubmit={handleSaveTicketSubmit}
            className="space-y-4"
          >
            {ticketModalError && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{ticketModalError}</span>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
              <FormField
                label="موضوع التذكرة"
                required
                value={ticketTitle}
                onChange={(e) => setTicketTitle(e.target.value)}
                placeholder={`مثال: متابعة ${liveRecord.procedureType} واستلام النتيجة`}
              />

              <FormGrid cols={2}>
                <FormField
                  label="تاريخ المتابعة"
                  type="date"
                  required
                  value={ticketDate}
                  onChange={(e) => setTicketDate(e.target.value)}
                />

                <FormField label="حالة التذكرة" required>
                  <select
                    value={ticketStatus}
                    onChange={(e) => setTicketStatus(e.target.value as AgendaTicketStatus)}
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
                  value={ticketDetails}
                  onChange={(e) => setTicketDetails(e.target.value)}
                  placeholder="اكتب تفاصيل ما يجب متابعته في الموعد المحدد..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>

              {liveRecord.procedureType === 'طلب' ? (
                <div className="space-y-3 bg-sky-50/50 border border-sky-200 rounded-xl p-3.5">
                  <FormField label="ما تم إنجازه من عمل">
                    <textarea
                      rows={3}
                      value={ticketWorkCompleted}
                      onChange={(e) => setTicketWorkCompleted(e.target.value)}
                      placeholder="اكتب ما تم إنجازه بشأن الطلب..."
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                    />
                  </FormField>
                  <FormField label="ملاحظات">
                    <textarea
                      rows={2}
                      value={ticketNotes}
                      onChange={(e) => setTicketNotes(e.target.value)}
                      placeholder="ملاحظات إضافية..."
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                    />
                  </FormField>
                </div>
              ) : (
                <div className="space-y-3 bg-teal-50/40 border border-teal-200 rounded-xl p-3.5">
                  <FormGrid cols={ticketReceiptStatus === 'تم الاستلام' ? 2 : 1}>
                    <FormField label="حالة الاستلام">
                      <select
                        value={ticketReceiptStatus}
                        onChange={(e) => {
                          const nextReceipt = e.target.value as AgendaTicketReceiptStatus;
                          setTicketReceiptStatus(nextReceipt);
                          if (nextReceipt !== 'تم الاستلام') {
                            setTicketAnnouncementResult('');
                          }
                        }}
                        className="w-full px-3.5 py-2 sm:py-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                      >
                        <option value="">-- لم تُحدد حالة الاستلام بعد --</option>
                        <option value="تم الاستلام">تم الاستلام</option>
                        <option value="لم يتم الاستلام">لم يتم الاستلام</option>
                      </select>
                    </FormField>
                    {ticketReceiptStatus === 'تم الاستلام' && (
                      <FormField label="نتيجة الإعلان">
                        <select
                          value={ticketAnnouncementResult}
                          onChange={(e) =>
                            setTicketAnnouncementResult(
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
                  <FormField label="ملاحظات">
                    <textarea
                      rows={2}
                      value={ticketNotes}
                      onChange={(e) => setTicketNotes(e.target.value)}
                      placeholder="ملاحظات المتابعة..."
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                    />
                  </FormField>
                </div>
              )}
            </div>
          </form>
        )}
      </BaseModal>

      {/* Nested Ticket Delete Confirmation Modal */}
      <BaseModal
        isOpen={Boolean(ticketPendingDelete)}
        onClose={() => {
          if (!isDeletingTicket) {
            setTicketPendingDelete(null);
            setTicketDeleteError(null);
          }
        }}
        zIndexClass="z-[110]"
        title="تأكيد حذف تذكرة المتابعة"
        description="سيتم حذف تذكرة المتابعة المحددة فقط دون التأثير على السجل الأصلي"
        icon={Trash2}
        size="sm"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton
              type="button"
              onClick={() => setTicketPendingDelete(null)}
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
          </div>
        )}
      </BaseModal>

      {/* Nested Attachment Delete Confirmation Modal */}
      <BaseModal
        isOpen={Boolean(attachmentPendingDelete)}
        onClose={() => {
          if (!isMutatingAttachment) setAttachmentPendingDelete(null);
        }}
        zIndexClass="z-[110]"
        title="تأكيد حذف المستند"
        description="سيتم حذف المستند المحدد من هذا السجل فقط"
        icon={Trash2}
        size="sm"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton
              type="button"
              onClick={() => setAttachmentPendingDelete(null)}
              disabled={isMutatingAttachment}
            >
              إلغاء
            </SecondaryButton>
            <button
              type="button"
              disabled={isMutatingAttachment}
              onClick={() => void handleConfirmDeleteAttachment()}
              className="min-h-[40px] px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-black text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {isMutatingAttachment ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الحذف...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>تأكيد حذف المستند</span>
                </>
              )}
            </button>
          </div>
        }
      >
        {attachmentPendingDelete && (
          <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 space-y-1 text-xs text-slate-800">
            <p className="font-black text-rose-950">هل أنت متأكد من حذف المستند التالي؟</p>
            <p className="font-bold break-all">{attachmentPendingDelete.name}</p>
          </div>
        )}
      </BaseModal>

      {/* Attachment Preview Modal */}
      {previewAttachment && liveRecord && (
        <DocumentViewerModal
          file={{
            id: previewAttachment.id,
            name: previewAttachment.name,
            type: previewAttachment.type,
            category:
              previewAttachment.procedureType === 'طلب'
                ? 'مستندات الطلب'
                : 'مستندات الإنذار',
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
            entityLabel: `${previewAttachment.name} (${liveRecord.procedureType} رقم ${liveRecord.referenceNumber})`,
            caseId: liveRecord.linkedEntityType === 'case' ? liveRecord.linkedEntityId : caseId
          }}
          onClose={() => setPreviewAttachment(null)}
        />
      )}
    </>
  );
}
