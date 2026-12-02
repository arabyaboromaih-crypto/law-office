/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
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
  Check
} from 'lucide-react';
import {
  BailiffProcedureStatus,
  Case,
  Client,
  Company,
  RequestNoticeLinkedEntityType,
  RequestNoticeProcedureType,
  RequestNoticeRecord,
  RequestNoticeTabKey,
  RequestProcedureStatus,
  User
} from '../types';
import { BaseModal, FormCard, FormField, FormGrid, PrimaryButton, SecondaryButton } from './FormComponents';
import { useBackHandler } from '../utils/navigationManager';
import { normalizeRequestNoticeComparable } from '../services/dbSync';

export type RequestsSectionTab = RequestNoticeTabKey;

interface RequestsNoticesPanelProps {
  records: RequestNoticeRecord[];
  cases: Case[];
  clients: Client[];
  companies: Company[];
  currentUser: User | null;
  onSaveRecord: (record: RequestNoticeRecord, isEdit: boolean) => Promise<RequestNoticeRecord>;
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

const INITIAL_FILTER_STATE: TabFilterState = {
  searchQuery: '',
  statusFilter: 'الكل',
  linkTypeFilter: 'الكل',
  dateFilter: ''
};

const TAB_CONFIGS: Record<RequestsSectionTab, TabConfig> = {
  requests: {
    id: 'requests',
    procedureType: 'طلب',
    label: 'الطلبات',
    shortLabel: 'الطلبات',
    description: 'سجل الطلبات القضائية والإدارية المقدمة للجهات والمحاكم المختصة',
    icon: FileText,
    searchPlaceholder: 'ابحث في الطلبات (رقم الطلب، الموضوع، الجهة، العنصر المرتبط)...',
    emptyTitle: 'لا توجد طلبات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'اضغط على زر «إضافة جديد» لتسجيل أول طلب وربطه بالقضية أو الموكل أو الشركة.',
    statuses: REQUEST_STATUSES,
    defaultStatus: 'قيد الإعداد',
    refLabel: 'رقم الطلب'
  },
  announcements: {
    id: 'announcements',
    procedureType: 'إعلان',
    label: 'الإعلانات',
    shortLabel: 'الإعلانات',
    description: 'متابعة الإعلانات القضائية وإعلانات صحف الدعاوى والأحكام عبر قلم المحضرين',
    icon: Megaphone,
    searchPlaceholder: 'ابحث في الإعلانات (رقم الإعلان، الموضوع، قلم المحضرين، المحضر)...',
    emptyTitle: 'لا توجد إعلانات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'اضغط على زر «إضافة جديد» لتسجيل إعلان جديد ومتابعة تسليمه لقلم المحضرين.',
    statuses: BAILIFF_STATUSES,
    defaultStatus: 'ما زال بقلم المحضرين',
    refLabel: 'رقم الإعلان'
  },
  warnings: {
    id: 'warnings',
    procedureType: 'إنذار',
    label: 'الإنذارات',
    shortLabel: 'الإنذارات',
    description: 'سجل الإنذارات الرسمية على يد محضر ومهل التنفيذ القانونية المقررة',
    icon: AlertTriangle,
    searchPlaceholder: 'ابحث في الإنذارات (رقم الإنذار، الموضوع، قلم المحضرين، العنوان)...',
    emptyTitle: 'لا توجد إنذارات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'اضغط على زر «إضافة جديد» لتسجيل إنذار رسمي وربطه بالقضية أو الموكل أو الشركة.',
    statuses: BAILIFF_STATUSES,
    defaultStatus: 'ما زال بقلم المحضرين',
    refLabel: 'رقم الإنذار'
  }
};

const TAB_ORDER: RequestsSectionTab[] = ['requests', 'announcements', 'warnings'];

const PROCEDURE_TYPE_TO_TAB: Record<RequestNoticeProcedureType, RequestsSectionTab> = {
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

function getRecordTabKey(record: RequestNoticeRecord): RequestsSectionTab {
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

interface FormState {
  procedureType: RequestNoticeProcedureType;
  referenceNumber: string;
  issueDate: string;
  subject: string;
  description: string;
  notes: string;
  linkedEntityType: RequestNoticeLinkedEntityType;
  linkedEntityId: string;
  linkedEntityName: string;
  linkedEntitySubLabel: string;
  bailiffDeliveryDate: string;
  bailiffOffice: string;
  bailiffName: string;
  serviceAddress: string;
  bailiffStatus: BailiffProcedureStatus | string;
  submittedAuthority: string;
  submissionDate: string;
  requestStatus: RequestProcedureStatus | string;
}

function createInitialFormState(tab: RequestsSectionTab): FormState {
  const procedureType = TAB_CONFIGS[tab].procedureType;
  return {
    procedureType,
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
    bailiffStatus: 'ما زال بقلم المحضرين',
    submittedAuthority: '',
    submissionDate: '',
    requestStatus: 'قيد الإعداد'
  };
}

function createFormStateFromRecord(record: RequestNoticeRecord): FormState {
  return {
    procedureType: record.procedureType,
    referenceNumber: record.referenceNumber || '',
    issueDate: record.issueDate || '',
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
    bailiffStatus: record.bailiffStatus || (record.procedureType !== 'طلب' ? record.status : '') || 'ما زال بقلم المحضرين',
    submittedAuthority: record.submittedAuthority || '',
    submissionDate: record.submissionDate || '',
    requestStatus: record.requestStatus || (record.procedureType === 'طلب' ? record.status : '') || 'قيد الإعداد'
  };
}

export default function RequestsNoticesPanel({
  records,
  cases,
  clients,
  companies,
  currentUser,
  onSaveRecord
}: RequestsNoticesPanelProps) {
  const [activeTab, setActiveTab] = useState<RequestsSectionTab>('requests');

  // Independent filter & search state for each tab
  const [filtersByTab, setFiltersByTab] = useState<Record<RequestsSectionTab, TabFilterState>>({
    requests: { ...INITIAL_FILTER_STATE },
    announcements: { ...INITIAL_FILTER_STATE },
    warnings: { ...INITIAL_FILTER_STATE }
  });

  // Modal & Form State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RequestNoticeRecord | null>(null);
  const [formState, setFormState] = useState<FormState>(() => createInitialFormState('requests'));
  const [entitySearchQuery, setEntitySearchQuery] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isSubmittingRef = useRef(false);

  // Confirmed database save success banner (shown ONLY after confirmed Firestore save)
  const [confirmedSuccessMessage, setConfirmedSuccessMessage] = useState<string | null>(null);

  const handleCloseModal = () => {
    if (isSaving) return;
    setIsModalOpen(false);
    setEditingRecord(null);
    setFormError(null);
    setEntitySearchQuery('');
  };

  useBackHandler(isModalOpen, handleCloseModal);

  // Partition saved records per tab cleanly
  const recordsByTab = useMemo(() => {
    const grouped: Record<RequestsSectionTab, RequestNoticeRecord[]> = {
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

  const currentConfig = TAB_CONFIGS[activeTab];
  const currentFilters = filtersByTab[activeTab];
  const currentRawRecords = recordsByTab[activeTab];

  const updateCurrentTabFilter = (patch: Partial<TabFilterState>) => {
    setFiltersByTab((prev) => ({
      ...prev,
      [activeTab]: {
        ...prev[activeTab],
        ...patch
      }
    }));
  };

  const resetCurrentTabFilters = () => {
    setFiltersByTab((prev) => ({
      ...prev,
      [activeTab]: { ...INITIAL_FILTER_STATE }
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
        rec.status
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

  // Searchable registered entities for linking section
  const linkableEntities = useMemo(() => {
    const q = normalizeRequestNoticeComparable(entitySearchQuery);

    if (formState.linkedEntityType === 'case') {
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
  }, [formState.linkedEntityType, entitySearchQuery, cases, clients, companies]);

  const handleTabSwitch = (tabId: RequestsSectionTab) => {
    setActiveTab(tabId);
  };

  const handleOpenAddModal = () => {
    setEditingRecord(null);
    setFormState(createInitialFormState(activeTab));
    setEntitySearchQuery('');
    setFormError(null);
    setConfirmedSuccessMessage(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (record: RequestNoticeRecord) => {
    setEditingRecord(record);
    setFormState(createFormStateFromRecord(record));
    setEntitySearchQuery('');
    setFormError(null);
    setConfirmedSuccessMessage(null);
    setIsModalOpen(true);
  };

  const handleProcedureTypeChange = (nextType: RequestNoticeProcedureType) => {
    setFormError(null);
    setFormState((prev) => ({
      ...prev,
      procedureType: nextType
    }));
  };

  const handleLinkTypeSelect = (nextType: RequestNoticeLinkedEntityType) => {
    setFormError(null);
    setEntitySearchQuery('');
    setFormState((prev) => {
      if (prev.linkedEntityType === nextType) return prev;
      return {
        ...prev,
        linkedEntityType: nextType,
        linkedEntityId: '',
        linkedEntityName: '',
        linkedEntitySubLabel: ''
      };
    });
  };

  const handleSelectEntity = (item: { id: string; name: string; subLabel: string }) => {
    setFormError(null);
    setFormState((prev) => ({
      ...prev,
      linkedEntityId: item.id,
      linkedEntityName: item.name,
      linkedEntitySubLabel: item.subLabel
    }));
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSaving) return;

    setFormError(null);

    const trimmedRef = formState.referenceNumber.trim();
    const trimmedSubject = formState.subject.trim();
    const trimmedDesc = formState.description.trim();
    const trimmedNotes = formState.notes.trim();

    if (!trimmedRef) {
      setFormError(`يرجى إدخال ${formState.procedureType === 'طلب' ? 'رقم الطلب' : formState.procedureType === 'إعلان' ? 'رقم الإعلان' : 'رقم الإنذار'}.`);
      return;
    }

    if (!formState.issueDate) {
      setFormError('يرجى تحديد تاريخ تحرير الإجراء.');
      return;
    }

    if (!trimmedSubject) {
      setFormError('يرجى إدخال موضوع الإجراء.');
      return;
    }

    if (formState.linkedEntityType && !formState.linkedEntityId) {
      setFormError(`تم اختيار ربط الإجراء بـ«${LINK_TYPE_LABELS[formState.linkedEntityType]}»، يرجى اختيار العنصر المطلوب من القائمة أو اختيار «بدون ارتباط».`);
      return;
    }

    if (formState.procedureType === 'طلب' && !formState.submittedAuthority.trim()) {
      setFormError('يرجى إدخال الجهة المقدَّم إليها الطلب.');
      return;
    }

    const targetId = editingRecord
      ? editingRecord.id
      : `rn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Client-side duplicate check before hitting DB
    const normNewRef = normalizeRequestNoticeComparable(trimmedRef);
    const localDuplicate = records.find(
      (r) =>
        r.id !== targetId &&
        r.procedureType === formState.procedureType &&
        normalizeRequestNoticeComparable(r.referenceNumber) === normNewRef
    );
    if (localDuplicate) {
      setFormError(
        `يوجد سجل محفوظ مسبقاً بنفس نوع الإجراء (${formState.procedureType}) ورقم القيد (${trimmedRef}). لا يمكن تكرار حفظ نفس السجل.`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const targetTabKey = PROCEDURE_TYPE_TO_TAB[formState.procedureType];
    const isRequest = formState.procedureType === 'طلب';
    const resolvedStatus = isRequest
      ? (formState.requestStatus || 'قيد الإعداد')
      : (formState.bailiffStatus || 'ما زال بقلم المحضرين');

    const recordToSave: RequestNoticeRecord = {
      id: targetId,
      tabKey: targetTabKey,
      procedureType: formState.procedureType,
      referenceNumber: trimmedRef,
      issueDate: formState.issueDate,
      subject: trimmedSubject,
      description: trimmedDesc,
      notes: trimmedNotes,
      linkedEntityType: formState.linkedEntityType,
      linkedEntityId: formState.linkedEntityType ? formState.linkedEntityId : '',
      linkedEntityName: formState.linkedEntityType ? formState.linkedEntityName : '',
      linkedEntitySubLabel: formState.linkedEntityType ? formState.linkedEntitySubLabel : '',
      bailiffDeliveryDate: isRequest ? '' : formState.bailiffDeliveryDate,
      bailiffOffice: isRequest ? '' : formState.bailiffOffice.trim(),
      bailiffName: isRequest ? '' : formState.bailiffName.trim(),
      serviceAddress: isRequest ? '' : formState.serviceAddress.trim(),
      bailiffStatus: isRequest ? '' : resolvedStatus,
      submittedAuthority: isRequest ? formState.submittedAuthority.trim() : '',
      submissionDate: isRequest ? formState.submissionDate : '',
      requestStatus: isRequest ? resolvedStatus : '',
      status: resolvedStatus,
      createdAt: editingRecord?.createdAt || nowIso,
      updatedAt: nowIso,
      createdById: editingRecord?.createdById || currentUser?.id || '',
      createdByName: editingRecord?.createdByName || currentUser?.fullName || '',
      updatedById: currentUser?.id || '',
      updatedByName: currentUser?.fullName || ''
    };

    isSubmittingRef.current = true;
    setIsSaving(true);

    try {
      const saved = await onSaveRecord(recordToSave, Boolean(editingRecord));
      setIsModalOpen(false);
      setEditingRecord(null);
      setEntitySearchQuery('');
      setActiveTab(getRecordTabKey(saved));
      setConfirmedSuccessMessage(
        editingRecord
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

  const CurrentTabIcon = currentConfig.icon;
  const isFormRequest = formState.procedureType === 'طلب';

  return (
    <div className="space-y-4 animate-fadeIn" dir="rtl">
      {/* Section Header */}
      <div className="re-dark-panel bg-slate-900 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-4 sm:p-5 text-white shadow-lg border border-slate-800 relative overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 bg-amber-500/20 border border-amber-500/35 rounded-xl flex items-center justify-center text-amber-400 shrink-0">
              <ScrollText className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-black tracking-tight text-white">
                الطلبات والإعلانات والإنذارات
              </h2>
              <p className="text-xs text-slate-300 font-medium mt-0.5 leading-relaxed">
                قسم مستقل لإدارة ومتابعة الطلبات القضائية والإعلانات القانونية والإنذارات الرسمية
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-300 border-t md:border-t-0 border-slate-800 pt-3 md:pt-0 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-slate-400">الطلبات:</span>
              <span className="font-mono tabular-nums font-bold text-white">
                {recordsByTab.requests.length}
              </span>
            </div>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">الإعلانات:</span>
              <span className="font-mono tabular-nums font-bold text-white">
                {recordsByTab.announcements.length}
              </span>
            </div>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">الإنذارات:</span>
              <span className="font-mono tabular-nums font-bold text-white">
                {recordsByTab.warnings.length}
              </span>
            </div>
          </div>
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

      {/* Main Navigation Tabs */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 shadow-xs">
        <div
          role="tablist"
          aria-label="أقسام الطلبات والإعلانات والإنذارات"
          className="grid grid-cols-3 gap-2"
        >
          {TAB_ORDER.map((tabId) => {
            const cfg = TAB_CONFIGS[tabId];
            const Icon = cfg.icon;
            const isActive = activeTab === tabId;
            const count = recordsByTab[tabId].length;

            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                id={`tab-btn-${tabId}`}
                aria-selected={isActive}
                aria-controls={`tab-panel-${tabId}`}
                onClick={() => handleTabSwitch(tabId)}
                className={`min-h-[44px] px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm font-black'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-950' : 'text-slate-500'}`} />
                <span className="truncate">{cfg.label}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] font-bold ${
                    isActive ? 'text-slate-900/80' : 'text-slate-400'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Tab Panel */}
      <section
        id={`tab-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-btn-${activeTab}`}
        className="space-y-4"
      >
        {/* Tab Subheader, Add Button & Search/Filter Toolbar */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
          {/* Row 1: Tab Title & Add New CTA */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-start sm:items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
                <CurrentTabIcon className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900">
                  سجل {currentConfig.label}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {currentConfig.description}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenAddModal}
              className="min-h-[42px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs sm:text-sm px-4 py-2 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>إضافة جديد</span>
            </button>
          </div>

          {/* Row 2: Search & Filter Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
            {/* Search Input */}
            <div className="lg:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={currentFilters.searchQuery}
                onChange={(e) => updateCurrentTabFilter({ searchQuery: e.target.value })}
                placeholder={currentConfig.searchPlaceholder}
                aria-label={`بحث داخل ${currentConfig.label}`}
                className="w-full min-h-[42px] pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
              />
            </div>

            {/* Linked Entity Filter */}
            <div className="lg:col-span-3 relative">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={currentFilters.linkTypeFilter}
                onChange={(e) => updateCurrentTabFilter({ linkTypeFilter: e.target.value })}
                aria-label={`تصفية حسب الارتباط في ${currentConfig.label}`}
                className="w-full min-h-[42px] pr-8 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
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
                className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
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
                  className="w-full min-h-[42px] pr-8 pl-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums text-slate-800"
                />
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetCurrentTabFilters}
                  title="إعادة ضبط البحث والتصفية"
                  className="min-h-[42px] min-w-[42px] px-2.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Independent Table for the Active Tab */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
            <h4 className="text-xs sm:text-sm font-black text-slate-800">
              جدول {currentConfig.label}
            </h4>
            <span className="text-xs text-slate-500 font-medium tabular-nums">
              النتائج المعروضة: <strong className="text-slate-800 font-mono">{filteredRecords.length}</strong>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-700 text-xs font-bold border-b border-slate-200">
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.refLabel}</th>
                  <th className="py-3 px-4 whitespace-nowrap">تاريخ التحرير</th>
                  <th className="py-3 px-4 whitespace-nowrap">موضوع الإجراء</th>
                  {activeTab === 'requests' ? (
                    <>
                      <th className="py-3 px-4 whitespace-nowrap">الجهة المقدَّم إليها</th>
                      <th className="py-3 px-4 whitespace-nowrap">تاريخ التقديم</th>
                    </>
                  ) : (
                    <>
                      <th className="py-3 px-4 whitespace-nowrap">قلم المحضرين / المحضر</th>
                      <th className="py-3 px-4 whitespace-nowrap">التسليم والعنوان</th>
                    </>
                  )}
                  <th className="py-3 px-4 whitespace-nowrap">الارتباط</th>
                  <th className="py-3 px-4 whitespace-nowrap">الحالة</th>
                  <th className="py-3 px-4 whitespace-nowrap">ملاحظات</th>
                  <th className="py-3 px-4 whitespace-nowrap text-center">إجراء</th>
                </tr>
              </thead>
              <tbody className="text-xs text-slate-700 divide-y divide-slate-100">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 px-4 text-center">
                      <div className="max-w-md mx-auto space-y-3">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 mx-auto">
                          <CurrentTabIcon className="w-6 h-6" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-black text-slate-800">
                            {hasActiveFilters
                              ? `لا توجد نتائج مطابقة للبحث أو التصفية في ${currentConfig.label}`
                              : currentConfig.emptyTitle}
                          </p>
                          <p className="text-xs text-slate-500 leading-relaxed">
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
                              onClick={handleOpenAddModal}
                              className="min-h-[40px] px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>إضافة جديد</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((record) => (
                    <tr key={record.id} className="hover:bg-slate-50/70 transition-colors align-top">
                      <td className="py-3 px-4 font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {record.referenceNumber}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {record.issueDate}
                      </td>
                      <td className="py-3 px-4 max-w-[220px]">
                        <div className="font-bold text-slate-900 leading-snug">{record.subject}</div>
                        {record.description && (
                          <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2 leading-relaxed">
                            {record.description}
                          </div>
                        )}
                      </td>

                      {activeTab === 'requests' ? (
                        <>
                          <td className="py-3 px-4 text-slate-700 font-medium">
                            {record.submittedAuthority || '-'}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {record.submissionDate || '-'}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-3 px-4 text-slate-700">
                            <div className="font-semibold text-slate-800">{record.bailiffOffice || '-'}</div>
                            {record.bailiffName && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                المحضر: {record.bailiffName}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600 max-w-[200px]">
                            <div className="font-mono tabular-nums">
                              {record.bailiffDeliveryDate || '-'}
                            </div>
                            {record.serviceAddress && (
                              <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                                {record.serviceAddress}
                              </div>
                            )}
                          </td>
                        </>
                      )}

                      <td className="py-3 px-4 max-w-[200px]">
                        {record.linkedEntityType && record.linkedEntityId ? (
                          <div>
                            <span className="inline-block text-[10px] font-black text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md mb-1">
                              {LINK_TYPE_LABELS[record.linkedEntityType]}
                            </span>
                            <div className="font-bold text-slate-800 text-[11px] leading-snug">
                              {record.linkedEntityName || record.linkedEntityId}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">بدون ارتباط</span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[11px] font-bold ${getStatusBadgeClasses(
                            record.status
                          )}`}
                        >
                          {record.status}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-slate-500 max-w-[160px]">
                        <span className="line-clamp-2">{record.notes || '-'}</span>
                      </td>

                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(record)}
                          className="min-h-[34px] px-3 py-1.5 bg-slate-100 hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-700 hover:text-amber-800 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>تعديل</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Add / Edit Modal (Scrollable on Mobile & Desktop with Sticky Footer) */}
      <BaseModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        title={
          editingRecord
            ? `تعديل ${editingRecord.procedureType} (${editingRecord.referenceNumber})`
            : `إضافة ${formState.procedureType} جديد`
        }
        description={
          editingRecord
            ? 'تحديث بيانات السجل مع الحفاظ على معرّفه وارتباطاته المسجلة'
            : 'إدخال البيانات الأساسية وربط الإجراء بالبيانات الفعلية المسجلة في النظام'
        }
        icon={CurrentTabIcon}
        size="2xl"
        footerActions={
          <div className="w-full flex items-center justify-end gap-2.5">
            <SecondaryButton type="button" onClick={handleCloseModal} disabled={isSaving}>
              إلغاء
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="request-notice-form"
              icon={Save}
              isLoading={isSaving}
              disabled={isSaving}
            >
              {isSaving ? 'جاري الحفظ والتأكيد...' : 'حفظ'}
            </PrimaryButton>
          </div>
        }
      >
        <form id="request-notice-form" onSubmit={handleSubmitForm} className="space-y-5">
          {formError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3.5 flex items-start gap-2.5 text-xs sm:text-sm font-bold"
            >
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{formError}</span>
            </div>
          )}

          {/* أولاً: البيانات الأساسية */}
          <FormCard
            title="أولاً: البيانات الأساسية"
            subtitle="تحديد نوع الإجراء وبيانات القيد والموضوع والمضمون"
            icon={FileText}
          >
            <div className="space-y-4">
              {/* ١. نوع الإجراء */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs sm:text-[13px] font-bold text-slate-800">
                    ١. نوع الإجراء <span className="text-red-500">*</span>
                  </label>
                  <span className="text-[11px] text-slate-500 font-semibold">
                    {editingRecord ? 'ثابت حسب السجل المحفوظ' : 'محدد تلقائياً وفق التبويب'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['طلب', 'إعلان', 'إنذار'] as RequestNoticeProcedureType[]).map((typeOption) => {
                    const active = formState.procedureType === typeOption;
                    const disabledOption = Boolean(editingRecord) && !active;
                    return (
                      <button
                        key={typeOption}
                        type="button"
                        disabled={disabledOption || isSaving}
                        onClick={() => !editingRecord && handleProcedureTypeChange(typeOption)}
                        className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all flex items-center justify-center gap-1.5 ${
                          active
                            ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs font-black'
                            : disabledOption
                            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed opacity-60'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 cursor-pointer'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        <span>{typeOption}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <FormGrid cols={2}>
                {/* ٢. رقم الطلب أو الإعلان أو الإنذار */}
                <FormField
                  label={`٢. ${
                    isFormRequest
                      ? 'رقم الطلب'
                      : formState.procedureType === 'إعلان'
                      ? 'رقم الإعلان'
                      : 'رقم الإنذار'
                  }`}
                  required
                  value={formState.referenceNumber}
                  onChange={(e) => setFormState((p) => ({ ...p, referenceNumber: e.target.value }))}
                  placeholder={`أدخل ${
                    isFormRequest
                      ? 'رقم الطلب'
                      : formState.procedureType === 'إعلان'
                      ? 'رقم الإعلان'
                      : 'رقم الإنذار'
                  }`}
                />

                {/* ٣. تاريخ تحرير الإجراء */}
                <FormField
                  label="٣. تاريخ تحرير الإجراء"
                  type="date"
                  required
                  value={formState.issueDate}
                  onChange={(e) => setFormState((p) => ({ ...p, issueDate: e.target.value }))}
                />
              </FormGrid>

              {/* ٤. موضوع الإجراء */}
              <FormField
                label="٤. موضوع الإجراء"
                required
                value={formState.subject}
                onChange={(e) => setFormState((p) => ({ ...p, subject: e.target.value }))}
                placeholder={`أدخل موضوع ${formState.procedureType}`}
              />

              {/* ٥. وصف الإجراء أو مضمونه */}
              <FormField label="٥. وصف الإجراء أو مضمونه">
                <textarea
                  rows={3}
                  value={formState.description}
                  onChange={(e) => setFormState((p) => ({ ...p, description: e.target.value }))}
                  placeholder="اكتب وصفاً تفصيلياً لمضمون الإجراء..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>

              {/* ٦. ملاحظات إضافية */}
              <FormField label="٦. ملاحظات إضافية">
                <textarea
                  rows={2}
                  value={formState.notes}
                  onChange={(e) => setFormState((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="أي ملاحظات إضافية تتعلق بالإجراء..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none transition-all resize-y"
                />
              </FormField>
            </div>
          </FormCard>

          {/* ثانياً: ربط الإجراء */}
          <FormCard
            title="ثانياً: ربط الإجراء"
            subtitle="اربط الإجراء بقضية أو موكل أو شركة مسجلة فعلياً مع حفظ المعرّف"
            icon={Link2}
          >
            <div className="space-y-4">
              {/* اختيار نوع الارتباط */}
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
                      onClick={() => handleLinkTypeSelect(item.key)}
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

              {/* عرض العنصر المختار حالياً */}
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
                      <div className="text-[11px] text-slate-600">{formState.linkedEntitySubLabel}</div>
                    )}
                    <div className="text-[10px] font-mono text-slate-500">
                      ID: {formState.linkedEntityId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState((p) => ({
                        ...p,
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

              {/* البحث والاختيار من البيانات المسجلة فعلياً */}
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
                            onClick={() => handleSelectEntity(item)}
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

          {/* ثالثاً: بيانات الإعلان والإنذار (تظهر فقط عند اختيار إعلان أو إنذار) */}
          {!isFormRequest && (
            <FormCard
              title="ثالثاً: بيانات الإعلان والإنذار"
              subtitle="بيانات قلم المحضرين وعنوان وحالة الإجراء"
              icon={Megaphone}
            >
              <div className="space-y-4">
                <FormGrid cols={2}>
                  <FormField
                    label="١. تاريخ تسليم الإعلان أو الإنذار للمحضرين"
                    type="date"
                    value={formState.bailiffDeliveryDate}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, bailiffDeliveryDate: e.target.value }))
                    }
                  />
                  <FormField
                    label="٢. قلم المحضرين المختص"
                    value={formState.bailiffOffice}
                    onChange={(e) => setFormState((p) => ({ ...p, bailiffOffice: e.target.value }))}
                    placeholder="مثال: قلم محضرين المعادي"
                  />
                </FormGrid>

                <FormGrid cols={2}>
                  <FormField
                    label="٣. اسم المحضر المختص"
                    value={formState.bailiffName}
                    onChange={(e) => setFormState((p) => ({ ...p, bailiffName: e.target.value }))}
                    placeholder="اسم المحضر المسؤول عن التنفيذ"
                  />
                  <FormField label="٥. حالة الإجراء" required>
                    <select
                      value={formState.bailiffStatus}
                      onChange={(e) =>
                        setFormState((p) => ({ ...p, bailiffStatus: e.target.value }))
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
                  label="٤. عنوان الإعلان أو الإنذار"
                  value={formState.serviceAddress}
                  onChange={(e) => setFormState((p) => ({ ...p, serviceAddress: e.target.value }))}
                  placeholder="أدخل عنوان المعلن إليه أو المنذر إليه بالتفصيل"
                />
              </div>
            </FormCard>
          )}

          {/* رابعاً: بيانات الطلبات (تظهر فقط عند اختيار طلب) */}
          {isFormRequest && (
            <FormCard
              title="رابعاً: بيانات الطلبات"
              subtitle="بيانات الجهة المقدَّم إليها الطلب وتاريخ التقديم وحالته"
              icon={ScrollText}
            >
              <div className="space-y-4">
                <FormField
                  label="١. الجهة المقدَّم إليها الطلب"
                  required
                  value={formState.submittedAuthority}
                  onChange={(e) =>
                    setFormState((p) => ({ ...p, submittedAuthority: e.target.value }))
                  }
                  placeholder="مثال: محكمة جنوب القاهرة / نيابة المعادي / مصلحة الشهر العقاري"
                />

                <FormGrid cols={2}>
                  <FormField
                    label="٢. تاريخ تقديم الطلب"
                    type="date"
                    value={formState.submissionDate}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, submissionDate: e.target.value }))
                    }
                  />
                  <FormField label="٣. حالة الطلب" required>
                    <select
                      value={formState.requestStatus}
                      onChange={(e) =>
                        setFormState((p) => ({ ...p, requestStatus: e.target.value }))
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
          )}
        </form>
      </BaseModal>
    </div>
  );
}
