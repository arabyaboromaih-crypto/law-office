/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Building2,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileText,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  MapPin,
  Paperclip,
  Save,
  Search,
  Ticket,
  User as UserIcon,
  UserCheck,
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
  buildExecutedServiceTicketUpdate,
  buildPostponedServiceTicketUpdate,
  formatServiceTicketTimeAr,
  getServiceTicketAgendaStatusMeta,
  isServiceTicketPostponedStatus,
  normalizeServiceTicketDate,
  sanitizeServiceTicketPostponementHistory
} from '../utils/agendaServiceTicketsSync';
import { sanitizeServiceTicketAttachments } from '../services/dbSync';
import { downloadFile, getProxiedUrl } from '../utils/fileStorage';
import { toAr } from '../utils/arabicNumbers';
import { getTodayDateString } from '../utils/hearingSync';
import { ROLE_LABELS_AR } from '../utils/activityLogger';

interface AgendaServiceTicketModalProps {
  ticket: ServiceTicket | null;
  cases: Case[];
  clients?: Client[];
  companies?: Company[];
  users: User[];
  currentUser: User;
  onClose: () => void;
  onSaveTicket?: (ticket: ServiceTicket, isEdit: boolean) => Promise<ServiceTicket>;
  onOpenOriginalTicket: (ticketId: string) => void;
  onOpenCaseFile?: (caseId: string) => void;
}

const TICKET_TYPE_OPTIONS: ServiceTicketTypeOption[] = [
  'حجز شهر عقاري',
  'حجز موعد',
  'حجز سجل تجاري',
  'أخرى'
];

const TICKET_STATUS_OPTIONS: ServiceTicketStatus[] = [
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

function getAttachmentHref(att: ServiceTicketAttachment): string {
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

export default function AgendaServiceTicketModal({
  ticket,
  cases,
  clients = [],
  companies = [],
  users,
  currentUser,
  onClose,
  onSaveTicket,
  onOpenOriginalTicket,
  onOpenCaseFile
}: AgendaServiceTicketModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Inline postponement workflow state
  const [showPostponeBox, setShowPostponeBox] = useState(false);
  const [postponeDate, setPostponeDate] = useState('');
  const [postponeTime, setPostponeTime] = useState('');
  const [postponeReason, setPostponeReason] = useState('');
  const postponeDateInputRef = useRef<HTMLInputElement>(null);

  // Full edit form states
  const [editTicketNumber, setEditTicketNumber] = useState('');
  const [editTypeCategory, setEditTypeCategory] = useState<ServiceTicketTypeOption>('حجز شهر عقاري');
  const [editCustomType, setEditCustomType] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editStatus, setEditStatus] = useState<ServiceTicketStatus>('قيد التنفيذ');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editAuthority, setEditAuthority] = useState('');
  const [editAssigneeId, setEditAssigneeId] = useState('');
  const [editAssigneeName, setEditAssigneeName] = useState('');
  const [editAssigneeTitle, setEditAssigneeTitle] = useState('');
  const [editLinkedType, setEditLinkedType] = useState<RequestNoticeLinkedEntityType>('');
  const [editLinkedId, setEditLinkedId] = useState('');
  const [editLinkedName, setEditLinkedName] = useState('');
  const [editLinkedSubLabel, setEditLinkedSubLabel] = useState('');
  const [entitySearch, setEntitySearch] = useState('');
  const [editDetails, setEditDetails] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Attachment preview state
  const [previewAttachment, setPreviewAttachment] = useState<ServiceTicketAttachment | null>(null);

  useBackHandler(Boolean(previewAttachment), () => setPreviewAttachment(null));

  // Reset modal internal state whenever another ticket opens
  useEffect(() => {
    if (!ticket) return;
    setIsEditing(false);
    setShowPostponeBox(false);
    setFeedbackMessage(null);
    setErrorMessage(null);
    setPostponeDate(normalizeServiceTicketDate(ticket.executionDate) || getTodayDateString());
    setPostponeTime(ticket.executionTime || '');
    setPostponeReason('');
  }, [ticket?.id]);

  const populateEditForm = (t: ServiceTicket) => {
    const cat: ServiceTicketTypeOption = TICKET_TYPE_OPTIONS.includes(t.ticketTypeCategory)
      ? t.ticketTypeCategory
      : 'أخرى';
    setEditTicketNumber(t.ticketNumber || '');
    setEditTypeCategory(cat);
    setEditCustomType(cat === 'أخرى' ? t.customTicketType || t.ticketType || '' : '');
    setEditTitle(t.title || '');
    setEditStatus(TICKET_STATUS_OPTIONS.includes(t.status) ? t.status : 'قيد التنفيذ');
    setEditDate(normalizeServiceTicketDate(t.executionDate) || '');
    setEditTime(t.executionTime || '');
    setEditAuthority(t.competentAuthority || '');
    setEditAssigneeId(t.assigneeId || '');
    setEditAssigneeName(t.assigneeName || '');
    setEditAssigneeTitle(t.assigneeTitle || '');
    setEditLinkedType(t.linkedEntityType || '');
    setEditLinkedId(t.linkedEntityId || '');
    setEditLinkedName(t.linkedEntityName || '');
    setEditLinkedSubLabel(t.linkedEntitySubLabel || '');
    setEntitySearch('');
    setEditDetails(t.details || '');
    setEditNotes(t.notes || '');
  };

  const activeUsers = useMemo(
    () => (users || []).filter((u) => u && u.id),
    [users]
  );

  const entityChoices = useMemo(() => {
    const q = entitySearch.toLowerCase().trim();
    if (editLinkedType === 'case') {
      return (cases || [])
        .filter((c) => !c.isArchived)
        .map((c) => {
          const num = c.caseNumberFirstInstance || c.investigationNumber || c.totalCaseNumber || 'بدون رقم';
          const yr = c.caseYearFirstInstance || c.investigationYear || '';
          const caseLabel = yr ? `قضية رقم ${num} لسنة ${yr}` : `قضية رقم ${num}`;
          return {
            id: c.id,
            name: `${caseLabel}${c.clientName ? ` - ${c.clientName}` : ''}`,
            subLabel: [c.type, c.court, c.opponent?.name ? `ضد ${c.opponent.name}` : '']
              .filter(Boolean)
              .join(' • ')
          };
        })
        .filter((item) => !q || `${item.name} ${item.subLabel}`.toLowerCase().includes(q));
    }
    if (editLinkedType === 'client') {
      return (clients || [])
        .map((cl) => ({
          id: cl.id,
          name: cl.name || 'موكل',
          subLabel: [cl.phone ? `هاتف: ${cl.phone}` : '', cl.nationalId ? `قومي: ${cl.nationalId}` : '', cl.job || '']
            .filter(Boolean)
            .join(' • ')
        }))
        .filter((item) => !q || `${item.name} ${item.subLabel}`.toLowerCase().includes(q));
    }
    if (editLinkedType === 'company') {
      return (companies || [])
        .map((co) => ({
          id: co.id,
          name: co.name || 'شركة',
          subLabel: [
            co.companyType || '',
            co.commercialRegister ? `سجل: ${co.commercialRegister}` : '',
            co.activityType || ''
          ]
            .filter(Boolean)
            .join(' • ')
        }))
        .filter((item) => !q || `${item.name} ${item.subLabel}`.toLowerCase().includes(q));
    }
    return [];
  }, [editLinkedType, entitySearch, cases, clients, companies]);

  if (!ticket) return null;

  const statusMeta = getServiceTicketAgendaStatusMeta(ticket.status);
  const formattedTime = formatServiceTicketTimeAr(ticket.executionTime);
  const normDate = normalizeServiceTicketDate(ticket.executionDate);
  const ticketAttachments = sanitizeServiceTicketAttachments(ticket.id, ticket.attachments);
  const postponementHistory = sanitizeServiceTicketPostponementHistory(ticket.postponementHistory);
  const linkedCaseObj =
    ticket.linkedEntityType === 'case' && ticket.linkedEntityId
      ? (cases || []).find((c) => c.id === ticket.linkedEntityId) || null
      : null;

  const linkLabel =
    ticket.linkedEntityType === 'case'
      ? 'القضية المرتبطة'
      : ticket.linkedEntityType === 'client'
      ? 'الموكل المرتبط'
      : ticket.linkedEntityType === 'company'
      ? 'الشركة المرتبطة'
      : 'بدون ارتباط';

  const handleQuickStatusUpdate = async (nextStatus: 'قيد التنفيذ' | 'تم التنفيذ') => {
    if (!onSaveTicket || isUpdatingStatus) return;
    setErrorMessage(null);
    setFeedbackMessage(null);
    setShowPostponeBox(false);
    setIsUpdatingStatus(true);

    try {
      const nowIso = new Date().toISOString();
      const updatedPayload: ServiceTicket =
        nextStatus === 'تم التنفيذ'
          ? buildExecutedServiceTicketUpdate(ticket, currentUser)
          : {
              ...ticket,
              status: 'قيد التنفيذ',
              updatedAt: nowIso,
              updatedById: currentUser?.id || '',
              updatedByName: currentUser?.fullName || ''
            };

      const saved = await onSaveTicket(updatedPayload, true);
      setFeedbackMessage(
        nextStatus === 'تم التنفيذ'
          ? `تم تحديث حالة التذكرة إلى «تم التنفيذ» وإثبات تاريخ التنفيذ (${saved.executedDate || getTodayDateString()}) ومزامنتها فوراً.`
          : 'تم تحديث حالة التذكرة إلى «قيد التنفيذ» وحفظها في قاعدة البيانات.'
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر تحديث حالة التذكرة في قاعدة البيانات.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleOpenPostponePicker = () => {
    setErrorMessage(null);
    setFeedbackMessage(null);
    setPostponeDate(normDate || getTodayDateString());
    setPostponeTime(ticket.executionTime || '');
    setPostponeReason('');
    setShowPostponeBox(true);
    setTimeout(() => {
      try {
        postponeDateInputRef.current?.showPicker?.();
      } catch {
        postponeDateInputRef.current?.focus();
      }
    }, 60);
  };

  const handleConfirmPostpone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveTicket || isUpdatingStatus) return;

    const cleanDate = normalizeServiceTicketDate(postponeDate);
    if (!cleanDate) {
      setErrorMessage('يرجى تحديد الموعد الجديد للتنفيذ قبل الحفظ.');
      return;
    }

    setErrorMessage(null);
    setFeedbackMessage(null);
    setIsUpdatingStatus(true);
    try {
      const updatedPayload = buildPostponedServiceTicketUpdate(ticket, {
        newDate: cleanDate,
        newTime: postponeTime,
        reason: postponeReason,
        actingUser: currentUser
      });
      const saved = await onSaveTicket(updatedPayload, true);
      setShowPostponeBox(false);
      setFeedbackMessage(
        `تم تأجيل التذكرة إلى (${saved.executionDate}) والاحتفاظ بالموعد السابق (${saved.previousExecutionDate || '—'}) في سجل التذكرة مع التحديث التلقائي بالأجندة.`
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر حفظ موعد التأجيل الجديد في قاعدة البيانات.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleSaveFullEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveTicket || isSavingEdit) return;

    const trimmedNumber = editTicketNumber.trim();
    const trimmedTitle = editTitle.trim();
    const resolvedCustomType = editTypeCategory === 'أخرى' ? editCustomType.trim() : '';
    const resolvedType = editTypeCategory === 'أخرى' ? resolvedCustomType : editTypeCategory;

    if (!trimmedNumber) {
      setErrorMessage('يرجى إدخال رقم التذكرة.');
      return;
    }
    if (editTypeCategory === 'أخرى' && !resolvedCustomType) {
      setErrorMessage('يرجى كتابة نوع التذكرة عند اختيار "أخرى".');
      return;
    }
    if (!trimmedTitle) {
      setErrorMessage('يرجى إدخال عنوان المهمة / التذكرة.');
      return;
    }
    if (editLinkedType && !editLinkedId) {
      setErrorMessage(`يرجى اختيار ${LINK_TYPE_LABELS[editLinkedType]} أو تحديد "بدون ارتباط".`);
      return;
    }

    const normNewDate = normalizeServiceTicketDate(editDate);
    const prevDate = normalizeServiceTicketDate(ticket.executionDate);
    const isPostponed = isServiceTicketPostponedStatus(editStatus);
    const isCompleted = editStatus === 'تم التنفيذ';
    const nowIso = new Date().toISOString();

    if (isPostponed && !normNewDate) {
      setErrorMessage('يرجى تحديد الموعد الجديد للتنفيذ عند اختيار حالة التأجيل.');
      return;
    }

    setErrorMessage(null);
    setFeedbackMessage(null);
    setIsSavingEdit(true);

    try {
      let updatedPayload: ServiceTicket = {
        ...ticket,
        ticketNumber: trimmedNumber,
        ticketTypeCategory: editTypeCategory,
        ticketType: resolvedType,
        customTicketType: resolvedCustomType,
        title: trimmedTitle,
        status: editStatus,
        executionDate: normNewDate,
        executionTime: editTime.trim(),
        executedDate: isCompleted ? ticket.executedDate || getTodayDateString() : ticket.executedDate || '',
        executedAt: isCompleted ? ticket.executedAt || nowIso : ticket.executedAt || '',
        previousExecutionDate: ticket.previousExecutionDate || '',
        postponementHistory: postponementHistory,
        competentAuthority: editAuthority.trim(),
        assigneeId: editAssigneeId,
        assigneeName: editAssigneeName.trim(),
        assigneeTitle: editAssigneeTitle.trim(),
        linkedEntityType: editLinkedType,
        linkedEntityId: editLinkedType ? editLinkedId : '',
        linkedEntityName: editLinkedType ? editLinkedName : '',
        linkedEntitySubLabel: editLinkedType ? editLinkedSubLabel : '',
        details: editDetails.trim(),
        notes: editNotes.trim(),
        updatedAt: nowIso,
        updatedById: currentUser?.id || '',
        updatedByName: currentUser?.fullName || ''
      };

      if (isPostponed && normNewDate && normNewDate !== prevDate) {
        updatedPayload = buildPostponedServiceTicketUpdate(
          {
            ...updatedPayload,
            executionDate: ticket.executionDate || prevDate,
            executionTime: ticket.executionTime || ''
          },
          {
            newDate: normNewDate,
            newTime: editTime.trim(),
            actingUser: currentUser
          }
        );
        updatedPayload.status = editStatus;
      }

      const saved = await onSaveTicket(updatedPayload, true);
      setIsEditing(false);
      setFeedbackMessage(
        `تم حفظ تعديلات التذكرة (${saved.ticketNumber} — ${saved.title}) ومزامنتها فوراً مع قسم التذاكر والأجندة.`
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'تعذر حفظ تعديلات التذكرة في قاعدة البيانات.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  return (
    <>
      <BaseModal
        isOpen={Boolean(ticket)}
        onClose={onClose}
        title={isEditing ? `تعديل التذكرة (${ticket.ticketNumber})` : `تفاصيل التذكرة (${ticket.ticketNumber})`}
        description={`${ticket.ticketType || ticket.ticketTypeCategory} • ${ticket.title}`}
        icon={Ticket}
        size="2xl"
        zIndexClass="z-[110]"
        footerActions={
          <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-[11px] font-mono text-slate-500">ID: {ticket.id}</span>
            <div className="flex flex-wrap items-center gap-2 mr-auto">
              {isEditing ? (
                <>
                  <SecondaryButton
                    type="button"
                    disabled={isSavingEdit}
                    onClick={() => {
                      setIsEditing(false);
                      setErrorMessage(null);
                    }}
                  >
                    إلغاء التعديل
                  </SecondaryButton>
                  <PrimaryButton
                    type="submit"
                    form="agenda-service-ticket-edit-form"
                    icon={Save}
                    isLoading={isSavingEdit}
                  >
                    حفظ التعديلات
                  </PrimaryButton>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenOriginalTicket(ticket.id)}
                    className="min-h-[40px] px-3.5 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors cases-preserve-gap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>فتح التذكرة الأصلية</span>
                  </button>
                  {onSaveTicket && (
                    <PrimaryButton
                      type="button"
                      icon={Edit3}
                      onClick={() => {
                        setErrorMessage(null);
                        setFeedbackMessage(null);
                        setShowPostponeBox(false);
                        populateEditForm(ticket);
                        setIsEditing(true);
                      }}
                    >
                      تعديل التذكرة
                    </PrimaryButton>
                  )}
                  <SecondaryButton type="button" onClick={onClose}>
                    إغلاق
                  </SecondaryButton>
                </>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {feedbackMessage && (
            <div
              role="status"
              className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 flex items-start justify-between gap-2.5 text-xs text-emerald-950"
            >
              <div className="flex items-start gap-2 cases-preserve-gap">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span className="font-bold leading-relaxed">{feedbackMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackMessage(null)}
                className="p-1 text-emerald-700 hover:bg-emerald-100 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-start justify-between gap-2.5 text-xs text-rose-900"
            >
              <div className="flex items-start gap-2 cases-preserve-gap">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="font-bold leading-relaxed">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="p-1 text-rose-700 hover:bg-rose-100 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isEditing ? (
            <form
              id="agenda-service-ticket-edit-form"
              onSubmit={(e) => void handleSaveFullEdit(e)}
              className="space-y-4"
            >
              <FormCard title="بيانات المهمة والتذكرة" icon={Ticket}>
                <FormGrid cols={3}>
                  <FormField
                    label="رقم التذكرة"
                    required
                    isMono
                    value={editTicketNumber}
                    onChange={(e) => setEditTicketNumber(e.target.value)}
                  />
                  <FormField label="نوع التذكرة" required>
                    <select
                      value={editTypeCategory}
                      onChange={(e) => {
                        const cat = e.target.value as ServiceTicketTypeOption;
                        setEditTypeCategory(cat);
                        if (cat !== 'أخرى') setEditCustomType('');
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 cursor-pointer"
                    >
                      {TICKET_TYPE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="حالة التذكرة" required>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as ServiceTicketStatus)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 cursor-pointer"
                    >
                      {TICKET_STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </FormGrid>

                {editTypeCategory === 'أخرى' && (
                  <FormField
                    label="نوع التذكرة اليدوي"
                    required
                    value={editCustomType}
                    onChange={(e) => setEditCustomType(e.target.value)}
                  />
                )}

                <FormField
                  label="عنوان المهمة / التذكرة"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </FormCard>

              <FormCard title="الموعد والجهة المختصة والمسؤول" icon={CalendarIcon}>
                <FormGrid cols={2}>
                  <FormField
                    label={isServiceTicketPostponedStatus(editStatus) ? 'الموعد الجديد للتنفيذ' : 'تاريخ التنفيذ أو الحجز'}
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                  />
                  <FormField
                    label="ساعة التنفيذ"
                    type="time"
                    value={editTime}
                    onChange={(e) => setEditTime(e.target.value)}
                  />
                </FormGrid>

                <FormGrid cols={2}>
                  <FormField
                    label="الجهة المختصة"
                    value={editAuthority}
                    onChange={(e) => setEditAuthority(e.target.value)}
                  />
                  <FormField label="المسؤول عن التنفيذ">
                    <select
                      value={editAssigneeId}
                      onChange={(e) => {
                        const uid = e.target.value;
                        const found = activeUsers.find((u) => u.id === uid);
                        setEditAssigneeId(uid);
                        setEditAssigneeName(found?.fullName || '');
                        setEditAssigneeTitle(
                          found ? found.title || ROLE_LABELS_AR[found.role] || '' : ''
                        );
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 cursor-pointer"
                    >
                      <option value="">-- غير معيّن --</option>
                      {activeUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </FormGrid>
              </FormCard>

              <FormCard title="الارتباط بالقضية / الموكل / الشركة" icon={Link2}>
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { key: '', label: 'بدون ارتباط', icon: X },
                        { key: 'case', label: 'قضية', icon: Briefcase },
                        { key: 'client', label: 'موكل', icon: UserIcon },
                        { key: 'company', label: 'شركة', icon: Building2 }
                      ] as const
                    ).map((item) => {
                      const active = editLinkedType === item.key;
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.key || 'none'}
                          type="button"
                          onClick={() => {
                            setEditLinkedType(item.key);
                            setEditLinkedId('');
                            setEditLinkedName('');
                            setEditLinkedSubLabel('');
                            setEntitySearch('');
                          }}
                          className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer cases-preserve-gap ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {editLinkedType && (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={entitySearch}
                          onChange={(e) => setEntitySearch(e.target.value)}
                          placeholder={`ابحث لاختيار ${LINK_TYPE_LABELS[editLinkedType]}...`}
                          className="w-full pr-9 pl-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900"
                        />
                      </div>
                      <select
                        value={editLinkedId}
                        onChange={(e) => {
                          const id = e.target.value;
                          const selected = entityChoices.find((c) => c.id === id);
                          setEditLinkedId(id);
                          setEditLinkedName(selected?.name || '');
                          setEditLinkedSubLabel(selected?.subLabel || '');
                        }}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 cursor-pointer"
                      >
                        <option value="">-- اختر {LINK_TYPE_LABELS[editLinkedType]} --</option>
                        {editLinkedId && !entityChoices.some((c) => c.id === editLinkedId) && (
                          <option value={editLinkedId}>
                            {editLinkedName || editLinkedId}
                          </option>
                        )}
                        {entityChoices.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.name} {ch.subLabel ? `(${ch.subLabel})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </FormCard>

              <FormCard title="التفاصيل والملاحظات" icon={FileText}>
                <FormField label="تفاصيل المهمة">
                  <textarea
                    rows={3}
                    value={editDetails}
                    onChange={(e) => setEditDetails(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 leading-relaxed"
                  />
                </FormField>
                <FormField label="ملاحظات إضافية">
                  <textarea
                    rows={2}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 leading-relaxed"
                  />
                </FormField>
              </FormCard>
            </form>
          ) : (
            <>
              {/* Quick Status Tracking Panel */}
              <div className="bg-white border border-sky-200 rounded-2xl p-4 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2 flex-wrap cases-preserve-gap">
                    <span className="font-mono tabular-nums text-xs font-black px-2.5 py-1 rounded-lg bg-slate-900 text-amber-300">
                      {ticket.ticketNumber}
                    </span>
                    <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-900">
                      {ticket.ticketType || ticket.ticketTypeCategory}
                    </span>
                  </div>
                  <span className={`px-3 py-1 rounded-lg border text-xs font-black ${statusMeta.badgeClass}`}>
                    {ticket.status}
                  </span>
                </div>

                <h4 className="text-sm sm:text-base font-black text-slate-950 leading-snug">
                  {ticket.title}
                </h4>

                {/* Status Control Bar: قيد التنفيذ / تم التنفيذ / تم التأجيل */}
                {onSaveTicket && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-800">حالة التذكرة:</span>
                      {isUpdatingStatus && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-800">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>جاري الحفظ...</span>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={isUpdatingStatus}
                        onClick={() => void handleQuickStatusUpdate('قيد التنفيذ')}
                        className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all cases-preserve-gap ${
                          ticket.status === 'قيد التنفيذ'
                            ? 're-dark-btn bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white hover:bg-blue-50 text-blue-900 border-blue-200'
                        }`}
                      >
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>قيد التنفيذ</span>
                      </button>

                      <button
                        type="button"
                        disabled={isUpdatingStatus}
                        onClick={() => void handleQuickStatusUpdate('تم التنفيذ')}
                        className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all cases-preserve-gap ${
                          ticket.status === 'تم التنفيذ'
                            ? 're-dark-btn bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : 'bg-white hover:bg-emerald-50 text-emerald-900 border-emerald-200'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>تم التنفيذ</span>
                      </button>

                      <button
                        type="button"
                        disabled={isUpdatingStatus}
                        onClick={handleOpenPostponePicker}
                        className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all cases-preserve-gap ${
                          showPostponeBox || isServiceTicketPostponedStatus(ticket.status)
                            ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs'
                            : 'bg-white hover:bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        <CalendarIcon className="w-4 h-4 shrink-0" />
                        <span>تم التأجيل</span>
                      </button>
                    </div>

                    {/* Inline Calendar Date Picker on Postponement */}
                    {showPostponeBox && (
                      <form
                        onSubmit={(e) => void handleConfirmPostpone(e)}
                        className="bg-amber-50/90 border border-amber-300 rounded-xl p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-amber-950 flex items-center gap-1.5 cases-preserve-gap">
                            <CalendarIcon className="w-4 h-4 text-amber-700 shrink-0" />
                            <span>تحديد الموعد الجديد للتنفيذ</span>
                          </span>
                          {normDate && (
                            <span className="text-[10px] font-mono font-bold text-amber-900 bg-white border border-amber-200 px-2 py-0.5 rounded-md">
                              الموعد السابق: {normDate}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  postponeDateInputRef.current?.showPicker?.();
                                } catch {
                                  postponeDateInputRef.current?.focus();
                                }
                              }}
                              title="فتح التقويم"
                              aria-label="فتح تقويم تحديد الموعد الجديد"
                              className="min-h-[40px] px-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <CalendarIcon className="w-4 h-4" />
                            </button>
                            <input
                              ref={postponeDateInputRef}
                              type="date"
                              required
                              value={postponeDate}
                              onChange={(e) => setPostponeDate(e.target.value)}
                              aria-label="الموعد الجديد للتنفيذ"
                              className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-amber-300 rounded-xl text-xs font-mono font-bold text-slate-900"
                            />
                          </div>

                          <input
                            type="time"
                            value={postponeTime}
                            onChange={(e) => setPostponeTime(e.target.value)}
                            aria-label="ساعة التنفيذ الجديدة"
                            className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-amber-300 rounded-xl text-xs font-mono font-bold text-slate-900"
                          />
                        </div>

                        <input
                          type="text"
                          value={postponeReason}
                          onChange={(e) => setPostponeReason(e.target.value)}
                          placeholder="سبب التأجيل (اختياري)..."
                          className="w-full min-h-[38px] px-3 py-1.5 bg-white border border-amber-300 rounded-xl text-xs text-slate-900"
                        />

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isUpdatingStatus}
                            onClick={() => setShowPostponeBox(false)}
                            className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            إلغاء
                          </button>
                          <button
                            type="submit"
                            disabled={isUpdatingStatus}
                            className="re-dark-btn px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-amber-300 rounded-lg text-xs font-black inline-flex items-center gap-1.5 cursor-pointer cases-preserve-gap"
                          >
                            <Save className="w-3.5 h-3.5 shrink-0" />
                            <span>حفظ الموعد الجديد</span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* Execution Proof Date Banner */}
                {ticket.status === 'تم التنفيذ' && ticket.executedDate && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-black text-emerald-900 inline-flex items-center gap-1.5 cases-preserve-gap">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>تاريخ إثبات التنفيذ الفعلي:</span>
                    </span>
                    <span className="font-mono tabular-nums font-black text-emerald-950 bg-white px-2.5 py-0.5 rounded-md border border-emerald-200">
                      {ticket.executedDate}
                    </span>
                  </div>
                )}

                {/* Metadata Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-slate-50 rounded-xl border border-slate-200/80 p-3">
                    <span className="text-[10px] font-bold text-slate-500 block mb-0.5">
                      موعد التنفيذ المجدول
                    </span>
                    <strong className="font-mono tabular-nums font-black text-sky-950">
                      {normDate || 'غير محدد'}
                      {formattedTime ? ` • ${formattedTime}` : ''}
                    </strong>
                  </div>

                  <div className="bg-slate-50 rounded-xl border border-slate-200/80 p-3">
                    <span className="text-[10px] font-bold text-slate-500 block mb-0.5">
                      الجهة المختصة
                    </span>
                    <strong className="font-bold text-slate-900 flex items-center gap-1 cases-preserve-gap">
                      <MapPin className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                      <span>{ticket.competentAuthority || 'غير محددة'}</span>
                    </strong>
                  </div>

                  <div className="bg-slate-50 rounded-xl border border-slate-200/80 p-3">
                    <span className="text-[10px] font-bold text-slate-500 block mb-0.5">
                      المسؤول عن التنفيذ
                    </span>
                    <strong className="font-bold text-slate-900 flex items-center gap-1 cases-preserve-gap">
                      <UserCheck className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                      <span>
                        {ticket.assigneeName || 'غير معيّن'}
                        {ticket.assigneeTitle ? ` (${ticket.assigneeTitle})` : ''}
                      </span>
                    </strong>
                  </div>

                  <div className="bg-slate-50 rounded-xl border border-slate-200/80 p-3">
                    <span className="text-[10px] font-bold text-slate-500 block mb-0.5">
                      {linkLabel}
                    </span>
                    {ticket.linkedEntityType && ticket.linkedEntityId ? (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <strong className="font-black text-slate-900 block truncate">
                            {ticket.linkedEntityName}
                          </strong>
                          {(ticket.linkedEntitySubLabel || linkedCaseObj) && (
                            <span className="text-[10px] text-slate-600 block truncate">
                              {ticket.linkedEntitySubLabel ||
                                (linkedCaseObj
                                  ? `قضية ${linkedCaseObj.caseNumberFirstInstance || '—'} لسنة ${linkedCaseObj.caseYearFirstInstance || '—'}`
                                  : '')}
                            </span>
                          )}
                        </div>
                        {linkedCaseObj && onOpenCaseFile && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenCaseFile(linkedCaseObj.id);
                            }}
                            className="px-2 py-1 bg-slate-900 hover:bg-slate-800 text-amber-300 rounded-lg text-[10px] font-black shrink-0 cursor-pointer"
                          >
                            ملف القضية
                          </button>
                        )}
                      </div>
                    ) : (
                      <strong className="font-semibold text-slate-500">بدون ارتباط</strong>
                    )}
                  </div>
                </div>
              </div>

              {/* Details & Notes */}
              {(ticket.details || ticket.notes) && (
                <FormCard title="التفاصيل والملاحظات" icon={FileText}>
                  {ticket.details && (
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-500 block">التفاصيل</span>
                      <p className="text-xs sm:text-sm text-slate-800 font-semibold leading-relaxed whitespace-pre-wrap bg-slate-50 border border-slate-200/80 rounded-xl p-3">
                        {ticket.details}
                      </p>
                    </div>
                  )}
                  {ticket.notes && (
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-amber-800 block">الملاحظات</span>
                      <p className="text-xs text-slate-800 font-medium leading-relaxed whitespace-pre-wrap bg-amber-50/50 border border-amber-200/80 rounded-xl p-3">
                        {ticket.notes}
                      </p>
                    </div>
                  )}
                </FormCard>
              )}

              {/* Postponement History Section */}
              {(ticket.previousExecutionDate || postponementHistory.length > 0) && (
                <FormCard
                  title={`سجل التأجيلات والمواعيد السابقة (${toAr(postponementHistory.length || 1)})`}
                  subtitle="محفوظ مع الاحتفاظ بكافة المواعيد والبيانات الأصلية للتذكرة"
                  icon={History}
                >
                  {postponementHistory.length === 0 && ticket.previousExecutionDate ? (
                    <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-3 text-xs font-bold text-amber-950 font-mono">
                      الموعد السابق: {ticket.previousExecutionDate} ← الموعد الحالي: {normDate || 'غير محدد'}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {postponementHistory.map((item, idx) => (
                        <div
                          key={item.id || idx}
                          className="bg-amber-50/60 border border-amber-200 rounded-xl p-3 text-xs space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono tabular-nums font-black text-slate-900">
                              السابق: {item.previousDate || 'غير محدد'} ← الجديد: {item.newDate}
                            </span>
                            {item.postponedByName && (
                              <span className="text-[11px] font-bold text-amber-900">
                                بواسطة: {item.postponedByName}
                              </span>
                            )}
                          </div>
                          {item.reason && (
                            <p className="text-[11px] text-slate-700 font-semibold">
                              السبب: {item.reason}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </FormCard>
              )}

              {/* Attachments Preview & Download */}
              {ticketAttachments.length > 0 && (
                <FormCard
                  title={`المرفقات المحفوظة بالتذكرة (${toAr(ticketAttachments.length)})`}
                  icon={Paperclip}
                >
                  <div className="space-y-2">
                    {ticketAttachments.map((att) => {
                      const AttIcon =
                        att.type === 'image' ? ImageIcon : att.type === 'pdf' ? FileText : FileIcon;
                      return (
                        <div
                          key={att.id}
                          className="bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0 cases-preserve-gap">
                            <AttIcon className="w-4 h-4 text-slate-600 shrink-0" />
                            <div className="min-w-0">
                              <span className="font-bold text-slate-900 block truncate">
                                {att.name}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                {att.size} {att.uploadDate ? `• ${att.uploadDate}` : ''}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment(att)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-amber-50 border border-slate-200 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer cases-preserve-gap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>معاينة</span>
                            </button>
                            <a
                              href={getAttachmentHref(att)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 bg-slate-100 hover:bg-blue-50 border border-slate-200 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cases-preserve-gap"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>فتح</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => void downloadFile(att)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-emerald-50 border border-slate-200 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer cases-preserve-gap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>تنزيل</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </FormCard>
              )}

              {/* Metadata Info */}
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 px-1">
                <span>
                  أُنشئت بواسطة:{' '}
                  <strong className="text-slate-700">{ticket.createdByName || 'غير محدد'}</strong>
                </span>
                <span>
                  آخر تحديث:{' '}
                  <strong className="text-slate-700">{ticket.updatedByName || 'غير محدد'}</strong>
                </span>
              </div>
            </>
          )}
        </div>
      </BaseModal>

      {previewAttachment && (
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
            entityLabel: `${previewAttachment.name} (${ticket.ticketNumber} — ${ticket.title})`
          }}
          onClose={() => setPreviewAttachment(null)}
        />
      )}
    </>
  );
}
