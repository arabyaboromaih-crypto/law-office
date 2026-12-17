import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Scale, Calendar, DollarSign, FileText, Activity, User, Users, 
  CheckCircle2, Check, AlertCircle, Printer, Share2, Sparkles, Plus, 
  Trash2, Download, Eye, Gavel, Clock, ArrowRight, Edit3, 
  Upload, X, Send, FilePlus, Receipt, Coins, MessageSquare, AlertTriangle, File,
  UserCheck, CheckCircle, Search, ChevronDown, PlusCircle, UserPlus, ShieldAlert,
  Camera, Edit, Lock, Paperclip, Save, Loader2, Link2, Megaphone, ExternalLink, BookmarkCheck,
  Filter, RotateCcw, Tag, Monitor, Briefcase, ChevronUp, Archive, Ticket, ClipboardList, MapPin, FolderOpen
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../services/firebase';
import { Case, HearingSession, PaymentReceipt, CaseClient, Opponent, User as AppUser, CaseFile, Client, LitigationDegree, DetentionRenewalRecord, InvestigationProcedure, CaseNote, RequestNoticeRecord, RequestNoticeAttachment, AgendaTicket, AgendaTicketStatus, RequestNoticeProcedureType, AuditLog, LegalTask, ServiceTicket, StateCouncilStageKey, StateCouncilTrackSessionData } from '../types';
import CaseNoteModal from './CaseNoteModal';
import CaseLinkedRequestNoticeModal from './CaseLinkedRequestNoticeModal';
import DocumentViewerModal from './DocumentViewerModal';
import { getFileFromIndexedDB, getProxiedUrl, downloadFile } from '../utils/fileStorage';
import MultiUploadManager from './MultiUploadManager';
import { CourtSelect } from '../utils/courts';
import { BaseModal, FormCard, FormGrid, FormField, PrimaryButton, SecondaryButton } from './FormComponents';
import ExpertReferralPanel from './ExpertReferralPanel';
import { useBackHandler } from '../utils/navigationManager';
import { AddHearingModal } from './AddHearingModal';
import ComprehensiveCaseReportModal from './ComprehensiveCaseReportModal';
import { DetentionRenewalsModal } from './DetentionRenewalsModal';
import CaseDocumentsModal from './CaseDocumentsModal';
import WhatsAppShareButton from './WhatsAppShareButton';
import SearchableClientDropdown from './SearchableClientDropdown';
import { isExpertSession, isDetentionSession } from './SessionCard';
import { getEffectiveStageInfo, computeCaseDegree, getCaseDegreeDisplayLabel } from '../utils/stageUtils';
import {
  deduplicateSessions,
  normalizeHearingDate,
  getTodayDateString,
  resolveSessionActualType,
  isExplicitDetentionSessionRecord,
  normalizeTimeTo24Hour,
  formatSessionTimeDisplay,
  getStateCouncilTrackKind,
  getStateCouncilStageKind,
  getStateCouncilStageDisplayLabel,
  getStateCouncilStageTracks,
  getStateCouncilTrackSlot,
  getStateCouncilAutoSessionId
} from '../utils/hearingSync';
import { DeleteSessionPasswordModal } from './DeleteSessionPasswordModal';
import { buildCaseShareText, copyTextToClipboard } from '../utils/caseShareUtils';
import { recordUserActivity, getCaseDisplayLabel, getAuditCairoParts } from '../utils/activityLogger';
import {
  buildCaseActivityFeed,
  CASE_ACTIVITY_CATEGORIES,
  CaseActivityCategory,
  mergeAuditLogsWithSources,
  NormalizedCaseActivityItem,
} from '../utils/caseActivityLogUtils';
import PartyRoleSelect, { capacityOptions, SearchableDropdown } from './PartyRoleSelect';
import {
  filterLinkedRequestsNoticesForCase,
  getAgendaTicketsForRecord,
  extractRecordAccomplishedSummary,
  getOpenRecordButtonLabel,
  getPrimaryRecordDateInfo
} from '../utils/caseLinksUtils';

interface SmartCaseFileProps {
  caseData: Case;
  currentUser: AppUser;
  users: AppUser[];
  sessions: HearingSession[];
  onUpdateCase: (updated: Case) => Promise<void> | void;
  onAddSession: (sess: HearingSession) => Promise<void> | void;
  onUpdateSession: (sess: HearingSession) => Promise<void> | void;
  onDeleteSession?: (sessionId: string) => Promise<void> | void;
  onClose: () => void;
  clients?: Client[];
  requestsNotices?: RequestNoticeRecord[];
  agendaTickets?: AgendaTicket[];
  auditLogs?: AuditLog[];
  tasks?: LegalTask[];
  serviceTickets?: ServiceTicket[];
  isArchivedView?: boolean;
  hideActivityLog?: boolean;
  onEditArchiveMeta?: () => void;
  onRestoreArchivedCase?: () => void;
  onDeleteArchivedCase?: () => void;
  onOpenLinkedRequestNotice?: (recordId: string, procedureType?: RequestNoticeProcedureType) => void;
  onSaveRequestNotice?: (record: RequestNoticeRecord, isEdit: boolean) => Promise<RequestNoticeRecord>;
  onUpdateRequestNoticeAttachments?: (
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

export default function SmartCaseFile({
  caseData,
  currentUser,
  users,
  sessions,
  onUpdateCase,
  onAddSession,
  onUpdateSession,
  onDeleteSession,
  onClose,
  clients = [],
  requestsNotices = [],
  agendaTickets = [],
  auditLogs = [],
  tasks = [],
  serviceTickets = [],
  isArchivedView = false,
  hideActivityLog = false,
  onEditArchiveMeta,
  onRestoreArchivedCase,
  onDeleteArchivedCase,
  onOpenLinkedRequestNotice: _onOpenLinkedRequestNotice,
  onSaveRequestNotice,
  onUpdateRequestNoticeAttachments,
  onSaveAgendaTicket,
  onUpdateAgendaTicketStatus,
  onDeleteAgendaTicket
}: SmartCaseFileProps) {
  const shouldHideActivityLog = Boolean(hideActivityLog || isArchivedView);
  const [activeTab, setActiveTab] = useState<'overview' | 'sessions' | 'experts' | 'documents' | 'financials' | 'links' | 'ai' | 'timeline'>('overview');
  const [localCase, setLocalCase] = useState<Case>(caseData);
  const effStage = getEffectiveStageInfo(localCase);
  const [showReportPreview, setShowReportPreview] = useState(false);
  const [showDetentionModal, setShowDetentionModal] = useState(false);
  const [showDocsModal, setShowDocsModal] = useState(false);
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [selectedLinkedRecord, setSelectedLinkedRecord] = useState<{
    id: string;
    procedureType: RequestNoticeProcedureType;
  } | null>(null);
  const contentScrollRef = useRef<HTMLDivElement>(null);
  const savedLinksScrollTopRef = useRef<number>(0);
  const [copySuccessToast, setCopySuccessToast] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  useBackHandler(!selectedLinkedRecord, onClose);
  useBackHandler(showReportPreview, () => setShowReportPreview(false));
  useBackHandler(showDetentionModal, () => setShowDetentionModal(false));
  useBackHandler(showDocsModal, () => setShowDocsModal(false));
  useBackHandler(showNoteModal, () => setShowNoteModal(false));

  useEffect(() => {
    if (shouldHideActivityLog && activeTab === 'timeline') {
      setActiveTab('overview');
    }
  }, [shouldHideActivityLog, activeTab]);

  const latestCaseRef = useRef<Case>(caseData);

  // Synchronize local state with real-time updates from prop
  useEffect(() => {
    latestCaseRef.current = caseData;
    setLocalCase(caseData);
  }, [caseData]);

  // Filter sessions strictly belonging to this case exclusively by caseId
  // In Archive View, preserve ALL historical sessions including detention renewals even if isInvestigationActive was closed.
  const caseSessions = useMemo(() => {
    const matched = sessions.filter(s => {
      if (!s || !localCase.id) return false;
      if (s.caseId !== localCase.id) return false;
      if (!isArchivedView && !localCase.isInvestigationActive && isExplicitDetentionSessionRecord(s)) return false;
      return true;
    });
    return deduplicateSessions(matched, [localCase])
      .sort((a, b) => (normalizeHearingDate(a.date) || a.date || '').localeCompare(normalizeHearingDate(b.date) || b.date || ''));
  }, [sessions, localCase, isArchivedView]);

  // Check if case is referred to experts (or has recorded expert sessions in archive)
  const isExpertCase = !!(
    localCase.isReferredToExperts ||
    localCase.expertReferral?.isReferred ||
    (localCase.expertReferral?.sessions && localCase.expertReferral.sessions.length > 0) ||
    caseSessions.some(isExpertSession)
  );

  // Filter requests, announcements, and warnings strictly belonging to this case by caseId
  const linkedCaseRecords = useMemo(() => {
    return filterLinkedRequestsNoticesForCase(requestsNotices, localCase.id);
  }, [requestsNotices, localCase.id]);

  // Filter service tickets strictly linked to this case
  const linkedServiceTickets = useMemo(() => {
    const normalizedCaseId = String(localCase.id || '').trim();
    if (!normalizedCaseId || !Array.isArray(serviceTickets)) return [];
    return serviceTickets.filter(
      (t) => Boolean(t) && t.linkedEntityType === 'case' && String(t.linkedEntityId || '').trim() === normalizedCaseId
    );
  }, [serviceTickets, localCase.id]);

  // Filter tasks & follow-ups linked to this case
  const linkedCaseTasks = useMemo(() => {
    const normalizedCaseId = String(localCase.id || '').trim();
    if (!normalizedCaseId || !Array.isArray(tasks)) return [];
    return tasks.filter((t) => Boolean(t) && String(t.caseId || '').trim() === normalizedCaseId);
  }, [tasks, localCase.id]);

  // Real-time case-scoped audit logs subscription (skipped when activity log is hidden in Archive View)
  const [scopedCaseAuditLogs, setScopedCaseAuditLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    if (shouldHideActivityLog || !localCase?.id || !db) {
      setScopedCaseAuditLogs([]);
      return;
    }
    try {
      const q = query(collection(db, 'auditLogs'), where('caseId', '==', localCase.id));
      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const items: AuditLog[] = [];
          snapshot.forEach((docSnap) => {
            items.push({ id: docSnap.id, ...(docSnap.data() as any) } as AuditLog);
          });
          setScopedCaseAuditLogs(items);
        },
        (err) => {
          console.warn('[SmartCaseFile] Scoped case auditLogs listener warning:', err?.message || err);
        }
      );
      return () => unsubscribe();
    } catch {
      setScopedCaseAuditLogs([]);
      return undefined;
    }
  }, [localCase?.id, shouldHideActivityLog]);

  const mergedAuditLogs = useMemo(
    () => (shouldHideActivityLog ? [] : mergeAuditLogsWithSources(auditLogs, scopedCaseAuditLogs)),
    [auditLogs, scopedCaseAuditLogs, shouldHideActivityLog]
  );

  const caseActivityItems = useMemo(
    () =>
      shouldHideActivityLog
        ? []
        : buildCaseActivityFeed({
            caseData: localCase,
            auditLogs: mergedAuditLogs,
            users,
            caseSessions,
            linkedRecords: linkedCaseRecords,
            agendaTickets,
          }),
    [shouldHideActivityLog, localCase, mergedAuditLogs, users, caseSessions, linkedCaseRecords, agendaTickets]
  );

  const handleUpdateCaseSynced = async (updated: Case) => {
    latestCaseRef.current = updated;
    setLocalCase(updated);
    await onUpdateCase(updated);
  };

  // 1. Audit Log/Timeline Helper (Logs standalone UI actions like Share/Export cleanly; primary mutations already log via App + Firestore)
  const logAction = async (action: string, details: string, _caseOverride?: Case) => {
    if (action === 'مشاركة') {
      await recordUserActivity(
        currentUser,
        'export',
        `${details} — ${getCaseDisplayLabel(localCase)}`,
        {
          module: 'القضايا',
          actionLabel: 'مشاركة / نسخ بيانات',
          entityType: 'case',
          entityId: localCase.id,
          caseId: localCase.id,
          entityLabel: getCaseDisplayLabel(localCase),
          dedupeKey: `share-case-${currentUser.id}-${localCase.id}`
        }
      ).catch(() => {});
    }
  };

  // دالة نسخ بيانات القضية المنظمة للحافظة (Clipboard) تلقائياً
  const handleCopyCaseDetails = async () => {
    try {
      const textToCopy = buildCaseShareText(localCase, caseSessions);
      const success = await copyTextToClipboard(textToCopy);
      if (success) {
        setIsCopied(true);
        setCopySuccessToast(true);
        setTimeout(() => {
          setIsCopied(false);
          setCopySuccessToast(false);
        }, 3000);
        await logAction('مشاركة', 'تم نسخ ومشاركة بيانات القضية المنظمة إلى الحافظة');
      }
    } catch (err) {
      console.error('Error copying case details:', err);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-0 md:p-4 text-right" dir="rtl">
      <div className="w-full h-full md:h-[95vh] md:max-w-6xl bg-white md:rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-slate-150 animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header section */}
        <div className="bg-[#0f172a] text-white p-4 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-amber-500/20 no-print flex-shrink-0">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-amber-500">
              <Scale className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg md:text-xl font-black text-slate-100 flex items-center gap-1.5 flex-wrap">
                  <span className="text-amber-400">{localCase.clientName}</span>
                  <span className="text-slate-400 text-sm md:text-base font-normal">ضد</span>
                  <span className="text-rose-400">{localCase.opponent?.name || (localCase.opponentsList && localCase.opponentsList[0]?.name) || 'الطرف الآخر'}</span>
                </h1>
                <span className="bg-amber-500/10 text-amber-400 text-[10px] md:text-xs font-bold px-2.5 py-0.5 rounded-full border border-amber-500/20">
                  {effStage.degreeLabel}
                </span>
                {(isArchivedView || localCase.isArchived) && (
                  <span className="bg-emerald-500/15 text-emerald-300 text-[10px] md:text-xs font-black px-2.5 py-0.5 rounded-full border border-emerald-400/30 inline-flex items-center gap-1">
                    <Archive className="w-3 h-3" />
                    <span>ملف مؤرشف</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>ملف مكتب رقم: <strong className="text-slate-200">{localCase.officeFileNo || 'غير محدد'}</strong></span>
                <span>•</span>
                {localCase.type === 'مجلس الدولة' ? (
                  <>
                    {localCase.caseNumberFirstInstance && (
                      <span>أمام المحاكم الإدارية: <strong className="text-slate-200">{localCase.caseNumberFirstInstance}{localCase.caseYearFirstInstance ? ` لسنة ${localCase.caseYearFirstInstance}` : ''}</strong></span>
                    )}
                    {localCase.caseNumberSecondInstance && (
                      <span>أمام محكمة القضاء الإداري: <strong className="text-slate-200">{localCase.caseNumberSecondInstance}{localCase.caseYearSecondInstance ? ` لسنة ${localCase.caseYearSecondInstance}` : ''}</strong></span>
                    )}
                    {localCase.cassationNumber && (
                      <span>أمام المحكمة الإدارية العليا: <strong className="text-slate-200">{localCase.cassationNumber}{localCase.cassationYear ? ` لسنة ${localCase.cassationYear}` : ''}</strong></span>
                    )}
                    {!localCase.caseNumberFirstInstance && !localCase.caseNumberSecondInstance && !localCase.cassationNumber && (
                      <span>رقم الدعوى: <strong className="text-slate-200">قيد القيد</strong></span>
                    )}
                  </>
                ) : (
                  <span>أول درجة: <strong className="text-slate-200">{localCase.caseNumberFirstInstance} لسنة {localCase.caseYearFirstInstance}</strong></span>
                )}
                {localCase.type === 'جنايات' && localCase.totalCaseNumber && (
                  <>
                    <span>•</span>
                    <span>الرقم الكلي: <strong className="text-amber-400 font-mono font-bold">{localCase.totalCaseNumber}</strong></span>
                  </>
                )}
                {localCase.administrativeNumber && (
                  <>
                    <span>•</span>
                    <span>الرقم الإداري: <strong className="text-amber-400 font-mono font-bold">{localCase.administrativeNumber}</strong>{localCase.administrativeYear ? ` لسنة ${localCase.administrativeYear}` : ''}</span>
                  </>
                )}
                {localCase.misdemeanorNumber && (
                  <>
                    <span>•</span>
                    <span>رقم الجنح: <strong className="text-rose-400 font-mono font-bold">{localCase.misdemeanorNumber}</strong>{localCase.misdemeanorYear ? ` لسنة ${localCase.misdemeanorYear}` : ''}</span>
                  </>
                )}
                <span>•</span>
                <span>نوع النزاع: <strong className="text-slate-200">{localCase.type}</strong></span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end md:self-center">
            {(localCase.isInvestigationActive || (isArchivedView && (localCase.detentionRenewals?.length || 0) > 0)) && (
              <button
                onClick={() => setShowDetentionModal(true)}
                className="p-2 md:px-3 md:py-1.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 hover:text-amber-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
                title="فتح سجل وإجراءات تجديد الحبس الاحتياطي"
              >
                <Lock className="w-4 h-4 text-amber-400" />
                <span className="hidden sm:inline">جلسات تجديد الحبس</span>
                {localCase.detentionRenewals && localCase.detentionRenewals.length > 0 && (
                  <span className="bg-amber-400 text-slate-950 text-[10px] font-black px-1.5 py-0.2 rounded-full">
                    {localCase.detentionRenewals.length}
                  </span>
                )}
              </button>
            )}
            <button
              onClick={() => setShowDocsModal(true)}
              className="p-2 md:px-3 md:py-1.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 hover:text-amber-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
              title="إرفاق وإدارة مستندات القضية"
            >
              <Paperclip className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">إرفاق المستندات</span>
              {localCase.files && localCase.files.length > 0 && (
                <span className="bg-amber-400 text-slate-950 text-[10px] font-black px-1.5 py-0.2 rounded-full">
                  {localCase.files.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setShowNoteModal(true)}
              className="p-2 md:px-3 md:py-1.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 hover:text-amber-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
              title="إضافة واستعراض ملاحظات القضية"
            >
              <MessageSquare className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">ملاحظات القضية</span>
              {localCase.caseNotes && localCase.caseNotes.length > 0 && (
                <span className="bg-amber-400 text-slate-950 text-[10px] font-black px-1.5 py-0.2 rounded-full">
                  {localCase.caseNotes.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setShowReportPreview(true)}
              className="p-2 md:px-3 md:py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-600 text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
            >
              <Printer className="w-4 h-4 text-amber-500" />
              <span className="hidden md:inline">تقرير PDF</span>
            </button>
            <button
              type="button"
              onClick={handleCopyCaseDetails}
              title="نسخ بيانات القضية للحافظة"
              className="p-2 md:px-3 md:py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-600 text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
            >
              {isCopied ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span className="hidden md:inline text-emerald-300">تم النسخ</span>
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4 text-emerald-400" />
                  <span className="hidden md:inline">مشاركة</span>
                </>
              )}
            </button>
            <button
              onClick={onClose}
              className="p-2 bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500/20 rounded-xl cursor-pointer transition-all active:scale-95"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigator */}
        <div className="bg-slate-50 border-b border-slate-200/80 px-4 flex items-center overflow-x-auto gap-2 no-print flex-shrink-0">
          {[
            { id: 'overview', label: 'ملف القضية', icon: FileText },
            { id: 'sessions', label: 'الجلسات والقرارات', icon: Gavel, badge: caseSessions.length },
            ...(isExpertCase ? [{ id: 'experts', label: 'الخبراء', icon: UserCheck }] : []),
            { id: 'documents', label: 'الأوراق والمرفقات', icon: FilePlus, badge: (localCase.files || []).length },
            { id: 'financials', label: 'الماليات والأرصدة', icon: Coins },
            {
              id: 'links',
              label: (isArchivedView || linkedServiceTickets.length > 0)
                ? 'الطلبات والإعلانات والإنذارات والتذاكر'
                : 'الطلبات والإعلانات والإنذارات',
              icon: Link2,
              badge: linkedCaseRecords.length + linkedServiceTickets.length
            },
            { id: 'ai', label: 'المساعد القانوني AI', icon: Sparkles },
            ...(!shouldHideActivityLog ? [{ id: 'timeline', label: 'سجل النشاط', icon: Activity, badge: caseActivityItems.length }] : [])
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const countBadge = typeof (tab as any).badge === 'number' ? (tab as any).badge : 0;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`py-3 px-4 border-b-2 text-xs font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer transition-all ${
                  active 
                    ? 'border-amber-500 text-amber-600 bg-amber-500/5' 
                    : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/55'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-amber-500' : 'text-slate-400'}`} />
                <span>{tab.label}</span>
                {countBadge > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none ${
                    active ? 'bg-amber-500 text-slate-950' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {countBadge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Dynamic Printable Area (for standard PDF print layout) */}
        <div ref={contentScrollRef} className="flex-1 overflow-y-auto p-4 md:p-6 bg-slate-100/55">
          <PrintableReport caseData={localCase} sessions={caseSessions} />
          
          <div className="no-print h-full">
            <AnimatePresence mode="wait">
              {activeTab === 'overview' && (
                <OverviewTab 
                  localCase={localCase} 
                  caseSessions={caseSessions}
                  users={users} 
                  currentUser={currentUser}
                  clients={clients}
                  linkedCaseTasks={linkedCaseTasks}
                  isArchivedView={isArchivedView}
                  onEditArchiveMeta={onEditArchiveMeta}
                  onRestoreArchivedCase={onRestoreArchivedCase}
                  onDeleteArchivedCase={onDeleteArchivedCase}
                  onUpdate={handleUpdateCaseSynced}
                  onNavigateTab={(t) => setActiveTab(t)}
                  logAction={logAction}
                  onOpenDetentionModal={() => {
                    if (localCase.isInvestigationActive || (isArchivedView && (localCase.detentionRenewals?.length || 0) > 0)) {
                      setShowDetentionModal(true);
                    }
                  }}
                  onOpenNoteModal={() => setShowNoteModal(true)}
                />
              )}
              {activeTab === 'sessions' && (
                <SessionsTab 
                  localCase={localCase} 
                  isArchivedView={isArchivedView}
                  setLocalCase={(val) => {
                    if (typeof val === 'function') {
                      setLocalCase(prev => {
                        const next = val(prev);
                        latestCaseRef.current = next;
                        return next;
                      });
                    } else {
                      latestCaseRef.current = val;
                      setLocalCase(val);
                    }
                  }}
                  caseSessions={caseSessions}
                  users={users}
                  currentUser={currentUser}
                  onAddSession={onAddSession}
                  onUpdateSession={onUpdateSession}
                  onDeleteSession={onDeleteSession}
                  onUpdateCase={handleUpdateCaseSynced}
                  logAction={logAction}
                  onOpenDetentionModal={() => {
                    if (localCase.isInvestigationActive || (isArchivedView && (localCase.detentionRenewals?.length || 0) > 0)) {
                      setShowDetentionModal(true);
                    }
                  }}
                />
              )}
              {activeTab === 'experts' && (
                <ExpertReferralPanel
                  localCase={localCase}
                  currentUser={currentUser}
                  users={users}
                  caseSessions={caseSessions}
                  onUpdateCase={handleUpdateCaseSynced}
                  onAddSession={onAddSession}
                  onUpdateSession={onUpdateSession}
                  onDeleteSession={onDeleteSession}
                  logAction={logAction}
                />
              )}
              {activeTab === 'documents' && (
                <DocumentsTab 
                  localCase={localCase}
                  currentUser={currentUser}
                  onUpdateCase={handleUpdateCaseSynced}
                  logAction={logAction}
                  onOpenAttachModal={() => setShowDocsModal(true)}
                />
              )}
              {activeTab === 'financials' && (
                <FinancialsTab 
                  localCase={localCase}
                  onUpdateCase={handleUpdateCaseSynced}
                  logAction={logAction}
                />
              )}
              {activeTab === 'links' && (
                <CaseLinksTab
                  linkedRecords={linkedCaseRecords}
                  agendaTickets={agendaTickets}
                  serviceTickets={linkedServiceTickets}
                  currentUser={currentUser}
                  caseData={localCase}
                  onOpenRecord={(record) => {
                    savedLinksScrollTopRef.current = contentScrollRef.current?.scrollTop ?? 0;
                    setSelectedLinkedRecord({
                      id: record.id,
                      procedureType: record.procedureType
                    });
                  }}
                />
              )}
              {activeTab === 'ai' && (
                <AiAssistantTab
                  localCase={localCase}
                  caseSessions={caseSessions}
                  linkedCaseRecords={linkedCaseRecords}
                  linkedServiceTickets={linkedServiceTickets}
                  linkedCaseTasks={linkedCaseTasks}
                  currentUser={currentUser}
                />
              )}
              {!shouldHideActivityLog && activeTab === 'timeline' && (
                <TimelineTab
                  localCase={localCase}
                  activityItems={caseActivityItems}
                  users={users}
                />
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Comprehensive Case Report Modal */}
      {showReportPreview && (
        <ComprehensiveCaseReportModal
          caseData={localCase}
          clients={clients}
          users={users}
          sessions={caseSessions}
          currentUser={currentUser}
          onClose={() => setShowReportPreview(false)}
        />
      )}

      {/* Structured Detention Renewals Modal */}
      {showDetentionModal && (localCase.isInvestigationActive || (isArchivedView && (localCase.detentionRenewals?.length || 0) > 0)) && (
        <DetentionRenewalsModal
          isOpen={showDetentionModal && !!(localCase.isInvestigationActive || (isArchivedView && (localCase.detentionRenewals?.length || 0) > 0))}
          onClose={() => setShowDetentionModal(false)}
          caseData={localCase}
          onUpdateCase={handleUpdateCaseSynced}
          currentUser={currentUser}
          onUpdateSession={onUpdateSession}
          sessions={sessions}
        />
      )}

      {/* Case Documents Manager & Attachment Modal */}
      {showDocsModal && (
        <CaseDocumentsModal
          caseData={localCase}
          currentUser={currentUser}
          onClose={() => setShowDocsModal(false)}
          onUpdateCase={async (updated) => {
            latestCaseRef.current = updated;
            setLocalCase(updated);
            await onUpdateCase(updated);
          }}
          logAction={logAction}
        />
      )}

      {/* Case Note Modal */}
      {showNoteModal && (
        <CaseNoteModal
          isOpen={showNoteModal}
          caseData={localCase}
          currentUser={currentUser}
          onClose={() => setShowNoteModal(false)}
          onSaveNote={async (note, updatedCase) => {
            latestCaseRef.current = updatedCase;
            setLocalCase(updatedCase);
            await onUpdateCase(updatedCase);
            if (note) {
              await logAction('إضافة ملاحظة', `تمت إضافة ملاحظة لملف القضية: ${note.text.substring(0, 35)}...`, updatedCase);
            }
          }}
          onDeleteNote={async (noteId, updatedCase) => {
            latestCaseRef.current = updatedCase;
            setLocalCase(updatedCase);
            await onUpdateCase(updatedCase);
            await logAction('حذف ملاحظة', 'تم حذف ملاحظة من ملف القضية', updatedCase);
          }}
        />
      )}

      {/* Internal Overlay Modal for Linked Request / Announcement / Warning */}
      <CaseLinkedRequestNoticeModal
        isOpen={Boolean(selectedLinkedRecord)}
        recordId={selectedLinkedRecord?.id || null}
        procedureTypeHint={selectedLinkedRecord?.procedureType}
        caseId={localCase.id}
        records={requestsNotices}
        agendaTickets={agendaTickets}
        currentUser={currentUser}
        onClose={() => {
          const targetScroll = savedLinksScrollTopRef.current;
          setSelectedLinkedRecord(null);
          requestAnimationFrame(() => {
            if (contentScrollRef.current) {
              contentScrollRef.current.scrollTop = targetScroll;
            }
          });
        }}
        onSaveRecord={onSaveRequestNotice}
        onUpdateAttachments={onUpdateRequestNoticeAttachments}
        onSaveAgendaTicket={onSaveAgendaTicket}
        onUpdateAgendaTicketStatus={onUpdateAgendaTicketStatus}
        onDeleteAgendaTicket={onDeleteAgendaTicket}
      />

      {/* رسالة إشعار صغيرة بنجاح نسخ بيانات القضية */}
      {copySuccessToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] bg-slate-900/95 text-white px-5 py-3 rounded-2xl shadow-2xl border border-emerald-500/50 flex items-center gap-2.5 backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-200 pointer-events-none">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="text-xs md:text-sm font-bold text-slate-100">تم نسخ بيانات القضية بنجاح</span>
        </div>
      )}
    </div>
  );
}

// ======================== HELPER COMPONENTS & CONSTANTS ========================
// PartyRoleSelect and capacityOptions are imported from './PartyRoleSelect'

// ======================== SUB COMPONENT: OVERVIEW TAB ========================
function OverviewTab({ 
  localCase, 
  caseSessions = [],
  users, 
  currentUser,
  clients = [],
  linkedCaseTasks = [],
  isArchivedView = false,
  onEditArchiveMeta,
  onRestoreArchivedCase,
  onDeleteArchivedCase,
  onUpdate,
  onNavigateTab,
  logAction,
  onOpenDetentionModal,
  onOpenNoteModal
}: { 
  localCase: Case; 
  caseSessions?: HearingSession[];
  users: AppUser[]; 
  currentUser: AppUser;
  clients?: Client[];
  linkedCaseTasks?: LegalTask[];
  isArchivedView?: boolean;
  onEditArchiveMeta?: () => void;
  onRestoreArchivedCase?: () => void;
  onDeleteArchivedCase?: () => void;
  onUpdate: (val: Case) => Promise<void>;
  onNavigateTab?: (tab: string) => void;
  logAction: (act: string, det: string, caseOverride?: Case) => Promise<void>;
  onOpenDetentionModal?: () => void;
  onOpenNoteModal?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const effStage = getEffectiveStageInfo(localCase);
  const [activeFormTab, setActiveFormTab] = useState<'judicial' | 'litigants' | 'investigation'>('judicial');

  const [degree, setDegree] = useState<LitigationDegree>(localCase.degree || 'أول درجة');
  
  // Standard list of types, check if type is there
  const standardTypes = ['جنايات', 'جنائي', 'جنح', 'جنح طفل', 'جنح مرور', 'جنح مالية', 'جنح اقتصادية', 'تهرب ضريبي', 'ادارى', 'إداري', 'مخالفات', 'مدني', 'تجاري', 'تجارى', 'عمال', 'تعويضات', 'إيجارات', 'أحوال شخصية', 'صحة توقيع', 'مجلس الدولة', 'تنفيذ', 'إشكالات', 'منازعات تنفيذ'];
  const [caseType, setCaseType] = useState<string>(() => {
    if (localCase.type && standardTypes.includes(localCase.type)) return localCase.type;
    return 'أخرى';
  });
  const [customCaseType, setCustomCaseType] = useState<string>(() => {
    if (localCase.type && standardTypes.includes(localCase.type)) return '';
    return localCase.type || '';
  });

  const [officeFileNo, setOfficeFileNo] = useState(localCase.officeFileNo || '');
  const [totalCaseNumber, setTotalCaseNumber] = useState<string>(localCase.totalCaseNumber || '');
  const [administrativeNumber, setAdministrativeNumber] = useState<string>(localCase.administrativeNumber || '');
  const [administrativeYear, setAdministrativeYear] = useState<string>(localCase.administrativeYear || '');
  const [misdemeanorNumber, setMisdemeanorNumber] = useState<string>(localCase.misdemeanorNumber || '');
  const [misdemeanorYear, setMisdemeanorYear] = useState<string>(localCase.misdemeanorYear || '');
  const [court, setCourt] = useState(localCase.court || '');
  const [circuit, setCircuit] = useState(localCase.circuit || '');

  // Investigation Stage States
  const [isInvestigationActive, setIsInvestigationActive] = useState<boolean>(!!localCase.isInvestigationActive);
  const [investigationNumber, setInvestigationNumber] = useState<string>(localCase.investigationNumber || '');
  const [investigationYear, setInvestigationYear] = useState<string>(localCase.investigationYear || '2025');
  const [investigationAuthority, setInvestigationAuthority] = useState<string>(localCase.investigationAuthority || '');
  const [investigationStartDate, setInvestigationStartDate] = useState<string>(localCase.investigationStartDate || '');
  const [investigationDefendantStatus, setInvestigationDefendantStatus] = useState<string>(localCase.investigationDefendantStatus || 'محبوس احتياطياً');
  const [investigationNotes, setInvestigationNotes] = useState<string>(localCase.investigationNotes || '');
  const [detentionRenewals, setDetentionRenewals] = useState<DetentionRenewalRecord[]>(localCase.detentionRenewals || []);
  const [investigationProcedures, setInvestigationProcedures] = useState<InvestigationProcedure[]>(localCase.investigationProcedures || []);

  const hasScSecondInit = !!(localCase.stateCouncilSessions?.second?.commissioners?.date || localCase.stateCouncilSessions?.second?.commissioners?.circuit || localCase.stateCouncilSessions?.second?.commissioners?.venue || localCase.stateCouncilSessions?.second?.court?.date || localCase.stateCouncilSessions?.second?.court?.circuit || localCase.stateCouncilSessions?.second?.court?.venue);
  const hasScSupremeInit = !!(localCase.stateCouncilSessions?.supreme?.commissioners?.date || localCase.stateCouncilSessions?.supreme?.commissioners?.circuit || localCase.stateCouncilSessions?.supreme?.commissioners?.venue || localCase.stateCouncilSessions?.supreme?.court?.date || localCase.stateCouncilSessions?.supreme?.court?.circuit || localCase.stateCouncilSessions?.supreme?.court?.venue);
  const [showAppealSection, setShowAppealSection] = useState(
    !!(localCase.courtSecondInstance || localCase.caseNumberSecondInstance || hasScSecondInit || localCase.degree === 'استئناف' || localCase.degree === 'نقض')
  );
  const [showCassationSection, setShowCassationSection] = useState(
    !!(localCase.courtCassation || localCase.cassationNumber || hasScSupremeInit || localCase.degree === 'نقض')
  );

  const [court1st, setCourt1st] = useState(localCase.courtFirstInstance || '');
  const [venue1st, setVenue1st] = useState(localCase.venueFirstInstance || '');
  const [circuit1st, setCircuit1st] = useState(localCase.circuitFirstInstance || '');
  const [caseNo1st, setCaseNo1st] = useState(localCase.caseNumberFirstInstance || '');
  const [caseYear1st, setCaseYear1st] = useState(localCase.caseYearFirstInstance || '');

  const [court2nd, setCourt2nd] = useState(localCase.courtSecondInstance || '');
  const [venue2nd, setVenue2nd] = useState(localCase.venueSecondInstance || '');
  const [circuit2nd, setCircuit2nd] = useState(localCase.circuitSecondInstance || '');
  const [caseNo2nd, setCaseNo2nd] = useState(localCase.caseNumberSecondInstance || '');
  const [caseYear2nd, setCaseYear2nd] = useState(localCase.caseYearSecondInstance || '');

  const [courtCass, setCourtCass] = useState(localCase.courtCassation || '');
  const [venueCass, setVenueCass] = useState(localCase.venueCassation || '');
  const [circuitCass, setCircuitCass] = useState(localCase.circuitCassation || '');
  const [cassationNumber, setCassationNumber] = useState(localCase.cassationNumber || '');
  const [cassationYear, setCassationYear] = useState(localCase.cassationYear || '');

  // First Instance Follow-up & Next Hearing (مستقلة لمرحلة أول درجة)
  const hasExplicit1st = localCase.nextHearingDate1st !== undefined || localCase.status1st !== undefined || localCase.noHearingSpecified1st !== undefined;
  const isInitNoHearing1st = hasExplicit1st 
    ? (!localCase.nextHearingDate1st || !!localCase.noHearingSpecified1st)
    : (!localCase.nextHearingDate || !!localCase.noUpcomingHearing);
  const [noHearingSpecified1st, setNoHearingSpecified1st] = useState<boolean>(isInitNoHearing1st);
  const [nextHearing1st, setNextHearing1st] = useState(isInitNoHearing1st ? '' : (localCase.nextHearingDate1st || localCase.nextHearingDate || ''));
  const [nextHearingTime1st, setNextHearingTime1st] = useState(isInitNoHearing1st ? '09:00' : (localCase.nextHearingTime1st || localCase.nextHearingTime || '09:00'));
  const [status1st, setStatus1st] = useState(localCase.status1st || (localCase.degree === 'أول درجة' ? localCase.status : '') || 'متداولة بجلسات المحكمة');
  const [enforcementNo1st, setEnforcementNo1st] = useState(localCase.enforcementNo1st || (localCase.degree === 'أول درجة' ? (localCase.enforcementNumber || '') : ''));

  // Appeal Follow-up & Next Hearing (مستقلة لمرحلة الاستئناف)
  const isInitNoHearing2nd = !localCase.nextHearingDate2nd || !!localCase.noHearingSpecified2nd;
  const [noHearingSpecified2nd, setNoHearingSpecified2nd] = useState<boolean>(isInitNoHearing2nd);
  const [nextHearing2nd, setNextHearing2nd] = useState(isInitNoHearing2nd ? '' : (localCase.nextHearingDate2nd || (localCase.degree === 'استئناف' ? (localCase.nextHearingDate || '') : '')));
  const [nextHearingTime2nd, setNextHearingTime2nd] = useState(isInitNoHearing2nd ? '09:00' : (localCase.nextHearingTime2nd || (localCase.degree === 'استئناف' ? (localCase.nextHearingTime || '09:00') : '09:00')));
  const [status2nd, setStatus2nd] = useState(localCase.status2nd || (localCase.degree === 'استئناف' ? localCase.status : '') || 'متداولة بجلسات المحكمة');
  const [enforcementNo2nd, setEnforcementNo2nd] = useState(localCase.enforcementNo2nd || (localCase.degree === 'استئناف' ? (localCase.enforcementNumber || '') : ''));

  // Cassation Follow-up & Next Hearing (مستقلة لمرحلة الطعن بالنقض)
  const isInitNoHearingCass = !localCase.nextHearingDateCassation || !!localCase.noHearingSpecifiedCassation;
  const [noHearingSpecifiedCass, setNoHearingSpecifiedCass] = useState<boolean>(isInitNoHearingCass);
  const [nextHearingCass, setNextHearingCass] = useState(isInitNoHearingCass ? '' : (localCase.nextHearingDateCassation || (localCase.degree === 'نقض' ? (localCase.nextHearingDate || '') : '')));
  const [nextHearingTimeCass, setNextHearingTimeCass] = useState(isInitNoHearingCass ? '09:00' : (localCase.nextHearingTimeCassation || (localCase.degree === 'نقض' ? (localCase.nextHearingTime || '09:00') : '09:00')));
  const [statusCass, setStatusCass] = useState(localCase.statusCassation || (localCase.degree === 'نقض' ? localCase.status : '') || 'متداولة بجلسات المحكمة');
  const [enforcementNoCass, setEnforcementNoCass] = useState(localCase.enforcementNoCassation || (localCase.degree === 'نقض' ? (localCase.enforcementNumber || '') : ''));

  const [noHearingSpecified, setNoHearingSpecified] = useState<boolean>(!localCase.nextHearingDate || !!localCase.noUpcomingHearing);
  const [nextHearing, setNextHearing] = useState(localCase.nextHearingDate || '');
  const [nextHearingTime, setNextHearingTime] = useState(localCase.nextHearingTime || '');
  const [status, setStatus] = useState(localCase.status || '');
  const [enforcementNo, setEnforcementNo] = useState(localCase.enforcementNumber || '');
  const [prosecutor, setProsecutor] = useState(localCase.prosecutorName || '');
  const [caseSubject, setCaseSubject] = useState(localCase.subject || '');
  const [notes, setNotes] = useState(localCase.notes || '');
  const [assignedLawyerId, setAssignedLawyerId] = useState(localCase.assignedLawyerId || '');
  const [courtBench, setCourtBench] = useState((localCase as any).courtBench || '');

  // State Council Dual Session Tracks across all 3 litigation stages (خاص بقضايا مجلس الدولة فقط)
  const initScFirst = localCase.type === 'مجلس الدولة' ? getStateCouncilStageTracks(localCase, 'first') : undefined;
  const initScSecond = localCase.type === 'مجلس الدولة' ? getStateCouncilStageTracks(localCase, 'second') : undefined;
  const initScSupreme = localCase.type === 'مجلس الدولة' ? getStateCouncilStageTracks(localCase, 'supreme') : undefined;

  const [sc1Enabled, setSc1Enabled] = useState<boolean>(!!(
    (localCase.type === 'مجلس الدولة' && ((localCase.caseNumberFirstInstance && localCase.caseNumberFirstInstance !== 'قيد القيد') || (localCase.caseYearFirstInstance && localCase.courtFirstInstance === 'المحاكم الإدارية'))) ||
    initScFirst?.commissioners?.date || initScFirst?.commissioners?.circuit || initScFirst?.commissioners?.venue ||
    initScFirst?.court?.date || initScFirst?.court?.circuit || initScFirst?.court?.venue
  ));
  const [sc2Enabled, setSc2Enabled] = useState<boolean>(!!(
    (localCase.type === 'مجلس الدولة' && (localCase.caseNumberSecondInstance || localCase.caseYearSecondInstance)) ||
    initScSecond?.commissioners?.date || initScSecond?.commissioners?.circuit || initScSecond?.commissioners?.venue ||
    initScSecond?.court?.date || initScSecond?.court?.circuit || initScSecond?.court?.venue
  ));
  const [sc3Enabled, setSc3Enabled] = useState<boolean>(!!(
    (localCase.type === 'مجلس الدولة' && (localCase.cassationNumber || localCase.cassationYear)) ||
    initScSupreme?.commissioners?.date || initScSupreme?.commissioners?.circuit || initScSupreme?.commissioners?.venue ||
    initScSupreme?.court?.date || initScSupreme?.court?.circuit || initScSupreme?.court?.venue
  ));

  // Stage 1: أول درجة
  const [scCommDate, setScCommDate] = useState(initScFirst?.commissioners?.date || '');
  const [scCommTime, setScCommTime] = useState(initScFirst?.commissioners?.time || '09:00');
  const [scCommCircuit, setScCommCircuit] = useState(initScFirst?.commissioners?.circuit || '');
  const [scCommVenue, setScCommVenue] = useState(initScFirst?.commissioners?.venue || '');

  const [scCourtDate, setScCourtDate] = useState(initScFirst?.court?.date || '');
  const [scCourtTime, setScCourtTime] = useState(initScFirst?.court?.time || '09:00');
  const [scCourtCircuit, setScCourtCircuit] = useState(initScFirst?.court?.circuit || '');
  const [scCourtVenue, setScCourtVenue] = useState(initScFirst?.court?.venue || '');

  // Stage 2: ثاني درجة
  const [sc2CommDate, setSc2CommDate] = useState(initScSecond?.commissioners?.date || '');
  const [sc2CommTime, setSc2CommTime] = useState(initScSecond?.commissioners?.time || '09:00');
  const [sc2CommCircuit, setSc2CommCircuit] = useState(initScSecond?.commissioners?.circuit || '');
  const [sc2CommVenue, setSc2CommVenue] = useState(initScSecond?.commissioners?.venue || '');

  const [sc2CourtDate, setSc2CourtDate] = useState(initScSecond?.court?.date || '');
  const [sc2CourtTime, setSc2CourtTime] = useState(initScSecond?.court?.time || '09:00');
  const [sc2CourtCircuit, setSc2CourtCircuit] = useState(initScSecond?.court?.circuit || '');
  const [sc2CourtVenue, setSc2CourtVenue] = useState(initScSecond?.court?.venue || '');

  // Stage 3: الطعن أمام المحكمة الإدارية العليا
  const [sc3CommDate, setSc3CommDate] = useState(initScSupreme?.commissioners?.date || '');
  const [sc3CommTime, setSc3CommTime] = useState(initScSupreme?.commissioners?.time || '09:00');
  const [sc3CommCircuit, setSc3CommCircuit] = useState(initScSupreme?.commissioners?.circuit || '');
  const [sc3CommVenue, setSc3CommVenue] = useState(initScSupreme?.commissioners?.venue || '');

  const [sc3CourtDate, setSc3CourtDate] = useState(initScSupreme?.court?.date || '');
  const [sc3CourtTime, setSc3CourtTime] = useState(initScSupreme?.court?.time || '09:00');
  const [sc3CourtCircuit, setSc3CourtCircuit] = useState(initScSupreme?.court?.circuit || '');
  const [sc3CourtVenue, setSc3CourtVenue] = useState(initScSupreme?.court?.venue || '');

  const [formClients, setFormClients] = useState<CaseClient[]>(() => {
    if (localCase.clientsList && localCase.clientsList.length > 0) {
      return localCase.clientsList;
    }
    return [{
      id: localCase.clientId || `client-${Date.now()}`,
      name: localCase.clientName || '',
      role: 'موكل/مدعي'
    }];
  });

  const [formOpponents, setFormOpponents] = useState<Opponent[]>(() => {
    if (localCase.opponentsList && localCase.opponentsList.length > 0) {
      return localCase.opponentsList;
    }
    if (localCase.opponent) {
      return [localCase.opponent];
    }
    return [{
      id: `opp-${Date.now()}`,
      name: '',
      role: 'مدعى عليه',
      address: '',
      lawyer: '',
      phone: ''
    }];
  });

  // Keep state updated if localCase changes
  useEffect(() => {
    if (!editing) {
      setDegree(localCase.degree || 'أول درجة');
      if (localCase.type && standardTypes.includes(localCase.type)) {
        setCaseType(localCase.type);
        setCustomCaseType('');
      } else {
        setCaseType('أخرى');
        setCustomCaseType(localCase.type || '');
      }
      setOfficeFileNo(localCase.officeFileNo || '');
      setCourt(localCase.court || '');
      setCircuit(localCase.circuit || '');
      const hasScSecond = !!(localCase.stateCouncilSessions?.second?.commissioners?.date || localCase.stateCouncilSessions?.second?.commissioners?.circuit || localCase.stateCouncilSessions?.second?.commissioners?.venue || localCase.stateCouncilSessions?.second?.court?.date || localCase.stateCouncilSessions?.second?.court?.circuit || localCase.stateCouncilSessions?.second?.court?.venue);
      const hasScSupreme = !!(localCase.stateCouncilSessions?.supreme?.commissioners?.date || localCase.stateCouncilSessions?.supreme?.commissioners?.circuit || localCase.stateCouncilSessions?.supreme?.commissioners?.venue || localCase.stateCouncilSessions?.supreme?.court?.date || localCase.stateCouncilSessions?.supreme?.court?.circuit || localCase.stateCouncilSessions?.supreme?.court?.venue);
      setShowAppealSection(!!(localCase.courtSecondInstance || localCase.caseNumberSecondInstance || hasScSecond || localCase.degree === 'استئناف' || localCase.degree === 'نقض'));
      setShowCassationSection(!!(localCase.courtCassation || localCase.cassationNumber || hasScSupreme || localCase.degree === 'نقض'));
      setCourt1st(localCase.courtFirstInstance || '');
      setVenue1st(localCase.venueFirstInstance || '');
      setCircuit1st(localCase.circuitFirstInstance || '');
      setCaseNo1st(localCase.caseNumberFirstInstance || '');
      setCaseYear1st(localCase.caseYearFirstInstance || '');
      setTotalCaseNumber(localCase.totalCaseNumber || '');
      setAdministrativeNumber(localCase.administrativeNumber || '');
      setAdministrativeYear(localCase.administrativeYear || '');
      setMisdemeanorNumber(localCase.misdemeanorNumber || '');
      setMisdemeanorYear(localCase.misdemeanorYear || '');
      setCourt2nd(localCase.courtSecondInstance || '');
      setVenue2nd(localCase.venueSecondInstance || '');
      setCircuit2nd(localCase.circuitSecondInstance || '');
      setCaseNo2nd(localCase.caseNumberSecondInstance || '');
      setCaseYear2nd(localCase.caseYearSecondInstance || '');
      setCourtCass(localCase.courtCassation || '');
      setVenueCass(localCase.venueCassation || '');
      setCircuitCass(localCase.circuitCassation || '');
      setCassationNumber(localCase.cassationNumber || '');
      setCassationYear(localCase.cassationYear || '');
      // 1. First Instance Follow-up & Next Hearing (مستقلة لمرحلة أول درجة)
      const hasExplicit1st = localCase.nextHearingDate1st !== undefined || localCase.status1st !== undefined || localCase.noHearingSpecified1st !== undefined;
      const isInitNoHearing1st = hasExplicit1st 
        ? (!localCase.nextHearingDate1st || !!localCase.noHearingSpecified1st)
        : (!localCase.nextHearingDate || !!localCase.noUpcomingHearing);
      setNoHearingSpecified1st(isInitNoHearing1st);
      setNextHearing1st(isInitNoHearing1st ? '' : (localCase.nextHearingDate1st || localCase.nextHearingDate || ''));
      setNextHearingTime1st(isInitNoHearing1st ? '09:00' : (localCase.nextHearingTime1st || localCase.nextHearingTime || '09:00'));
      setStatus1st(localCase.status1st || (localCase.degree === 'أول درجة' ? localCase.status : '') || 'متداولة بجلسات المحكمة');
      setEnforcementNo1st(localCase.enforcementNo1st || (localCase.degree === 'أول درجة' ? (localCase.enforcementNumber || '') : ''));

      // 2. Appeal Follow-up & Next Hearing (مستقلة لمرحلة الاستئناف)
      const isInitNoHearing2nd = !localCase.nextHearingDate2nd || !!localCase.noHearingSpecified2nd;
      setNoHearingSpecified2nd(isInitNoHearing2nd);
      setNextHearing2nd(isInitNoHearing2nd ? '' : (localCase.nextHearingDate2nd || (localCase.degree === 'استئناف' ? (localCase.nextHearingDate || '') : '')));
      setNextHearingTime2nd(isInitNoHearing2nd ? '09:00' : (localCase.nextHearingTime2nd || (localCase.degree === 'استئناف' ? (localCase.nextHearingTime || '09:00') : '09:00')));
      setStatus2nd(localCase.status2nd || (localCase.degree === 'استئناف' ? localCase.status : '') || 'متداولة بجلسات المحكمة');
      setEnforcementNo2nd(localCase.enforcementNo2nd || (localCase.degree === 'استئناف' ? (localCase.enforcementNumber || '') : ''));

      // 3. Cassation Follow-up & Next Hearing (مستقلة لمرحلة الطعن بالنقض)
      const isInitNoHearingCass = !localCase.nextHearingDateCassation || !!localCase.noHearingSpecifiedCassation;
      setNoHearingSpecifiedCass(isInitNoHearingCass);
      setNextHearingCass(isInitNoHearingCass ? '' : (localCase.nextHearingDateCassation || (localCase.degree === 'نقض' ? (localCase.nextHearingDate || '') : '')));
      setNextHearingTimeCass(isInitNoHearingCass ? '09:00' : (localCase.nextHearingTimeCassation || (localCase.degree === 'نقض' ? (localCase.nextHearingTime || '09:00') : '09:00')));
      setStatusCass(localCase.statusCassation || (localCase.degree === 'نقض' ? localCase.status : '') || 'متداولة بجلسات المحكمة');
      setEnforcementNoCass(localCase.enforcementNoCassation || (localCase.degree === 'نقض' ? (localCase.enforcementNumber || '') : ''));

      const isNoHearing = !localCase.nextHearingDate || !!localCase.noUpcomingHearing;
      setNoHearingSpecified(isNoHearing);
      setNextHearing(isNoHearing ? '' : (localCase.nextHearingDate || ''));
      setNextHearingTime(isNoHearing ? '09:00' : (localCase.nextHearingTime || ''));
      setStatus(localCase.status || '');
      setEnforcementNo(localCase.enforcementNumber || '');
      setProsecutor(localCase.prosecutorName || '');
      setCaseSubject(localCase.subject || '');
      setNotes(localCase.notes || '');
      setAssignedLawyerId(localCase.assignedLawyerId || '');
      setCourtBench((localCase as any).courtBench || '');

      const scFirst = localCase.type === 'مجلس الدولة' ? getStateCouncilStageTracks(localCase, 'first') : undefined;
      const scSecond = localCase.type === 'مجلس الدولة' ? getStateCouncilStageTracks(localCase, 'second') : undefined;
      const scSupreme = localCase.type === 'مجلس الدولة' ? getStateCouncilStageTracks(localCase, 'supreme') : undefined;

      setSc1Enabled(!!(
        (localCase.type === 'مجلس الدولة' && ((localCase.caseNumberFirstInstance && localCase.caseNumberFirstInstance !== 'قيد القيد') || (localCase.caseYearFirstInstance && localCase.courtFirstInstance === 'المحاكم الإدارية'))) ||
        scFirst?.commissioners?.date || scFirst?.commissioners?.circuit || scFirst?.commissioners?.venue ||
        scFirst?.court?.date || scFirst?.court?.circuit || scFirst?.court?.venue
      ));
      setSc2Enabled(!!(
        (localCase.type === 'مجلس الدولة' && (localCase.caseNumberSecondInstance || localCase.caseYearSecondInstance)) ||
        scSecond?.commissioners?.date || scSecond?.commissioners?.circuit || scSecond?.commissioners?.venue ||
        scSecond?.court?.date || scSecond?.court?.circuit || scSecond?.court?.venue
      ));
      setSc3Enabled(!!(
        (localCase.type === 'مجلس الدولة' && (localCase.cassationNumber || localCase.cassationYear)) ||
        scSupreme?.commissioners?.date || scSupreme?.commissioners?.circuit || scSupreme?.commissioners?.venue ||
        scSupreme?.court?.date || scSupreme?.court?.circuit || scSupreme?.court?.venue
      ));

      setScCommDate(scFirst?.commissioners?.date || '');
      setScCommTime(scFirst?.commissioners?.time || '09:00');
      setScCommCircuit(scFirst?.commissioners?.circuit || '');
      setScCommVenue(scFirst?.commissioners?.venue || '');
      setScCourtDate(scFirst?.court?.date || '');
      setScCourtTime(scFirst?.court?.time || '09:00');
      setScCourtCircuit(scFirst?.court?.circuit || '');
      setScCourtVenue(scFirst?.court?.venue || '');

      setSc2CommDate(scSecond?.commissioners?.date || '');
      setSc2CommTime(scSecond?.commissioners?.time || '09:00');
      setSc2CommCircuit(scSecond?.commissioners?.circuit || '');
      setSc2CommVenue(scSecond?.commissioners?.venue || '');
      setSc2CourtDate(scSecond?.court?.date || '');
      setSc2CourtTime(scSecond?.court?.time || '09:00');
      setSc2CourtCircuit(scSecond?.court?.circuit || '');
      setSc2CourtVenue(scSecond?.court?.venue || '');

      setSc3CommDate(scSupreme?.commissioners?.date || '');
      setSc3CommTime(scSupreme?.commissioners?.time || '09:00');
      setSc3CommCircuit(scSupreme?.commissioners?.circuit || '');
      setSc3CommVenue(scSupreme?.commissioners?.venue || '');
      setSc3CourtDate(scSupreme?.court?.date || '');
      setSc3CourtTime(scSupreme?.court?.time || '09:00');
      setSc3CourtCircuit(scSupreme?.court?.circuit || '');
      setSc3CourtVenue(scSupreme?.court?.venue || '');

      setIsInvestigationActive(!!localCase.isInvestigationActive);
      setInvestigationNumber(localCase.investigationNumber || '');
      setInvestigationYear(localCase.investigationYear || '2025');
      setInvestigationAuthority(localCase.investigationAuthority || '');
      setInvestigationStartDate(localCase.investigationStartDate || '');
      setInvestigationDefendantStatus(localCase.investigationDefendantStatus || 'محبوس احتياطياً');
      setInvestigationNotes(localCase.investigationNotes || '');
      setDetentionRenewals(localCase.detentionRenewals || []);
      setInvestigationProcedures(localCase.investigationProcedures || []);
      
      if (localCase.clientsList && localCase.clientsList.length > 0) {
        setFormClients(localCase.clientsList);
      } else {
        setFormClients([{
          id: localCase.clientId || `client-${Date.now()}`,
          name: localCase.clientName || '',
          role: 'موكل/مدعي'
        }]);
      }

      if (localCase.opponentsList && localCase.opponentsList.length > 0) {
        setFormOpponents(localCase.opponentsList);
      } else if (localCase.opponent) {
        setFormOpponents([localCase.opponent]);
      } else {
        setFormOpponents([{
          id: `opp-${Date.now()}`,
          name: '',
          role: 'مدعى عليه',
          address: '',
          lawyer: '',
          phone: ''
        }]);
      }
    }
  }, [localCase, editing]);

  // Inline quick note state for Comprehensive Case File
  const [inlineNoteText, setInlineNoteText] = useState('');
  const [isSavingInlineNote, setIsSavingInlineNote] = useState(false);
  const [inlineNoteSuccess, setInlineNoteSuccess] = useState(false);

  const handleSaveInlineNote = async () => {
    const clean = inlineNoteText.trim();
    if (!clean || isSavingInlineNote) return;

    setIsSavingInlineNote(true);
    try {
      const nowISO = new Date().toISOString();
      const formattedDT = new Intl.DateTimeFormat('ar-EG', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }).format(new Date());

      const newNote: CaseNote = {
        id: `note_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        text: clean,
        createdAt: nowISO,
        createdAtFormatted: formattedDT,
        createdBy: currentUser.fullName || currentUser.username,
        userId: currentUser.id,
        userRole: currentUser.title || currentUser.role
      };

      const currentCaseNotes = localCase.caseNotes || [];
      const updatedCase: Case = {
        ...localCase,
        caseNotes: [newNote, ...currentCaseNotes]
      };

      await onUpdate(updatedCase);
      if (logAction) {
        await logAction('إضافة ملاحظة', `تمت إضافة ملاحظة لملف القضية: ${clean.substring(0, 35)}...`, updatedCase);
      }
      setInlineNoteText('');
      setInlineNoteSuccess(true);
      setTimeout(() => setInlineNoteSuccess(false), 4000);
    } catch (e) {
      console.error('Error saving inline note:', e);
    } finally {
      setIsSavingInlineNote(false);
    }
  };

  const addFormClient = () => {
    setFormClients([...formClients, { id: `client-${Date.now()}-${Math.random()}`, name: '', role: 'موكل/مدعي' }]);
  };
  const removeFormClient = (index: number) => {
    setFormClients(formClients.filter((_, idx) => idx !== index));
  };
  const updateFormClient = (index: number, fields: Partial<CaseClient>) => {
    setFormClients(formClients.map((cl, idx) => idx === index ? { ...cl, ...fields } : cl));
  };

  const addFormOpponent = () => {
    setFormOpponents([...formOpponents, { id: `opp-${Date.now()}-${Math.random()}`, name: '', role: 'مدعى عليه', address: '', lawyer: '', phone: '' }]);
  };
  const removeFormOpponent = (index: number) => {
    setFormOpponents(formOpponents.filter((_, idx) => idx !== index));
  };
  const updateFormOpponent = (index: number, fields: Partial<Opponent>) => {
    setFormOpponents(formOpponents.map((opp, idx) => idx === index ? { ...opp, ...fields } : opp));
  };

  const handleSave = async () => {
    if (!caseNo1st.trim()) {
      setActiveFormTab('judicial');
      alert(caseType === 'مجلس الدولة' ? 'يرجى كتابة رقم الدعوى للتمكن من الحفظ.' : 'يرجى كتابة رقم القضية في مرحلة أول درجة للتمكن من الحفظ.');
      return;
    }
    if (!caseYear1st.trim()) {
      setActiveFormTab('judicial');
      alert(caseType === 'مجلس الدولة' ? 'يرجى كتابة السنة القضائية للدعوى للتمكن من الحفظ.' : 'يرجى كتابة سنة القضية في مرحلة أول درجة للتمكن من الحفظ.');
      return;
    }

    const activeClients = (formClients || []).filter(cl => cl && cl.name && cl.name.trim() !== '');
    if (activeClients.length === 0) {
      setActiveFormTab('litigants');
      alert('يرجى إضافة واسم موكل واحد على الأقل للمتابعة.');
      return;
    }
    for (let idx = 0; idx < (formClients || []).length; idx++) {
      if (!formClients[idx]?.name || !formClients[idx].name.trim()) {
        setActiveFormTab('litigants');
        alert(`يرجى كتابة الاسم الكامل للموكل رقم ${idx + 1}.`);
        return;
      }
      if (!formClients[idx]?.role || !formClients[idx].role.trim()) {
        setActiveFormTab('litigants');
        alert(`يرجى تحديد صفة الموكل رقم ${idx + 1} بالدعوى.`);
        return;
      }
    }
    
    const activeOpponents = (formOpponents || []).filter(opp => opp && opp.name && opp.name.trim() !== '');
    if (activeOpponents.length === 0) {
      setActiveFormTab('litigants');
      alert('يرجى إضافة واسم خصم واحد على الأقل للمتابعة.');
      return;
    }
    for (let idx = 0; idx < (formOpponents || []).length; idx++) {
      if (!formOpponents[idx]?.name || !formOpponents[idx].name.trim()) {
        setActiveFormTab('litigants');
        alert(`يرجى كتابة اسم الخصم رقم ${idx + 1}.`);
        return;
      }
      if (!formOpponents[idx].role || !formOpponents[idx].role.trim()) {
        setActiveFormTab('litigants');
        alert(`يرجى تحديد صفة الخصم رقم ${idx + 1} بالدعوى.`);
        return;
      }
    }

    const firstClient = activeClients[0];
    const firstOpponent = activeOpponents[0];

    const actualCaseType = caseType === 'أخرى' && customCaseType ? customCaseType : caseType;

    const buildStageTracks = (
      stage: StateCouncilStageKey,
      cDate: string,
      cTime: string,
      cCircuit: string,
      cVenue: string,
      kDate: string,
      kTime: string,
      kCircuit: string,
      kVenue: string
    ) => {
      const existingStage = getStateCouncilStageTracks(localCase, stage);
      const commDateTrim = cDate.trim();
      const commCircuitTrim = cCircuit.trim();
      const commVenueTrim = cVenue.trim();
      const courtDateTrim = kDate.trim();
      const courtCircuitTrim = kCircuit.trim();
      const courtVenueTrim = kVenue.trim();
      const hasCommData = !!(commDateTrim || commCircuitTrim || commVenueTrim);
      const hasCourtData = !!(courtDateTrim || courtCircuitTrim || courtVenueTrim);
      if (!hasCommData && !hasCourtData) return undefined;
      const tracks: { commissioners?: StateCouncilTrackSessionData; court?: StateCouncilTrackSessionData } = {};
      if (hasCommData) {
        tracks.commissioners = {
          ...(commDateTrim ? { date: commDateTrim, time: cTime || '09:00' } : {}),
          ...(commCircuitTrim ? { circuit: commCircuitTrim } : {}),
          ...(commVenueTrim ? { venue: commVenueTrim } : {}),
          ...(commDateTrim ? {
            sessionId: existingStage?.commissioners?.sessionId || getStateCouncilAutoSessionId(localCase.id, stage, 'commissioners')
          } : {})
        };
      }
      if (hasCourtData) {
        tracks.court = {
          ...(courtDateTrim ? { date: courtDateTrim, time: kTime || '09:00' } : {}),
          ...(courtCircuitTrim ? { circuit: courtCircuitTrim } : {}),
          ...(courtVenueTrim ? { venue: courtVenueTrim } : {}),
          ...(courtDateTrim ? {
            sessionId: existingStage?.court?.sessionId || getStateCouncilAutoSessionId(localCase.id, stage, 'court')
          } : {})
        };
      }
      return tracks;
    };

    const isSC = actualCaseType === 'مجلس الدولة';

    const scStage1Preview = isSC && sc1Enabled
      ? buildStageTracks('first', scCommDate, scCommTime, scCommCircuit, scCommVenue, scCourtDate, scCourtTime, scCourtCircuit, scCourtVenue)
      : undefined;
    const scStage2Preview = isSC && sc2Enabled
      ? buildStageTracks('second', sc2CommDate, sc2CommTime, sc2CommCircuit, sc2CommVenue, sc2CourtDate, sc2CourtTime, sc2CourtCircuit, sc2CourtVenue)
      : undefined;
    const scStage3Preview = isSC && sc3Enabled
      ? buildStageTracks('supreme', sc3CommDate, sc3CommTime, sc3CommCircuit, sc3CommVenue, sc3CourtDate, sc3CourtTime, sc3CourtCircuit, sc3CourtVenue)
      : undefined;

    const previewScSessions: Case['stateCouncilSessions'] | undefined = isSC && (scStage1Preview || scStage2Preview || scStage3Preview)
      ? {
          ...(scStage1Preview?.commissioners ? { commissioners: scStage1Preview.commissioners } : {}),
          ...(scStage1Preview?.court ? { court: scStage1Preview.court } : {}),
          ...(scStage1Preview ? { first: scStage1Preview } : {}),
          ...(scStage2Preview ? { second: scStage2Preview } : {}),
          ...(scStage3Preview ? { supreme: scStage3Preview } : {})
        }
      : undefined;

    const autoDegree = computeCaseDegree(
      {
        type: actualCaseType,
        caseNumberSecondInstance: isSC ? (sc2Enabled ? (caseNo2nd.trim() || undefined) : undefined) : caseNo2nd,
        courtSecondInstance: isSC ? (sc2Enabled && (scStage2Preview || caseNo2nd.trim() || caseYear2nd.trim()) ? 'محكمة القضاء الإداري' : undefined) : court2nd,
        cassationNumber: isSC ? (sc3Enabled ? (cassationNumber.trim() || undefined) : undefined) : cassationNumber,
        courtCassation: isSC ? (sc3Enabled && (scStage3Preview || cassationNumber.trim() || cassationYear.trim()) ? 'المحكمة الإدارية العليا' : undefined) : courtCass,
        isInvestigationActive: isSC ? false : isInvestigationActive,
        investigationNumber: isSC ? undefined : investigationNumber,
        stateCouncilSessions: previewScSessions
      },
      isSC ? false : showAppealSection,
      isSC ? false : showCassationSection
    );

    let primaryCourt = court;
    let primaryCircuit = circuit;

    if (isSC) {
      if (autoDegree === 'نقض') {
        primaryCourt = 'المحكمة الإدارية العليا';
        primaryCircuit = sc3CourtCircuit.trim() || sc3CommCircuit.trim() || 'دائرة المحكمة الإدارية العليا';
      } else if (autoDegree === 'استئناف') {
        primaryCourt = 'محكمة القضاء الإداري';
        primaryCircuit = sc2CourtCircuit.trim() || sc2CommCircuit.trim() || 'دائرة القضاء الإداري';
      } else {
        primaryCourt = 'المحاكم الإدارية';
        primaryCircuit = scCourtCircuit.trim() || scCommCircuit.trim() || 'الدائرة المختصة';
      }
    } else if (autoDegree === 'نقض') {
      primaryCourt = courtCass || 'محكمة النقض';
      primaryCircuit = circuitCass || 'دائرة النقض';
    } else if (autoDegree === 'استئناف') {
      primaryCourt = court2nd || 'محكمة الاستئناف';
      primaryCircuit = circuit2nd || 'دائرة الاستئناف';
    } else if (autoDegree === 'تحقيق') {
      primaryCourt = investigationAuthority || court1st || 'جهة التحقيق / النيابة العامة';
      primaryCircuit = 'غرفة المشورة / النيابة';
    } else {
      primaryCourt = court1st || court || 'محكمة أول درجة';
      primaryCircuit = circuit1st || circuit || 'الدائرة المختصة';
    }

    // Resolve stage-specific next hearing & status values (skip duplicate stage hearing dates for مجلس الدولة)
    const finalNextHearing1st = isSC ? undefined : (noHearingSpecified1st ? undefined : (nextHearing1st ? nextHearing1st.trim() : undefined));
    const finalNextHearingTime1st = isSC ? undefined : (noHearingSpecified1st ? undefined : (nextHearingTime1st || undefined));
    const finalStatus1st = status1st || undefined;
    const finalEnforcementNo1st = enforcementNo1st ? enforcementNo1st.trim() : undefined;

    const finalNextHearing2nd = isSC ? undefined : (noHearingSpecified2nd ? undefined : (nextHearing2nd ? nextHearing2nd.trim() : undefined));
    const finalNextHearingTime2nd = isSC ? undefined : (noHearingSpecified2nd ? undefined : (nextHearingTime2nd || undefined));
    const finalStatus2nd = isSC ? undefined : (status2nd || undefined);
    const finalEnforcementNo2nd = isSC ? undefined : (enforcementNo2nd ? enforcementNo2nd.trim() : undefined);

    const finalNextHearingCass = isSC ? undefined : (noHearingSpecifiedCass ? undefined : (nextHearingCass ? nextHearingCass.trim() : undefined));
    const finalNextHearingTimeCass = isSC ? undefined : (noHearingSpecifiedCass ? undefined : (nextHearingTimeCass || undefined));
    const finalStatusCass = isSC ? undefined : (statusCass || undefined);
    const finalEnforcementNoCass = isSC ? undefined : (enforcementNoCass ? enforcementNoCass.trim() : undefined);

    // Determine top-level active hearing date and status according to active litigation degree
    let activeNextHearing = finalNextHearing1st;
    let activeNextHearingTime = finalNextHearingTime1st;
    let activeNoHearing = isSC ? false : noHearingSpecified1st;
    let activeStatus = finalStatus1st || 'متداولة بجلسات المحكمة';
    let activeEnforcementNo = finalEnforcementNo1st;

    if (!isSC) {
      if (autoDegree === 'نقض') {
        activeNextHearing = finalNextHearingCass !== undefined ? finalNextHearingCass : (finalNextHearing2nd !== undefined ? finalNextHearing2nd : finalNextHearing1st);
        activeNextHearingTime = finalNextHearingCass !== undefined ? finalNextHearingTimeCass : (finalNextHearing2nd !== undefined ? finalNextHearingTime2nd : finalNextHearingTime1st);
        activeNoHearing = noHearingSpecifiedCass;
        activeStatus = finalStatusCass || 'متداولة بجلسات المحكمة';
        activeEnforcementNo = finalEnforcementNoCass || finalEnforcementNo2nd || finalEnforcementNo1st;
      } else if (autoDegree === 'استئناف') {
        activeNextHearing = finalNextHearing2nd !== undefined ? finalNextHearing2nd : finalNextHearing1st;
        activeNextHearingTime = finalNextHearing2nd !== undefined ? finalNextHearingTime2nd : finalNextHearingTime1st;
        activeNoHearing = noHearingSpecified2nd;
        activeStatus = finalStatus2nd || 'متداولة بجلسات المحكمة';
        activeEnforcementNo = finalEnforcementNo2nd || finalEnforcementNo1st;
      } else if (autoDegree === 'تحقيق') {
        if (isInvestigationActive && detentionRenewals && detentionRenewals.length > 0) {
          const pendingRenewals = detentionRenewals.filter(r => r.nextRenewalDate || (!r.decision && (r.renewalDate || r.date)));
          if (pendingRenewals.length > 0) {
            const lastRen = pendingRenewals[pendingRenewals.length - 1];
            activeNextHearing = lastRen.nextRenewalDate || lastRen.renewalDate || lastRen.date;
          }
        }
        activeStatus = 'قيد التحقيق';
      }
    }

    let stateCouncilSessionsPayload: Case['stateCouncilSessions'] | undefined = undefined;
    if (isSC) {
      stateCouncilSessionsPayload = previewScSessions;

      const trackCandidates = [
        scStage1Preview?.commissioners?.date ? { date: scStage1Preview.commissioners.date, time: scStage1Preview.commissioners.time || '09:00' } : null,
        scStage1Preview?.court?.date ? { date: scStage1Preview.court.date, time: scStage1Preview.court.time || '09:00' } : null,
        scStage2Preview?.commissioners?.date ? { date: scStage2Preview.commissioners.date, time: scStage2Preview.commissioners.time || '09:00' } : null,
        scStage2Preview?.court?.date ? { date: scStage2Preview.court.date, time: scStage2Preview.court.time || '09:00' } : null,
        scStage3Preview?.commissioners?.date ? { date: scStage3Preview.commissioners.date, time: scStage3Preview.commissioners.time || '09:00' } : null,
        scStage3Preview?.court?.date ? { date: scStage3Preview.court.date, time: scStage3Preview.court.time || '09:00' } : null
      ].filter(Boolean) as { date: string; time: string }[];
      if (trackCandidates.length > 0) {
        const todayStr = getTodayDateString();
        trackCandidates.sort((a, b) => a.date.localeCompare(b.date));
        const closest = trackCandidates.find(t => t.date >= todayStr) || trackCandidates[0];
        activeNextHearing = closest.date;
        activeNextHearingTime = closest.time;
        activeNoHearing = false;
      } else {
        activeNextHearing = undefined;
        activeNextHearingTime = undefined;
        activeNoHearing = true;
      }
    }

    const updated: Case = {
      ...localCase,
      officeFileNo: officeFileNo || undefined,
      caseNumberFirstInstance: isSC ? (sc1Enabled ? caseNo1st.trim() : '') : caseNo1st,
      caseYearFirstInstance: isSC ? (sc1Enabled ? caseYear1st.trim() : '') : caseYear1st,
      totalCaseNumber: actualCaseType === 'جنايات' ? (totalCaseNumber.trim() || undefined) : undefined,
      administrativeNumber: (actualCaseType === 'جنح') ? (administrativeNumber.trim() || undefined) : undefined,
      administrativeYear: (actualCaseType === 'جنح') ? (administrativeYear.trim() || undefined) : undefined,
      misdemeanorNumber: (actualCaseType === 'إداري' || actualCaseType === 'ادارى' || actualCaseType === 'اداري' || actualCaseType === 'إدارى') ? (misdemeanorNumber.trim() || undefined) : undefined,
      misdemeanorYear: (actualCaseType === 'إداري' || actualCaseType === 'ادارى' || actualCaseType === 'اداري' || actualCaseType === 'إدارى') ? (misdemeanorYear.trim() || undefined) : undefined,
      caseNumberSecondInstance: isSC ? (sc2Enabled ? (caseNo2nd.trim() || undefined) : undefined) : (caseNo2nd || undefined),
      caseYearSecondInstance: isSC ? (sc2Enabled ? (caseYear2nd.trim() || undefined) : undefined) : (caseYear2nd || undefined),
      cassationNumber: isSC ? (sc3Enabled ? (cassationNumber.trim() || undefined) : undefined) : (cassationNumber || undefined),
      cassationYear: isSC ? (sc3Enabled ? (cassationYear.trim() || undefined) : undefined) : (cassationYear || undefined),
      courtFirstInstance: isSC ? (sc1Enabled && (scStage1Preview || caseNo1st.trim() || caseYear1st.trim()) ? 'المحاكم الإدارية' : undefined) : (court1st || undefined),
      venueFirstInstance: isSC ? (sc1Enabled ? (scCourtVenue.trim() || scCommVenue.trim() || undefined) : undefined) : (venue1st || undefined),
      circuitFirstInstance: isSC ? (sc1Enabled ? (scCourtCircuit.trim() || scCommCircuit.trim() || undefined) : undefined) : (circuit1st || undefined),
      nextHearingDate1st: finalNextHearing1st,
      nextHearingTime1st: finalNextHearingTime1st,
      noHearingSpecified1st: isSC ? false : noHearingSpecified1st,
      status1st: finalStatus1st,
      enforcementNo1st: finalEnforcementNo1st,
      courtSecondInstance: isSC ? (sc2Enabled && (scStage2Preview || caseNo2nd.trim() || caseYear2nd.trim()) ? 'محكمة القضاء الإداري' : undefined) : (court2nd || undefined),
      venueSecondInstance: isSC ? (sc2Enabled ? (sc2CourtVenue.trim() || sc2CommVenue.trim() || undefined) : undefined) : (venue2nd || undefined),
      circuitSecondInstance: isSC ? (sc2Enabled ? (sc2CourtCircuit.trim() || sc2CommCircuit.trim() || undefined) : undefined) : (circuit2nd || undefined),
      nextHearingDate2nd: finalNextHearing2nd,
      nextHearingTime2nd: finalNextHearingTime2nd,
      noHearingSpecified2nd: isSC ? false : noHearingSpecified2nd,
      status2nd: finalStatus2nd,
      enforcementNo2nd: finalEnforcementNo2nd,
      courtCassation: isSC ? (sc3Enabled && (scStage3Preview || cassationNumber.trim() || cassationYear.trim()) ? 'المحكمة الإدارية العليا' : undefined) : (courtCass || undefined),
      venueCassation: isSC ? (sc3Enabled ? (sc3CourtVenue.trim() || sc3CommVenue.trim() || undefined) : undefined) : (venueCass || undefined),
      circuitCassation: isSC ? (sc3Enabled ? (sc3CourtCircuit.trim() || sc3CommCircuit.trim() || undefined) : undefined) : (circuitCass || undefined),
      nextHearingDateCassation: finalNextHearingCass,
      nextHearingTimeCassation: finalNextHearingTimeCass,
      noHearingSpecifiedCassation: isSC ? false : noHearingSpecifiedCass,
      statusCassation: finalStatusCass,
      enforcementNoCassation: finalEnforcementNoCass,
      stateCouncilSessions: stateCouncilSessionsPayload,
      type: actualCaseType as any,
      court: primaryCourt,
      circuit: primaryCircuit,
      nextHearingDate: activeNextHearing || undefined,
      nextHearingTime: activeNextHearingTime || undefined,
      noUpcomingHearing: activeNoHearing ? true : false,
      status: activeStatus,
      clientName: firstClient?.name || 'غير محدد',
      clientId: firstClient?.id || localCase.clientId,
      opponent: {
        name: firstOpponent?.name || 'غير محدد',
        role: firstOpponent?.role || 'مدعى عليه',
        address: firstOpponent?.address || '',
        lawyer: firstOpponent?.lawyer || '',
        phone: firstOpponent?.phone || '',
        lawyerPhone: firstOpponent?.lawyerPhone || ''
      },
      clientsList: activeClients,
      opponentsList: activeOpponents,
      notes: notes || undefined,
      subject: caseSubject || undefined,
      prosecutorName: isInvestigationActive ? (prosecutor || undefined) : localCase.prosecutorName,
      enforcementNumber: enforcementNo || undefined,
      degree: autoDegree,
      assignedLawyerId: assignedLawyerId || undefined,
      isInvestigationActive: isInvestigationActive,
      investigationNumber: isInvestigationActive ? (investigationNumber || localCase.investigationNumber || undefined) : localCase.investigationNumber,
      investigationYear: isInvestigationActive ? (investigationYear || localCase.investigationYear || undefined) : localCase.investigationYear,
      investigationAuthority: isInvestigationActive ? (investigationAuthority || localCase.investigationAuthority || undefined) : localCase.investigationAuthority,
      investigationStartDate: isInvestigationActive ? (investigationStartDate || localCase.investigationStartDate || undefined) : localCase.investigationStartDate,
      investigationDefendantStatus: isInvestigationActive ? (investigationDefendantStatus || localCase.investigationDefendantStatus || undefined) : localCase.investigationDefendantStatus,
      investigationNotes: isInvestigationActive ? (investigationNotes || localCase.investigationNotes || undefined) : localCase.investigationNotes,
      detentionRenewals: isInvestigationActive
        ? (detentionRenewals && detentionRenewals.length > 0 ? detentionRenewals : (localCase.detentionRenewals || [])).map((r, idx) => ({
            ...r,
            id: r.id || `ren-${Date.now()}-${idx}`,
            date: r.date || r.renewalDate,
            renewalDate: r.renewalDate || r.date
          }))
        : (localCase.detentionRenewals || []),
      investigationProcedures: isInvestigationActive
        ? (investigationProcedures && investigationProcedures.length > 0 ? investigationProcedures : (localCase.investigationProcedures || [])).map((p, idx) => ({
            ...p,
            id: p.id || `proc-${Date.now()}-${idx}`
          }))
        : (localCase.investigationProcedures || [])
    };
    (updated as any).courtBench = courtBench;

    await onUpdate(updated);
    setEditing(false);
    await logAction('تعديل ملف', 'تم تحديث البيانات القضائية وأطراف الدعوى والخصوم عبر نافذة تعديل البيانات المطورة');
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">

      {/* Archive Metadata & Actions Banner (for archived cases) */}
      {(isArchivedView || localCase.isArchived) && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-200/70 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-600/15 border border-emerald-600/30 text-emerald-800 flex items-center justify-center shrink-0">
                <Archive className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xs sm:text-sm font-black text-emerald-950">بيانات الأرشفة والحفظ النهائي للملف</h3>
                <p className="text-[11px] text-emerald-700 font-semibold">
                  ملف محفوظ في الأرشيف مع الاحتفاظ بكافة الإجراءات والجلسات والمستندات دون تغيير
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onEditArchiveMeta && (
                <button
                  type="button"
                  onClick={onEditArchiveMeta}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition-all active:scale-95"
                >
                  <Edit className="w-3.5 h-3.5" />
                  <span>تعديل بيانات الأرشفة</span>
                </button>
              )}
              {onRestoreArchivedCase && (
                <button
                  type="button"
                  onClick={onRestoreArchivedCase}
                  className="px-3 py-1.5 bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>استعادة للنشطة</span>
                </button>
              )}
              {onDeleteArchivedCase && (
                <button
                  type="button"
                  onClick={onDeleteArchivedCase}
                  className="px-3 py-1.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف من الأرشيف</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="bg-white/90 border border-emerald-200/70 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 font-bold block">تاريخ الأرشفة</span>
              <strong className="text-slate-900 font-mono mt-0.5 block">{localCase.archiveDate || 'غير مدون'}</strong>
            </div>
            <div className="bg-white/90 border border-emerald-200/70 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 font-bold block">سبب الأرشفة والغلق</span>
              <strong className="text-emerald-800 mt-0.5 block">{localCase.archiveReason || 'مغلق / مؤرشف'}</strong>
            </div>
            <div className="bg-white/90 border border-emerald-200/70 rounded-xl p-3">
              <span className="text-[10px] text-slate-400 font-bold block">رقم ملف المكتب بالأرشيف</span>
              <strong className="text-amber-800 font-mono mt-0.5 block">{localCase.officeFileNo || 'غير مدون'}</strong>
            </div>
          </div>

          {localCase.archiveNotes && (
            <div className="bg-white/90 border border-emerald-200/70 rounded-xl p-3 text-xs text-slate-700 leading-relaxed">
              <span className="font-black text-emerald-950 ml-1">ملاحظات وتقرير الحفظ الختامي:</span>
              <span>{localCase.archiveNotes}</span>
            </div>
          )}
        </div>
      )}

      {/* Grid of Main Stats cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/60 shadow-xs flex items-center gap-4">
          <div className="p-3 bg-amber-500/10 text-amber-600 rounded-xl"><Gavel className="w-5 h-5" /></div>
          <div>
            <h4 className="text-[10px] text-slate-400 font-bold">المحكمة والدائرة</h4>
            <p className="text-xs font-black text-slate-800 mt-1">{localCase.court || 'غير محدد'} / {localCase.circuit || 'غير محدد'}</p>
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/60 shadow-xs flex items-center gap-4">
          <div className="p-3 bg-indigo-500/10 text-indigo-600 rounded-xl"><User className="w-5 h-5" /></div>
          <div>
            <h4 className="text-[10px] text-slate-400 font-bold">المحامي المسؤول</h4>
            <p className="text-xs font-black text-slate-800 mt-1">
              {users.find(u => u.id === localCase.assignedLawyerId)?.fullName || 'لم يتم التعيين'}
            </p>
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/60 shadow-xs flex items-center gap-4">
          <div className="p-3 bg-emerald-500/10 text-emerald-600 rounded-xl"><Clock className="w-5 h-5" /></div>
          <div>
            <h4 className="text-[10px] text-slate-400 font-bold">حالة القضية</h4>
            <p className="text-xs font-black text-emerald-600 mt-1">{localCase.status || 'نشطة/متداولة'}</p>
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/60 shadow-xs flex items-center gap-4">
          <div className="p-3 bg-rose-500/10 text-rose-600 rounded-xl"><DollarSign className="w-5 h-5" /></div>
          <div>
            <h4 className="text-[10px] text-slate-400 font-bold">الرصيد المالي المتبقي</h4>
            <p className="text-xs font-black text-rose-600 mt-1">{(localCase.totalFees || 0) - (localCase.paidFees || 0)} ج.م.</p>
          </div>
        </div>
      </div>

      {/* Main Form/Details Card */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-amber-500" />
            تفاصيل وموضوع الدعوى القضائية والأطراف
          </h3>
        </div>

        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3.5 bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <h4 className="text-xs font-black text-amber-600 border-b border-amber-100 pb-1.5">
                {localCase.type === 'مجلس الدولة' ? '⚖️ الموقف القضائي وتصنيف المحكمة' : '⚖️ الموقف القضائي ودرجات التقاضي'}
              </h4>
              <div className="text-xs space-y-2 text-slate-700">
                <p><strong>موضوع الدعوى:</strong> {localCase.subject || 'لم يدون موضوع الدعوى القضائية بعد.'}</p>
                <p><strong>رقم ملف القضية بالمكتب:</strong> <span className="font-mono font-bold text-amber-800">{localCase.officeFileNo || 'غير محدد'}</span></p>
                <p><strong>{localCase.type === 'مجلس الدولة' ? 'التصنيف الحالي:' : 'درجة التقاضي الحالية:'}</strong> {effStage.degreeLabel || 'غير محدد'}</p>
                <p><strong>نوع القضية:</strong> {localCase.type || 'غير محدد'}</p>
                {(localCase.caseNumberFirstInstance || (localCase.type === 'مجلس الدولة' && localCase.caseYearFirstInstance)) && (
                  <p>
                    <strong>{localCase.type === 'مجلس الدولة' ? 'أمام المحاكم الإدارية:' : 'أول درجة:'}</strong> {localCase.caseNumberFirstInstance || 'غير محدد'}{localCase.caseYearFirstInstance ? ` لسنة ${localCase.caseYearFirstInstance}` : ''}
                    {localCase.courtFirstInstance ? ` — ${localCase.courtFirstInstance}` : ''}
                    {localCase.circuitFirstInstance ? ` (${localCase.circuitFirstInstance})` : ''}
                  </p>
                )}
                {(localCase.caseNumberSecondInstance || (localCase.type === 'مجلس الدولة' && localCase.caseYearSecondInstance)) && (
                  <p>
                    <strong>{localCase.type === 'مجلس الدولة' ? 'أمام محكمة القضاء الإداري:' : 'الاستئناف:'}</strong> {localCase.caseNumberSecondInstance || 'غير محدد'}{localCase.caseYearSecondInstance ? ` لسنة ${localCase.caseYearSecondInstance}` : ''}
                    {localCase.courtSecondInstance ? ` — ${localCase.courtSecondInstance}` : ''}
                    {localCase.circuitSecondInstance ? ` (${localCase.circuitSecondInstance})` : ''}
                  </p>
                )}
                {(localCase.cassationNumber || (localCase.type === 'مجلس الدولة' && localCase.cassationYear)) && (
                  <p>
                    <strong>{localCase.type === 'مجلس الدولة' ? 'أمام المحكمة الإدارية العليا:' : 'النقض:'}</strong> {localCase.cassationNumber || 'غير محدد'}{localCase.cassationYear ? ` لسنة ${localCase.cassationYear}` : ''}
                    {localCase.courtCassation ? ` — ${localCase.courtCassation}` : ''}
                    {localCase.circuitCassation ? ` (${localCase.circuitCassation})` : ''}
                  </p>
                )}
                {localCase.type === 'جنايات' && localCase.totalCaseNumber && (
                  <p className="bg-amber-50 text-amber-950 px-2.5 py-1.5 rounded-xl border border-amber-200/80 font-medium">
                    <strong>الرقم الكلي (محكمة الجنايات):</strong>{' '}
                    <span className="font-mono font-black text-amber-900 mr-1">{localCase.totalCaseNumber}</span>
                  </p>
                )}
                {localCase.administrativeNumber && (
                  <p className="bg-amber-50 text-amber-950 px-2.5 py-1.5 rounded-xl border border-amber-200/80 font-medium">
                    <strong>الرقم الإداري المرتبط:</strong>{' '}
                    <span className="font-mono font-black text-amber-900 mr-1">{localCase.administrativeNumber}</span>
                    {localCase.administrativeYear && <span className="mr-1">لسنة <span className="font-mono font-black">{localCase.administrativeYear}</span></span>}
                  </p>
                )}
                {localCase.misdemeanorNumber && (
                  <p className="bg-rose-50 text-rose-950 px-2.5 py-1.5 rounded-xl border border-rose-200/80 font-medium">
                    <strong>رقم الجنح المرتبط:</strong>{' '}
                    <span className="font-mono font-black text-rose-900 mr-1">{localCase.misdemeanorNumber}</span>
                    {localCase.misdemeanorYear && <span className="mr-1">لسنة <span className="font-mono font-black">{localCase.misdemeanorYear}</span></span>}
                  </p>
                )}
                {localCase.enforcementNumber && (
                  <p><strong>رقم الحصر / التنفيذ:</strong> <span className="font-mono font-bold">{localCase.enforcementNumber}</span></p>
                )}
              </div>
            </div>

            <div className="space-y-3.5 bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <h4 className="text-xs font-black text-amber-600 border-b border-amber-100 pb-1.5">🏢 هيئة ومقر المحكمة وأطراف الدعوى</h4>
              <div className="text-xs space-y-2 text-slate-700">
                <p><strong>جهة المحكمة:</strong> {localCase.court || 'غير محدد'}</p>
                <p><strong>الدائرة:</strong> {localCase.circuit || 'غير محدد'}</p>
                <p><strong>هيئة المحكمة (القضاة):</strong> {(localCase as any).courtBench || 'غير محدد'}</p>
                <p><strong>المحامي المسؤول بالملف:</strong> {users.find(u => u.id === localCase.assignedLawyerId)?.fullName || 'لم يتم تحديد مسؤول'}</p>
              </div>

              {/* Full Clients & Opponents list */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200/80">
                <div className="bg-white border border-slate-200/80 rounded-xl p-2.5 space-y-1">
                  <span className="text-[10px] font-black text-emerald-700 block">الموكلون ({(localCase.clientsList && localCase.clientsList.length > 0 ? localCase.clientsList : [{ name: localCase.clientName, role: 'موكل' }]).length})</span>
                  {(localCase.clientsList && localCase.clientsList.length > 0
                    ? localCase.clientsList
                    : [{ name: localCase.clientName, role: 'موكل' }]
                  ).map((cl, idx) => (
                    <div key={cl.id || idx} className="text-[11px] text-slate-700 border-b last:border-0 border-slate-100 pb-1 last:pb-0">
                      <span className="font-black text-slate-900">{cl.name}</span>
                      {cl.role && <span className="text-amber-700 font-bold mr-1">({cl.role})</span>}
                      {cl.phone && <span className="block text-[10px] text-slate-500 font-mono" dir="ltr">{cl.phone}</span>}
                    </div>
                  ))}
                </div>

                <div className="bg-white border border-slate-200/80 rounded-xl p-2.5 space-y-1">
                  <span className="text-[10px] font-black text-rose-700 block">الخصوم ({(localCase.opponentsList && localCase.opponentsList.length > 0 ? localCase.opponentsList : [localCase.opponent]).filter(Boolean).length})</span>
                  {(localCase.opponentsList && localCase.opponentsList.length > 0
                    ? localCase.opponentsList
                    : localCase.opponent ? [localCase.opponent] : []
                  ).map((op, idx) => (
                    <div key={op.id || idx} className="text-[11px] text-slate-700 border-b last:border-0 border-slate-100 pb-1 last:pb-0">
                      <span className="font-black text-slate-900">{op.name}</span>
                      {op.role && <span className="text-rose-700 font-bold mr-1">({op.role})</span>}
                      {op.address && <span className="block text-[10px] text-slate-500">{op.address}</span>}
                      {op.lawyer && <span className="block text-[10px] text-slate-600">محامي الخصم: {op.lawyer}</span>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* بيانات جلسات الدعوى - مجلس الدولة (الأقسام الثلاثة الرئيسية وقسمان فرعيان بكل منها) */}
          {localCase.type === 'مجلس الدولة' && (() => {
            const todayStr = getTodayDateString();
            const pickTrackSessionForStage = (stageKey: StateCouncilStageKey, track: 'commissioners' | 'court') => {
              const matching = caseSessions.filter(
                s => !isExpertSession(s) && !isDetentionSession(s, localCase) &&
                  getStateCouncilTrackKind(s, localCase) === track &&
                  getStateCouncilStageKind(s, localCase) === stageKey
              );
              if (matching.length === 0) return undefined;
              const upcoming = matching.find(s => (normalizeHearingDate(s.date) || s.date) >= todayStr && s.status !== 'completed');
              return upcoming || matching[matching.length - 1];
            };

            const scSections: { key: StateCouncilStageKey; title: string; badge: string }[] = [
              { key: 'first', title: '١. أمام المحاكم الإدارية', badge: 'المحاكم الإدارية' },
              { key: 'second', title: '٢. أمام محكمة القضاء الإداري', badge: 'محكمة القضاء الإداري' },
              { key: 'supreme', title: '٣. أمام المحكمة الإدارية العليا', badge: 'المحكمة الإدارية العليا' }
            ];

            return (
              <div className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                  <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                    <Scale className="w-4 h-4 text-teal-600" />
                    <span>بيانات جلسات دعوى مجلس الدولة</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.('sessions')}
                    className="text-[11px] font-bold text-teal-700 hover:text-teal-900 underline cursor-pointer"
                  >
                    فتح تبويب الجلسات والقرارات
                  </button>
                </div>

                <div className="space-y-4">
                  {scSections.map((sectionInfo) => {
                    const stageCaseNumber =
                      sectionInfo.key === 'first'
                        ? (localCase.caseNumberFirstInstance || '')
                        : sectionInfo.key === 'second'
                        ? (localCase.caseNumberSecondInstance || '')
                        : (localCase.cassationNumber || '');
                    const stageCaseYear =
                      sectionInfo.key === 'first'
                        ? (localCase.caseYearFirstInstance || '')
                        : sectionInfo.key === 'second'
                        ? (localCase.caseYearSecondInstance || '')
                        : (localCase.cassationYear || '');

                    const commSess = pickTrackSessionForStage(sectionInfo.key, 'commissioners');
                    const commMeta = getStateCouncilTrackSlot(localCase, sectionInfo.key, 'commissioners');
                    const commDate = commSess?.date || commMeta?.date || '';
                    const commTime = commSess?.time || commMeta?.time || '';
                    const commCircuit = commSess?.circuit || commMeta?.circuit || '';
                    const commVenue = commSess?.venue || commMeta?.venue || '';

                    const courtTrackSess = pickTrackSessionForStage(sectionInfo.key, 'court');
                    const courtMeta = getStateCouncilTrackSlot(localCase, sectionInfo.key, 'court');
                    const courtTrackDate = courtTrackSess?.date || courtMeta?.date || '';
                    const courtTrackTime = courtTrackSess?.time || courtMeta?.time || '';
                    const courtTrackCircuit = courtTrackSess?.circuit || courtMeta?.circuit || '';
                    const courtTrackVenue = courtTrackSess?.venue || courtMeta?.venue || '';

                    return (
                      <div key={sectionInfo.key} className="bg-white/80 border border-slate-200/90 rounded-2xl p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                          <span className="text-xs font-black text-slate-900">{sectionInfo.title}</span>
                          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
                            {sectionInfo.badge}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50/80 border border-slate-200/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-700">
                          <p>
                            <strong>رقم الدعوى أو الطعن:</strong>{' '}
                            <span className="font-mono font-black text-slate-900">{stageCaseNumber || 'غير محدد'}</span>
                          </p>
                          <p>
                            <strong>السنة القضائية:</strong>{' '}
                            <span className="font-mono font-black text-slate-900">{stageCaseYear || 'غير محدد'}</span>
                          </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* ١. جلسات هيئة مفوضي الدولة */}
                          <div className="bg-teal-50/60 border border-teal-200/90 rounded-2xl p-4 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 border-b border-teal-200/70 pb-2">
                              <span className="text-xs font-black text-teal-950 flex items-center gap-1.5">
                                <span className="w-5 h-5 rounded-md bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center">١</span>
                                <span>جلسات هيئة مفوضي الدولة</span>
                              </span>
                              {commDate ? (
                                <span className="text-[10px] font-bold bg-white text-teal-800 border border-teal-200 px-2 py-0.5 rounded-lg font-mono">
                                  {commDate}
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-500 bg-white/80 border border-slate-200 px-2 py-0.5 rounded-lg">
                                  غير محدد
                                </span>
                              )}
                            </div>
                            {(commDate || commCircuit || commVenue) ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                                <p><strong>تاريخ الجلسة:</strong> <span className="font-mono font-bold">{commDate || 'غير محدد'}</span></p>
                                <p><strong>موعد الجلسة:</strong> <span className="font-bold">{commDate ? (formatSessionTimeDisplay(commTime) || commTime || '09:00 ص') : 'غير محدد'}</span></p>
                                <p><strong>رقم الدائرة:</strong> {commCircuit || 'غير محدد'}</p>
                                <p><strong>مقر الانعقاد:</strong> {commVenue || 'غير محدد'}</p>
                                {commSess?.decision && (
                                  <p className="sm:col-span-2 bg-white/90 border border-teal-200 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-teal-950">
                                    <strong>آخر قرار:</strong> {commSess.decision}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-500 font-medium">لم يتم تسجيل جلسات هيئة مفوضي الدولة بهذا القسم بعد.</p>
                            )}
                          </div>

                          {/* ٢. جلسات المحكمة */}
                          <div className="bg-sky-50/60 border border-sky-200/90 rounded-2xl p-4 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 border-b border-sky-200/70 pb-2">
                              <span className="text-xs font-black text-sky-950 flex items-center gap-1.5">
                                <span className="w-5 h-5 rounded-md bg-sky-600 text-white text-[10px] font-bold flex items-center justify-center">٢</span>
                                <span>جلسات المحكمة</span>
                              </span>
                              {courtTrackDate ? (
                                <span className="text-[10px] font-bold bg-white text-sky-800 border border-sky-200 px-2 py-0.5 rounded-lg font-mono">
                                  {courtTrackDate}
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-500 bg-white/80 border border-slate-200 px-2 py-0.5 rounded-lg">
                                  غير محدد
                                </span>
                              )}
                            </div>
                            {(courtTrackDate || courtTrackCircuit || courtTrackVenue) ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                                <p><strong>تاريخ الجلسة:</strong> <span className="font-mono font-bold">{courtTrackDate || 'غير محدد'}</span></p>
                                <p><strong>موعد الجلسة:</strong> <span className="font-bold">{courtTrackDate ? (formatSessionTimeDisplay(courtTrackTime) || courtTrackTime || '09:00 ص') : 'غير محدد'}</span></p>
                                <p><strong>رقم الدائرة:</strong> {courtTrackCircuit || 'غير محدد'}</p>
                                <p><strong>مقر الانعقاد:</strong> {courtTrackVenue || 'غير محدد'}</p>
                                {courtTrackSess?.decision && (
                                  <p className="sm:col-span-2 bg-white/90 border border-sky-200 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-sky-950">
                                    <strong>آخر قرار:</strong> {courtTrackSess.decision}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-500 font-medium">لم يتم تسجيل جلسات المحكمة بهذا القسم بعد.</p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Investigation Stage Section (مرحلة التحقيق والتجديد لدى النيابة العامة) */}
          {(!!localCase.isInvestigationActive ||
            (isArchivedView &&
              ((localCase.detentionRenewals?.length || 0) > 0 ||
                (localCase.investigationProcedures?.length || 0) > 0 ||
                !!localCase.investigationNumber))) && (
            <div className="bg-amber-50/40 border border-amber-200/80 rounded-2xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200/60 pb-2.5">
                <h4 className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  بيانات ومحاضر مرحلة التحقيق والتجديد لدى النيابة العامة (مرفقة بالملف الشامل)
                </h4>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500/15 border border-amber-500/30 text-amber-900 rounded-lg text-[10px] font-bold">
                    {localCase.investigationDefendantStatus === 'تمت الإحالة للمحاكمة' || localCase.status === 'محالة للمحاكمة الجنائية'
                      ? '🏛️ تمت الإحالة للمحكمة (مرفقة بالملف للعرض)'
                      : `حالة المتهم: ${localCase.investigationDefendantStatus || 'قيد التحقيق'}`
                    }
                  </span>
                  <button
                    onClick={() => {
                      setEditing(true);
                      setActiveFormTab('investigation');
                    }}
                    className="text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-900 px-2 py-1 rounded-lg border border-amber-300 transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Edit3 className="w-3 h-3 text-amber-700" />
                    <span>تعديل التحقيق</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs text-slate-700 bg-white/70 p-3 rounded-xl border border-amber-200/50">
                <div><strong>رقم وسنة التحقيق:</strong> <span className="font-mono font-bold text-amber-800">{localCase.investigationNumber ? `${localCase.investigationNumber} لسنة ${localCase.investigationYear || ''}` : 'قيد القيد'}</span></div>
                <div><strong>النيابة المختصة:</strong> <span className="font-semibold">{localCase.investigationAuthority || 'غير مدونة'}</span></div>
                <div><strong>تاريخ بدء التحقيق:</strong> <span className="font-mono">{localCase.investigationStartDate || 'غير مدون'}</span></div>
                <div><strong>موقفه بالتحقيق:</strong> <span className="font-bold text-slate-900">{localCase.investigationDefendantStatus || 'قيد التحقيق'}</span></div>
              </div>

              {/* Detention Renewals Table */}
              <div className="space-y-2 pt-2 border-t border-amber-200/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-700" />
                    <span>جلسات وقرارات تجديد الحبس الاحتياطي</span>
                    {localCase.detentionRenewals && localCase.detentionRenewals.length > 0 && (
                      <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full font-bold">
                        {localCase.detentionRenewals.length} قرار
                      </span>
                    )}
                  </span>
                  
                  <button
                    type="button"
                    onClick={() => onOpenDetentionModal?.()}
                    className="px-3 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>إدارة وجلسات تجديد الحبس الاحتياطي</span>
                  </button>
                </div>

                {localCase.detentionRenewals && localCase.detentionRenewals.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-[11px] border-collapse bg-white rounded-xl border border-amber-200/70">
                      <thead>
                        <tr className="bg-amber-100/60 text-amber-950 font-bold border-b border-amber-200/70">
                          <th className="p-1.5 w-8 text-center">#</th>
                          <th className="p-1.5">تاريخ التجديد</th>
                          <th className="p-1.5">المحكمة والدائرة</th>
                          <th className="p-1.5">القرار الصادر</th>
                          <th className="p-1.5">المدة</th>
                          <th className="p-1.5">جهة ونوع التجديد</th>
                          <th className="p-1.5">التجديد القادم والملاحظات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {localCase.detentionRenewals.map((ren, idx) => (
                          <tr 
                            key={ren.id || idx} 
                            onClick={() => onOpenDetentionModal?.()}
                            className="border-b border-slate-100 last:border-0 hover:bg-amber-50/50 transition-colors cursor-pointer"
                            title="انقر لفتح وتعديل جلسات التجديد"
                          >
                            <td className="p-1.5 font-bold text-slate-500 text-center">{ren.renewalNumber || idx + 1}</td>
                            <td className="p-1.5 font-bold text-amber-800 font-mono">{ren.date || ren.renewalDate}</td>
                            <td className="p-1.5 text-slate-700">
                              <span className="font-bold">{ren.court || localCase.court || 'المحكمة المختصة'}</span>
                              {ren.circuit && <span className="text-[10px] text-slate-500 block">{ren.circuit}</span>}
                            </td>
                            <td className="p-1.5 font-bold text-slate-800">{ren.decision || 'تجديد حبس'}</td>
                            <td className="p-1.5 text-slate-700">{ren.duration || (ren.durationDays ? `${ren.durationDays} يوم` : '-')}</td>
                            <td className="p-1.5 text-slate-600 font-semibold">{ren.authority}</td>
                            <td className="p-1.5 text-slate-600 text-[10px]">
                              {ren.nextRenewalDate && <span className="font-semibold text-rose-800 ml-1">القادم: {ren.nextRenewalDate}</span>}
                              {ren.notes && <span className="text-slate-500">({ren.notes})</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="bg-white/70 border border-dashed border-amber-300 rounded-xl p-3 text-center text-xs text-slate-500 flex items-center justify-between">
                    <span>لم يتم تسجيل أي جلسة تجديد حبس احتياطي بعد.</span>
                    <button
                      type="button"
                      onClick={() => onOpenDetentionModal?.()}
                      className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold rounded-lg text-xs transition-colors cursor-pointer"
                    >
                      + تسجيل أول جلسة تجديد
                    </button>
                  </div>
                )}
              </div>

              {/* Investigation Procedures Table */}
              {localCase.investigationProcedures && localCase.investigationProcedures.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] font-bold text-amber-950 block flex items-center gap-1">
                    <span>📋 سجل محاضر وتصرفات التحقيق بالنيابة:</span>
                    <span className="text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded font-bold">{localCase.investigationProcedures.length} إجراء</span>
                  </span>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-[11px] border-collapse bg-white rounded-xl border border-amber-200/70">
                      <thead>
                        <tr className="bg-amber-100/60 text-amber-950 font-bold border-b border-amber-200/70">
                          <th className="p-1.5 w-8 text-center">#</th>
                          <th className="p-1.5">تاريخ الإجراء</th>
                          <th className="p-1.5">نوع الإجراء / التصرف</th>
                          <th className="p-1.5">الجهة / النيابة</th>
                          <th className="p-1.5">القرار / النتيجة</th>
                          <th className="p-1.5">الملاحظات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {localCase.investigationProcedures.map((proc, idx) => (
                          <tr key={proc.id || idx} className="border-b border-slate-100 last:border-0 hover:bg-amber-50/30 transition-colors">
                            <td className="p-1.5 font-bold text-slate-500 text-center">{idx + 1}</td>
                            <td className="p-1.5 font-bold text-amber-800 font-mono">{proc.sessionDate || '-'}</td>
                            <td className="p-1.5 font-bold text-slate-800">{proc.actionType}</td>
                            <td className="p-1.5 text-slate-700">{proc.authority}</td>
                            <td className="p-1.5 font-semibold text-emerald-800">{proc.decision || '-'}</td>
                            <td className="p-1.5 text-slate-600 text-[10px]">{proc.notes || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {localCase.investigationNotes && (
                <div className="text-xs text-slate-700 bg-white/80 p-2.5 rounded-xl border border-amber-200/60">
                  <strong>ملاحظات التحقيق والنيابة:</strong> {localCase.investigationNotes}
                </div>
              )}
            </div>
          )}

          {/* Case Notes Section (ملاحظات ملف القضية) */}
          <div className="p-4 sm:p-5 bg-gradient-to-br from-amber-50/70 to-slate-50 border border-amber-200/80 rounded-2xl shadow-xs space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-amber-200/60">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-900 border border-amber-400/40 flex items-center justify-center">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <h4 className="text-xs sm:text-sm font-black text-amber-950">
                  ملاحظات ملف القضية
                </h4>
                {localCase.caseNotes && localCase.caseNotes.length > 0 && (
                  <span className="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full">
                    {localCase.caseNotes.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onOpenNoteModal?.()}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all shadow-xs active:scale-95"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة ملاحظة</span>
              </button>
            </div>

            {/* Quick Add Note Box with explicit حفظ الملاحظة button */}
            <div className="bg-white/90 p-3 rounded-xl border border-amber-200/90 shadow-2xs space-y-2">
              <textarea
                value={inlineNoteText}
                onChange={(e) => setInlineNoteText(e.target.value)}
                placeholder="اكتب ملاحظة جديدة على ملف القضية هنا..."
                rows={2}
                className="w-full p-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 resize-none font-medium text-slate-800 leading-relaxed"
              />
              <div className="flex items-center justify-between gap-2">
                {inlineNoteSuccess ? (
                  <span className="text-[11px] font-black text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    تم حفظ الملاحظة بنجاح بملف القضية
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-400">توثق فورياً في قاعدة البيانات وتستمر سحابياً</span>
                )}
                <button
                  type="button"
                  onClick={handleSaveInlineNote}
                  disabled={isSavingInlineNote || !inlineNoteText.trim()}
                  className="px-4 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 disabled:opacity-50 text-slate-950 font-black text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                  title="حفظ الملاحظة بملف القضية"
                >
                  {isSavingInlineNote ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-950" />
                      <span>جاري الحفظ...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5 text-slate-950 stroke-[2.5]" />
                      <span>حفظ الملاحظة</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Notes List */}
            {localCase.caseNotes && localCase.caseNotes.length > 0 ? (
              <div className="space-y-2.5">
                {localCase.caseNotes.map((note, idx) => (
                  <div key={note.id || idx} className="p-3 bg-white rounded-xl border border-amber-100 shadow-2xs space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 border-b border-slate-100 pb-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-black text-slate-900 flex items-center gap-1">
                          <User className="w-3 h-3 text-amber-600" />
                          {note.createdBy}
                        </span>
                        {note.userRole && (
                          <span className="text-[10px] text-slate-400 font-normal">({note.userRole})</span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {note.createdAtFormatted || new Date(note.createdAt).toLocaleDateString('ar-EG')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line font-medium">
                      {note.text}
                    </p>
                  </div>
                ))}
              </div>
            ) : !localCase.notes ? (
              <div className="p-4 text-center text-slate-500 text-xs bg-white/60 rounded-xl border border-dashed border-amber-200">
                <p>لا توجد ملاحظات مسجلة على هذه القضية حتى الآن.</p>
                <button
                  type="button"
                  onClick={() => onOpenNoteModal?.()}
                  className="mt-2 text-amber-800 font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>انقر هنا لإضافة أول ملاحظة للملف</span>
                </button>
              </div>
            ) : null}

            {/* Legacy case.notes fallback if exists */}
            {localCase.notes && (
              <div className="p-3 bg-amber-100/50 border border-amber-200/80 rounded-xl space-y-1">
                <span className="text-[11px] font-black text-amber-900 block">الملاحظات التأسيسية للملف:</span>
                <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line font-medium">{localCase.notes}</p>
              </div>
            )}
          </div>

          {/* Linked Tasks & Follow-ups Section (التكليفات والمتابعات المرتبطة بالقضية) */}
          {(linkedCaseTasks.length > 0 || isArchivedView) && (
            <div className="p-4 sm:p-5 bg-slate-50 border border-slate-200/80 rounded-2xl shadow-xs space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center">
                    <ClipboardList className="w-4 h-4" />
                  </div>
                  <h4 className="text-xs sm:text-sm font-black text-slate-900">
                    التكليفات والمتابعات المرتبطة بالقضية
                  </h4>
                  <span className="bg-slate-200 text-slate-800 text-[10px] font-black px-2 py-0.5 rounded-full">
                    {linkedCaseTasks.length}
                  </span>
                </div>
              </div>

              {linkedCaseTasks.length === 0 ? (
                <div className="p-4 text-center text-slate-400 text-xs bg-white rounded-xl border border-dashed border-slate-200">
                  لا توجد تكليفات أو متابعات مسجلة ومرتبطة بهذه القضية.
                </div>
              ) : (
                <div className="space-y-3">
                  {linkedCaseTasks.map((task) => (
                    <div key={task.id} className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-mono font-black bg-slate-900 text-amber-400 px-2 py-0.5 rounded-md">
                            {task.taskNumber}
                          </span>
                          <span className="text-xs font-black text-slate-900">{task.title}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            {task.type}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                            task.status === 'مكتملة'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : task.status === 'ملغاة'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                          }`}>
                            {task.status}
                          </span>
                          <span className="text-[10px] font-bold text-slate-500">الأولوية: {task.priority}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                        <span>المكلف بالتنفيذ: <strong className="text-slate-800">{task.assignedToName || 'غير محدد'}</strong></span>
                        {task.executionDate && (
                          <span>تاريخ التنفيذ: <strong className="font-mono text-slate-800">{task.executionDate}</strong></span>
                        )}
                        {task.dueDate && (
                          <span>الموعد المستهدف: <strong className="font-mono text-slate-800">{task.dueDate}</strong></span>
                        )}
                      </div>

                      {task.description && (
                        <p className="text-xs text-slate-700 bg-slate-50 p-2 rounded-lg border border-slate-100 leading-relaxed">
                          {task.description}
                        </p>
                      )}

                      {task.notes && (
                        <p className="text-[11px] text-amber-900 bg-amber-50/60 p-2 rounded-lg border border-amber-100">
                          <strong>ملاحظات التكليف:</strong> {task.notes}
                        </p>
                      )}

                      {Array.isArray(task.followUps) && task.followUps.length > 0 && (
                        <div className="pt-1.5 border-t border-slate-100 space-y-1">
                          <span className="text-[10px] font-black text-slate-500 block">سجل المتابعات ({task.followUps.length}):</span>
                          {task.followUps.map((fu, fIdx) => (
                            <div key={fu.id || fIdx} className="text-[11px] bg-emerald-50/50 border border-emerald-100 rounded-lg px-2.5 py-1.5 flex items-start justify-between gap-2">
                              <div>
                                <span className="font-bold text-emerald-900">{fu.username || 'عضو الفريق'}: </span>
                                {fu.action && <span className="font-semibold text-emerald-800">{fu.action}{fu.notes ? ' — ' : ''}</span>}
                                {fu.notes && <span className="text-slate-700">{fu.notes}</span>}
                              </div>
                              {(fu.date || fu.time) && (
                                <span className="text-[10px] text-slate-400 font-mono shrink-0">{fu.date}{fu.time ? ` ${fu.time}` : ''}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Stepper Edit Form Modal */}
      <BaseModal
        isOpen={editing}
        onClose={() => setEditing(false)}
        title="تعديل بيانات ملف القضية"
        description="تعديل البيانات القانونية لملف القضية الحالي ومراجعة الأطراف والخصوم"
        icon={Gavel}
        size="4xl"
        headerClassName="px-4 sm:px-6 py-2 sm:py-2.5"
        bodyClassName="px-3.5 sm:px-6 py-3 sm:py-4 space-y-4"
        subHeader={
          <div className="flex items-center justify-between gap-2 overflow-x-auto select-none py-0.5" dir="rtl">
            {[
              { id: 'judicial', label: 'البيانات القضائية', desc: 'المحكمة والدائرة', icon: Gavel },
              { id: 'litigants', label: 'أطراف الدعوى', desc: 'الموكلين والخصوم', icon: UserCheck },
              ...(isInvestigationActive ? [{ id: 'investigation', label: 'مرحلة التحقيق والنيابة', desc: 'التحقيق والتجديدات', icon: ShieldAlert }] : [])
            ].map((step, idx) => {
              const Icon = step.icon;
              const isActive = activeFormTab === step.id;
              const isCompleted = (activeFormTab === 'litigants' && idx === 0) || (activeFormTab === 'investigation' && idx < 2);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => {
                    setActiveFormTab(step.id as any);
                  }}
                  className={`flex items-center gap-2 text-right transition-all duration-200 outline-none cursor-pointer py-1 px-2.5 rounded-xl whitespace-nowrap shrink-0 ${
                    isActive ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80 font-bold' : 'text-slate-600 hover:bg-white/60'
                  }`}
                >
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-300 shrink-0 ${
                    isActive ? 'bg-slate-900 text-amber-400 shadow-xs ring-2 ring-amber-400/30' :
                    isCompleted ? 'bg-emerald-50 text-emerald-600 border border-emerald-200' :
                    'bg-white text-slate-400 border border-slate-200'
                  }`}>
                    {isCompleted ? <CheckCircle className="w-3.5 h-3.5 text-emerald-600" /> : <Icon className="w-3.5 h-3.5" />}
                  </div>
                  <div className="text-right">
                    <p className={`text-xs sm:text-[12.5px] font-black leading-tight ${isActive ? 'text-slate-900' : 'text-slate-600'}`}>
                      {step.label}
                    </p>
                    <p className="hidden md:block text-[9.5px] text-slate-400 font-semibold leading-tight mt-0.5">
                      {step.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        }
      >
        {/* Modal Content depending on activeFormTab */}
        <div className="space-y-6 text-right" dir="rtl">
          {activeFormTab === 'judicial' && (
            <div className="space-y-6 animate-fadeIn">
              {caseType === 'مجلس الدولة' ? (
                <>
                  {/* رقم ملف القضية بالمكتب — حقل مستقل خارج المراحل القضائية تماماً */}
                  <FormCard
                    title="رقم ملف القضية بالمكتب"
                    icon={FolderOpen}
                    headerAction={
                      <div className="flex items-center gap-1.5 cases-preserve-gap">
                        <span className="text-[11px] font-bold text-slate-500">نوع القضية:</span>
                        <select
                          aria-label="نوع القضية"
                          value={caseType}
                          onChange={(e) => setCaseType(e.target.value)}
                          className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all font-sans cursor-pointer"
                        >
                          <option value="جنايات">جنايات</option>
                          <option value="جنائي">جنائي</option>
                          <option value="جنح">جنح</option>
                          <option value="جنح طفل">جنح طفل</option>
                          <option value="جنح مرور">جنح مرور</option>
                          <option value="جنح مالية">جنح مالية</option>
                          <option value="جنح اقتصادية">جنح اقتصادية</option>
                          <option value="تهرب ضريبي">تهرب ضريبي</option>
                          <option value="إداري">إداري</option>
                          <option value="ادارى">ادارى</option>
                          <option value="مخالفات">مخالفات</option>
                          <option value="مدني">مدني</option>
                          <option value="تجاري">تجاري</option>
                          <option value="تجارى">تجارى</option>
                          <option value="عمال">عمال</option>
                          <option value="تعويضات">تعويضات</option>
                          <option value="إيجارات">إيجارات</option>
                          <option value="أحوال شخصية">أحوال شخصية</option>
                          <option value="صحة توقيع">صحة توقيع</option>
                          <option value="مجلس الدولة">مجلس الدولة</option>
                          <option value="تنفيذ">تنفيذ</option>
                          <option value="إشكالات">إشكالات</option>
                          <option value="منازعات تنفيذ">منازعات تنفيذ</option>
                          <option value="أخرى">أخرى (أدخل بالأسفل)</option>
                        </select>
                      </div>
                    }
                  >
                    <FormField label="رقم ملف القضية بالمكتب (اختياري)" isMono>
                      <div className="relative">
                        <span className="absolute right-3 top-2.5 text-slate-400">
                          <FolderOpen className="w-4 h-4" />
                        </span>
                        <input
                          type="text"
                          placeholder="مثال: م-2026/15"
                          value={officeFileNo}
                          onChange={(e) => setOfficeFileNo(e.target.value)}
                          className="w-full min-h-[42px] pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all font-mono text-left"
                          dir="ltr"
                        />
                      </div>
                    </FormField>
                  </FormCard>

                  {/* ١. أمام المحاكم الإدارية */}
                  <div
                    className={`relative bg-white border rounded-2xl p-4 sm:p-5 shadow-xs transition-all duration-200 ${
                      sc1Enabled ? 'border-amber-300/90 ring-1 ring-amber-500/10' : 'border-slate-200/90 hover:border-slate-300'
                    }`}
                  >
                    <label
                      className={`flex flex-wrap items-center justify-between gap-2.5 cursor-pointer select-none min-h-[44px] text-right cases-preserve-gap ${
                        sc1Enabled ? 'border-b border-slate-100/90 pb-3 mb-4' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 cases-preserve-gap">
                        <span className="relative inline-flex items-center justify-center shrink-0">
                          <input
                            type="checkbox"
                            checked={sc1Enabled}
                            onChange={(e) => setSc1Enabled(e.target.checked)}
                            className="peer sr-only"
                          />
                          <span
                            className={`w-5 h-5 sm:w-[22px] sm:h-[22px] rounded-md border-2 flex items-center justify-center transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-500/40 ${
                              sc1Enabled
                                ? 'bg-slate-900 border-slate-900 text-amber-400 shadow-xs'
                                : 'bg-slate-50 border-slate-300 text-transparent hover:border-amber-500/70'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        </span>
                        <div className="w-7 h-7 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/20">
                          <Scale className="w-3.5 h-3.5" />
                        </div>
                        <h4 className="text-xs sm:text-sm font-black text-slate-900 leading-snug">
                          ١. أمام المحاكم الإدارية
                        </h4>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 transition-colors ${
                          sc1Enabled
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200/80'
                        }`}
                      >
                        {sc1Enabled ? 'مفعّلة' : 'اضغط للتفعيل'}
                      </span>
                    </label>
                    {sc1Enabled && (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-2xl border border-slate-200/90 bg-slate-50/70">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <FormField label="رقم الدعوى أو الطعن" isMono>
                            <input
                              type="text"
                              placeholder="رقم الدعوى أو الطعن"
                              value={caseNo1st}
                              onChange={(e) => setCaseNo1st(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                          <FormField label="السنة القضائية" isMono>
                            <input
                              type="text"
                              placeholder="مثال: 2026"
                              value={caseYear1st}
                              onChange={(e) => setCaseYear1st(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                        </div>
                      </div>
                      <div className="p-4 rounded-2xl border border-teal-200/90 bg-teal-50/45 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-teal-200/70">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-teal-600 text-white text-xs font-bold flex items-center justify-center">١</span>
                            <h4 className="text-xs sm:text-sm font-bold text-teal-950">جلسات هيئة مفوضي الدولة</h4>
                          </div>
                          <span className="text-[11px] font-semibold text-teal-800 bg-white/90 border border-teal-200 px-2.5 py-0.5 rounded-lg">قسم فرعي مستقل • أمام المحاكم الإدارية</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <FormField label="تاريخ الجلسة">
                            <input type="date" value={scCommDate} onChange={(e) => setScCommDate(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="موعد الجلسة" isMono>
                            <input type="time" value={scCommTime} onChange={(e) => setScCommTime(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="رقم الدائرة">
                            <input type="text" placeholder="مثال: الدائرة الأولى مفوضين" value={scCommCircuit} onChange={(e) => setScCommCircuit(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="مقر الانعقاد">
                            <input type="text" placeholder="مثال: مبنى مجلس الدولة بالدقي" value={scCommVenue} onChange={(e) => setScCommVenue(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl border border-sky-200/90 bg-sky-50/45 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-sky-200/70">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center justify-center">٢</span>
                            <h4 className="text-xs sm:text-sm font-bold text-sky-950">جلسات المحكمة</h4>
                          </div>
                          <span className="text-[11px] font-semibold text-sky-800 bg-white/90 border border-sky-200 px-2.5 py-0.5 rounded-lg">قسم فرعي مستقل • أمام المحاكم الإدارية</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <FormField label="تاريخ الجلسة">
                            <input type="date" value={scCourtDate} onChange={(e) => setScCourtDate(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="موعد الجلسة" isMono>
                            <input type="time" value={scCourtTime} onChange={(e) => setScCourtTime(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="رقم الدائرة">
                            <input type="text" placeholder="مثال: الدائرة الثانية محاكم إدارية" value={scCourtCircuit} onChange={(e) => setScCourtCircuit(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="مقر الانعقاد">
                            <input type="text" placeholder="مثال: مجمع محاكم مجلس الدولة بالعباسية" value={scCourtVenue} onChange={(e) => setScCourtVenue(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                        </div>
                      </div>
                    </div>
                    )}
                  </div>

                  {/* ٢. أمام محكمة القضاء الإداري */}
                  <div
                    className={`relative bg-white border rounded-2xl p-4 sm:p-5 shadow-xs transition-all duration-200 ${
                      sc2Enabled ? 'border-amber-300/90 ring-1 ring-amber-500/10' : 'border-slate-200/90 hover:border-slate-300'
                    }`}
                  >
                    <label
                      className={`flex flex-wrap items-center justify-between gap-2.5 cursor-pointer select-none min-h-[44px] text-right cases-preserve-gap ${
                        sc2Enabled ? 'border-b border-slate-100/90 pb-3 mb-4' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 cases-preserve-gap">
                        <span className="relative inline-flex items-center justify-center shrink-0">
                          <input
                            type="checkbox"
                            checked={sc2Enabled}
                            onChange={(e) => setSc2Enabled(e.target.checked)}
                            className="peer sr-only"
                          />
                          <span
                            className={`w-5 h-5 sm:w-[22px] sm:h-[22px] rounded-md border-2 flex items-center justify-center transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-500/40 ${
                              sc2Enabled
                                ? 'bg-slate-900 border-slate-900 text-amber-400 shadow-xs'
                                : 'bg-slate-50 border-slate-300 text-transparent hover:border-amber-500/70'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        </span>
                        <div className="w-7 h-7 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/20">
                          <Scale className="w-3.5 h-3.5" />
                        </div>
                        <h4 className="text-xs sm:text-sm font-black text-slate-900 leading-snug">
                          ٢. أمام محكمة القضاء الإداري
                        </h4>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 transition-colors ${
                          sc2Enabled
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200/80'
                        }`}
                      >
                        {sc2Enabled ? 'مفعّلة' : 'اضغط للتفعيل'}
                      </span>
                    </label>
                    {sc2Enabled && (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-2xl border border-slate-200/90 bg-slate-50/70">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <FormField label="رقم الدعوى أو الطعن" isMono>
                            <input
                              type="text"
                              placeholder="رقم الدعوى أو الطعن"
                              value={caseNo2nd}
                              onChange={(e) => setCaseNo2nd(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                          <FormField label="السنة القضائية" isMono>
                            <input
                              type="text"
                              placeholder="مثال: 2026"
                              value={caseYear2nd}
                              onChange={(e) => setCaseYear2nd(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                        </div>
                      </div>
                      <div className="p-4 rounded-2xl border border-teal-200/90 bg-teal-50/45 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-teal-200/70">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-teal-600 text-white text-xs font-bold flex items-center justify-center">١</span>
                            <h4 className="text-xs sm:text-sm font-bold text-teal-950">جلسات هيئة مفوضي الدولة</h4>
                          </div>
                          <span className="text-[11px] font-semibold text-teal-800 bg-white/90 border border-teal-200 px-2.5 py-0.5 rounded-lg">قسم فرعي مستقل • أمام محكمة القضاء الإداري</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <FormField label="تاريخ الجلسة">
                            <input type="date" value={sc2CommDate} onChange={(e) => setSc2CommDate(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="موعد الجلسة" isMono>
                            <input type="time" value={sc2CommTime} onChange={(e) => setSc2CommTime(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="رقم الدائرة">
                            <input type="text" placeholder="مثال: الدائرة المختصة مفوضين" value={sc2CommCircuit} onChange={(e) => setSc2CommCircuit(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="مقر الانعقاد">
                            <input type="text" placeholder="مثال: مبنى مجلس الدولة بالدقي" value={sc2CommVenue} onChange={(e) => setSc2CommVenue(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl border border-sky-200/90 bg-sky-50/45 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-sky-200/70">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center justify-center">٢</span>
                            <h4 className="text-xs sm:text-sm font-bold text-sky-950">جلسات المحكمة</h4>
                          </div>
                          <span className="text-[11px] font-semibold text-sky-800 bg-white/90 border border-sky-200 px-2.5 py-0.5 rounded-lg">قسم فرعي مستقل • أمام محكمة القضاء الإداري</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <FormField label="تاريخ الجلسة">
                            <input type="date" value={sc2CourtDate} onChange={(e) => setSc2CourtDate(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="موعد الجلسة" isMono>
                            <input type="time" value={sc2CourtTime} onChange={(e) => setSc2CourtTime(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="رقم الدائرة">
                            <input type="text" placeholder="مثال: الدائرة الثانية قضاء إداري" value={sc2CourtCircuit} onChange={(e) => setSc2CourtCircuit(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="مقر الانعقاد">
                            <input type="text" placeholder="مثال: مجمع محاكم مجلس الدولة بالعباسية" value={sc2CourtVenue} onChange={(e) => setSc2CourtVenue(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                        </div>
                      </div>
                    </div>
                    )}
                  </div>

                  {/* ٣. أمام المحكمة الإدارية العليا */}
                  <div
                    className={`relative bg-white border rounded-2xl p-4 sm:p-5 shadow-xs transition-all duration-200 ${
                      sc3Enabled ? 'border-amber-300/90 ring-1 ring-amber-500/10' : 'border-slate-200/90 hover:border-slate-300'
                    }`}
                  >
                    <label
                      className={`flex flex-wrap items-center justify-between gap-2.5 cursor-pointer select-none min-h-[44px] text-right cases-preserve-gap ${
                        sc3Enabled ? 'border-b border-slate-100/90 pb-3 mb-4' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 cases-preserve-gap">
                        <span className="relative inline-flex items-center justify-center shrink-0">
                          <input
                            type="checkbox"
                            checked={sc3Enabled}
                            onChange={(e) => setSc3Enabled(e.target.checked)}
                            className="peer sr-only"
                          />
                          <span
                            className={`w-5 h-5 sm:w-[22px] sm:h-[22px] rounded-md border-2 flex items-center justify-center transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-500/40 ${
                              sc3Enabled
                                ? 'bg-slate-900 border-slate-900 text-amber-400 shadow-xs'
                                : 'bg-slate-50 border-slate-300 text-transparent hover:border-amber-500/70'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        </span>
                        <div className="w-7 h-7 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/20">
                          <Scale className="w-3.5 h-3.5" />
                        </div>
                        <h4 className="text-xs sm:text-sm font-black text-slate-900 leading-snug">
                          ٣. أمام المحكمة الإدارية العليا
                        </h4>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 transition-colors ${
                          sc3Enabled
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200/80'
                        }`}
                      >
                        {sc3Enabled ? 'مفعّلة' : 'اضغط للتفعيل'}
                      </span>
                    </label>
                    {sc3Enabled && (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-2xl border border-slate-200/90 bg-slate-50/70">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <FormField label="رقم الدعوى أو الطعن" isMono>
                            <input
                              type="text"
                              placeholder="رقم الدعوى أو الطعن"
                              value={cassationNumber}
                              onChange={(e) => setCassationNumber(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                          <FormField label="السنة القضائية" isMono>
                            <input
                              type="text"
                              placeholder="مثال: 2026"
                              value={cassationYear}
                              onChange={(e) => setCassationYear(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                        </div>
                      </div>
                      <div className="p-4 rounded-2xl border border-teal-200/90 bg-teal-50/45 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-teal-200/70">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-teal-600 text-white text-xs font-bold flex items-center justify-center">١</span>
                            <h4 className="text-xs sm:text-sm font-bold text-teal-950">جلسات هيئة مفوضي الدولة</h4>
                          </div>
                          <span className="text-[11px] font-semibold text-teal-800 bg-white/90 border border-teal-200 px-2.5 py-0.5 rounded-lg">قسم فرعي مستقل • أمام المحكمة الإدارية العليا</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <FormField label="تاريخ الجلسة">
                            <input type="date" value={sc3CommDate} onChange={(e) => setSc3CommDate(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="موعد الجلسة" isMono>
                            <input type="time" value={sc3CommTime} onChange={(e) => setSc3CommTime(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="رقم الدائرة">
                            <input type="text" placeholder="مثال: هيئة مفوضي الإدارية العليا" value={sc3CommCircuit} onChange={(e) => setSc3CommCircuit(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                          <FormField label="مقر الانعقاد">
                            <input type="text" placeholder="مثال: مبنى مجلس الدولة بالدقي" value={sc3CommVenue} onChange={(e) => setSc3CommVenue(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-teal-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all" />
                          </FormField>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl border border-sky-200/90 bg-sky-50/45 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-sky-200/70">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center justify-center">٢</span>
                            <h4 className="text-xs sm:text-sm font-bold text-sky-950">جلسات المحكمة</h4>
                          </div>
                          <span className="text-[11px] font-semibold text-sky-800 bg-white/90 border border-sky-200 px-2.5 py-0.5 rounded-lg">قسم فرعي مستقل • أمام المحكمة الإدارية العليا</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <FormField label="تاريخ الجلسة">
                            <input type="date" value={sc3CourtDate} onChange={(e) => setSc3CourtDate(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="موعد الجلسة" isMono>
                            <input type="time" value={sc3CourtTime} onChange={(e) => setSc3CourtTime(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="رقم الدائرة">
                            <input type="text" placeholder="مثال: الدائرة الأولى فحص / عليا" value={sc3CourtCircuit} onChange={(e) => setSc3CourtCircuit(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                          <FormField label="مقر الانعقاد">
                            <input type="text" placeholder="مثال: مبنى مجلس الدولة بالدقي" value={sc3CourtVenue} onChange={(e) => setSc3CourtVenue(e.target.value)} className="w-full min-h-[40px] px-3 py-2 bg-white border border-sky-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all" />
                          </FormField>
                        </div>
                      </div>
                    </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <FormCard title="بيانات درجة التقاضي ونوع الدعوى" icon={Gavel}>
                    <FormGrid cols={3}>
                      <FormField label="درجة التقاضي الحالية (محددة تلقائيًا)">
                        <div className="w-full px-3 py-2 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs font-black text-amber-950 flex items-center justify-between shadow-3xs">
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
                            <span>
                              {getCaseDegreeDisplayLabel(
                                computeCaseDegree(
                                  {
                                    caseNumberSecondInstance: caseNo2nd,
                                    courtSecondInstance: court2nd,
                                    cassationNumber: cassationNumber,
                                    courtCassation: courtCass,
                                    isInvestigationActive,
                                    investigationNumber
                                  },
                                  showAppealSection,
                                  showCassationSection
                                ),
                                caseType
                              )}
                            </span>
                          </span>
                          <span className="text-[10px] text-amber-800 font-bold bg-white/80 px-2 py-0.5 rounded-md border border-amber-500/10">
                            تحدّد تلقائيًا حسب المراحل المفعّلة
                          </span>
                        </div>
                      </FormField>

                      <FormField label="نوع القضية" required>
                        <select
                          value={caseType}
                          onChange={(e) => setCaseType(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all font-sans cursor-pointer"
                        >
                          <option value="جنايات">جنايات</option>
                          <option value="جنائي">جنائي</option>
                          <option value="جنح">جنح</option>
                          <option value="جنح طفل">جنح طفل</option>
                          <option value="جنح مرور">جنح مرور</option>
                          <option value="جنح مالية">جنح مالية</option>
                          <option value="جنح اقتصادية">جنح اقتصادية</option>
                          <option value="تهرب ضريبي">تهرب ضريبي</option>
                          <option value="إداري">إداري</option>
                          <option value="ادارى">ادارى</option>
                          <option value="مخالفات">مخالفات</option>
                          <option value="مدني">مدني</option>
                          <option value="تجاري">تجاري</option>
                          <option value="تجارى">تجارى</option>
                          <option value="عمال">عمال</option>
                          <option value="تعويضات">تعويضات</option>
                          <option value="إيجارات">إيجارات</option>
                          <option value="أحوال شخصية">أحوال شخصية</option>
                          <option value="صحة توقيع">صحة توقيع</option>
                          <option value="مجلس الدولة">مجلس الدولة</option>
                          <option value="تنفيذ">تنفيذ</option>
                          <option value="إشكالات">إشكالات</option>
                          <option value="منازعات تنفيذ">منازعات تنفيذ</option>
                          <option value="أخرى">أخرى (أدخل بالأسفل)</option>
                        </select>
                      </FormField>

                      <FormField label="رقم الملف بالمكتب (اختياري)" isMono>
                        <div className="relative">
                          <span className="absolute right-3 top-2.5 text-slate-400">
                            <File className="w-4 h-4" />
                          </span>
                          <input
                            type="text"
                            placeholder="مثال: م-2026/15"
                            value={officeFileNo}
                            onChange={(e) => setOfficeFileNo(e.target.value)}
                            className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all font-mono text-left"
                            dir="ltr"
                          />
                        </div>
                      </FormField>
                    </FormGrid>

                    <div className="flex flex-wrap items-center gap-6 mt-4 pt-2.5 border-t border-slate-100/60">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={isInvestigationActive}
                          onChange={(e) => {
                            const active = e.target.checked;
                            setIsInvestigationActive(active);
                            if (active) {
                              setStatus('قيد التحقيق');
                              setActiveFormTab('investigation');
                            } else {
                              if (status === 'قيد التحقيق') {
                                setStatus('متداولة بجلسات المحكمة');
                              }
                            }
                          }}
                          className="rounded border-slate-300 text-amber-500 focus:ring-amber-500 w-4 h-4"
                        />
                        <span className="text-xs font-bold text-slate-700">تفعيل مرحلة التحقيق (النيابة العامة والحبس الاحتياطي)</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showAppealSection}
                          onChange={(e) => {
                            setShowAppealSection(e.target.checked);
                            if (!e.target.checked && degree === 'استئناف') {
                              setDegree('أول درجة');
                            }
                          }}
                          className="rounded border-slate-300 text-amber-500 focus:ring-amber-500 w-4 h-4"
                        />
                        <span className="text-xs font-bold text-slate-700">تفعيل مرحلة الاستئناف</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showCassationSection}
                          onChange={(e) => {
                            setShowCassationSection(e.target.checked);
                            if (!e.target.checked && degree === 'نقض') {
                              setDegree(showAppealSection ? 'استئناف' : 'أول درجة');
                            }
                          }}
                          className="rounded border-slate-300 text-amber-500 focus:ring-amber-500 w-4 h-4"
                        />
                        <span className="text-xs font-bold text-slate-700">تفعيل مرحلة الطعن بالنقض</span>
                      </label>
                    </div>

                    {caseType === 'أخرى' && (
                      <div className="mt-4">
                        <FormField label="اكتب نوع القضية المخصص" required>
                          <input
                            type="text"
                            placeholder="مثال: تحكيم هندسي، استثمار"
                            value={customCaseType}
                            onChange={(e) => setCustomCaseType(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all font-sans"
                          />
                        </FormField>
                      </div>
                    )}

                    {/* الحقول التلقائية عند اختيار «جنح»: الرقم الإداري وسنة الرقم إن وُجد */}
                    {caseType === 'جنح' && (
                      <div className="mt-4 p-3.5 bg-amber-50/80 border border-amber-200/90 rounded-2xl shadow-3xs animate-fadeIn">
                        <div className="flex items-center gap-2 mb-2.5 text-xs font-bold text-amber-900">
                          <FileText className="w-4 h-4 text-amber-700" />
                          <span>بيانات الرقم الإداري المرتبط (اختياري - خاص بقضايا الجنح):</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <FormField label="الرقم الإداري (اختياري)" isMono>
                            <input
                              type="text"
                              placeholder="مثال: 1045"
                              value={administrativeNumber}
                              onChange={(e) => setAdministrativeNumber(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-amber-300/80 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                          <FormField label="سنة الرقم الإداري (اختياري)" isMono>
                            <input
                              type="text"
                              placeholder="مثال: 2026"
                              value={administrativeYear}
                              onChange={(e) => setAdministrativeYear(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-amber-300/80 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                        </div>
                      </div>
                    )}

                    {/* الحقول التلقائية عند اختيار «إداري»: رقم الجنح وسنة الرقم إن وُجد */}
                    {(caseType === 'إداري' || caseType === 'ادارى' || caseType === 'اداري' || caseType === 'إدارى') && (
                      <div className="mt-4 p-3.5 bg-rose-50/80 border border-rose-200/90 rounded-2xl shadow-3xs animate-fadeIn">
                        <div className="flex items-center gap-2 mb-2.5 text-xs font-bold text-rose-900">
                          <FileText className="w-4 h-4 text-rose-700" />
                          <span>بيانات رقم الجنح المرتبط (اختياري - خاص بالقضايا الإدارية):</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <FormField label="رقم الجنح (اختياري)" isMono>
                            <input
                              type="text"
                              placeholder="مثال: 3254"
                              value={misdemeanorNumber}
                              onChange={(e) => setMisdemeanorNumber(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-rose-300/80 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-rose-500/15 focus:border-rose-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                          <FormField label="سنة رقم الجنح (اختياري)" isMono>
                            <input
                              type="text"
                              placeholder="مثال: 2026"
                              value={misdemeanorYear}
                              onChange={(e) => setMisdemeanorYear(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-rose-300/80 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-rose-500/15 focus:border-rose-500 transition-all text-left font-mono"
                              dir="ltr"
                            />
                          </FormField>
                        </div>
                      </div>
                    )}
                  </FormCard>

                  <FormCard title="أولاً: مرحلة أول درجة" icon={Gavel}>
                <FormGrid cols={caseType === 'جنايات' ? 6 : 5}>
                  <FormField label="المحكمة">
                    <CourtSelect
                      value={court1st}
                      onChange={setCourt1st}
                      placeholder="مثال: محكمة أسرة التجمع"
                    />
                  </FormField>
                  <FormField label="مقر الانعقاد">
                    <input
                      type="text"
                      placeholder="مثال: القاهرة الجديدة"
                      value={venue1st}
                      onChange={(e) => setVenue1st(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all"
                    />
                  </FormField>
                  <FormField label="الدائرة">
                    <input
                      type="text"
                      placeholder="مثال: الدائرة 3 إيجارات"
                      value={circuit1st}
                      onChange={(e) => setCircuit1st(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all"
                    />
                  </FormField>
                  <FormField label="رقم القضية" required isMono>
                    <input
                      type="text"
                      placeholder="رقم الدعوى"
                      value={caseNo1st}
                      onChange={(e) => setCaseNo1st(e.target.value)}
                      required
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all text-left font-mono"
                      dir="ltr"
                    />
                  </FormField>
                  <FormField label="سنة القضية" required isMono>
                    <input
                      type="text"
                      placeholder="2026"
                      value={caseYear1st}
                      onChange={(e) => setCaseYear1st(e.target.value)}
                      required
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all text-left font-mono"
                      dir="ltr"
                    />
                  </FormField>
                  {caseType === 'جنايات' && (
                    <FormField label="الرقم الكلي" isMono>
                      <input
                        type="text"
                        placeholder="الرقم الكلي"
                        value={totalCaseNumber}
                        onChange={(e) => setTotalCaseNumber(e.target.value)}
                        className="w-full px-3 py-1.5 bg-amber-50/50 border border-amber-300 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all text-left font-mono font-bold text-amber-950"
                        dir="ltr"
                      />
                    </FormField>
                  )}
                </FormGrid>

                {/* المتابعة وتاريخ الجلسة القادمة لمرحلة أول درجة */}
                <div className="mt-4 pt-3 border-t border-slate-150 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Calendar className="w-4 h-4 text-amber-600" />
                    <span>المتابعة وتاريخ الجلسة القادمة (أول درجة):</span>
                  </div>
                  <FormGrid cols={4}>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-700 block">
                          تاريخ الجلسة القادمة
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none bg-slate-50 px-2 py-0.5 rounded-lg border border-slate-200/80 hover:bg-amber-50/50 hover:border-amber-200 transition-colors">
                          <input
                            type="checkbox"
                            checked={noHearingSpecified1st}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setNoHearingSpecified1st(checked);
                              if (checked) {
                                setNextHearing1st('');
                              }
                            }}
                            className="w-3.5 h-3.5 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
                          />
                          <span className="text-[11px] font-bold text-slate-600 hover:text-amber-700">
                            لا توجد جلسة محددة
                          </span>
                        </label>
                      </div>

                      {noHearingSpecified1st ? (
                        <div className="w-full px-3 py-2 bg-slate-100/90 border border-dashed border-slate-300 rounded-xl text-xs font-medium text-slate-500 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                            لا توجد جلسة محددة (غير مدرجة بالأجندة)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setNoHearingSpecified1st(false);
                            }}
                            className="text-[11px] text-amber-700 hover:text-amber-800 font-bold underline cursor-pointer"
                          >
                            تحديد تاريخ
                          </button>
                        </div>
                      ) : (
                        <input
                          type="date"
                          value={nextHearing1st}
                          onChange={(e) => {
                            setNextHearing1st(e.target.value);
                            if (e.target.value) {
                              setNoHearingSpecified1st(false);
                            }
                          }}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:border-amber-500 transition-colors"
                        />
                      )}
                    </div>
                    <FormField label="ساعة انعقاد الجلسة" isMono>
                      <input
                        type="time"
                        value={nextHearingTime1st}
                        disabled={noHearingSpecified1st}
                        onChange={(e) => setNextHearingTime1st(e.target.value)}
                        className={`w-full px-3 py-2 border rounded-xl text-xs font-mono transition-colors ${
                          noHearingSpecified1st 
                            ? 'bg-slate-100/60 border-slate-200 text-slate-400 cursor-not-allowed' 
                            : 'bg-slate-50 border-slate-200 text-slate-800 focus:bg-white'
                        }`}
                      />
                    </FormField>
                    <FormField label="حالة رول الجلسة والدعوى">
                      <input
                        type="text"
                        placeholder="مثال: مؤجلة للاطلاع..."
                        value={status1st}
                        onChange={(e) => setStatus1st(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                      />
                    </FormField>
                    <FormField label="رقم الحصر (إن وجد)">
                      <input
                        type="text"
                        placeholder="حصر التنفيذ أو الحصر العقاري"
                        value={enforcementNo1st}
                        onChange={(e) => setEnforcementNo1st(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                      />
                    </FormField>
                  </FormGrid>
                </div>
              </FormCard>

              {showAppealSection && (
                <FormCard title="ثانياً: مرحلة الاستئناف" icon={Gavel}>
                  <div className="absolute top-4 left-4">
                    {degree !== 'استئناف' && degree !== 'نقض' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowAppealSection(false);
                          setCaseNo2nd('');
                          setCaseYear2nd('');
                          setCourt2nd('');
                          setVenue2nd('');
                          setCircuit2nd('');
                          setNextHearing2nd('');
                          setNextHearingTime2nd('09:00');
                          setNoHearingSpecified2nd(false);
                          setStatus2nd('متداولة بجلسات المحكمة');
                          setEnforcementNo2nd('');
                          setSc2CommDate('');
                          setSc2CommTime('09:00');
                          setSc2CommCircuit('');
                          setSc2CommVenue('');
                          setSc2CourtDate('');
                          setSc2CourtTime('09:00');
                          setSc2CourtCircuit('');
                          setSc2CourtVenue('');
                        }}
                        className="text-xs text-red-500 hover:text-red-700 font-bold cursor-pointer"
                      >
                        إلغاء التفعيل وحذف البيانات
                      </button>
                    )}
                  </div>
                  <FormGrid cols={5}>
                    <FormField label="المحكمة">
                      <CourtSelect
                        value={court2nd}
                        onChange={setCourt2nd}
                        placeholder={caseType === 'مجلس الدولة' ? 'مثال: المحكمة الإدارية الاستئنافية' : 'مثال: استئناف عالي شمال'}
                      />
                    </FormField>
                    <FormField label="مقر الانعقاد">
                      <input
                        type="text"
                        placeholder="مثال: العباسية"
                        value={venue2nd}
                        onChange={(e) => setVenue2nd(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                      />
                    </FormField>
                    <FormField label="الدائرة">
                      <input
                        type="text"
                        placeholder={caseType === 'مجلس الدولة' ? 'الدائرة المختصة' : 'الدائرة 5 مستأنف'}
                        value={circuit2nd}
                        onChange={(e) => setCircuit2nd(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                      />
                    </FormField>
                    <FormField label={caseType === 'مجلس الدولة' ? 'رقم ثاني درجة' : 'رقم الاستئناف'} isMono>
                      <input
                        type="text"
                        placeholder={caseType === 'مجلس الدولة' ? 'رقم الدعوى' : 'رقم الاستئناف'}
                        value={caseNo2nd}
                        onChange={(e) => setCaseNo2nd(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white text-left font-mono"
                        dir="ltr"
                      />
                    </FormField>
                    <FormField label={caseType === 'مجلس الدولة' ? 'سنة ثاني درجة' : 'سنة الاستئناف'} isMono>
                      <input
                        type="text"
                        placeholder="السنة"
                        value={caseYear2nd}
                        onChange={(e) => setCaseYear2nd(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white text-left font-mono"
                        dir="ltr"
                      />
                    </FormField>
                  </FormGrid>

                  {/* المتابعة وتاريخ الجلسة القادمة للمرحلة الثانية */}
                  <div className="mt-4 pt-3 border-t border-slate-150 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                      <Calendar className="w-4 h-4 text-amber-600" />
                      <span>{caseType === 'مجلس الدولة' ? 'المتابعة وتاريخ الجلسة القادمة (ثاني درجة):' : 'المتابعة وتاريخ الجلسة القادمة (الاستئناف):'}</span>
                    </div>
                    <FormGrid cols={4}>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700 block">
                            تاريخ الجلسة القادمة
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none bg-slate-50 px-2 py-0.5 rounded-lg border border-slate-200/80 hover:bg-amber-50/50 hover:border-amber-200 transition-colors">
                            <input
                              type="checkbox"
                              checked={noHearingSpecified2nd}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setNoHearingSpecified2nd(checked);
                                if (checked) {
                                  setNextHearing2nd('');
                                }
                              }}
                              className="w-3.5 h-3.5 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
                            />
                            <span className="text-[11px] font-bold text-slate-600 hover:text-amber-700">
                              لا توجد جلسة محددة
                            </span>
                          </label>
                        </div>

                        {noHearingSpecified2nd ? (
                          <div className="w-full px-3 py-2 bg-slate-100/90 border border-dashed border-slate-300 rounded-xl text-xs font-medium text-slate-500 flex items-center justify-between">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                              لا توجد جلسة محددة (غير مدرجة بالأجندة)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setNoHearingSpecified2nd(false);
                              }}
                              className="text-[11px] text-amber-700 hover:text-amber-800 font-bold underline cursor-pointer"
                            >
                              تحديد تاريخ
                            </button>
                          </div>
                        ) : (
                          <input
                            type="date"
                            value={nextHearing2nd}
                            onChange={(e) => {
                              setNextHearing2nd(e.target.value);
                              if (e.target.value) {
                                setNoHearingSpecified2nd(false);
                              }
                            }}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:border-amber-500 transition-colors"
                          />
                        )}
                      </div>
                      <FormField label="ساعة انعقاد الجلسة" isMono>
                        <input
                          type="time"
                          value={nextHearingTime2nd}
                          disabled={noHearingSpecified2nd}
                          onChange={(e) => setNextHearingTime2nd(e.target.value)}
                          className={`w-full px-3 py-2 border rounded-xl text-xs font-mono transition-colors ${
                            noHearingSpecified2nd 
                              ? 'bg-slate-100/60 border-slate-200 text-slate-400 cursor-not-allowed' 
                              : 'bg-slate-50 border-slate-200 text-slate-800 focus:bg-white'
                          }`}
                        />
                      </FormField>
                      <FormField label="حالة رول الجلسة والدعوى">
                        <input
                          type="text"
                          placeholder="مثال: مؤجلة للاطلاع..."
                          value={status2nd}
                          onChange={(e) => setStatus2nd(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                        />
                      </FormField>
                      <FormField label="رقم الحصر (إن وجد)">
                        <input
                          type="text"
                          placeholder="حصر التنفيذ أو الحصر العقاري"
                          value={enforcementNo2nd}
                          onChange={(e) => setEnforcementNo2nd(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                        />
                      </FormField>
                    </FormGrid>
                  </div>

                  {/* بيانات جلسات الدعوى لقضايا مجلس الدولة محجوبة هنا لأن لها تنظيمها الخاص أعلى النموذج */}
                </FormCard>
              )}

              {showCassationSection && (
                <FormCard title="ثالثاً: مرحلة الطعن بالنقض" icon={Gavel}>
                  <div className="absolute top-4 left-4">
                    {degree !== 'نقض' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowCassationSection(false);
                          setCassationNumber('');
                          setCassationYear('');
                          setCourtCass('');
                          setVenueCass('');
                          setCircuitCass('');
                          setNextHearingCass('');
                          setNextHearingTimeCass('09:00');
                          setNoHearingSpecifiedCass(false);
                          setStatusCass('متداولة بجلسات المحكمة');
                          setEnforcementNoCass('');
                        }}
                        className="text-xs text-red-500 hover:text-red-700 font-bold cursor-pointer"
                      >
                        إلغاء التفعيل وحذف البيانات
                      </button>
                    )}
                  </div>
                  <FormGrid cols={5}>
                    <FormField label="محكمة النقض (أو المختصة)">
                      <CourtSelect
                        value={courtCass}
                        onChange={setCourtCass}
                        placeholder="مثال: محكمة النقض العليا"
                      />
                    </FormField>
                    <FormField label="مقر الانعقاد">
                      <input
                        type="text"
                        placeholder="مثال: دار القضاء العالي"
                        value={venueCass}
                        onChange={(e) => setVenueCass(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                      />
                    </FormField>
                    <FormField label="الدائرة">
                      <input
                        type="text"
                        placeholder="مثال: الدائرة الجنائية"
                        value={circuitCass}
                        onChange={(e) => setCircuitCass(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                      />
                    </FormField>
                    <FormField label="رقم الطعن" isMono>
                      <input
                        type="text"
                        placeholder="رقم الطعن"
                        value={cassationNumber}
                        onChange={(e) => setCassationNumber(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white text-left font-mono"
                        dir="ltr"
                      />
                    </FormField>
                    <FormField label="سنة الطعن" isMono>
                      <input
                        type="text"
                        placeholder="السنة"
                        value={cassationYear}
                        onChange={(e) => setCassationYear(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white text-left font-mono"
                        dir="ltr"
                      />
                    </FormField>
                  </FormGrid>

                  {/* المتابعة وتاريخ الجلسة القادمة للمرحلة الثالثة */}
                  <div className="mt-4 pt-3 border-t border-slate-150 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                      <Calendar className="w-4 h-4 text-amber-600" />
                      <span>المتابعة وتاريخ الجلسة القادمة (النقض):</span>
                    </div>
                    <FormGrid cols={4}>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700 block">
                            تاريخ الجلسة القادمة
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none bg-slate-50 px-2 py-0.5 rounded-lg border border-slate-200/80 hover:bg-amber-50/50 hover:border-amber-200 transition-colors">
                            <input
                              type="checkbox"
                              checked={noHearingSpecifiedCass}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setNoHearingSpecifiedCass(checked);
                                if (checked) {
                                  setNextHearingCass('');
                                }
                              }}
                              className="w-3.5 h-3.5 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
                            />
                            <span className="text-[11px] font-bold text-slate-600 hover:text-amber-700">
                              لا توجد جلسة محددة
                            </span>
                          </label>
                        </div>

                        {noHearingSpecifiedCass ? (
                          <div className="w-full px-3 py-2 bg-slate-100/90 border border-dashed border-slate-300 rounded-xl text-xs font-medium text-slate-500 flex items-center justify-between">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                              لا توجد جلسة محددة (غير مدرجة بالأجندة)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setNoHearingSpecifiedCass(false);
                              }}
                              className="text-[11px] text-amber-700 hover:text-amber-800 font-bold underline cursor-pointer"
                            >
                              تحديد تاريخ
                            </button>
                          </div>
                        ) : (
                          <input
                            type="date"
                            value={nextHearingCass}
                            onChange={(e) => {
                              setNextHearingCass(e.target.value);
                              if (e.target.value) {
                                setNoHearingSpecifiedCass(false);
                              }
                            }}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:border-amber-500 transition-colors"
                          />
                        )}
                      </div>
                      <FormField label="ساعة انعقاد الجلسة" isMono>
                        <input
                          type="time"
                          value={nextHearingTimeCass}
                          disabled={noHearingSpecifiedCass}
                          onChange={(e) => setNextHearingTimeCass(e.target.value)}
                          className={`w-full px-3 py-2 border rounded-xl text-xs font-mono transition-colors ${
                            noHearingSpecifiedCass 
                              ? 'bg-slate-100/60 border-slate-200 text-slate-400 cursor-not-allowed' 
                              : 'bg-slate-50 border-slate-200 text-slate-800 focus:bg-white'
                          }`}
                        />
                      </FormField>
                      <FormField label="حالة رول الجلسة والدعوى">
                        <input
                          type="text"
                          placeholder="مثال: مؤجلة للاطلاع..."
                          value={statusCass}
                          onChange={(e) => setStatusCass(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                        />
                      </FormField>
                      <FormField label="رقم الحصر (إن وجد)">
                        <input
                          type="text"
                          placeholder="حصر التنفيذ أو الحصر العقاري"
                          value={enforcementNoCass}
                          onChange={(e) => setEnforcementNoCass(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                        />
                      </FormField>
                    </FormGrid>
                  </div>
                </FormCard>
              )}
                </>
              )}

              {/* General Case Subject, Notes & Prosecution (بدون قسم متابعة أو جلسات خارج المراحل) */}
              <FormCard title={isInvestigationActive ? "موضوع الدعوى والملاحظات والنيابة العامة" : "موضوع الدعوى والملاحظات"} icon={FileText}>
                {isInvestigationActive && (caseType === 'جنايات' || caseType === 'جنائي' || caseType === 'جنح' || caseType === 'جنح طفل' || caseType === 'جنح مرور' || caseType === 'جنح مالية' || caseType === 'جنح اقتصادية' || caseType === 'تهرب ضريبي' || caseType === 'ادارى' || caseType === 'مخالفات') && (
                  <div className="mb-4">
                    <FormField label="اسم السيد عضو النيابة العامة المسؤول عن المحضر">
                      <input
                        type="text"
                        placeholder="الأستاذ وكيل النيابة أو رئيس النيابة"
                        value={prosecutor}
                        onChange={(e) => setProsecutor(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                      />
                    </FormField>
                  </div>
                )}

                <div className="mt-4 space-y-4">
                  <FormField label="موضوع الدعوى">
                    <textarea
                      placeholder="اكتب موضوع القضية أو عريضة الدعوى بشكل واضح هنا..."
                      value={caseSubject}
                      onChange={(e) => setCaseSubject(e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 transition-all font-sans text-right"
                    />
                  </FormField>

                  <FormField label="هيئة المحكمة (القضاة)">
                    <input
                      type="text"
                      placeholder="مثال: المستشار رئيس الدائرة وعضوية السادة الأجلاء"
                      value={courtBench}
                      onChange={(e) => setCourtBench(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                    />
                  </FormField>

                  <FormField label="المحامي المسؤول بالملف والمرافعة" required>
                    <select
                      value={assignedLawyerId}
                      onChange={(e) => setAssignedLawyerId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 transition-all font-sans cursor-pointer"
                    >
                      <option value="">اختر المحامي المسؤول...</option>
                      {users.map(u => (
                        <option key={u.id} value={u.id}>{u.fullName} ({u.title})</option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="ملاحظات ودفوع جوهرية بالملف">
                    <textarea
                      placeholder="اكتب أية دفوع أو ثغرات أو تعليمات للمرافعة هنا..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 transition-all font-sans text-right"
                    />
                  </FormField>
                </div>
              </FormCard>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    if (!caseNo1st.trim()) {
                      alert('يرجى كتابة رقم القضية في مرحلة أول درجة للتمكن من المتابعة.');
                      return;
                    }
                    if (!caseYear1st.trim()) {
                      alert('يرجى كتابة سنة القضية في مرحلة أول درجة للتمكن من المتابعة.');
                      return;
                    }
                    setActiveFormTab('litigants');
                  }}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-amber-400 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95 animate-pulse"
                >
                  <span>الخطوة التالية: أطراف الدعوى</span>
                  <ArrowRight className="w-4 h-4 rotate-180" />
                </button>
              </div>
            </div>
          )}

          {activeFormTab === 'litigants' && (
            <div className="space-y-6 animate-fadeIn">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-500/10 border border-amber-500/20 p-4 rounded-2xl mb-4">
                <span className="text-xs font-black text-slate-800 flex items-center gap-1.5 select-none">
                  <PlusCircle className="w-4 h-4 text-amber-600 animate-pulse" />
                  إجراءات سريعة لإضافة الأطراف:
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={addFormClient}
                    className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white hover:text-amber-300 text-xs rounded-xl font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 text-amber-400" />
                    إضافة موكل جديد 👤
                  </button>
                  <button
                    type="button"
                    onClick={addFormOpponent}
                    className="px-3.5 py-1.5 bg-red-950 hover:bg-red-900 text-red-50 hover:text-amber-200 text-xs rounded-xl font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                  >
                    <ShieldAlert className="w-4 h-4 text-red-400" />
                    إضافة خصم جديد ⚖️
                  </button>
                </div>
              </div>

              <FormCard title="الموكلين وأصحاب الشأن (الطرف الأول)" icon={UserCheck}>
                <div className="space-y-4 pt-2">
                  {formClients.map((cl, idx) => (
                    <div key={idx} className="bg-slate-50 hover:bg-slate-100/50 border border-slate-150 rounded-xl p-4 transition-all duration-200 relative">
                      <div className="flex items-center justify-between mb-3 border-b border-slate-200/60 pb-2">
                        <span className="bg-slate-900 text-slate-100 text-[10px] font-black px-2.5 py-1 rounded-md">
                          الموكل رقم {idx + 1}
                        </span>
                        {formClients.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeFormClient(idx)}
                            className="text-red-500 hover:text-red-700 transition-colors p-1 cursor-pointer"
                            title="حذف هذا الموكل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="space-y-3">
                        {/* Client Selection & Fast Search - Directly Adjacent Without Excess Space */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-end">
                          <div>
                            <FormField label="اختر موكل مسجل بالنظام (اختياري)">
                              <select
                                value={clients && clients.some(c => c && (c.id === cl?.id || c.name === cl?.name)) ? (cl?.id || cl?.name || '') : ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val) {
                                    const found = clients.find(c => c && (c.id === val || c.name === val));
                                    if (found) {
                                      updateFormClient(idx, {
                                        name: found.name,
                                        phone: found.phone || '',
                                        email: found.email || '',
                                        id: found.id
                                      });
                                    }
                                  } else {
                                    updateFormClient(idx, { name: '', phone: '', email: '', id: '' });
                                  }
                                }}
                                className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold cursor-pointer hover:border-amber-400 focus:outline-hidden transition-colors"
                              >
                                <option value="">-- اختر موكل مسجل بالنظام --</option>
                                {(clients || []).map(c => c ? (
                                  <option key={c.id || Math.random()} value={c.id || c.name || ''}>
                                    {c.name || 'موكل'} {c.phone ? `(${c.phone})` : ''}
                                  </option>
                                ) : null)}
                              </select>
                            </FormField>
                          </div>

                          <div>
                            <FormField label="🔍 خانة البحث السريع بالاسم (ثلاثي/كامل):">
                              <SearchableClientDropdown
                                clients={clients || []}
                                selectedName={cl?.name || ''}
                                selectedId={cl?.id || ''}
                                onSelect={(found) => {
                                  if (found) {
                                    updateFormClient(idx, {
                                      name: found.name,
                                      phone: found.phone || '',
                                      email: found.email || '',
                                      id: found.id
                                    });
                                  } else {
                                    updateFormClient(idx, { name: '', phone: '', email: '', id: '' });
                                  }
                                }}
                                hasError={!cl?.name?.trim()}
                                placeholder="🔍 اكتب اسم الموكل (ثلاثي/كامل) للبحث الفوري..."
                              />
                            </FormField>
                          </div>
                        </div>

                        {/* Client Details Grid */}
                        <FormGrid cols={4}>
                          <FormField label="الاسم بالكامل (مطلوب)" required>
                            <input
                              type="text"
                              placeholder="مثال: أحمد محمد علي"
                              value={cl?.name || ''}
                              onChange={(e) => updateFormClient(idx, { name: e.target.value })}
                              required
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold"
                            />
                          </FormField>

                          <FormField label="الصفة بالدعوى (مطلوب)" required>
                            <SearchableDropdown
                              value={cl.role || ''}
                              onChange={(val) => updateFormClient(idx, { role: val })}
                              options={capacityOptions}
                              placeholder="اختر الصفة بالدعوى (مطلوب)"
                              required
                            />
                          </FormField>

                          <FormField label="رقم الهاتف (اختياري)" isMono>
                            <input
                              type="tel"
                              placeholder="مثال: 01xxxxxxxxx"
                              value={cl.phone}
                              onChange={(e) => updateFormClient(idx, { phone: e.target.value })}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-left"
                              dir="ltr"
                            />
                          </FormField>

                          <FormField label="البريد الإلكتروني (اختياري)" isMono>
                            <input
                              type="email"
                              placeholder="example@mail.com"
                              value={cl.email}
                              onChange={(e) => updateFormClient(idx, { email: e.target.value })}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-left"
                              dir="ltr"
                            />
                          </FormField>
                        </FormGrid>
                      </div>
                    </div>
                  ))}
                </div>
              </FormCard>

              <FormCard title="الخصوم وأطراف النزاع (الطرف الثاني)" icon={ShieldAlert}>
                <div className="space-y-4 pt-2">
                  {formOpponents.map((opp, idx) => (
                    <div key={idx} className="bg-slate-50 hover:bg-slate-100/50 border border-slate-150 rounded-xl p-4 transition-all duration-200 relative">
                      <div className="flex items-center justify-between mb-3 border-b border-slate-200/60 pb-2">
                        <span className="bg-red-950 text-red-100 text-[10px] font-black px-2.5 py-1 rounded-md">
                          الخصم رقم {idx + 1}
                        </span>
                        {formOpponents.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeFormOpponent(idx)}
                            className="text-red-500 hover:text-red-700 transition-colors p-1 cursor-pointer"
                            title="حذف هذا الخصم"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <FormGrid cols={3}>
                        <FormField label="اسم الخصم بالكامل (مطلوب)" required>
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="الاسم بالكامل أو اسم الشركة الخصم"
                              value={opp?.name || ''}
                              onChange={(e) => {
                                const newName = e.target.value;
                                const isPublicProsecution = newName.trim() === 'النيابة العامة';
                                const updatedFields: Partial<Opponent> = { name: newName };
                                if (!isPublicProsecution && opp?.role === 'سلطة اتهام') {
                                  updatedFields.role = 'مدعى عليه';
                                }
                                updateFormOpponent(idx, updatedFields);
                              }}
                              required
                              className="w-full px-3 py-1.5 pl-24 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-right"
                            />
                            <button
                              type="button"
                              onClick={() => updateFormOpponent(idx, { name: 'النيابة العامة', role: 'سلطة اتهام' })}
                              className="absolute left-1.5 top-1/2 -translate-y-1/2 bg-amber-50 hover:bg-amber-500 hover:text-white border border-amber-200 hover:border-amber-500 text-[10px] text-amber-700 font-extrabold px-2.5 py-1 rounded-md transition-all duration-150 cursor-pointer shadow-sm"
                              title="اختيار النيابة العامة كخصم وتحديد صفتها كـ سلطة اتهام"
                            >
                              النيابة العامة
                            </button>
                          </div>
                        </FormField>

                        <FormField label="الصفة بالدعوى (مطلوب)" required>
                          <SearchableDropdown
                            value={opp?.role || ''}
                            onChange={(val) => updateFormOpponent(idx, { role: val })}
                            options={opp?.name && opp.name.trim() === 'النيابة العامة' ? [...capacityOptions, 'سلطة اتهام'] : capacityOptions}
                            placeholder="اختر الصفة بالدعوى (مطلوب)"
                            required
                          />
                        </FormField>

                        <FormField label="هاتف الخصم (اختياري)" isMono>
                          <input
                            type="tel"
                            placeholder="رقم الهاتف"
                            value={opp.phone}
                            onChange={(e) => updateFormOpponent(idx, { phone: e.target.value })}
                            className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-left"
                            dir="ltr"
                          />
                        </FormField>
                      </FormGrid>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-3">
                        <div className="md:col-span-2">
                          <FormField label="عنوان الخصم لإعلان الصحيفة (اختياري)">
                            <input
                              type="text"
                              placeholder="العنوان التفصيلي لإعلان المحضرين"
                              value={opp.address || ''}
                              onChange={(e) => updateFormOpponent(idx, { address: e.target.value })}
                              className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                            />
                          </FormField>
                        </div>
                        <FormField label="الزميل محامي الخصم والمكتب (اختياري)">
                          <input
                            type="text"
                            placeholder="الأستاذ محامي الطرف الثاني"
                            value={opp.lawyer || ''}
                            onChange={(e) => updateFormOpponent(idx, { lawyer: e.target.value })}
                            className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                        </FormField>
                      </div>
                    </div>
                  ))}
                </div>
              </FormCard>

              <div className="flex justify-between items-center gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveFormTab('judicial')}
                  className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>الخطوة السابقة</span>
                </button>

                <div className="flex items-center gap-2">
                  {isInvestigationActive && (
                    <button
                      type="button"
                      onClick={() => setActiveFormTab('investigation')}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95"
                    >
                      <span>الخطوة التالية: مرحلة التحقيق والنيابة</span>
                      <ArrowRight className="w-4 h-4 rotate-180" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSave}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>حفظ وتحديث بيانات الملف</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeFormTab === 'investigation' && (
            <div className="space-y-6 animate-fadeIn">
              <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl mb-4 space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInvestigationActive}
                    onChange={(e) => setIsInvestigationActive(e.target.checked)}
                    className="w-4 h-4 text-amber-600 rounded border-amber-300 focus:ring-amber-500 cursor-pointer"
                  />
                  <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-600" />
                    <span>تفعيل وتسجيل بيانات مرحلة التحقيق الجنائي لدى النيابة العامة</span>
                  </span>
                </label>
                <p className="text-[11px] text-amber-800 font-medium leading-relaxed">
                  عند التفعيل، سيتم إدراج كامل بيانات وقرارات ومحاضر النيابة العامة وجلسات تجديد الحبس ضمن ملف القضية الشامل والتقرير المطبوع.
                </p>
              </div>

              {isInvestigationActive && (
                <>
                  <FormCard title="بيانات مرحلة التحقيق والتحقيقات الجنائية" icon={ShieldAlert}>

                <FormGrid cols={2}>
                  <FormField label="رقم التحقيق / رقم النيابة">
                    <input
                      type="text"
                      placeholder="مثال: 1234"
                      value={investigationNumber}
                      onChange={(e) => setInvestigationNumber(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                    />
                  </FormField>

                  <FormField label="النيابة المختصة / جهة التحقيق">
                    <input
                      type="text"
                      placeholder="مثال: نيابة الأموال العامة / نيابة أول الشيخ زايد"
                      value={investigationAuthority}
                      onChange={(e) => setInvestigationAuthority(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                    />
                  </FormField>
                </FormGrid>

                <FormGrid cols={2} className="mt-4">
                  <FormField label="تاريخ بدء التحقيق">
                    <input
                      type="date"
                      value={investigationStartDate}
                      onChange={(e) => setInvestigationStartDate(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                    />
                  </FormField>

                  <FormField label="حالة وموقف المتهم بالتحقيقات">
                    <select
                      value={investigationDefendantStatus}
                      onChange={(e) => setInvestigationDefendantStatus(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      <option value="محبوس احتياطياً">محبوس احتياطياً</option>
                      <option value="مفرج عنه بكفالة">مفرج عنه بكفالة مالية</option>
                      <option value="مفرج عنه بضمان محل الإقامة">مفرج عنه بضمان محل الإقامة</option>
                      <option value="تمت الإحالة للمحاكمة">تمت الإحالة للمحاكمة الجنائية</option>
                      <option value="معارض في أمر حبس">معارض في أمر حبس</option>
                      <option value="حفظ الأوراق">حفظ الأوراق قطعي/مؤقت</option>
                      <option value="قيد التحقيق">قيد التحقيق المستمر</option>
                    </select>
                  </FormField>
                </FormGrid>

                <div className="mt-4">
                  <FormField label="ملاحظات وتفاصيل مرحلة التحقيق والتجديد">
                    <textarea
                      rows={3}
                      placeholder="اكتب أي ملاحظات خاصة بقرارات التحقيق ومواجهات النيابة هنا..."
                      value={investigationNotes}
                      onChange={(e) => setInvestigationNotes(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium"
                    />
                  </FormField>
                </div>
              </FormCard>

              {/* Detention Renewals Manager */}
              <div className="bg-white border-2 border-amber-200/80 rounded-2xl p-4 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-700">
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-800">
                        سجل قرارات وتجديدات الحبس الاحتياطي ({detentionRenewals.length})
                      </h4>
                      <p className="text-[10px] text-slate-500 font-medium">
                        تثبيت مواعيد الجلسات وتحديث الجلسة القادمة ومزامنتها تلقائياً مع الأجندة
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const today = new Date().toISOString().split('T')[0];
                      setDetentionRenewals([
                        ...detentionRenewals,
                        {
                          id: `ren-${Date.now()}`,
                          renewalDate: today,
                          date: today,
                          nextRenewalDate: '',
                          durationDays: 15,
                          authority: 'النيابة العامة',
                          nextAuthority: 'غرفة المشورة / النيابة',
                          notes: ''
                        }
                      ]);
                    }}
                    className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 border border-amber-500/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة تجديد حبس</span>
                  </button>
                </div>

                {detentionRenewals.length === 0 ? (
                  <div className="p-4 bg-slate-50 border border-slate-200/60 rounded-xl text-center text-xs text-slate-500">
                    لا توجد تجديدات مسجلة بعد. اضغط على "+ إضافة تجديد حبس" لإضافة وتثبيت جلسة تجديد.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {detentionRenewals.map((ren, idx) => (
                      <div key={ren.id || idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50/80 border border-amber-200/60 p-3 rounded-xl text-xs relative">
                        <div className="col-span-12 sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">تاريخ التجديد</label>
                          <input
                            type="date"
                            value={ren.renewalDate || ren.date || ''}
                            onChange={(e) => {
                              const updated = [...detentionRenewals];
                              updated[idx].renewalDate = e.target.value;
                              updated[idx].date = e.target.value;
                              setDetentionRenewals(updated);
                            }}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                          />
                        </div>

                        <div className="col-span-12 sm:col-span-2">
                          <label className="block text-[10px] font-bold text-amber-800 mb-0.5">جلسة التجديد القادمة</label>
                          <input
                            type="date"
                            value={ren.nextRenewalDate || ''}
                            onChange={(e) => {
                              const updated = [...detentionRenewals];
                              updated[idx].nextRenewalDate = e.target.value;
                              setDetentionRenewals(updated);
                              if (e.target.value) {
                                setNextHearing(e.target.value);
                              }
                            }}
                            className="w-full px-2 py-1 bg-amber-50/70 border border-amber-300 rounded-lg text-xs font-mono font-bold text-amber-950"
                          />
                        </div>

                        <div className="col-span-6 sm:col-span-1">
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">المدة (يوم)</label>
                          <input
                            type="number"
                            value={ren.durationDays || 15}
                            onChange={(e) => {
                              const updated = [...detentionRenewals];
                              updated[idx].durationDays = Number(e.target.value);
                              setDetentionRenewals(updated);
                            }}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-mono text-center"
                          />
                        </div>

                        <div className="col-span-6 sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">الجهة الصادرة للقرار</label>
                          <select
                            value={ren.authority || ''}
                            onChange={(e) => {
                              const updated = [...detentionRenewals];
                              updated[idx].authority = e.target.value;
                              setDetentionRenewals(updated);
                            }}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                          >
                            <option value="">اختر الجهة...</option>
                            <option value="النيابة العامة">النيابة العامة</option>
                            <option value="تجديد جزئي">تجديد جزئي</option>
                            <option value="تجديد غرفة المشورة">تجديد غرفة المشورة</option>
                            <option value="تجديد الجنايات">تجديد الجنايات</option>
                            {ren.authority && !["النيابة العامة", "تجديد جزئي", "تجديد غرفة المشورة", "تجديد الجنايات"].includes(ren.authority) && (
                              <option value={ren.authority}>{ren.authority}</option>
                            )}
                          </select>
                        </div>

                        <div className="col-span-12 sm:col-span-2">
                          <label className="block text-[10px] font-bold text-amber-800 mb-0.5">الجهة المنظور أمامها (القادمة)</label>
                          <select
                            value={ren.nextAuthority || ''}
                            onChange={(e) => {
                              const updated = [...detentionRenewals];
                              updated[idx].nextAuthority = e.target.value;
                              setDetentionRenewals(updated);
                            }}
                            className="w-full px-2 py-1 bg-amber-50/70 border border-amber-300 rounded-lg text-xs font-bold text-amber-950"
                          >
                            <option value="">اختر الجهة...</option>
                            <option value="النيابة العامة">النيابة العامة</option>
                            <option value="تجديد جزئي">تجديد جزئي</option>
                            <option value="تجديد غرفة المشورة">تجديد غرفة المشورة</option>
                            <option value="تجديد الجنايات">تجديد الجنايات</option>
                            <option value="استئناف أمر الحبس">استئناف أمر الحبس</option>
                            {ren.nextAuthority && !["النيابة العامة", "تجديد جزئي", "تجديد غرفة المشورة", "تجديد الجنايات", "استئناف أمر الحبس"].includes(ren.nextAuthority) && (
                              <option value={ren.nextAuthority}>{ren.nextAuthority}</option>
                            )}
                          </select>
                        </div>

                        <div className="col-span-10 sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">القرار / ملاحظات</label>
                          <input
                            type="text"
                            placeholder="منطوق القرار أو ملاحظات..."
                            value={ren.decision || ren.notes || ''}
                            onChange={(e) => {
                              const updated = [...detentionRenewals];
                              updated[idx].decision = e.target.value;
                              updated[idx].notes = e.target.value;
                              setDetentionRenewals(updated);
                            }}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs"
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-1 flex justify-end pt-3">
                          <button
                            type="button"
                            onClick={() => {
                              setDetentionRenewals(detentionRenewals.filter((_, i) => i !== idx));
                            }}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="حذف التجديد"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

              <div className="flex justify-between items-center gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveFormTab('litigants')}
                  className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>الخطوة السابقة (أطراف الدعوى)</span>
                </button>

                <button
                  type="button"
                  onClick={handleSave}
                  className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>حفظ وتحديث بيانات الملف</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </BaseModal>
    </motion.div>
  );
}

// ======================== SUB COMPONENT: SESSIONS TAB ========================
function SessionsTab({ 
  localCase, 
  isArchivedView = false,
  caseSessions, 
  users, 
  currentUser,
  setLocalCase,
  onAddSession,
  onUpdateSession,
  onDeleteSession,
  onUpdateCase,
  logAction,
  onOpenDetentionModal
}: { 
  localCase: Case; 
  isArchivedView?: boolean;
  setLocalCase?: React.Dispatch<React.SetStateAction<Case>>;
  caseSessions: HearingSession[]; 
  users: AppUser[];
  currentUser: AppUser;
  onAddSession: (sess: HearingSession) => Promise<void> | void;
  onUpdateSession: (sess: HearingSession) => Promise<void> | void;
  onDeleteSession?: (sessionId: string) => Promise<void> | void;
  onUpdateCase: (updated: Case) => Promise<void> | void;
  logAction: (act: string, det: string, caseOverride?: Case) => Promise<void> | void;
  onOpenDetentionModal?: () => void;
}) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [showAddTypeMenu, setShowAddTypeMenu] = useState(false);
  const [menuHorizontalAlign, setMenuHorizontalAlign] = useState<'left' | 'right'>('left');
  const [menuVerticalAlign, setMenuVerticalAlign] = useState<'bottom' | 'top'>('bottom');
  const [isCompactMenu, setIsCompactMenu] = useState<boolean>(() =>
    typeof window !== 'undefined' ? (window.innerWidth < 640 || window.innerHeight < 520) : false
  );
  const [selectedAddSessionType, setSelectedAddSessionType] = useState<'جلسة محكمة' | 'جلسة خبراء' | 'جلسة تجديد حبس'>('جلسة محكمة');
  const addTypeMenuRef = useRef<HTMLDivElement>(null);
  const compactMenuRef = useRef<HTMLDivElement>(null);
  const [sessDate, setSessDate] = useState('');
  const [sessTime, setSessTime] = useState('09:00');
  const [sessSubject, setSessSubject] = useState('');
  const [assignedLawyerId, setAssignedLawyerId] = useState('');

  const updateMenuAlignment = () => {
    if (typeof window === 'undefined') return;
    const compact = window.innerWidth < 640 || window.innerHeight < 520;
    setIsCompactMenu(compact);
    const rect = addTypeMenuRef.current?.getBoundingClientRect();
    if (!rect) return;
    // In RTL, if button sits on the right half of the screen, anchor right-0 so menu expands leftward safely inside viewport
    setMenuHorizontalAlign(rect.right > window.innerWidth / 2 ? 'right' : 'left');
    // Flip upward on tablet/desktop if space below is tight and space above is larger
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    setMenuVerticalAlign(spaceBelow < 270 && spaceAbove > spaceBelow ? 'top' : 'bottom');
  };

  useEffect(() => {
    if (!showAddTypeMenu) return;
    updateMenuAlignment();
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideTrigger = addTypeMenuRef.current?.contains(target);
      const insideCompactMenu = compactMenuRef.current?.contains(target);
      if (!insideTrigger && !insideCompactMenu) {
        setShowAddTypeMenu(false);
      }
    };
    const handleResize = () => updateMenuAlignment();
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, [showAddTypeMenu]);

  // Editing session decision states aligned with Agenda Panel
  const [editingSession, setEditingSession] = useState<HearingSession | null>(null);
  const [isEditingFullSession, setIsEditingFullSession] = useState(false);
  const [editSessDate, setEditSessDate] = useState('');
  const [editSessTime, setEditSessTime] = useState('');
  const [editSessSubject, setEditSessSubject] = useState('');
  const [editSessLawyer, setEditSessLawyer] = useState('');
  const [isSavingSession, setIsSavingSession] = useState(false);
  const [pendingDeleteSession, setPendingDeleteSession] = useState<HearingSession | null>(null);

  useBackHandler(showAddTypeMenu, () => setShowAddTypeMenu(false));
  useBackHandler(showAddForm, () => setShowAddForm(false));
  useBackHandler(!!editingSession, () => {
    setEditingSession(null);
    setIsEditingFullSession(false);
  });
  useBackHandler(!!pendingDeleteSession, () => setPendingDeleteSession(null));
  const [decision, setDecision] = useState('');
  const [nextHearingDate, setNextHearingDate] = useState('');
  const [editNextHearingTime, setEditNextHearingTime] = useState('10:00');
  const [sessionStatus, setSessionStatus] = useState<'pending' | 'completed' | 'postponed'>('pending');
  const [outcomeCourt, setOutcomeCourt] = useState('');
  const [outcomeCircuit, setOutcomeCircuit] = useState('');
  const [outcomeVenue, setOutcomeVenue] = useState('');
  const [whatHappened, setWhatHappened] = useState('');
  const [requirements, setRequirements] = useState('');
  const [rollPhotoName, setRollPhotoName] = useState('');
  const [isRollUploaded, setIsRollUploaded] = useState(false);

  const isGenericExpertVenueText = (val?: string) => {
    const t = (val || '').trim();
    return !t || t === 'مكتب خبراء وزارة العدل' || t === 'مكتب الخبراء' || t === 'مكتب خبراء' || t === 'غير محدد';
  };

  const openSessionModalWithSession = (sess: HearingSession, fullEdit: boolean) => {
    const isExp = isExpertSession(sess);
    const scTrack = !isExp && !isDetentionSession(sess, localCase) ? getStateCouncilTrackKind(sess, localCase) : undefined;
    const scStage = scTrack ? (getStateCouncilStageKind(sess, localCase) || 'first') : undefined;
    const scVenueFallback = scTrack ? (getStateCouncilTrackSlot(localCase, scStage, scTrack)?.venue || '') : '';
    const referralOffice = (localCase.expertReferral?.expertOffice || '').trim();
    const resolvedVenue = isExp
      ? (!isGenericExpertVenueText(sess.circuit) ? (sess.circuit || '').trim() : (referralOffice || (sess.circuit || '').trim() || ''))
      : (sess.circuit || localCase.circuit || '');
    const resolvedCourt = isExp
      ? ((sess.expertOffice || '').trim() || referralOffice || (!isGenericExpertVenueText(sess.court) ? (sess.court || '').trim() : '') || sess.court || '')
      : (sess.court || localCase.court || '');
    const normalizedTime = normalizeTimeTo24Hour(sess.time, isExp ? '10:00' : '09:00');

    setEditingSession(sess);
    setIsEditingFullSession(fullEdit);
    setEditSessDate(sess.date || '');
    setEditSessTime(normalizedTime);
    setEditSessSubject(sess.subject || '');
    setEditSessLawyer(sess.assignedLawyerId || localCase.assignedLawyerId || '');
    setDecision(sess.decision || '');
    setNextHearingDate(sess.nextHearingDate || '');
    setEditNextHearingTime(normalizeTimeTo24Hour(sess.nextHearingTime || sess.time, '10:00'));
    setSessionStatus(sess.status || 'pending');
    setOutcomeCourt(resolvedCourt);
    setOutcomeCircuit(resolvedVenue);
    setOutcomeVenue(sess.venue || scVenueFallback || '');
    setWhatHappened(sess.whatHappened || '');
    setRequirements(sess.requirements || '');
    setRollPhotoName(sess.rollPhotoUrl ? (sess.rollPhotoUrl === 'roll_attached_url' ? `صورة رول وقرار جلسة ${sess.date}.jpg` : sess.rollPhotoUrl) : '');
    setIsRollUploaded(!!sess.rollPhotoUrl);
  };

  const isModalReadOnly = !!editingSession && (!!editingSession.decision || editingSession.status === 'completed') && !currentUser?.permissions?.editSessionDecision;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessDate || !sessSubject) return;

    const eff = getEffectiveStageInfo(localCase);
    const normDate = normalizeHearingDate(sessDate) || sessDate;

    const newSess: HearingSession = {
      id: `session-${Date.now()}`,
      caseId: localCase.id,
      caseNumber: eff.caseNumber || localCase.caseNumberFirstInstance,
      caseYear: eff.caseYear || localCase.caseYearFirstInstance,
      clientName: localCase.clientName,
      opponentName: localCase.opponent?.name || '',
      court: eff.court || localCase.court,
      circuit: eff.circuit || localCase.circuit,
      type: localCase.type,
      date: normDate,
      time: sessTime,
      subject: sessSubject,
      status: 'pending',
      sessionType: 'جلسة محكمة',
      isDetentionRenewal: false,
      assignedLawyerId,
      assignedLawyerName: users.find(u => u.id === assignedLawyerId)?.fullName || ''
    };

    await onAddSession(newSess);
    let updatedCaseSnapshot = localCase;
    if (!localCase.nextHearingDate || localCase.noUpcomingHearing) {
      updatedCaseSnapshot = {
        ...localCase,
        nextHearingDate: normDate,
        nextHearingTime: sessTime,
        noUpcomingHearing: false
      };
      await onUpdateCase(updatedCaseSnapshot);
    }

    setShowAddForm(false);
    setSessDate('');
    setSessSubject('');
    await logAction('إضافة جلسة', `تمت جدولة جلسة جديدة بتاريخ ${normDate}`, updatedCaseSnapshot);
  };

  const handleSaveDecision = async () => {
    if (!editingSession || isSavingSession) return;

    const isExp = isExpertSession(editingSession);
    const isDet = isDetentionSession(editingSession, localCase);
    const finalDate = (isEditingFullSession && editSessDate)
      ? (normalizeHearingDate(editSessDate) || editSessDate)
      : (normalizeHearingDate(editingSession.date) || editingSession.date);
    if (isEditingFullSession && !finalDate) {
      alert('يرجى تحديد تاريخ الجلسة.');
      return;
    }

    const finalTime = normalizeTimeTo24Hour(
      (isEditingFullSession && editSessTime) ? editSessTime.trim() : editingSession.time,
      isExp ? '10:00' : '09:00'
    );
    const finalSubject = isEditingFullSession ? editSessSubject.trim() : editingSession.subject;
    if (isEditingFullSession && !finalSubject) {
      alert('يرجى إدخال موضوع الجلسة.');
      return;
    }

    const assignedUser = users.find(u => u.id === editSessLawyer);
    const resolvedLawyerId = isEditingFullSession
      ? (editSessLawyer || undefined)
      : editingSession.assignedLawyerId;
    const resolvedLawyerName = isEditingFullSession
      ? (assignedUser ? assignedUser.fullName : (editSessLawyer ? editingSession.assignedLawyerName : undefined))
      : editingSession.assignedLawyerName;

    // Pure metadata edit on a preventive detention session: update session fields ONLY without recording or altering any decision
    if (isEditingFullSession && isDet) {
      const updatedSess: HearingSession = {
        ...editingSession,
        id: editingSession.id,
        date: finalDate,
        time: finalTime,
        subject: finalSubject,
        court: outcomeCourt.trim() || editingSession.court,
        circuit: outcomeCircuit.trim() || editingSession.circuit,
        assignedLawyerId: resolvedLawyerId,
        assignedLawyerName: resolvedLawyerName,
        decision: editingSession.decision || undefined,
        nextHearingDate: editingSession.nextHearingDate || undefined,
        status: editingSession.decision
          ? (editingSession.status || 'completed')
          : editingSession.status === 'postponed'
          ? 'postponed'
          : 'pending',
        whatHappened: whatHappened.trim() || undefined,
        requirements: requirements.trim() || undefined,
        rollPhotoUrl: editingSession.rollPhotoUrl
      };

      try {
        setIsSavingSession(true);
        await onUpdateSession(updatedSess);
        setEditingSession(null);
        setIsEditingFullSession(false);
        alert('تم حفظ تعديلات جلسة تجديد الحبس في قاعدة البيانات بنجاح');
      } catch (err: any) {
        console.error('Failed to update detention session in SmartCaseFile:', err);
        alert(`تعذر حفظ تعديلات الجلسة: ${err?.message || 'حدث خطأ أثناء الاتصال بقاعدة البيانات.'}`);
      } finally {
        setIsSavingSession(false);
      }
      return;
    }

    const cleanDec = decision ? decision.trim() : undefined;
    if (!isEditingFullSession && !cleanDec) {
      alert('يرجى إدخال منطوق أو قرار الجلسة قبل الحفظ.');
      return;
    }

    const cleanNextDate = nextHearingDate ? nextHearingDate.trim() : undefined;
    const effectiveStatus: 'completed' | 'postponed' = isDet
      ? 'completed'
      : ((sessionStatus === 'postponed' || !!cleanNextDate) ? 'postponed' : 'completed');

    const defaultPlaceholderPhotoName = `صورة رول وقرار جلسة ${editingSession.date}.jpg`;
    const resolvedRollPhoto = isRollUploaded
      ? (rollPhotoName && rollPhotoName !== defaultPlaceholderPhotoName
          ? rollPhotoName
          : (editingSession.rollPhotoUrl || 'roll_attached_url'))
      : undefined;

    const updatedSess: HearingSession = {
      ...editingSession,
      id: editingSession.id,
      date: finalDate,
      time: finalTime,
      subject: finalSubject,
      status: (cleanDec || cleanNextDate) ? effectiveStatus : (sessionStatus || editingSession.status || 'pending'),
      court: outcomeCourt.trim() || editingSession.court,
      circuit: outcomeCircuit.trim() || editingSession.circuit,
      venue: !isDet && !isExp ? (outcomeVenue.trim() || undefined) : editingSession.venue,
      assignedLawyerId: resolvedLawyerId,
      assignedLawyerName: resolvedLawyerName,
      ...(isExp ? {
        expertOffice: outcomeCourt.trim() || editingSession.expertOffice || localCase.expertReferral?.expertOffice
      } : {}),
      decision: cleanDec,
      nextHearingDate: cleanNextDate ? (normalizeHearingDate(cleanNextDate) || cleanNextDate) : undefined,
      nextHearingTime: isExp && cleanNextDate
        ? normalizeTimeTo24Hour(editNextHearingTime, '10:00')
        : undefined,
      whatHappened: whatHappened.trim() || undefined,
      requirements: requirements.trim() || undefined,
      rollPhotoUrl: resolvedRollPhoto,
      ...(isDet ? { isDetentionRenewal: true, sessionType: 'جلسة تجديد حبس' } : {})
    };

    try {
      setIsSavingSession(true);
      await onUpdateSession(updatedSess);
      setEditingSession(null);
      setIsEditingFullSession(false);
      alert(isEditingFullSession ? 'تم حفظ تعديلات الجلسة في قاعدة البيانات بنجاح' : 'تم حفظ قرار الجلسة في قاعدة البيانات بنجاح');
    } catch (err: any) {
      console.error('Failed to update session in SmartCaseFile:', err);
      alert(`تعذر حفظ بيانات الجلسة: ${err?.message || 'حدث خطأ أثناء الاتصال بقاعدة البيانات.'}`);
    } finally {
      setIsSavingSession(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
          <Gavel className="w-5 h-5 text-amber-500" />
          جلسات ومواعيد المحاكمة ({caseSessions.length})
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {(localCase.isInvestigationActive || (isArchivedView && (localCase.detentionRenewals?.length || 0) > 0)) && (
            <button
              type="button"
              onClick={() => onOpenDetentionModal?.()}
              className="bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 px-3.5 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer shadow-3xs hover:scale-[1.01] active:scale-95"
              title="إدارة وجدولة جلسات وقرارات تجديد الحبس الاحتياطي"
            >
              <Lock className="w-4 h-4 text-amber-800" />
              <span>جلسات تجديد الحبس الاحتياطي {localCase.detentionRenewals && localCase.detentionRenewals.length > 0 ? `(${localCase.detentionRenewals.length})` : ''}</span>
            </button>
          )}
          <div className="relative" ref={addTypeMenuRef}>
            <button
              type="button"
              onClick={() => {
                updateMenuAlignment();
                setShowAddTypeMenu(prev => !prev);
              }}
              className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-4 py-2 rounded-xl text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
              aria-expanded={showAddTypeMenu}
              aria-haspopup="menu"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة جلسة جديدة</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showAddTypeMenu ? 'rotate-180' : ''}`} />
            </button>

            {(() => {
              if (!showAddTypeMenu) return null;

              const renderMenuCard = (isOverlay: boolean) => (
                <div
                  ref={isOverlay ? compactMenuRef : undefined}
                  role="menu"
                  aria-label="خيارات إضافة جلسة جديدة"
                  className={`re-dark-panel bg-[#091528] border-2 border-amber-400/60 rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] overflow-y-auto custom-scrollbar animate-scaleUp text-right ${
                    isOverlay
                      ? 'w-full max-w-[360px] max-h-[calc(100dvh-1.5rem)] p-2.5 space-y-2'
                      : `w-80 max-w-[calc(100vw-2rem)] max-h-[min(75vh,calc(100dvh-2rem))] absolute ${
                          menuHorizontalAlign === 'right' ? 'right-0' : 'left-0'
                        } ${
                          menuVerticalAlign === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
                        } z-50 p-2 space-y-1.5`
                  }`}
                >
                  <div className="px-2.5 py-1.5 text-[11px] font-black text-amber-300/90 border-b border-slate-700/70 flex items-center justify-between gap-2">
                    <span>اختر نوع الجلسة:</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400 font-bold">3 خيارات</span>
                      {isOverlay && (
                        <button
                          type="button"
                          onClick={() => setShowAddTypeMenu(false)}
                          className="re-dark-btn p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 cursor-pointer"
                          aria-label="إغلاق القائمة"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* ١. إضافة جلسة عادية */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSelectedAddSessionType('جلسة محكمة');
                      setShowAddTypeMenu(false);
                      setShowAddForm(true);
                    }}
                    className="re-dark-btn w-full min-h-[52px] p-2.5 rounded-xl border border-slate-700/70 bg-slate-800/65 hover:bg-amber-500/20 hover:border-amber-400 active:scale-[0.99] text-slate-100 flex items-center gap-2.5 transition-all cursor-pointer text-right cases-preserve-gap"
                  >
                    <div className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg bg-amber-500/20 border border-amber-400/50 flex items-center justify-center shrink-0">
                      <Gavel className="w-4 h-4 text-amber-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black text-white leading-snug">إضافة جلسة عادية</div>
                      <div className="text-[10px] text-slate-300 font-medium leading-snug break-words">جلسة مرافعة ونظر دعوى أمام المحكمة</div>
                    </div>
                  </button>

                  {/* ٢. إضافة جلسة خبراء */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSelectedAddSessionType('جلسة خبراء');
                      setShowAddTypeMenu(false);
                      setShowAddForm(true);
                    }}
                    className="re-dark-btn w-full min-h-[52px] p-2.5 rounded-xl border border-slate-700/70 bg-slate-800/65 hover:bg-indigo-500/20 hover:border-indigo-400 active:scale-[0.99] text-slate-100 flex items-center gap-2.5 transition-all cursor-pointer text-right cases-preserve-gap"
                  >
                    <div className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg bg-indigo-500/20 border border-indigo-400/50 flex items-center justify-center shrink-0">
                      <Scale className="w-4 h-4 text-indigo-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black text-white leading-snug">إضافة جلسة خبراء</div>
                      <div className="text-[10px] text-slate-300 font-medium leading-snug break-words">مباشرة مأمورية فنية أو جلسة مكتب الخبراء</div>
                    </div>
                  </button>

                  {/* ٣. إضافة جلسة تجديد حبس احتياطي */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSelectedAddSessionType('جلسة تجديد حبس');
                      setShowAddTypeMenu(false);
                      setShowAddForm(true);
                    }}
                    className="re-dark-btn w-full min-h-[52px] p-2.5 rounded-xl border border-slate-700/70 bg-slate-800/65 hover:bg-rose-500/20 hover:border-rose-400 active:scale-[0.99] text-slate-100 flex items-center gap-2.5 transition-all cursor-pointer text-right cases-preserve-gap"
                  >
                    <div className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg bg-rose-500/20 border border-rose-400/50 flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4 text-rose-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black text-white leading-snug">إضافة جلسة تجديد حبس احتياطي</div>
                      <div className="text-[10px] text-slate-300 font-medium leading-snug break-words">نظر أمر مد أو استئناف الحبس الاحتياطي</div>
                    </div>
                  </button>
                </div>
              );

              if (isCompactMenu && typeof document !== 'undefined') {
                return createPortal(
                  <div
                    dir="rtl"
                    onClick={(e) => {
                      if (e.target === e.currentTarget) setShowAddTypeMenu(false);
                    }}
                    className="fixed inset-0 z-[95] bg-[#020617]/75 flex items-center justify-center p-3"
                  >
                    {renderMenuCard(true)}
                  </div>,
                  document.body
                );
              }

              return renderMenuCard(false);
            })()}
          </div>
        </div>
      </div>

      <AddHearingModal
        isOpen={showAddForm}
        onClose={() => setShowAddForm(false)}
        cases={[localCase]}
        defaultCaseId={localCase.id}
        users={users}
        initialSessionType={selectedAddSessionType}
        allowDetentionWithoutInvestigation={true}
        onAddSession={async (newSess, detentionMeta) => {
          const normNewDate = normalizeHearingDate(newSess.date) || newSess.date;
          const todayStr = getTodayDateString();
          const isDet = !!detentionMeta?.isDetention;
          const isExp = newSess.sessionType === 'جلسة خبراء' || !!newSess.isExpertSession;

          let workingCase = localCase;
          if (isDet && !workingCase.isInvestigationActive) {
            workingCase = {
              ...workingCase,
              isInvestigationActive: true
            };
            await onUpdateCase(workingCase);
          }

          await onAddSession(newSess);

          const currentNext = normalizeHearingDate(workingCase.nextHearingDate);
          const shouldUpdateNext =
            !currentNext ||
            !!workingCase.noUpcomingHearing ||
            (normNewDate >= todayStr && (currentNext < todayStr || normNewDate < currentNext));

          if (isExp) {
            const existingExp = workingCase.expertReferral || { isReferred: true, sessions: [] };
            const existingExpSessions = existingExp.sessions || [];
            const hasExpOnDate = existingExpSessions.some(es => normalizeHearingDate(es.date) === normNewDate);
            const normalizedExpTime = normalizeTimeTo24Hour(newSess.time, '10:00');
            const referralOffice = (existingExp.expertOffice || '').trim();
            const resolvedLocation = (newSess.circuit || '').trim() || referralOffice || (newSess.court || '').trim() || 'مكتب الخبراء';
            const resolvedOffice = referralOffice || (newSess.expertOffice || '').trim() || (newSess.court || '').trim() || 'مكتب خبراء وزارة العدل';
            const nextCaseState: Case = {
              ...workingCase,
              isReferredToExperts: true,
              noUpcomingHearing: false,
              nextHearingDate: shouldUpdateNext ? normNewDate : workingCase.nextHearingDate,
              nextHearingTime: shouldUpdateNext ? normalizedExpTime : workingCase.nextHearingTime,
              expertReferral: {
                ...existingExp,
                isReferred: true,
                expertOffice: resolvedOffice,
                sessions: hasExpOnDate ? existingExpSessions : [
                  ...existingExpSessions,
                  {
                    id: newSess.expertSessionId || `exp-sess-${workingCase.id}-${normNewDate}`,
                    date: normNewDate,
                    time: normalizedExpTime,
                    sessionType: 'جلسة خبراء',
                    location: resolvedLocation,
                    decisionOrAction: '',
                    status: 'pending',
                    notes: newSess.subject || 'جلسة خبراء مضافة من ملف القضية'
                  }
                ]
              }
            };
            await onUpdateCase(nextCaseState);
            setLocalCase?.(nextCaseState);
            setShowAddForm(false);
            await logAction('إضافة جلسة خبراء', `تمت جدولة جلسة خبراء جديدة بتاريخ ${normNewDate}`, nextCaseState);
          } else if (isDet) {
            const renId = detentionMeta?.renewalId || newSess.detentionRenewalId || `ren-${workingCase.id}-${normNewDate}`;
            const existingRenewals = workingCase.detentionRenewals || [];
            const matchedRenIdx = existingRenewals.findIndex(
              r => r.id === renId || normalizeHearingDate(r.date || r.renewalDate) === normNewDate
            );
            const updatedRenewals = [...existingRenewals];
            if (matchedRenIdx >= 0) {
              updatedRenewals[matchedRenIdx] = {
                ...updatedRenewals[matchedRenIdx],
                renewalDate: normNewDate,
                date: normNewDate,
                authority: detentionMeta?.authority || updatedRenewals[matchedRenIdx].authority || 'النيابة العامة',
                durationDays: detentionMeta?.duration || updatedRenewals[matchedRenIdx].durationDays || 15,
                court: newSess.court || updatedRenewals[matchedRenIdx].court,
                circuit: newSess.circuit || updatedRenewals[matchedRenIdx].circuit,
                notes: newSess.subject || updatedRenewals[matchedRenIdx].notes || 'جلسة تجديد حبس'
              };
            } else {
              updatedRenewals.push({
                id: renId,
                renewalDate: normNewDate,
                date: normNewDate,
                nextRenewalDate: '',
                authority: detentionMeta?.authority || 'النيابة العامة',
                durationDays: detentionMeta?.duration || 15,
                court: newSess.court,
                circuit: newSess.circuit,
                notes: newSess.subject || 'جلسة تجديد حبس مضافة من ملف القضية'
              });
            }
            const nextCaseState: Case = {
              ...workingCase,
              isInvestigationActive: true,
              nextHearingDate: shouldUpdateNext ? normNewDate : workingCase.nextHearingDate,
              nextHearingTime: shouldUpdateNext ? newSess.time : workingCase.nextHearingTime,
              noUpcomingHearing: (normNewDate >= todayStr || !workingCase.noUpcomingHearing) ? false : workingCase.noUpcomingHearing,
              detentionRenewals: updatedRenewals
            };
            setLocalCase?.(nextCaseState);
            setShowAddForm(false);
            await logAction('إضافة جلسة تجديد حبس', `تمت جدولة جلسة تجديد حبس احتياطي بتاريخ ${normNewDate}`, nextCaseState);
          } else {
            let nextScSessions = workingCase.stateCouncilSessions;
            let bumpedDegree = workingCase.degree;
            if (workingCase.type === 'مجلس الدولة' && newSess.stateCouncilTrack) {
              const trackKey = newSess.stateCouncilTrack;
              const stageKey: StateCouncilStageKey = newSess.stateCouncilStage || getStateCouncilStageKind(newSess, workingCase) || 'first';
              const existingStage = getStateCouncilStageTracks(workingCase, stageKey) || {};
              const existingSlot = existingStage[trackKey] || {};
              const updatedSlot: StateCouncilTrackSessionData = {
                ...existingSlot,
                date: normNewDate,
                time: normalizeTimeTo24Hour(newSess.time, '09:00'),
                ...(newSess.circuit ? { circuit: newSess.circuit } : {}),
                ...(newSess.venue ? { venue: newSess.venue } : {}),
                sessionId: existingSlot.sessionId || newSess.id
              };
              nextScSessions = {
                ...(workingCase.stateCouncilSessions || {}),
                ...(stageKey === 'first' ? { [trackKey]: updatedSlot } : {}),
                [stageKey]: {
                  ...existingStage,
                  [trackKey]: updatedSlot
                }
              };
              if (stageKey === 'supreme') {
                bumpedDegree = 'نقض';
              } else if (stageKey === 'second' && workingCase.degree !== 'نقض') {
                bumpedDegree = 'استئناف';
              }
            }
            const nextCaseState: Case = {
              ...workingCase,
              degree: bumpedDegree,
              ...(nextScSessions ? { stateCouncilSessions: nextScSessions } : {}),
              nextHearingDate: shouldUpdateNext ? normNewDate : workingCase.nextHearingDate,
              nextHearingTime: shouldUpdateNext ? newSess.time : workingCase.nextHearingTime,
              noUpcomingHearing: (normNewDate >= todayStr || !workingCase.noUpcomingHearing) ? false : workingCase.noUpcomingHearing
            };
            if (workingCase.type === 'مجلس الدولة' && newSess.stateCouncilTrack) {
              await onUpdateCase(nextCaseState);
            }
            setLocalCase?.(nextCaseState);
            setShowAddForm(false);
            await logAction('إضافة جلسة', `تمت جدولة جلسة جديدة بتاريخ ${normNewDate}`, nextCaseState);
          }
        }}
      />

      {/* Editing session modal */}
      {editingSession && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto text-right" dir="rtl">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-4">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                {isDetentionSession(editingSession, localCase) ? (
                  <Lock className="w-5 h-5 text-rose-600" />
                ) : isExpertSession(editingSession) ? (
                  <Scale className="w-5 h-5 text-amber-500" />
                ) : (
                  <Gavel className="w-5 h-5 text-amber-500" />
                )}
                {isEditingFullSession
                  ? (isDetentionSession(editingSession, localCase)
                      ? 'تعديل بيانات وميعاد جلسة تجديد الحبس'
                      : isExpertSession(editingSession)
                      ? 'تعديل بيانات وميعاد جلسة الخبير'
                      : 'تعديل بيانات وميعاد جلسة المحكمة')
                  : isDetentionSession(editingSession, localCase)
                  ? isModalReadOnly
                    ? 'تفاصيل قرار جلسة تجديد الحبس الاحتياطي المعتمد'
                    : 'رصد وتعديل قرار جلسة تجديد الحبس المنعقدة بتاريخ ' + editingSession.date
                  : isExpertSession(editingSession)
                  ? isModalReadOnly
                    ? 'تفاصيل إجراء وقرار جلسة الخبراء المعتمد'
                    : 'رصد وإثبات إجراء وقرار جلسة الخبير المنعقدة بتاريخ ' + editingSession.date
                  : isModalReadOnly
                  ? 'تفاصيل قرار الجلسة والمنطوق المعتمد'
                  : 'رصد وإثبات قرار الجلسة المنعقدة بتاريخ ' + editingSession.date}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingSession(null);
                  setIsEditingFullSession(false);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); handleSaveDecision(); }} className="space-y-4">
              {isEditingFullSession && (
                <div className="bg-amber-50/80 border border-amber-300 rounded-xl p-3 space-y-3">
                  <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                    <Edit className="w-4 h-4 text-amber-700" />
                    <span>تعديل بيانات الجلسة (الموعد والموضوع)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        يوم وتاريخ انعقاد الجلسة <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="date"
                        value={editSessDate}
                        onChange={(e) => setEditSessDate(e.target.value)}
                        required
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-right"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between gap-1">
                        <span>{isExpertSession(editingSession) ? 'ساعة جلسة الخبراء' : 'ساعة الجلسة'}</span>
                        {editSessTime && (
                          <span className="text-[10px] font-bold text-amber-700">
                            {formatSessionTimeDisplay(editSessTime)}
                          </span>
                        )}
                      </label>
                      <input
                        type="time"
                        value={editSessTime}
                        onChange={(e) => setEditSessTime(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-right"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      موضوع ومطلوب الجلسة <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="موضوع الجلسة أو الإجراء المطلوب"
                      value={editSessSubject}
                      onChange={(e) => setEditSessSubject(e.target.value)}
                      required
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      المحامي المكلف بالحضور
                    </label>
                    <select
                      value={editSessLawyer}
                      onChange={(e) => setEditSessLawyer(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-right"
                    >
                      <option value="">اختر محامياً</option>
                      {users.filter(u => u.status !== 'terminated' && u.status !== 'suspended').map(u => (
                        <option key={u.id} value={u.id}>{u.fullName} ({u.title || 'محامٍ'})</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border ${
                isDetentionSession(editingSession, localCase)
                  ? 'bg-rose-50/60 border-rose-200'
                  : 'bg-amber-500/5 border-amber-500/10'
              }`}>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isDetentionSession(editingSession, localCase)
                      ? 'سلطة وجهة التجديد'
                      : isExpertSession(editingSession)
                      ? 'مكتب أو جهة الخبراء'
                      : 'المحكمة'}
                  </label>
                  {isModalReadOnly ? (
                    <input
                      type="text"
                      value={outcomeCourt}
                      readOnly
                      className="w-full px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-lg text-xs text-right font-semibold text-slate-600"
                    />
                  ) : isExpertSession(editingSession) ? (
                    <input
                      type="text"
                      value={outcomeCourt}
                      onChange={(e) => setOutcomeCourt(e.target.value)}
                      placeholder="مكتب الخبراء المختص"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-right font-semibold"
                    />
                  ) : (
                    <CourtSelect
                      value={outcomeCourt}
                      onChange={setOutcomeCourt}
                      placeholder={
                        isDetentionSession(editingSession, localCase)
                          ? 'مثال: قاضي المعارضات / غرفة المشورة'
                          : 'المحكمة المنعقدة أمامها'
                      }
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-right font-semibold"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between gap-1">
                    <span>
                      {isDetentionSession(editingSession, localCase)
                        ? 'الدائرة أو الغرفة'
                        : isExpertSession(editingSession)
                        ? 'مقر المباشرة'
                        : 'الدائرة (يدوياً)'}
                    </span>
                    {isExpertSession(editingSession) && (
                      <span className={`text-[10px] font-bold ${localCase.expertReferral?.expertOffice ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {localCase.expertReferral?.expertOffice ? 'مرتبط بمكتب الخبراء' : 'إدخال يدوي'}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={outcomeCircuit}
                    onChange={(e) => setOutcomeCircuit(e.target.value)}
                    required
                    disabled={isModalReadOnly}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-right disabled:bg-slate-50 disabled:text-slate-500"
                    placeholder={
                      isDetentionSession(editingSession, localCase)
                        ? 'غرفة المشورة / جلسة التجديد'
                        : isExpertSession(editingSession)
                        ? (localCase.expertReferral?.expertOffice ? `مكتب الخبراء: ${localCase.expertReferral.expertOffice}` : 'لا توجد بيانات إحالة — أدخل المقر يدوياً')
                        : 'الدائرة القضائية'
                    }
                  />
                </div>
              </div>

              {!isDetentionSession(editingSession, localCase) && !isExpertSession(editingSession) && (localCase.type === 'مجلس الدولة' || !!getStateCouncilTrackKind(editingSession, localCase)) && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">مقر الانعقاد (مجلس الدولة)</label>
                  <input
                    type="text"
                    value={outcomeVenue}
                    onChange={(e) => setOutcomeVenue(e.target.value)}
                    disabled={isModalReadOnly}
                    placeholder="مثال: مجمع محاكم مجلس الدولة بالعباسية / الدقي"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-right disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              )}

              {!(isEditingFullSession && isDetentionSession(editingSession, localCase)) && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isDetentionSession(editingSession, localCase)
                        ? 'قرار جلسة التجديد (إخلاء سبيل / تجديد الحبس)'
                        : isExpertSession(editingSession)
                        ? 'القرار أو الإجراء المتخذ بجلسة الخبير'
                        : 'منطوق قرار المحكمة (رول الجلسة)'}
                    </label>
                    <textarea
                      placeholder={
                        isDetentionSession(editingSession, localCase)
                          ? 'مثال: قررت المحكمة تجديد حبس المتهم 15 يوماً على ذمة التحقيقات...'
                          : isExpertSession(editingSession)
                          ? 'مثال: تم إيداع المستندات وتأجيل المباشرة للانتقال والمعاينة الميدانية...'
                          : 'مثال: التأجيل لجلسة 2 يوليو لتقديم المستندات والطب الشرعي أو الحكم التمهيدي...'
                      }
                      value={decision}
                      onChange={(e) => setDecision(e.target.value)}
                      required={!isEditingFullSession && !isModalReadOnly}
                      rows={2.5}
                      disabled={isModalReadOnly}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-right disabled:bg-slate-100 disabled:text-slate-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isExpertSession(editingSession) ? 'يوم وتاريخ جلسة الخبير القادمة (إن وجد)' : 'تاريخ الجلسة القادمة (إن وجد)'}
                      </label>
                      <input
                        type="date"
                        value={nextHearingDate}
                        onChange={(e) => setNextHearingDate(e.target.value)}
                        disabled={isModalReadOnly}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono text-right disabled:bg-slate-100 disabled:text-slate-600"
                      />
                    </div>
                    {isExpertSession(editingSession) ? (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between gap-1">
                          <span>ساعة جلسة الخبير القادمة</span>
                          {editNextHearingTime && (
                            <span className="text-[10px] font-bold text-amber-700">
                              {formatSessionTimeDisplay(editNextHearingTime)}
                            </span>
                          )}
                        </label>
                        <input
                          type="time"
                          value={editNextHearingTime}
                          onChange={(e) => setEditNextHearingTime(e.target.value)}
                          disabled={isModalReadOnly}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono text-right disabled:bg-slate-100 disabled:text-slate-600"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">حالة الجلسة الحالية</label>
                        <select
                          value={sessionStatus}
                          onChange={e => setSessionStatus(e.target.value as any)}
                          disabled={isModalReadOnly}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-right disabled:bg-slate-100 disabled:text-slate-600"
                        >
                          <option value="pending">لم تبدأ بعد</option>
                          <option value="completed">تمت بنجاح وحكم بها</option>
                          <option value="postponed">تأجلت لجلسة قادمة</option>
                        </select>
                      </div>
                    )}
                  </div>
                  {isExpertSession(editingSession) && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">حالة الجلسة الحالية</label>
                      <select
                        value={sessionStatus}
                        onChange={e => setSessionStatus(e.target.value as any)}
                        disabled={isModalReadOnly}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-right disabled:bg-slate-100 disabled:text-slate-600"
                      >
                        <option value="pending">لم تبدأ بعد</option>
                        <option value="completed">تمت المباشرة وسجل الإجراء</option>
                        <option value="postponed">تحددت جلسة خبرة لاحقة</option>
                      </select>
                    </div>
                  )}
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isExpertSession(editingSession) ? 'ما تم تفصيلاً أمام الخبير والمناقشة' : 'ما تم تفصيلاً في جلسة اليوم ومرافعتنا'}
                </label>
                <textarea
                  placeholder={
                    isExpertSession(editingSession)
                      ? 'اكتب ما تم من معاينات، سماع أقوال، أو تقديم مستندات أمام الخبير...'
                      : 'اكتب تفاصيل مرافعة الدفاع ودفوع الخصوم بالجلسة...'
                  }
                  value={whatHappened}
                  onChange={(e) => setWhatHappened(e.target.value)}
                  rows={2}
                  disabled={isModalReadOnly && !(isEditingFullSession && isDetentionSession(editingSession, localCase))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-right disabled:bg-slate-100 disabled:text-slate-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isExpertSession(editingSession)
                    ? 'المستندات أو المذكرات المطلوبة لتقديمها للخبير'
                    : 'المطلوب تجهيزه وصياغته قبل الجلسة القادمة'}
                </label>
                <textarea
                  placeholder={
                    isExpertSession(editingSession)
                      ? 'مثال: تقديم أصول العقود، إعداد مذكرة حسابية فنية، تقديم إفادة السجل العيني...'
                      : 'مثال: كتابة مذكرة الرد على تقرير الخبير، تقديم شهادة وفاة...'
                  }
                  value={requirements}
                  onChange={(e) => setRequirements(e.target.value)}
                  rows={2}
                  disabled={isModalReadOnly && !(isEditingFullSession && isDetentionSession(editingSession, localCase))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-right disabled:bg-slate-100 disabled:text-slate-600"
                />
              </div>

              {/* Upload roll photo simulation */}
              {!(isEditingFullSession && isDetentionSession(editingSession, localCase)) && (
                <div className="bg-slate-50 p-4 rounded-xl border border-dashed border-slate-300 text-center">
                  <Camera className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                  <p className="text-xs font-bold text-slate-700">
                    {isExpertSession(editingSession) ? 'إرفاق صورة محضر جلسة الخبير أو قرار المعاينة' : 'إرفاق صورة رول الجلسة أو منطوق الحكم'}
                  </p>
                  {!isModalReadOnly && (
                    <p className="text-[10px] text-slate-400 mt-1">
                      {isExpertSession(editingSession) ? 'اضغط لمحاكاة التقاط صورة محضر الخبير أو الرفع' : 'اضغط لمحاكاة التقاط الصورة بالهاتف المحمول أو الرفع'}
                    </p>
                  )}
                  
                  <div className="mt-3 flex items-center justify-center gap-2">
                    <input
                      type="text"
                      placeholder={isExpertSession(editingSession) ? 'مثال: expert_session_report.jpg' : 'مثال: roll_session_26_6.jpg'}
                      value={rollPhotoName}
                      onChange={(e) => setRollPhotoName(e.target.value)}
                      disabled={isModalReadOnly}
                      className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono w-56 text-right disabled:bg-slate-100 disabled:text-slate-500"
                    />
                    {!isModalReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!rollPhotoName) {
                            alert('يرجى تحديد اسم للصورة المراد إرفاقها');
                            return;
                          }
                          setIsRollUploaded(true);
                          alert('تمت محاكاة رفع صورة رول الجلسة وإرفاقها بالمنطوق.');
                        }}
                        className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs py-1.5 px-3 rounded-lg cursor-pointer"
                      >
                        إرفاق الصورة
                      </button>
                    )}
                  </div>

                  {(isRollUploaded || (isModalReadOnly && rollPhotoName)) && (
                    <p className="text-[10px] text-emerald-600 font-bold mt-2">✓ تم إرفاق رول الجلسة وصورة القرار بنجاح.</p>
                  )}
                </div>
              )}

              <div className="flex justify-between items-center pt-3 border-t border-slate-100">
                {isModalReadOnly && !(isEditingFullSession && isDetentionSession(editingSession, localCase)) ? (
                  <span className="text-xs text-amber-600 font-bold bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg flex items-center gap-1">
                    <span>🔒 المنطوق معتمد في السجل القضائي</span>
                  </span>
                ) : (
                  <span />
                )}
                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={isSavingSession}
                    onClick={() => {
                      setEditingSession(null);
                      setIsEditingFullSession(false);
                    }}
                    className="bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs px-4 py-2 rounded-lg font-semibold cursor-pointer"
                  >
                    {isModalReadOnly && !(isEditingFullSession && isDetentionSession(editingSession, localCase)) ? 'إغلاق' : 'إلغاء'}
                  </button>
                  {(!isModalReadOnly || (isEditingFullSession && isDetentionSession(editingSession, localCase))) && (
                    <button
                      type="submit"
                      disabled={isSavingSession}
                      className="bg-amber-500 hover:bg-amber-600 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 font-bold text-xs px-4 py-2 rounded-lg shadow-md cursor-pointer"
                    >
                      {isSavingSession
                        ? 'جاري الحفظ...'
                        : (isEditingFullSession && isDetentionSession(editingSession, localCase))
                        ? 'حفظ تعديلات جلسة التجديد'
                        : 'حفظ وتحديث ملف القضية التلقائي'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sessions list */}
      {(() => {
        const renderSessionRow = (sess: HearingSession) => {
          const todayStr = getTodayDateString();
          const isToday = sess.date === todayStr;
          const isPast = sess.date < todayStr;
          const isFuture = sess.date > todayStr;
          const isDecisionRecorded = !!sess.decision || sess.status === 'completed';
          const isPostponed = sess.status === 'postponed' || (sess.decision && sess.nextHearingDate);

          const sessScTrack = getStateCouncilTrackKind(sess, localCase);
          const sessScStage = sessScTrack ? (getStateCouncilStageKind(sess, localCase) || 'first') : undefined;
          // Check if another session for this case & same kind/track/stage on this same date ALREADY has a recorded decision
          const hasRecordedDecisionOnSameDate = caseSessions.some((s) => {
            if (s.id === sess.id || s.date !== sess.date || (!s.decision && s.status !== 'completed')) return false;
            const otherTrack = getStateCouncilTrackKind(s, localCase);
            if (sessScTrack && otherTrack && sessScTrack !== otherTrack) return false;
            if (sessScTrack && otherTrack) {
              const otherStage = getStateCouncilStageKind(s, localCase) || 'first';
              if (sessScStage && otherStage && sessScStage !== otherStage) return false;
            }
            return true;
          });

          // Status Badge (Exact same style as AgendaPanel)
          let statusBadge = null;
          if (isDecisionRecorded) {
            statusBadge = (
              <span className="text-xs text-emerald-600 font-bold bg-emerald-100/60 px-3 py-1.5 rounded-lg flex items-center gap-1.5 border border-emerald-300">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>🟢 تم تسجيل القرار</span>
              </span>
            );
          } else if (isPostponed) {
            statusBadge = (
              <span className="text-xs text-slate-600 font-bold bg-slate-100 px-3 py-1.5 rounded-lg flex items-center gap-1.5 border border-slate-300">
                <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                <span>⚪ جلسة مؤجلة</span>
              </span>
            );
          } else if (isToday) {
            statusBadge = (
              <span className="text-xs text-amber-600 font-bold bg-amber-100/80 px-3 py-1.5 rounded-lg flex items-center gap-1.5 border border-amber-300">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                <span>🟡 الجلسة اليوم (يمكن تسجيل القرار)</span>
              </span>
            );
          } else if (isFuture) {
            statusBadge = (
              <span className="text-xs text-blue-600 font-bold bg-blue-50 px-3 py-1.5 rounded-lg flex items-center gap-1.5 border border-blue-200">
                <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                <span>🔵 جلسة مستقبلية</span>
              </span>
            );
          } else if (isPast) {
            statusBadge = (
              <span className="text-xs text-slate-600 font-bold bg-slate-100 px-3 py-1.5 rounded-lg flex items-center gap-1.5 border border-slate-300">
                <span className="w-2 h-2 rounded-full bg-slate-500"></span>
                <span>⚪ جلسة سابقة (بانتظار تسجيل القرار)</span>
              </span>
            );
          }

          const actualType = resolveSessionActualType(sess, localCase);
          const resolvedVenueText =
            (sess.venue || '').trim() ||
            (sessScTrack ? (getStateCouncilTrackSlot(localCase, sessScStage, sessScTrack)?.venue || '').trim() : '');

          return (
            <div key={sess.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/55 transition-colors">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-black bg-slate-100 text-slate-600 font-mono">
                    📅 {sess.date} ({formatSessionTimeDisplay(sess.time) || sess.time || '09:00'})
                  </span>
                  {actualType.kind === 'detention' ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-800">
                      <Lock className="w-2.5 h-2.5 text-rose-600" />
                      <span>{actualType.label}</span>
                      {sess.detentionRenewalNumber && (
                        <span className="bg-rose-200 text-rose-950 px-1 rounded text-[9px]">#{sess.detentionRenewalNumber}</span>
                      )}
                    </span>
                  ) : actualType.kind === 'expert' ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800">
                      <Scale className="w-2.5 h-2.5 text-indigo-600" />
                      <span>{actualType.label}</span>
                    </span>
                  ) : sessScTrack === 'commissioners' ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800">
                      <Scale className="w-2.5 h-2.5 text-teal-700" />
                      <span>جلسة هيئة مفوضي الدولة</span>
                      {sessScStage && (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-white text-teal-900 border border-teal-200">
                          {getStateCouncilStageDisplayLabel(sessScStage)}
                        </span>
                      )}
                    </span>
                  ) : sessScTrack === 'court' ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800">
                      <Gavel className="w-2.5 h-2.5 text-sky-700" />
                      <span>جلسة المحكمة</span>
                      {sessScStage && (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-white text-sky-900 border border-sky-200">
                          {getStateCouncilStageDisplayLabel(sessScStage)}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900">
                      <Gavel className="w-2.5 h-2.5 text-amber-700" />
                      <span>{actualType.label}</span>
                    </span>
                  )}
                  {statusBadge}
                </div>
                <p className="text-xs font-black text-slate-800">مطلوب الجلسة: {sess.subject}</p>
                {(() => {
                  const effSess = getEffectiveStageInfo(localCase, sess);
                  if (actualType.kind === 'expert') {
                    return (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-indigo-700">
                        <span>الجهة: {effSess.court}</span>
                        <span>مقر المباشرة: {!isGenericExpertVenueText(sess.circuit) ? sess.circuit : (localCase.expertReferral?.expertOffice || effSess.circuit)}</span>
                      </div>
                    );
                  }
                  return (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-600">
                      <span>{actualType.kind === 'detention' ? 'الجهة / المحكمة:' : 'المحكمة:'} <strong className="text-slate-800">{effSess.court || 'غير محدد'}</strong></span>
                      <span>{actualType.kind === 'detention' ? 'الدائرة / الغرفة:' : 'الدائرة:'} <strong className="text-slate-800">{effSess.circuit || 'غير محدد'}</strong></span>
                      {resolvedVenueText && (
                        <span className="inline-flex items-center gap-1 text-teal-800">
                          <MapPin className="w-3 h-3 text-teal-600" />
                          <span>مقر الانعقاد: <strong className="text-slate-900">{resolvedVenueText}</strong></span>
                        </span>
                      )}
                    </div>
                  );
                })()}
                {sess.decision && (
                  <p className="text-xs font-medium text-amber-700 bg-amber-50/50 p-2 rounded-lg border border-amber-100/50">
                    <strong>{actualType.kind === 'expert' ? 'قرار الخبير:' : actualType.kind === 'detention' ? 'قرار التجديد:' : 'قرار المحكمة:'}</strong> {sess.decision}
                    {sess.nextHearingDate && ` (مؤجل لجلسة: ${sess.nextHearingDate})`}
                  </p>
                )}
                {sess.assignedLawyerName && (
                  <p className="text-[10px] text-slate-400 font-bold">المحامي الحاضر: {sess.assignedLawyerName}</p>
                )}
              </div>
              <div className="shrink-0 flex flex-wrap items-center gap-2 self-end md:self-center">
                {currentUser?.permissions?.editSession && (
                  <button
                    onClick={() => openSessionModalWithSession(sess, true)}
                    className={`font-bold text-xs py-2 px-3 rounded-lg transition-colors flex items-center gap-1 cursor-pointer ${
                      isDetentionSession(sess, localCase)
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-900 border border-rose-200'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                    title={isDetentionSession(sess, localCase) ? "تعديل بيانات جلسة تجديد الحبس" : "تعديل تفاصيل الجلسة يدوياً"}
                  >
                    {isDetentionSession(sess, localCase) ? (
                      <Lock className="w-3.5 h-3.5 text-rose-700" />
                    ) : (
                      <Edit className="w-3.5 h-3.5" />
                    )}
                    {isDetentionSession(sess, localCase) ? 'تعديل التجديد' : 'تعديل الجلسة'}
                  </button>
                )}

                {(() => {
                  const isDet = isDetentionSession(sess, localCase);
                  if (isDecisionRecorded) {
                    return (
                      <button
                        onClick={() => openSessionModalWithSession(sess, false)}
                        className={`border font-bold text-xs py-2 px-3 rounded-lg transition-colors flex items-center gap-1 cursor-pointer ${
                          isDet
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-900 border border-rose-300'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                        }`}
                        title={isDet ? "عرض واستعراض قرار جلسة التجديد" : "عرض واستعراض قرار الجلسة وتفاصيله"}
                      >
                        {isDet ? <Lock className="w-3.5 h-3.5 text-rose-800" /> : <FileText className="w-3.5 h-3.5 text-emerald-800" />}
                        {isDet ? 'استعراض قرار التجديد' : 'استعراض القرار'}
                      </button>
                    );
                  } else if (hasRecordedDecisionOnSameDate) {
                    return (
                      <span className="text-xs text-amber-800 font-bold bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg flex items-center gap-1">
                        <span>⚠️ تم تسجيل قرار اليوم لهذه القضية</span>
                      </span>
                    );
                  } else if (isToday || isPast) {
                    return currentUser?.permissions?.recordSessionDecision ? (
                      <button
                        onClick={() => openSessionModalWithSession(sess, false)}
                        className={`font-bold text-xs py-2 px-3 rounded-lg transition-colors flex items-center gap-1 cursor-pointer ${
                          isDet
                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                            : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                        }`}
                      >
                        {isDet ? <Lock className="w-3.5 h-3.5 text-white" /> : isExpertSession(sess) ? <Scale className="w-3.5 h-3.5" /> : <Gavel className="w-3.5 h-3.5" />}
                        {isDet ? 'تسجيل قرار التجديد' : 'تسجيل قرار الجلسة'}
                      </button>
                    ) : null;
                  } else {
                    return (
                      <span className="text-xs text-slate-400 font-medium bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg flex items-center gap-1">
                        <span>⏳ لم يحن موعد الجلسة بعد</span>
                      </span>
                    );
                  }
                })()}

                {currentUser?.permissions?.deleteSession !== false && (
                  <button
                    type="button"
                    onClick={() => setPendingDeleteSession(sess)}
                    className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs py-2 px-3 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                    title="حذف الجلسة نهائياً من السجل"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                    حذف الجلسة
                  </button>
                )}
              </div>
            </div>
          );
        };

        if (localCase.type === 'مجلس الدولة') {
          const scSections: { key: StateCouncilStageKey; title: string; badge: string }[] = [
            { key: 'first', title: '١. أمام المحاكم الإدارية', badge: 'المحاكم الإدارية' },
            { key: 'second', title: '٢. أمام محكمة القضاء الإداري', badge: 'محكمة القضاء الإداري' },
            { key: 'supreme', title: '٣. أمام المحكمة الإدارية العليا', badge: 'المحكمة الإدارية العليا' }
          ];
          const otherSessions = caseSessions.filter(
            s => isExpertSession(s) || isDetentionSession(s, localCase) || !getStateCouncilTrackKind(s, localCase)
          );

          return (
            <div className="space-y-6">
              {scSections.map((sec) => {
                const commSessions = caseSessions.filter(
                  s => !isExpertSession(s) && !isDetentionSession(s, localCase) &&
                    getStateCouncilTrackKind(s, localCase) === 'commissioners' &&
                    getStateCouncilStageKind(s, localCase) === sec.key
                );
                const courtSessions = caseSessions.filter(
                  s => !isExpertSession(s) && !isDetentionSession(s, localCase) &&
                    getStateCouncilTrackKind(s, localCase) === 'court' &&
                    getStateCouncilStageKind(s, localCase) === sec.key
                );
                const commSlot = getStateCouncilTrackSlot(localCase, sec.key, 'commissioners');
                const courtSlot = getStateCouncilTrackSlot(localCase, sec.key, 'court');

                return (
                  <div key={sec.key} className="bg-slate-50/70 rounded-3xl border border-slate-200/90 p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                      <div className="flex items-center gap-2">
                        <Scale className="w-4 h-4 text-teal-700" />
                        <h3 className="text-sm font-black text-slate-900">{sec.title}</h3>
                      </div>
                      <span className="text-[11px] font-bold bg-white text-slate-700 border border-slate-200 px-2.5 py-0.5 rounded-lg">
                        {sec.badge} • ({commSessions.length + courtSessions.length} جلسة)
                      </span>
                    </div>

                    {/* القسم الفرعي الأول: جلسات هيئة مفوضي الدولة */}
                    <div className="bg-white rounded-2xl border border-teal-200 shadow-xs overflow-hidden">
                      <div className="px-4 py-3 bg-teal-50/70 border-b border-teal-200/80 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-teal-600 text-white text-xs font-bold flex items-center justify-center">١</span>
                          <h4 className="text-xs sm:text-sm font-black text-teal-950">جلسات هيئة مفوضي الدولة ({commSessions.length})</h4>
                        </div>
                        {(commSlot?.circuit || commSlot?.venue) && (
                          <span className="text-[11px] font-bold text-teal-800">
                            {[
                              commSlot?.circuit ? `الدائرة: ${commSlot.circuit}` : '',
                              commSlot?.venue ? `مقر الانعقاد: ${commSlot.venue}` : ''
                            ].filter(Boolean).join(' • ')}
                          </span>
                        )}
                      </div>
                      {commSessions.length === 0 ? (
                        <div className="p-5 text-center text-slate-400 text-xs font-medium">
                          لم يتم تسجيل جلسات هيئة مفوضي الدولة ({sec.badge}) بعد.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {commSessions.map(renderSessionRow)}
                        </div>
                      )}
                    </div>

                    {/* القسم الفرعي الثاني: جلسات المحكمة */}
                    <div className="bg-white rounded-2xl border border-sky-200 shadow-xs overflow-hidden">
                      <div className="px-4 py-3 bg-sky-50/70 border-b border-sky-200/80 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center justify-center">٢</span>
                          <h4 className="text-xs sm:text-sm font-black text-sky-950">جلسات المحكمة ({courtSessions.length})</h4>
                        </div>
                        {(courtSlot?.circuit || courtSlot?.venue) && (
                          <span className="text-[11px] font-bold text-sky-800">
                            {[
                              courtSlot?.circuit ? `الدائرة: ${courtSlot.circuit}` : '',
                              courtSlot?.venue ? `مقر الانعقاد: ${courtSlot.venue}` : ''
                            ].filter(Boolean).join(' • ')}
                          </span>
                        )}
                      </div>
                      {courtSessions.length === 0 ? (
                        <div className="p-5 text-center text-slate-400 text-xs font-medium">
                          لم يتم تسجيل جلسات المحكمة ({sec.badge}) بعد.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {courtSessions.map(renderSessionRow)}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* جلسات أخرى (خبراء أو إضافية) إن وجدت */}
              {otherSessions.length > 0 && (
                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="px-5 py-3 bg-slate-50 border-b border-slate-200/80">
                    <h4 className="text-xs font-black text-slate-800">جلسات أخرى مرتبطة بالملف ({otherSessions.length})</h4>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {otherSessions.map(renderSessionRow)}
                  </div>
                </div>
              )}
            </div>
          );
        }

        return (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            {caseSessions.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs font-medium">لم يتم جدولة أي جلسات قضائية لهذا الملف حتى الآن.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {caseSessions.map(renderSessionRow)}
              </div>
            )}
          </div>
        );
      })()}

      <DeleteSessionPasswordModal
        isOpen={!!pendingDeleteSession}
        session={pendingDeleteSession}
        currentUser={currentUser}
        onClose={() => setPendingDeleteSession(null)}
        onConfirmDelete={async () => {
          if (!pendingDeleteSession) return;
          if (onDeleteSession) {
            await onDeleteSession(pendingDeleteSession.id);
            await logAction('حذف جلسة', `تم حذف الجلسة المنعقدة بتاريخ ${pendingDeleteSession.date}`);
          }
        }}
      />

      {/* Historical Detention Renewals & Expert Sessions fallback if any records exist on case object */}
      {isArchivedView && Array.isArray(localCase.detentionRenewals) && localCase.detentionRenewals.length > 0 && (
        <div className="bg-rose-50/40 border border-rose-200 rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-rose-200/70 pb-2">
            <h4 className="text-xs font-black text-rose-950 flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-rose-700" />
              <span>سجل قرارات جلسات تجديد الحبس الاحتياطي ({localCase.detentionRenewals.length})</span>
            </h4>
          </div>
          <div className="space-y-2">
            {localCase.detentionRenewals.map((ren, rIdx) => (
              <div key={ren.id || rIdx} className="bg-white border border-rose-200/70 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-rose-900 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                      📅 {ren.date || ren.renewalDate}
                    </span>
                    <span className="font-bold text-slate-700">{ren.authority || 'جهة التجديد'}</span>
                    {ren.court && <span className="text-slate-500">• {ren.court}{ren.circuit ? ` / ${ren.circuit}` : ''}</span>}
                  </div>
                  <p className="font-black text-slate-900">
                    القرار: <span className="text-rose-800">{ren.decision || 'تجديد حبس'}</span>
                    {(ren.duration || ren.durationDays) ? ` (${ren.duration || `${ren.durationDays} يوم`})` : ''}
                  </p>
                  {ren.notes && <p className="text-[11px] text-slate-600">{ren.notes}</p>}
                </div>
                {ren.nextRenewalDate && (
                  <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg font-mono shrink-0">
                    التجديد التالي: {ren.nextRenewalDate}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}

// ======================== SUB COMPONENT: DOCUMENTS TAB ========================
function DocumentsTab({ 
  localCase, 
  currentUser, 
  onUpdateCase,
  logAction,
  onOpenAttachModal
}: { 
  localCase: Case; 
  currentUser: AppUser; 
  onUpdateCase: (updated: Case) => Promise<void> | void;
  logAction: (act: string, det: string, caseOverride?: Case) => Promise<void> | void;
  onOpenAttachModal?: () => void;
}) {

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [previewingFile, setPreviewingFile] = useState<CaseFile | null>(null);

  const logSmartCaseDocView = (file: CaseFile) => {
    if (!file || !currentUser) return;
    recordUserActivity(
      currentUser,
      'view',
      `عرض وفتح المستند (${file.name}) من ${getCaseDisplayLabel(localCase)}`,
      {
        module: 'المستندات',
        actionLabel: 'معاينة مستند',
        entityType: 'case_file',
        entityId: file.id || localCase.id,
        caseId: localCase.id,
        entityLabel: `${file.name} — ${getCaseDisplayLabel(localCase)}`,
        dedupeKey: `view-smartfile-${currentUser.id}-${file.id || file.name}`
      }
    ).catch(() => {});
  };

  const resolveRawStorageUrl = (file: CaseFile): string => {
    const candidate = file.downloadURL || file.fileUrl || (file as any).storagePath || '';
    return candidate === '#' ? '' : candidate;
  };

  const resolveDirectProxyUrl = (file: CaseFile): string => {
    const rawUrl = resolveRawStorageUrl(file);
    if (!rawUrl) return '';
    if (
      rawUrl.startsWith('http://') ||
      rawUrl.startsWith('https://') ||
      rawUrl.startsWith('uploads/') ||
      rawUrl.startsWith('/uploads/')
    ) {
      return getProxiedUrl(rawUrl);
    }
    if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
      return rawUrl;
    }
    return '';
  };

  // Preview directly inside DocumentViewerModal using original cloud storage URLs / IndexedDB
  const handlePreviewFile = (file: CaseFile) => {
    if (!file) return;
    setPreviewingFile(file);
  };

  // Safe native file download with verified filename
  const handleDownloadFile = async (file: CaseFile) => {
    if (!file) return;
    setDownloadingId(file.id || file.name);
    try {
      await downloadFile(file);
    } catch (err) {
      console.error('Error downloading document:', err);
    } finally {
      setDownloadingId(null);
    }
  };

  const filteredFiles = localCase.files || [];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      
      {/* Document grid */}
      <div>
        <div className="flex items-center justify-between pb-3">
          <span className="text-sm font-black text-slate-800 flex items-center gap-1.5">
            <FileText className="w-5 h-5 text-amber-500" />
            المستندات والمرفقات الشاملة بملف الدعوى ({filteredFiles.length})
          </span>
          {onOpenAttachModal && (
            <button
              type="button"
              onClick={onOpenAttachModal}
              className="px-3.5 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs rounded-xl shadow-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span>إرفاق مستندات جديدة</span>
            </button>
          )}
        </div>

        {filteredFiles.length === 0 ? (
          <div className="bg-white border border-slate-200 border-dashed rounded-3xl p-12 text-center shadow-xs">
            <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <p className="text-xs text-slate-400 italic mb-3">لا توجد مستندات أو مرفقات مضافة بملف الدعوى حتى الآن.</p>
            {onOpenAttachModal && (
              <button
                type="button"
                onClick={onOpenAttachModal}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs rounded-xl shadow-xs inline-flex items-center gap-2 cursor-pointer"
              >
                <Paperclip className="w-4 h-4" />
                <span>إرفاق أول مستند للملف</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredFiles.map((file) => {
              if (!file) return null;
              const fileName = file?.name || 'مستند';
              const fileTypeLower = (file.type || '').toLowerCase();
              const isPdf = fileTypeLower === 'pdf' || fileName.toLowerCase().endsWith('.pdf');
              const isWord = fileTypeLower === 'word' || fileTypeLower === 'doc' || fileTypeLower === 'docx' || fileName.toLowerCase().endsWith('.doc') || fileName.toLowerCase().endsWith('.docx');
              
              const formatConfig = 
                isPdf ? { label: 'PDF', bg: 'bg-rose-50 text-rose-700 border-rose-200/60', color: 'bg-rose-500' } :
                isWord ? { label: 'WORD', bg: 'bg-blue-50 text-blue-700 border-blue-200/60', color: 'bg-blue-500' } :
                { label: 'IMAGE', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200/60', color: 'bg-emerald-500' };

              const directProxyUrl = resolveDirectProxyUrl(file);

              return (
                <div 
                  key={file.id || fileName} 
                  onClick={() => handlePreviewFile(file)}
                  className="bg-white border border-slate-200 hover:border-amber-400 hover:shadow-md rounded-2xl p-4 shadow-xs transition-all duration-200 flex flex-col justify-between relative overflow-hidden group text-right cursor-pointer"
                  dir="rtl"
                  title="اضغط لمعاينة وفتح المستند"
                >
                  {/* Left status accent strip matching file type */}
                  <div className={`absolute top-0 bottom-0 right-0 w-1 ${formatConfig.color}`} />

                  <div className="space-y-3 pr-2">
                    {/* Header: name + format badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="truncate flex-1">
                        <h6 className="text-[11px] font-black text-slate-950 hover:text-amber-600 truncate transition-colors" title={fileName}>
                          📄 {fileName}
                        </h6>
                      </div>
                      <span className={`text-[8px] font-extrabold px-1.5 py-0.5 rounded border leading-none ${formatConfig.bg}`}>
                        {formatConfig.label}
                      </span>
                    </div>

                    {/* 4 Organized Fields Grid (Evenly spaced) */}
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[10px] border-t border-slate-150 pt-2.5">
                      <div>
                        <span className="text-slate-400 block text-[9px] font-medium">نوع المستند القضائي:</span>
                        <span className="font-extrabold text-amber-700 bg-amber-50 border border-amber-100/50 px-1.5 py-0.5 rounded text-[9px] inline-block mt-0.5">
                          💼 {file.category || 'غير محدد'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] font-medium">حجم الملف:</span>
                        <span className="font-mono font-bold text-slate-700 inline-block mt-1">
                          💾 {file.size || 'غير متوفر'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] font-medium">تاريخ الرفع والضم:</span>
                        <span className="font-mono font-bold text-slate-700 flex items-center gap-1 mt-0.5">
                          📅 {file.uploadDate || 'غير متوفر'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] font-medium">بواسطة الزميل:</span>
                        <span className="font-bold text-slate-700 truncate block mt-0.5" title={file.uploadedBy || 'غير محدد'}>
                          👤 {file.uploadedBy || 'غير محدد'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 pt-2.5 mt-3 pr-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePreviewFile(file);
                      }}
                      className="px-2.5 py-1.5 bg-slate-950 hover:bg-slate-900 text-amber-400 hover:text-amber-300 text-[10px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer active:scale-95 shadow-xs"
                      title="معاينة المستند داخل النافذة"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة</span>
                    </button>
                    {directProxyUrl && (
                      <a
                        href={directProxyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          e.stopPropagation();
                          logSmartCaseDocView(file);
                        }}
                        className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                        title="فتح المستند عبر رابط التخزين الأصلي"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>فتح</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownloadFile(file);
                      }}
                      disabled={downloadingId === (file.id || file.name)}
                      className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 hover:text-slate-950 text-[10px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-50"
                      title="تحميل المستند إلى جهازك مباشرة"
                    >
                      {downloadingId === (file.id || file.name) ? (
                        <span>جاري التحميل...</span>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" />
                          <span>تحميل</span>
                        </>
                      )}
                    </button>

                    <WhatsAppShareButton
                      file={file}
                      caseInfo={{
                        caseNumber: localCase?.caseNumberFirstInstance,
                        caseYear: localCase?.caseYearFirstInstance,
                        clientName: localCase?.clientName,
                        court: localCase?.courtFirstInstance,
                        subject: localCase?.subject
                      }}
                      size="xs"
                    />
                  </div>

                </div>
              );
            })}
          </div>
        )}
      </div>

      {previewingFile && (
        <DocumentViewerModal
          file={previewingFile}
          onClose={() => setPreviewingFile(null)}
          caseData={localCase}
          currentUser={currentUser}
          entityContext={{
            module: 'المستندات',
            entityType: 'case_file',
            entityId: previewingFile.id || localCase.id,
            entityLabel: `${previewingFile.name} — ${getCaseDisplayLabel(localCase)}`,
            caseId: localCase.id
          }}
        />
      )}
    </motion.div>
  );
}

// ======================== SUB COMPONENT: FINANCIALS TAB ========================
function FinancialsTab({ 
  localCase, 
  onUpdateCase,
  logAction
}: { 
  localCase: Case; 
  onUpdateCase: (updated: Case) => Promise<void> | void;
  logAction: (act: string, det: string, caseOverride?: Case) => Promise<void> | void;
}) {
  const [showAddPayment, setShowAddPayment] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payNotes, setPayNotes] = useState('');

  const [showAddExpense, setShowAddExpense] = useState(false);
  const [expAmount, setExpAmount] = useState('');
  const [expReason, setExpReason] = useState('');

  useBackHandler(showAddPayment, () => setShowAddPayment(false));
  useBackHandler(showAddExpense, () => setShowAddExpense(false));

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(payAmount);
    if (isNaN(amountNum) || amountNum <= 0) return;

    const newPayment: PaymentReceipt = {
      id: `pay-${Date.now()}`,
      amount: amountNum,
      date: new Date().toISOString().split('T')[0],
      receiptNumber: `REC-${Date.now().toString().slice(-6)}`,
      notes: payNotes
    };

    const updatedPayments = [...(localCase.payments || []), newPayment];
    const newPaid = (localCase.paidFees || 0) + amountNum;
    await onUpdateCase({
      ...localCase,
      payments: updatedPayments,
      paidFees: newPaid,
      remainingFees: localCase.totalFees - newPaid
    });

    setShowAddPayment(false);
    setPayAmount('');
    setPayNotes('');
    await logAction('سند قبض', `تم قبض دفعة مالية بقيمة ${amountNum} ج.م. سند رقم: ${newPayment.receiptNumber}`);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(expAmount);
    if (isNaN(amountNum) || amountNum <= 0 || !expReason) return;

    const newExpense = {
      id: `exp-${Date.now()}`,
      amount: amountNum,
      date: new Date().toISOString().split('T')[0],
      reason: expReason
    };

    const updatedExpenses = [...(localCase as any).expenses || [], newExpense];
    await onUpdateCase({
      ...localCase,
      expenses: updatedExpenses
    } as any);

    setShowAddExpense(false);
    setExpAmount('');
    setExpReason('');
    await logAction('تسجيل مصروفات', `تم تسجيل مصروف قضائي بقيمة ${amountNum} ج.م. لغرض: ${expReason}`);
  };

  const expensesList: any[] = (localCase as any).expenses || [];
  const totalExpenses = expensesList.reduce((sum, exp) => sum + exp.amount, 0);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      
      {/* Financial stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-center">
          <h4 className="text-[10px] text-slate-400 font-bold">إجمالي الأتعاب المقررة</h4>
          <p className="text-sm font-black text-slate-800 mt-1">{localCase.totalFees || 0} ج.م.</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-center">
          <h4 className="text-[10px] text-slate-400 font-bold">إجمالي المبالغ المدفوعة</h4>
          <p className="text-sm font-black text-emerald-600 mt-1">{localCase.paidFees || 0} ج.m.</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-center">
          <h4 className="text-[10px] text-slate-400 font-bold">المصروفات القضائية الفعلية</h4>
          <p className="text-sm font-black text-amber-600 mt-1">{totalExpenses} ج.م.</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-center">
          <h4 className="text-[10px] text-slate-400 font-bold">صافي الرصيد المتبقي</h4>
          <p className="text-sm font-black text-rose-600 mt-1">{localCase.totalFees - localCase.paidFees} ج.م.</p>
        </div>
      </div>

      {/* Grid of panels */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* Payments Column */}
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
              <Receipt className="w-5 h-5 text-emerald-500" />
              سندات القبض والدفعات المسجلة
            </h3>
            <button
              onClick={() => setShowAddPayment(true)}
              className="bg-emerald-500 hover:bg-emerald-600 text-white px-3 py-1.5 rounded-xl text-[10px] font-black transition-all cursor-pointer"
            >
              + قبض دفعة
            </button>
          </div>

          {showAddPayment && (
            <form onSubmit={handleAddPayment} className="bg-emerald-50/50 p-4 rounded-2xl border border-emerald-200 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-black text-slate-500 block mb-1">المبلغ (ج.م)</label>
                  <input type="number" required value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="0.00" className="w-full p-2 border rounded-xl text-xs font-bold" />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-500 block mb-1">البيان/ملاحظات</label>
                  <input type="text" value={payNotes} onChange={e => setPayNotes(e.target.value)} placeholder="الدفعة الثانية، مقدم أتعاب" className="w-full p-2 border rounded-xl text-xs font-bold" />
                </div>
              </div>
              <div className="flex justify-end gap-1.5">
                <button type="submit" className="bg-emerald-600 text-white font-black px-4 py-1.5 rounded-xl text-[10px] cursor-pointer">تأكيد القبض</button>
                <button type="button" onClick={() => setShowAddPayment(false)} className="bg-slate-200 text-slate-600 px-3 py-1.5 rounded-xl text-[10px]">إلغاء</button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-150">
            {(localCase.payments || []).length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs font-bold">لم تسجل أي دفعات مالية حتى الآن.</div>
            ) : (
              (localCase.payments || []).map(p => (
                <div key={p.id} className="p-3 flex items-center justify-between text-xs hover:bg-slate-50 transition-colors">
                  <div>
                    <p className="font-black text-slate-800">{p.amount} ج.م.</p>
                    <p className="text-[10px] text-slate-400 mt-1 font-bold">سند رقم: {p.receiptNumber} • تاريخ: {p.date}</p>
                  </div>
                  {p.notes && <span className="text-[10px] text-slate-500 font-semibold">{p.notes}</span>}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Expenses Column */}
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
              <Coins className="w-5 h-5 text-amber-500" />
              المصروفات والرسوم القضائية والدمغات
            </h3>
            <button
              onClick={() => setShowAddExpense(true)}
              className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-3 py-1.5 rounded-xl text-[10px] font-black transition-all cursor-pointer"
            >
              + تسجيل مصروف
            </button>
          </div>

          {showAddExpense && (
            <form onSubmit={handleAddExpense} className="bg-amber-50/50 p-4 rounded-2xl border border-amber-200 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-black text-slate-500 block mb-1">المبلغ (ج.م)</label>
                  <input type="number" required value={expAmount} onChange={e => setExpAmount(e.target.value)} placeholder="0.00" className="w-full p-2 border rounded-xl text-xs font-bold" />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-500 block mb-1">سبب الصرف</label>
                  <input type="text" required value={expReason} onChange={e => setExpReason(e.target.value)} placeholder="رسوم قيد، انتقالات، دمغات" className="w-full p-2 border rounded-xl text-xs font-bold" />
                </div>
              </div>
              <div className="flex justify-end gap-1.5">
                <button type="submit" className="bg-amber-600 text-slate-950 font-black px-4 py-1.5 rounded-xl text-[10px] cursor-pointer">تأكيد الصرف</button>
                <button type="button" onClick={() => setShowAddExpense(false)} className="bg-slate-200 text-slate-600 px-3 py-1.5 rounded-xl text-[10px]">إلغاء</button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden divide-y divide-slate-150">
            {expensesList.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs font-bold">لم تسجل أي مصروفات قضائية لهذا الملف حتى الآن.</div>
            ) : (
              expensesList.map(exp => (
                <div key={exp.id} className="p-3 flex items-center justify-between text-xs hover:bg-slate-50 transition-colors">
                  <div>
                    <p className="font-black text-slate-800">{exp.amount} ج.م.</p>
                    <p className="text-[10px] text-slate-400 mt-1 font-bold">التاريخ: {exp.date}</p>
                  </div>
                  <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded border border-amber-100">{exp.reason}</span>
                </div>
              ))
            )}
          </div>
        </div>

      </div>
    </motion.div>
  );
}

// ======================== SUB COMPONENT: CASE LINKS TAB (الارتباطات) ========================
function CaseLinksTab({
  linkedRecords,
  agendaTickets,
  serviceTickets = [],
  currentUser,
  caseData,
  onOpenRecord
}: {
  linkedRecords: RequestNoticeRecord[];
  agendaTickets: AgendaTicket[];
  serviceTickets?: ServiceTicket[];
  currentUser?: AppUser;
  caseData?: Case;
  onOpenRecord: (record: RequestNoticeRecord) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<'all' | RequestNoticeProcedureType | 'ticket'>('all');
  const [previewingTicketAttachment, setPreviewingTicketAttachment] = useState<any | null>(null);

  const counts = useMemo(() => {
    return {
      all: linkedRecords.length + serviceTickets.length,
      requests: linkedRecords.filter((r) => r.procedureType === 'طلب').length,
      announcements: linkedRecords.filter((r) => r.procedureType === 'إعلان').length,
      warnings: linkedRecords.filter((r) => r.procedureType === 'إنذار').length,
      tickets: serviceTickets.length
    };
  }, [linkedRecords, serviceTickets]);

  const filteredRecords = useMemo(() => {
    if (typeFilter === 'ticket') return [];
    if (typeFilter === 'all') return linkedRecords;
    return linkedRecords.filter((r) => r.procedureType === typeFilter);
  }, [linkedRecords, typeFilter]);

  const filteredTickets = useMemo(() => {
    if (typeFilter !== 'all' && typeFilter !== 'ticket') return [];
    return serviceTickets;
  }, [serviceTickets, typeFilter]);

  const getTypeStyle = (procedureType: RequestNoticeProcedureType) => {
    if (procedureType === 'طلب') {
      return {
        cardBorder: 'border-blue-200 hover:border-blue-300',
        topStripe: 'bg-blue-600',
        badge: 'bg-blue-50 text-blue-700 border-blue-200',
        btn: 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/20',
        Icon: FileText
      };
    }
    if (procedureType === 'إعلان') {
      return {
        cardBorder: 'border-amber-200 hover:border-amber-300',
        topStripe: 'bg-amber-500',
        badge: 'bg-amber-50 text-amber-800 border-amber-200',
        btn: 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-600/20',
        Icon: Megaphone
      };
    }
    return {
      cardBorder: 'border-rose-200 hover:border-rose-300',
      topStripe: 'bg-rose-600',
      badge: 'bg-rose-50 text-rose-700 border-rose-200',
      btn: 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/20',
      Icon: AlertTriangle
    };
  };

  const getStatusBadgeStyle = (status: string) => {
    if (['تم القبول', 'تم الفصل فيه', 'تم الإعلان', 'تم التنفيذ', 'تم الحجز'].includes(status)) {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (['تم التقديم', 'تم الاستلام', 'قيد التنفيذ'].includes(status)) {
      return 'bg-sky-50 text-sky-700 border-sky-200';
    }
    if (['تم الرفض', 'لم يتم الإعلان', 'ملغاة'].includes(status)) {
      return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    return 'bg-amber-50 text-amber-800 border-amber-200';
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
      {/* Header & Filter Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-600 shrink-0">
            <Link2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900">الطلبات والإعلانات والإنذارات والتذاكر</h3>
            <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
              عرض مباشر لكافة الطلبات والإعلانات والإنذارات والتذاكر المرتبطة بملف هذه القضية
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
          {[
            { key: 'all', label: 'الكل', count: counts.all, activeClass: 'bg-slate-900 text-white border-slate-900' },
            { key: 'طلب', label: 'الطلبات', count: counts.requests, activeClass: 'bg-blue-600 text-white border-blue-600' },
            { key: 'إعلان', label: 'الإعلانات', count: counts.announcements, activeClass: 'bg-amber-600 text-white border-amber-600' },
            { key: 'إنذار', label: 'الإنذارات', count: counts.warnings, activeClass: 'bg-rose-600 text-white border-rose-600' },
            { key: 'ticket', label: 'التذاكر', count: counts.tickets, activeClass: 'bg-emerald-600 text-white border-emerald-600' }
          ].map((item) => {
            const isSelected = typeFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTypeFilter(item.key as any)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-black whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition-all ${
                  isSelected
                    ? item.activeClass
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{item.label}</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] leading-none ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                }`}>
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Linked Records & Service Tickets List */}
      {filteredRecords.length === 0 && filteredTickets.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Link2 className="w-6 h-6" />
          </div>
          <p className="text-sm font-black text-slate-700">
            {typeFilter === 'all'
              ? 'لا توجد طلبات أو إعلانات أو إنذارات أو تذاكر مرتبطة بهذه القضية حتى الآن'
              : typeFilter === 'ticket'
              ? 'لا توجد تذاكر مرتبطة بهذه القضية'
              : `لا توجد سجلات من نوع «${typeFilter}» مرتبطة بهذه القضية`}
          </p>
          <p className="text-xs text-slate-500 font-semibold">
            عند ربط أي طلب أو إعلان أو إنذار أو تذكرة بهذه القضية من قسم «الطلبات والإعلانات والإنذارات»، سيظهر هنا تلقائياً.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((record) => {
            const style = getTypeStyle(record.procedureType);
            const TypeIcon = style.Icon;
            const dateInfo = getPrimaryRecordDateInfo(record);
            const linkedTickets = getAgendaTicketsForRecord(agendaTickets, record.id);
            const summary = extractRecordAccomplishedSummary(record, linkedTickets);
            const attachmentsCount = Array.isArray(record.attachments) ? record.attachments.length : 0;

            return (
              <div
                key={record.id}
                className={`bg-white rounded-2xl border ${style.cardBorder} shadow-xs overflow-hidden transition-all`}
              >
                <div className={`h-1 w-full ${style.topStripe}`} />

                <div className="p-4 space-y-3">
                  {/* Top Row: Type, Ref, Date, Status, CTA */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-black ${style.badge}`}>
                        <TypeIcon className="w-3.5 h-3.5" />
                        <span>{record.procedureType}</span>
                      </span>

                      {record.referenceNumber && (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold font-mono">
                          رقم: {record.referenceNumber}
                        </span>
                      )}

                      <span className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-black ${getStatusBadgeStyle(record.status)}`}>
                        {record.status}
                      </span>

                      {attachmentsCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-bold">
                          <Paperclip className="w-3 h-3" />
                          <span>{attachmentsCount} مرفق</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-xs text-slate-500 font-bold shrink-0">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>{dateInfo.label}:</span>
                      <span className="text-slate-800 font-mono">{dateInfo.value}</span>
                    </div>
                  </div>

                  {/* Subject & Description */}
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-slate-900 leading-snug">
                      {record.subject || `${record.procedureType} بدون عنوان`}
                    </h4>
                    {record.description && record.description.trim() && (
                      <p className="text-xs text-slate-600 font-medium leading-relaxed">
                        {record.description}
                      </p>
                    )}
                  </div>

                  {/* Authority / Bailiff Contextual Metadata */}
                  {(record.submittedAuthority || record.bailiffOffice || record.bailiffName) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 font-semibold pt-0.5">
                      {record.submittedAuthority && (
                        <span>الجهة المختصة: <strong className="text-slate-800">{record.submittedAuthority}</strong></span>
                      )}
                      {record.bailiffOffice && (
                        <span>قلم المحضرين: <strong className="text-slate-800">{record.bailiffOffice}</strong></span>
                      )}
                      {record.bailiffName && (
                        <span>اسم المحضر: <strong className="text-slate-800">{record.bailiffName}</strong></span>
                      )}
                    </div>
                  )}

                  {/* What Was Accomplished (ما تم إنجازه) */}
                  <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-slate-700 flex items-center gap-1.5">
                        <BookmarkCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>ما تم إنجازه</span>
                      </span>
                      {linkedTickets.length > 0 && (
                        <span className="text-[10px] font-bold text-slate-500">
                          تذاكر المتابعة: {linkedTickets.length}
                        </span>
                      )}
                    </div>

                    {summary.workItems.length > 0 ? (
                      <ul className="space-y-1">
                        {summary.workItems.map((item) => (
                          <li key={item.id} className="text-xs text-slate-700 font-semibold flex flex-wrap items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                            <span>{item.label}</span>
                            {item.date && (
                              <span className="text-[10px] text-slate-400 font-mono">({item.date})</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-600 font-semibold">
                        الوضع الحالي للإجراء: <span className="font-black text-slate-800">{record.status}</span>
                        {linkedTickets.length > 0 ? ' (متابعة مجدولة بالأجندة ولم يُسجل ما تم إنجازه بعد)' : ''}
                      </p>
                    )}
                  </div>

                  {/* Notes (إن وجدت) */}
                  {summary.notesList.length > 0 && (
                    <div className="bg-amber-50/50 border border-amber-200/70 rounded-xl p-3 space-y-1">
                      <span className="text-[11px] font-black text-amber-900 flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-amber-600" />
                        <span>الملاحظات</span>
                      </span>
                      <div className="space-y-1">
                        {summary.notesList.map((note, idx) => (
                          <p key={idx} className="text-xs text-slate-700 font-medium leading-relaxed">
                            {note}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Footer Action: Open Original Record */}
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenRecord(record)}
                      className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition-all shadow-sm active:scale-95 ${style.btn}`}
                    >
                      <span>{getOpenRecordButtonLabel(record.procedureType)}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Linked Service Tickets (التذاكر المرتبطة بالقضية) */}
          {filteredTickets.map((ticket) => (
            <div
              key={ticket.id}
              className="bg-white rounded-2xl border border-emerald-200 hover:border-emerald-300 shadow-xs overflow-hidden transition-all"
            >
              <div className="h-1 w-full bg-emerald-600" />
              <div className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-black bg-emerald-50 text-emerald-800 border-emerald-200">
                      <Ticket className="w-3.5 h-3.5" />
                      <span>تذكرة ({ticket.ticketType})</span>
                    </span>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold font-mono">
                      رقم: {ticket.ticketNumber}
                    </span>
                    <span className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-black ${getStatusBadgeStyle(ticket.status)}`}>
                      {ticket.status}
                    </span>
                  </div>
                  {(ticket.executionDate || ticket.executionTime) && (
                    <div className="flex items-center gap-2 text-xs text-slate-500 font-bold shrink-0">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>موعد التنفيذ:</span>
                      <span className="text-slate-800 font-mono">
                        {ticket.executionDate || 'غير محدد'}
                        {ticket.executionTime ? ` (${ticket.executionTime})` : ''}
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <h4 className="text-sm font-black text-slate-900 leading-snug">{ticket.title}</h4>
                  {ticket.details && (
                    <p className="text-xs text-slate-600 font-medium leading-relaxed">{ticket.details}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 font-semibold">
                  {ticket.competentAuthority && (
                    <span>الجهة المختصة: <strong className="text-slate-800">{ticket.competentAuthority}</strong></span>
                  )}
                  {ticket.assigneeName && (
                    <span>المسؤول عن التنفيذ: <strong className="text-slate-800">{ticket.assigneeName}</strong></span>
                  )}
                  {ticket.status === 'تم التنفيذ' && ticket.executedDate && (
                    <span className="text-emerald-700 font-bold">
                      تاريخ التنفيذ: <strong className="font-mono">{ticket.executedDate}</strong>
                    </span>
                  )}
                  {ticket.previousExecutionDate && (
                    <span className="text-amber-800 font-bold">
                      الموعد السابق: <strong className="font-mono">{ticket.previousExecutionDate}</strong>
                    </span>
                  )}
                </div>

                {ticket.notes && (
                  <div className="bg-amber-50/50 border border-amber-200/70 rounded-xl p-3 space-y-1">
                    <span className="text-[11px] font-black text-amber-900 flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-amber-600" />
                      <span>ملاحظات التذكرة</span>
                    </span>
                    <p className="text-xs text-slate-700 font-medium leading-relaxed">{ticket.notes}</p>
                  </div>
                )}

                {Array.isArray(ticket.attachments) && ticket.attachments.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 space-y-2">
                    <span className="text-[11px] font-black text-slate-700 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                      <span>مرفقات التذكرة ({ticket.attachments.length})</span>
                    </span>
                    <div className="space-y-1.5">
                      {ticket.attachments.map((att) => (
                        <div key={att.id} className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-800 truncate">{att.name}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewingTicketAttachment(att)}
                              className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-amber-400 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>معاينة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadFile(att)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>تنزيل</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {previewingTicketAttachment && (
        <DocumentViewerModal
          file={previewingTicketAttachment}
          onClose={() => setPreviewingTicketAttachment(null)}
          caseData={caseData}
          currentUser={currentUser}
          entityContext={{
            module: 'الطلبات والإعلانات والإنذارات',
            entityType: 'service_ticket_attachment',
            entityId: previewingTicketAttachment.id,
            entityLabel: previewingTicketAttachment.name,
            caseId: caseData?.id
          }}
        />
      )}
    </motion.div>
  );
}

// ======================== SUB COMPONENT: AI ASSISTANT TAB ========================
function AiAssistantTab({
  localCase,
  caseSessions,
  linkedCaseRecords,
  linkedServiceTickets,
  linkedCaseTasks,
  currentUser
}: {
  localCase: Case;
  caseSessions: HearingSession[];
  linkedCaseRecords: RequestNoticeRecord[];
  linkedServiceTickets: ServiceTicket[];
  linkedCaseTasks: LegalTask[];
  currentUser: AppUser;
}) {
  const [loading, setLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState('');
  const [currentAction, setCurrentAction] = useState<'summary' | 'strategy' | 'chat'>('summary');
  const [chatQuery, setChatQuery] = useState('');
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'ai', text: string }>>([]);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const activeRequestAbortRef = useRef<AbortController | null>(null);
  const activeCaseIdRef = useRef<string>(localCase.id);

  const buildScopedCasePayload = useMemo(() => {
    const isAdmin = currentUser?.role === 'admin';
    const perms = currentUser?.permissions;
    const canViewFees = isAdmin || perms?.viewFees !== false;
    const canViewExperts = isAdmin || perms?.viewExperts !== false;
    const canViewInvestigation = isAdmin || perms?.viewInvestigationReports !== false;
    const canViewDocuments = isAdmin || perms?.downloadDoc !== false || perms?.uploadDoc !== false || perms?.printDoc !== false;

    const sanitizeFileMeta = (f: any) => ({
      id: f?.id,
      name: f?.name || 'مستند بدون اسم',
      category: f?.category || 'عام',
      uploadDate: f?.uploadDate || f?.uploadedAt || '',
      type: f?.type || '',
      size: f?.size,
      notes: f?.notes || '',
      hasStoredFile: Boolean(f?.url || f?.downloadUrl || f?.r2Key || f?.id)
    });

    const scopedCase: Record<string, any> = {
      id: localCase.id,
      officeFileNo: localCase.officeFileNo,
      caseNumberFirstInstance: localCase.caseNumberFirstInstance,
      caseYearFirstInstance: localCase.caseYearFirstInstance,
      caseNumberSecondInstance: localCase.caseNumberSecondInstance,
      caseYearSecondInstance: localCase.caseYearSecondInstance,
      cassationNumber: localCase.cassationNumber,
      cassationYear: localCase.cassationYear,
      totalCaseNumber: localCase.totalCaseNumber,
      administrativeNumber: localCase.administrativeNumber,
      administrativeYear: localCase.administrativeYear,
      misdemeanorNumber: localCase.misdemeanorNumber,
      misdemeanorYear: localCase.misdemeanorYear,
      type: localCase.type,
      degree: localCase.degree,
      court: localCase.court,
      circuit: localCase.circuit,
      venueFirstInstance: localCase.venueFirstInstance,
      venueSecondInstance: localCase.venueSecondInstance,
      status: localCase.status,
      subject: localCase.subject,
      clientName: localCase.clientName,
      clientsList: (localCase.clientsList || []).map(cl => ({
        name: cl.name,
        role: cl.role
      })),
      opponent: localCase.opponent ? {
        name: localCase.opponent.name,
        role: localCase.opponent.role,
        lawyer: localCase.opponent.lawyer
      } : undefined,
      opponentsList: (localCase.opponentsList || []).map(op => ({
        name: op.name,
        role: op.role,
        lawyer: op.lawyer
      })),
      nextHearingDate: localCase.nextHearingDate,
      nextHearingTime: localCase.nextHearingTime,
      noUpcomingHearing: localCase.noUpcomingHearing,
      notes: localCase.notes,
      caseNotes: (localCase.caseNotes || []).map(n => ({
        text: n.text,
        createdAt: n.createdAtFormatted || n.createdAt,
        createdBy: n.createdBy
      })),
      isArchived: localCase.isArchived,
      archiveMeta: localCase.isArchived ? {
        archiveReason: localCase.archiveReason,
        archiveDate: localCase.archiveDate
      } : undefined,
      sessions: (caseSessions || []).map(s => ({
        id: s.id,
        date: s.date,
        time: s.time,
        sessionType: s.sessionType,
        subject: s.subject,
        court: s.court,
        circuit: s.circuit,
        status: s.status,
        decision: s.decision,
        nextHearingDate: s.nextHearingDate,
        whatHappened: s.whatHappened,
        requirements: s.requirements,
        assignedLawyerName: s.assignedLawyerName
      })),
      linkedRequestsNotices: (linkedCaseRecords || []).map(r => ({
        procedureType: r.procedureType,
        referenceNumber: r.referenceNumber,
        subject: r.subject,
        description: r.description,
        status: r.status,
        issueDate: r.issueDate,
        submissionDate: r.submissionDate,
        bailiffDeliveryDate: r.bailiffDeliveryDate,
        outcome: r.bailiffStatus || r.requestStatus || r.notes,
        attachments: canViewDocuments ? (r.attachments || []).map(a => a.name) : []
      })),
      linkedServiceTickets: (linkedServiceTickets || []).map(t => ({
        ticketNumber: t.ticketNumber,
        title: t.title,
        ticketType: t.ticketType,
        competentAuthority: t.competentAuthority,
        status: t.status,
        executionDate: t.executionDate,
        details: t.details,
        notes: t.notes,
        attachments: canViewDocuments ? (t.attachments || []).map(a => a.name) : []
      })),
      linkedTasks: (linkedCaseTasks || []).map(tk => ({
        title: tk.title,
        status: tk.status,
        dueDate: tk.dueDate,
        assignedToName: tk.assignedToName
      })),
      userAccessScope: {
        userName: currentUser?.fullName,
        role: currentUser?.role,
        canViewFees,
        canViewDocuments,
        canViewExperts,
        canViewInvestigation
      }
    };

    if (canViewDocuments) {
      scopedCase.files = (localCase.files || []).map(sanitizeFileMeta);
    } else {
      scopedCase.filesRestrictedByPermissions = true;
    }

    if (canViewFees) {
      scopedCase.totalFees = localCase.totalFees;
      scopedCase.paidFees = localCase.paidFees;
      scopedCase.remainingFees = localCase.remainingFees;
      scopedCase.payments = (localCase.payments || []).map(r => ({
        date: r.date,
        amount: r.amount,
        receiptNumber: r.receiptNumber,
        notes: r.notes
      }));
    } else {
      scopedCase.financialsRestrictedByPermissions = true;
    }

    if (canViewExperts) {
      scopedCase.isReferredToExperts = localCase.isReferredToExperts;
      scopedCase.expertReferral = localCase.expertReferral;
    }

    if (canViewInvestigation) {
      scopedCase.isInvestigationActive = localCase.isInvestigationActive;
      scopedCase.investigationNumber = localCase.investigationNumber;
      scopedCase.investigationYear = localCase.investigationYear;
      scopedCase.investigationAuthority = localCase.investigationAuthority;
      scopedCase.investigationDefendantStatus = localCase.investigationDefendantStatus;
      scopedCase.detentionRenewals = localCase.detentionRenewals;
      scopedCase.investigationProcedures = localCase.investigationProcedures;
    }

    return scopedCase;
  }, [localCase, caseSessions, linkedCaseRecords, linkedServiceTickets, linkedCaseTasks, currentUser]);

  const triggerAi = async (action: 'summarize' | 'strategy' | 'chat', customQuery?: string) => {
    const requestCaseId = localCase.id;
    activeRequestAbortRef.current?.abort();
    const controller = new AbortController();
    activeRequestAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort('TIMEOUT'), 65000);

    setLoading(true);
    if (action !== 'chat') {
      setAiResponse('');
    }
    try {
      const res = await fetch('/api/gemini/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          action,
          caseData: buildScopedCasePayload,
          query: customQuery || ''
        })
      });

      const rawText = await res.text();
      let data: any = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = null;
        }
      }

      if (activeCaseIdRef.current !== requestCaseId) {
        return;
      }

      if (!res.ok || data?.error || !data?.response) {
        const serverErr =
          data?.error ||
          (res.status === 413
            ? '⚠️ حجم بيانات القضية المرسلة للتحليل كبير جداً.'
            : res.status === 404
            ? '⚠️ تعذر العثور على نقطة الاتصال السحابية للمساعد القانوني على الخادم (/api/gemini/analyze).'
            : res.status === 504
            ? '⚠️ انتهت مهلة الاتصال بخدمة Gemini السحابية. يرجى إعادة المحاولة.'
            : '⚠️ تعذر إتمام تحليل الذكاء الاصطناعي حالياً. يرجى مراجعة الشبكة أو إعدادات مفتاح Gemini.');
        if (action === 'chat') {
          setChatHistory(prev => [...prev, { role: 'ai', text: serverErr }]);
        } else {
          setAiResponse(serverErr);
        }
        return;
      }

      const textResult = data.response;
      if (action === 'chat') {
        setChatHistory(prev => [...prev, { role: 'ai', text: textResult }]);
      } else {
        setAiResponse(textResult);
      }
    } catch (e: any) {
      if (activeCaseIdRef.current !== requestCaseId) {
        return;
      }
      if (e?.name === 'AbortError' && controller.signal.reason !== 'TIMEOUT') {
        return;
      }
      const errMsg =
        controller.signal.reason === 'TIMEOUT'
          ? '⚠️ انتهت مهلة الاتصال بخدمات تحليل الذكاء الاصطناعي Gemini. يرجى المحاولة مرة أخرى.'
          : '⚠️ عذراً، فشل الاتصال بخدمات تحليل الذكاء الاصطناعي. يرجى مراجعة شبكتك أو مفتاح الربط سحابة Gemini.';
      if (action === 'chat') {
        setChatHistory(prev => [...prev, { role: 'ai', text: errMsg }]);
      } else {
        setAiResponse(errMsg);
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (activeCaseIdRef.current === requestCaseId) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    activeCaseIdRef.current = localCase.id;
    activeRequestAbortRef.current?.abort();
    setChatHistory([]);
    setAiResponse('');
    setCurrentAction('summary');
    triggerAi('summarize');
    return () => {
      activeRequestAbortRef.current?.abort();
    };
  }, [localCase.id]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory]);

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatQuery.trim() || loading) return;
    const userMsg = chatQuery;
    setChatHistory(prev => [...prev, { role: 'user', text: userMsg }]);
    setChatQuery('');
    triggerAi('chat', userMsg);
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid grid-cols-1 md:grid-cols-4 gap-6 h-full min-h-[500px]">
      
      {/* Side menu control panel */}
      <div className="md:col-span-1 bg-white p-4 rounded-3xl border border-slate-200 flex flex-col gap-2.5 shadow-xs">
        <h3 className="text-xs font-black text-slate-800 border-b pb-2 mb-1 flex items-center gap-1">
          <Sparkles className="w-4 h-4 text-amber-500 animate-pulse" />
          مساعد رميح القانوني AI
        </h3>
        <button
          onClick={() => {
            setCurrentAction('summary');
            setAiResponse('');
            triggerAi('summarize');
          }}
          className={`w-full py-2.5 px-3 text-right rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition-all ${
            currentAction === 'summary' ? 'bg-amber-500 text-slate-950 shadow-xs' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileText className="w-4 h-4" />
          الملخص التنفيذي الذكي
        </button>
        <button
          onClick={() => {
            setCurrentAction('strategy');
            setAiResponse('');
            triggerAi('strategy');
          }}
          className={`w-full py-2.5 px-3 text-right rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition-all ${
            currentAction === 'strategy' ? 'bg-amber-500 text-slate-950 shadow-xs' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Gavel className="w-4 h-4" />
          استراتيجية الدفاع والدفوع
        </button>
        <button
          onClick={() => setCurrentAction('chat')}
          className={`w-full py-2.5 px-3 text-right rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition-all ${
            currentAction === 'chat' ? 'bg-amber-500 text-slate-950 shadow-xs' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          دردشة واستجواب الملف
        </button>
      </div>

      {/* Main interaction display area */}
      <div className="md:col-span-3 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-col justify-between overflow-hidden relative">
        {currentAction !== 'chat' ? (
          <div className="flex-1 overflow-y-auto space-y-4">
            {loading ? (
              <div className="h-64 flex flex-col items-center justify-center space-y-3">
                <Sparkles className="w-8 h-8 text-amber-500 animate-spin" />
                <p className="text-xs text-slate-400 font-bold animate-pulse">جاري التحليل القانوني الذكي لقضيتك سحابياً بواسطة Gemini...</p>
              </div>
            ) : (
              <div className="prose max-w-none text-xs text-slate-800 leading-relaxed font-medium">
                <FormattedMarkdown text={aiResponse} />
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col h-full justify-between gap-4">
            {/* Chat History */}
            <div className="flex-1 overflow-y-auto space-y-3 max-h-[400px] p-2 bg-slate-50 rounded-2xl border border-slate-150">
              {chatHistory.length === 0 && (
                <div className="h-32 flex flex-col items-center justify-center text-center p-4">
                  <Sparkles className="w-6 h-6 text-amber-500 mb-1.5" />
                  <p className="text-xs font-black text-slate-800">اسألني أي شيء حول تفاصيل ملف القضية الحالي</p>
                  <p className="text-[10px] text-slate-400 mt-1 font-semibold">مثلاً: "ما هو مقدار الأقساط الباقية على الموكل؟" أو "متى جلسة الحكم وتاريخها؟"</p>
                </div>
              )}
              {chatHistory.map((chat, idx) => (
                <div key={idx} className={`p-3 rounded-2xl max-w-[85%] text-xs font-semibold ${
                  chat.role === 'user' 
                    ? 'mr-auto bg-amber-500/10 text-amber-900 border border-amber-200' 
                    : 'ml-auto bg-white text-slate-800 border border-slate-200 shadow-xs'
                }`}>
                  <p className="text-[9px] text-slate-400 font-bold mb-1">{chat.role === 'user' ? 'المحامي' : 'مساعد رميح الذكي'}</p>
                  <FormattedMarkdown text={chat.text} />
                </div>
              ))}
              {loading && (
                <div className="ml-auto bg-slate-100 p-3 rounded-2xl border border-slate-200 flex items-center gap-2 animate-pulse text-xs text-slate-500 font-bold">
                  <Sparkles className="w-4 h-4 text-amber-500 animate-spin" />
                  جاري التفكير وصياغة الرد...
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            {/* Chat Input */}
            <form onSubmit={handleSendChat} className="flex gap-2 border-t pt-3.5 no-print">
              <input
                type="text"
                value={chatQuery}
                onChange={e => setChatQuery(e.target.value)}
                placeholder="اكتب سؤالك هنا للبحث داخل المستندات والتحليل الذكي..."
                className="flex-1 px-4 py-2 border rounded-xl text-xs font-bold"
                disabled={loading}
              />
              <button
                type="submit"
                className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-5 py-2 rounded-xl text-xs font-black shadow-sm flex items-center gap-1"
                disabled={loading}
              >
                <Send className="w-3.5 h-3.5" />
                إرسال
              </button>
            </form>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// Simple Helper to Render Basic Markdown elements gracefully inside Tailwind
function FormattedMarkdown({ text }: { text: string }) {
  if (!text) return null;
  const lines = text.split('\n');
  return (
    <div className="space-y-2 text-right font-medium text-slate-800" dir="rtl">
      {lines.map((line, i) => {
        let clean = line.trim();
        // Headers
        if (clean.startsWith('###')) {
          return <h4 key={i} className="text-xs font-black text-amber-800 mt-3 border-b border-slate-100 pb-1">{clean.replace('###', '')}</h4>;
        }
        if (clean.startsWith('##')) {
          return <h3 key={i} className="text-sm font-black text-amber-900 mt-4 border-b-2 border-amber-100 pb-1">{clean.replace('##', '')}</h3>;
        }
        if (clean.startsWith('#')) {
          return <h2 key={i} className="text-sm font-black text-amber-950 mt-4">{clean.replace('#', '')}</h2>;
        }
        // Bullet list item
        if (clean.startsWith('* ') || clean.startsWith('- ')) {
          return <li key={i} className="list-disc list-inside mr-2 text-slate-700 mt-1">{clean.substring(2)}</li>;
        }
        // Strong tags
        if ((clean || '').includes('**')) {
          const parts = clean.split('**');
          return (
            <p key={i} className="text-slate-700 leading-relaxed font-medium">
              {parts.map((part, idx) => idx % 2 === 1 ? <strong key={idx} className="font-extrabold text-slate-950">{part}</strong> : part)}
            </p>
          );
        }
        return <p key={i} className="text-slate-700 leading-relaxed font-semibold">{clean}</p>;
      })}
    </div>
  );
}

// ======================== SUB COMPONENT: CASE ACTIVITY LOG TAB ========================
const CASE_ACTIVITY_PAGE_SIZE = 30;

const CASE_ACTION_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'جميع أنواع العمليات' },
  { value: 'add', label: 'إضافة وإنشاء' },
  { value: 'edit', label: 'تعديل وتحديث' },
  { value: 'delete', label: 'حذف' },
  { value: 'view', label: 'معاينة واطلاع' },
  { value: 'collection', label: 'تحصيل أتعاب' },
  { value: 'expense', label: 'مصروفات قضائية' },
  { value: 'archive', label: 'أرشفة' },
  { value: 'restore', label: 'استعادة من الأرشيف' },
  { value: 'export', label: 'مشاركة ونسخ' },
];

function TimelineTab({
  localCase,
  activityItems,
  users,
}: {
  localCase: Case;
  activityItems: NormalizedCaseActivityItem[];
  users: AppUser[];
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CaseActivityCategory>('all');
  const [selectedActorKey, setSelectedActorKey] = useState<string>('ALL');
  const [selectedActionType, setSelectedActionType] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [visibleCount, setVisibleCount] = useState<number>(CASE_ACTIVITY_PAGE_SIZE);
  const [selectedDetailItem, setSelectedDetailItem] = useState<NormalizedCaseActivityItem | null>(null);
  const [expandedInlineIds, setExpandedInlineIds] = useState<Record<string, boolean>>({});

  useBackHandler(Boolean(selectedDetailItem), () => setSelectedDetailItem(null));

  const todayCairoYMD = useMemo(() => getAuditCairoParts().cairoDateYMD, []);

  // Build actor filter options (every actor appearing in case logs + registered users)
  const actorOptions = useMemo(() => {
    const map = new Map<string, { key: string; name: string; roleLabel: string; count: number }>();
    for (const item of activityItems) {
      const existing = map.get(item.actorKey);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.actorKey, {
          key: item.actorKey,
          name: item.actorName,
          roleLabel: item.actorRoleLabel,
          count: 1,
        });
      }
    }
    for (const u of users) {
      if (!u?.id || map.has(u.id)) continue;
      map.set(u.id, {
        key: u.id,
        name: u.fullName || u.username,
        roleLabel: u.title || u.role,
        count: 0,
      });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'));
  }, [activityItems, users]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CaseActivityCategory, number> = {
      all: activityItems.length,
      case_parties: 0,
      sessions: 0,
      experts_detention: 0,
      requests_tickets: 0,
      documents: 0,
      notes_tasks: 0,
      finance: 0,
    };
    for (const item of activityItems) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [activityItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activityItems.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (selectedActorKey !== 'ALL' && item.actorKey !== selectedActorKey) return false;
      if (selectedActionType !== 'all' && item.actionType !== selectedActionType) return false;
      if (dateFrom && item.cairoYMD < dateFrom) return false;
      if (dateTo && item.cairoYMD > dateTo) return false;
      if (q && !item.searchBlob.includes(q)) return false;
      return true;
    });
  }, [activityItems, selectedCategory, selectedActorKey, selectedActionType, dateFrom, dateTo, searchQuery]);

  const stats = useMemo(() => {
    const uniqueActors = new Set<string>();
    let todayCount = 0;
    let editsWithDiffCount = 0;
    for (const item of activityItems) {
      uniqueActors.add(item.actorKey);
      if (item.cairoYMD === todayCairoYMD) todayCount += 1;
      if (item.safeChanges.length > 0 || item.actionType === 'edit') editsWithDiffCount += 1;
    }
    return {
      total: activityItems.length,
      actorsCount: uniqueActors.size,
      todayCount,
      editsWithDiffCount,
    };
  }, [activityItems, todayCairoYMD]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCategory !== 'all' ||
    selectedActorKey !== 'ALL' ||
    selectedActionType !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedActorKey('ALL');
    setSelectedActionType('all');
    setDateFrom('');
    setDateTo('');
    setVisibleCount(CASE_ACTIVITY_PAGE_SIZE);
  };

  const displayedItems = filteredItems.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredItems.length - displayedItems.length);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
      {/* Header & Immutability Notice */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900">
              سجل النشاط الشامل للقضية ({getCaseDisplayLabel(localCase)})
            </h3>
            <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
              رصد تاريخي تلقائي ودائم لجميع التعديلات والجلسات والمستندات والطلبات والأرصدة المرتبطة بهذه القضية بتوقيت القاهرة (حتى الثانية)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-1.5 rounded-xl text-[11px] font-bold self-start md:self-auto shrink-0">
          <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>سجل محمي غير قابل للتعديل أو الحذف</span>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] text-slate-500 font-bold">إجمالي أنشطة القضية</p>
            <p className="text-base font-black text-slate-900 mt-0.5 tabular-nums">
              {stats.total.toLocaleString('ar-EG')}
            </p>
          </div>
          <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] text-slate-500 font-bold">المشاركون في الملف</p>
            <p className="text-base font-black text-amber-700 mt-0.5 tabular-nums">
              {stats.actorsCount.toLocaleString('ar-EG')}
            </p>
          </div>
          <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] text-slate-500 font-bold">أنشطة اليوم</p>
            <p className="text-base font-black text-emerald-700 mt-0.5 tabular-nums">
              {stats.todayCount.toLocaleString('ar-EG')}
            </p>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] text-slate-500 font-bold">التعديلات الموثقة بالفروق</p>
            <p className="text-base font-black text-blue-700 mt-0.5 tabular-nums">
              {stats.editsWithDiffCount.toLocaleString('ar-EG')}
            </p>
          </div>
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Filter className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-print">
        {CASE_ACTIVITY_CATEGORIES.map((cat) => {
          const count = categoryCounts[cat.id] || 0;
          const isActive = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setSelectedCategory(cat.id);
                setVisibleCount(CASE_ACTIVITY_PAGE_SIZE);
              }}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer transition-all border flex items-center gap-1.5 shrink-0 ${
                isActive
                  ? 'bg-slate-900 text-amber-400 border-slate-900 shadow-xs'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
                  isActive ? 'bg-amber-500 text-slate-950 font-black' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {count.toLocaleString('ar-EG')}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Multi-Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-3 no-print">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setVisibleCount(CASE_ACTIVITY_PAGE_SIZE);
            }}
            placeholder="ابحث في سجل القضية باسم المنفذ، الصفة الوظيفية، تفاصيل العملية، اسم المستند أو الجلسة، أو القيم المعدلة..."
            className="w-full pr-9 pl-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 placeholder:text-slate-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              title="مسح البحث"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 mb-1">المستخدم المنفذ</label>
            <select
              value={selectedActorKey}
              onChange={(e) => {
                setSelectedActorKey(e.target.value);
                setVisibleCount(CASE_ACTIVITY_PAGE_SIZE);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500"
            >
              <option value="ALL">جميع المستخدمين ({activityItems.length.toLocaleString('ar-EG')})</option>
              {actorOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.name} — {opt.roleLabel} ({opt.count.toLocaleString('ar-EG')})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 mb-1">نوع العملية</label>
            <select
              value={selectedActionType}
              onChange={(e) => {
                setSelectedActionType(e.target.value);
                setVisibleCount(CASE_ACTIVITY_PAGE_SIZE);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500"
            >
              {CASE_ACTION_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 mb-1">من تاريخ</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setVisibleCount(CASE_ACTIVITY_PAGE_SIZE);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 mb-1">إلى تاريخ</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setVisibleCount(CASE_ACTIVITY_PAGE_SIZE);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
          <span className="text-slate-600 font-semibold">
            المعروض:{' '}
            <strong className="text-slate-900 tabular-nums">
              {filteredItems.length.toLocaleString('ar-EG')}
            </strong>{' '}
            من أصل{' '}
            <strong className="text-slate-900 tabular-nums">
              {activityItems.length.toLocaleString('ar-EG')}
            </strong>{' '}
            عملية (مرتبة من الأحدث إلى الأقدم)
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDateFrom(todayCairoYMD);
                setDateTo(todayCairoYMD);
                setVisibleCount(CASE_ACTIVITY_PAGE_SIZE);
              }}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                dateFrom === todayCairoYMD && dateTo === todayCairoYMD
                  ? 'bg-amber-500 text-slate-950 border-amber-500'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              أنشطة اليوم
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                مسح الفلاتر
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Activity Timeline Feed */}
      <div className="space-y-3">
        {displayedItems.length === 0 ? (
          <div className="bg-white border border-slate-200 border-dashed rounded-2xl p-10 text-center space-y-2">
            <Activity className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-600">
              {hasActiveFilters
                ? 'لا توجد أنشطة مطابقة لمعايير البحث والتصفية الحالية في هذه القضية.'
                : 'لا توجد أنشطة مسجلة لهذه القضية حتى الآن.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                إعادة ضبط الفلاتر
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-5 shadow-xs">
            <div className="relative border-r-2 border-amber-500/35 mr-2 sm:mr-3 pr-4 sm:pr-6 space-y-3.5">
              {displayedItems.map((item) => {
                const { raw } = item;
                const isExpanded = !!expandedInlineIds[item.id];
                const visibleChanges =
                  isExpanded || item.safeChanges.length <= 3
                    ? item.safeChanges
                    : item.safeChanges.slice(0, 3);
                const hiddenChangesCount = Math.max(0, item.safeChanges.length - visibleChanges.length);

                return (
                  <article key={item.id} className="relative">
                    {/* Timeline Marker */}
                    <div className="absolute -right-[25px] sm:-right-[33px] top-4 w-3.5 h-3.5 rounded-full bg-white border-2 border-amber-500 flex items-center justify-center shadow-2xs">
                      <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    </div>

                    <div className="bg-slate-50/70 hover:bg-white border border-slate-200/90 hover:border-amber-300/80 rounded-2xl p-3.5 sm:p-4 transition-all space-y-2.5">
                      {/* Card Top Bar: Action Badge + Category + Linked Item + Exact Date/Time to Second */}
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${item.badgeClass}`}>
                            {item.actionLabel}
                          </span>

                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-200/70 text-slate-700 border border-slate-300/60">
                            {item.categoryLabel}
                          </span>

                          {item.linkedItemLabel && (
                            <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-200 flex items-center gap-1 max-w-full">
                              <Tag className="w-2.5 h-2.5 shrink-0 text-amber-700" />
                              <span className="truncate">{item.linkedItemLabel}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700 font-semibold bg-white border border-slate-200 px-2.5 py-1 rounded-lg self-start md:self-auto shrink-0">
                          <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>
                            {item.cairoWeekdayAr ? `${item.cairoWeekdayAr} ` : ''}
                            {item.cairoDateDisplay}
                          </span>
                          <span className="text-slate-300">|</span>
                          <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                          <span dir="ltr" className="font-bold text-slate-900 tabular-nums">
                            {item.cairoTimeWithSeconds}
                          </span>
                        </div>
                      </div>

                      {/* Real Actor Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-slate-900 text-amber-400 text-[10px] font-black flex items-center justify-center shrink-0">
                            {item.actorName
                              .split(' ')
                              .filter(Boolean)
                              .slice(0, 2)
                              .map((n) => n[0])
                              .join('')}
                          </div>
                          <span className="text-xs font-black text-slate-900">{item.actorName}</span>
                          {item.actorUsername && (
                            <span className="text-[11px] text-slate-400 font-mono" dir="ltr">
                              @{item.actorUsername}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[10px] font-bold flex items-center gap-1">
                            <Briefcase className="w-2.5 h-2.5 text-amber-600" />
                            <span>{item.actorRoleLabel}</span>
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setSelectedDetailItem(item)}
                          className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-700 hover:text-amber-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                        >
                          <Eye className="w-3 h-3" />
                          <span>تفاصيل ومقارنة التعديل</span>
                        </button>
                      </div>

                      {/* Detailed Activity Description */}
                      <p className="text-xs sm:text-[13px] text-slate-800 font-semibold leading-relaxed bg-white border border-slate-200/80 rounded-xl px-3 py-2">
                        {raw.details}
                      </p>

                      {/* Inline Before vs After Diffs Preview */}
                      {item.safeChanges.length > 0 && (
                        <div className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-700">
                              البيانات المتغيرة ({item.safeChanges.length.toLocaleString('ar-EG')} حقل)
                            </span>
                            {item.safeChanges.length > 3 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedInlineIds((prev) => ({
                                    ...prev,
                                    [item.id]: !prev[item.id],
                                  }))
                                }
                                className="text-[11px] font-bold text-amber-700 hover:underline flex items-center gap-0.5 cursor-pointer"
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronUp className="w-3.5 h-3.5" />
                                    عرض أقل
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="w-3.5 h-3.5" />
                                    عرض كل الحقول (+{hiddenChangesCount})
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            {visibleChanges.map((diff, idx) => (
                              <div
                                key={`${item.id}-diff-${idx}`}
                                className="bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]"
                              >
                                <span className="font-bold text-slate-800 shrink-0 sm:min-w-[140px]">
                                  {diff.label}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5 flex-1 sm:justify-end">
                                  <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 break-words max-w-full">
                                    <strong className="font-semibold text-rose-600 ml-1">السابق:</strong>
                                    {diff.before}
                                  </span>
                                  <span className="text-slate-400 font-bold">←</span>
                                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200 break-words max-w-full">
                                    <strong className="font-semibold text-emerald-700 ml-1">الجديد:</strong>
                                    {diff.after}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Footer Meta */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 pt-0.5">
                        <span className="flex items-center gap-1">
                          <Monitor className="w-3 h-3 shrink-0" />
                          <span>{raw.deviceInfo || 'متصفح الويب'}</span>
                        </span>
                        <span className="flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" />
                          <span>سجل نشاط موثق</span>
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Pagination Load More */}
      {remainingCount > 0 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + CASE_ACTIVITY_PAGE_SIZE)}
            className="px-5 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 shadow-2xs cursor-pointer transition-colors"
          >
            عرض المزيد ({Math.min(CASE_ACTIVITY_PAGE_SIZE, remainingCount).toLocaleString('ar-EG')} من أصل{' '}
            {remainingCount.toLocaleString('ar-EG')} نشاط متبقٍ)
          </button>
        </div>
      )}

      {/* Full Activity Detail & Before/After Inspector Modal */}
      {selectedDetailItem && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          dir="rtl"
          onClick={() => setSelectedDetailItem(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 border-b border-amber-500/30">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-400 flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-black text-white truncate">
                    تفاصيل النشاط والتعديلات المسجلة
                  </h4>
                  <p className="text-[11px] text-slate-300 truncate">
                    {selectedDetailItem.actionLabel} — {selectedDetailItem.categoryLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetailItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 max-h-[75vh] overflow-y-auto text-right">
              {/* Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 block">منفذ العملية</span>
                  <span className="font-black text-slate-900 block mt-0.5">
                    {selectedDetailItem.actorName}
                  </span>
                  <span className="text-[11px] font-semibold text-amber-800 block mt-0.5">
                    {selectedDetailItem.actorRoleLabel}
                    {selectedDetailItem.actorUsername ? ` (@${selectedDetailItem.actorUsername})` : ''}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 block">تاريخ ووقت التنفيذ الفعلي (توقيت القاهرة)</span>
                  <span className="font-bold text-slate-900 block mt-0.5">
                    {selectedDetailItem.cairoWeekdayAr ? `${selectedDetailItem.cairoWeekdayAr} ` : ''}
                    {selectedDetailItem.cairoDateDisplay}
                  </span>
                  <span dir="ltr" className="text-xs font-black text-amber-700 tabular-nums inline-block mt-0.5">
                    {selectedDetailItem.cairoTimeWithSeconds}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 block">العنصر / القسم المرتبط</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {selectedDetailItem.linkedItemLabel}
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    القسم: {selectedDetailItem.categoryLabel}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 block">مصدر التوثيق والجهاز</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {selectedDetailItem.raw.deviceInfo || 'متصفح الويب'}
                  </span>
                  <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1 mt-0.5">
                    <Lock className="w-3 h-3" />
                    <span>سجل محمي غير قابل للتعديل</span>
                  </span>
                </div>
              </div>

              {/* Description */}
              <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200">
                <span className="text-[10px] font-bold text-amber-800 block mb-1">الوصف التفصيلي للعملية</span>
                <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-relaxed">
                  {selectedDetailItem.raw.details}
                </p>
              </div>

              {/* Full Before vs After Table */}
              {selectedDetailItem.safeChanges.length > 0 ? (
                <div className="space-y-2">
                  <h5 className="text-xs font-black text-slate-800">
                    مقارنة البيانات السابقة والجديدة ({selectedDetailItem.safeChanges.length.toLocaleString('ar-EG')} حقل)
                  </h5>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-100 text-slate-700 text-[11px]">
                        <tr>
                          <th className="py-2 px-3 font-bold border-b border-slate-200">الحقل / البند</th>
                          <th className="py-2 px-3 font-bold border-b border-slate-200">القيمة السابقة</th>
                          <th className="py-2 px-3 font-bold border-b border-slate-200">القيمة الجديدة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedDetailItem.safeChanges.map((c, idx) => (
                          <tr key={`${selectedDetailItem.id}-modal-diff-${idx}`} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-bold text-slate-800 whitespace-nowrap">{c.label}</td>
                            <td className="py-2 px-3 text-rose-800 bg-rose-50/40 break-words">{c.before}</td>
                            <td className="py-2 px-3 text-emerald-900 bg-emerald-50/40 font-semibold break-words">{c.after}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 font-semibold">
                  هذه العملية لا تتضمن مقارنة حقول سابقة وجديدة (عملية إنشاء أو حذف أو معاينة/تصدير موثقة بالوصف أعلاه).
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedDetailItem(null)}
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}

// ======================== PRINT COMPONENT: FULL REPORT LAYOUT ========================
function PrintableReport({ caseData, sessions, isPreview = false }: { caseData: Case; sessions: HearingSession[]; isPreview?: boolean }) {
  const expensesList: any[] = (caseData as any).expenses || [];
  const totalExpenses = expensesList.reduce((sum, exp) => sum + (exp.amount || 0), 0);

  const paymentsList: any[] = caseData.payments || [];
  const totalPaid = caseData.paidFees || paymentsList.reduce((sum, p) => sum + (p.amount || 0), 0);
  const remainingFees = Math.max(0, (caseData.totalFees || 0) - totalPaid);

  const filesList: any[] = caseData.files || [];
  const caseSessions = [...(sessions || [])].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const previousDecisions = caseSessions.filter(s => s.decision && s.decision.trim() !== '');

  const formattedDate = new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
  const reportCode = `RUM-CASE-${caseData.caseNumberFirstInstance || caseData.officeFileNo || '2026'}-${Math.floor(1000 + Math.random() * 9000)}`;

  return (
    <div className={`${isPreview ? 'block' : 'hidden print:block'} bg-white text-slate-900 p-6 md:p-8 font-sans leading-relaxed text-right`} dir="rtl" style={{ fontFamily: "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif" }}>
      
      {/* Dynamic Print CSS for perfect A4 styling */}
      <style>{`
        @media print {
          @page {
            size: A4;
            margin: 10mm 12mm 12mm 12mm;
          }
          body {
            background-color: #ffffff !important;
            color: #0f172a !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* LUXURY OFFICIAL HEADER */}
      <div className="border-b-2 border-[#b45309] pb-4 mb-6">
        <div className="flex justify-between items-center gap-4">
          <div className="space-y-1">
            <h1 className="text-xl font-black text-slate-900 tracking-tight">مؤسسة رميح للمحاماة والاستشارات القانونية</h1>
            <p className="text-xs font-bold text-[#b45309]">أعمال التقاضي والطعن والتمثيل القضائي أمام كافة المحاكم</p>
            <p className="text-[10px] text-slate-500">تأسست عام ١٩٨٥ | المركز الرئيسي | هاتف: ٠١٠٠٢٢٢٠٠٠</p>
          </div>
          <div className="text-center">
            <div className="w-14 h-14 mx-auto rounded-xl bg-gradient-to-br from-[#b45309] to-[#78350f] text-white flex items-center justify-center text-2xl shadow-sm border border-amber-400/30">
              ⚖️
            </div>
          </div>
          <div className="text-left text-[10px] text-slate-600 space-y-0.5" dir="ltr">
            <p className="font-bold text-slate-800">RUMEIH LAW FIRM</p>
            <p>Date: {new Date().toISOString().split('T')[0]}</p>
            <p className="font-mono text-[9px] text-amber-700">Code: {reportCode}</p>
            <p>File No: {caseData.officeFileNo || 'R-' + caseData.caseNumberFirstInstance}</p>
          </div>
        </div>
      </div>

      {/* DOCUMENT TITLE BADGE */}
      <div className="text-center mb-6">
        <span className="inline-block bg-amber-50 text-[#78350f] border border-amber-300 font-black text-xs px-6 py-1.5 rounded-full shadow-sm">
          📋 التقرير القانوني القضائي والمالي الشامل لملف الدعوى
        </span>
      </div>

      <div className="space-y-5 text-xs">
        
        {/* SECTION 1: LITIGATION & COURT METADATA */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="bg-amber-100/70 border-b border-amber-200 px-3.5 py-2 font-black text-[#78350f] flex items-center gap-2">
            <span>{caseData.type === 'مجلس الدولة' ? '📂 أولاً: بيانات دعوى مجلس الدولة وتصنيف المحاكم' : '📂 أولاً: بيانات الدعوى ومعرفات درجات التقاضي'}</span>
          </div>
          <table className="w-full text-right border-collapse">
            <tbody>
              {caseData.type === 'مجلس الدولة' && (
                <tr className="border-b border-slate-100 bg-amber-50/40">
                  <td className="p-2 bg-amber-100/50 font-bold text-slate-700 w-1/6">رقم ملف القضية بالمكتب:</td>
                  <td className="p-2 font-mono font-black text-amber-900" colSpan={3}>{caseData.officeFileNo || 'غير مدون'}</td>
                </tr>
              )}
              <tr className="border-b border-slate-100">
                <td className="p-2 bg-slate-50 font-bold text-slate-700 w-1/6">{caseData.type === 'مجلس الدولة' ? 'قيد المحاكم الإدارية:' : 'رقم أول درجة:'}</td>
                <td className="p-2 font-black text-amber-800 w-2/6">
                  {caseData.caseNumberFirstInstance ? `${caseData.caseNumberFirstInstance}${caseData.caseYearFirstInstance ? ` لسنة ${caseData.caseYearFirstInstance}` : ''}` : 'غير مقيد'}
                </td>
                <td className="p-2 bg-slate-50 font-bold text-slate-700 w-1/6">{caseData.type === 'مجلس الدولة' ? 'أمام المحاكم الإدارية:' : 'محكمة ودائرة أول درجة:'}</td>
                <td className="p-2 w-2/6">{caseData.courtFirstInstance || (caseData.type === 'مجلس الدولة' ? 'غير مقيد' : caseData.court || 'غير محدد')} {(caseData.circuitFirstInstance || (caseData.type !== 'مجلس الدولة' && caseData.circuit)) ? `- د/ ${caseData.circuitFirstInstance || caseData.circuit}` : ''} {caseData.venueFirstInstance ? `(${caseData.venueFirstInstance})` : ''}</td>
              </tr>
              {caseData.type === 'جنايات' && caseData.totalCaseNumber && (
                <tr className="border-b border-slate-100 bg-amber-50/50">
                  <td className="p-2 bg-amber-100/50 font-black text-amber-900">الرقم الكلي (الجنايات):</td>
                  <td className="p-2 font-black text-amber-950 font-mono" colSpan={3}>{caseData.totalCaseNumber}</td>
                </tr>
              )}
              {caseData.administrativeNumber && (
                <tr className="border-b border-slate-100 bg-amber-50/50">
                  <td className="p-2 bg-amber-100/50 font-black text-amber-900">الرقم الإداري المرتبط:</td>
                  <td className="p-2 font-black text-amber-950 font-mono" colSpan={3}>
                    {caseData.administrativeNumber} {caseData.administrativeYear ? `لسنة ${caseData.administrativeYear}` : ''}
                  </td>
                </tr>
              )}
              {caseData.misdemeanorNumber && (
                <tr className="border-b border-slate-100 bg-rose-50/50">
                  <td className="p-2 bg-rose-100/50 font-black text-rose-900">رقم الجنح المرتبط:</td>
                  <td className="p-2 font-black text-rose-950 font-mono" colSpan={3}>
                    {caseData.misdemeanorNumber} {caseData.misdemeanorYear ? `لسنة ${caseData.misdemeanorYear}` : ''}
                  </td>
                </tr>
              )}
              <tr className="border-b border-slate-100">
                <td className="p-2 bg-slate-50 font-bold text-slate-700">{caseData.type === 'مجلس الدولة' ? 'قيد القضاء الإداري:' : 'رقم الاستئناف:'}</td>
                <td className="p-2 font-semibold">{caseData.caseNumberSecondInstance ? `${caseData.caseNumberSecondInstance} لسنة ${caseData.caseYearSecondInstance || ''}` : 'غير مقيد'}</td>
                <td className="p-2 bg-slate-50 font-bold text-slate-700">{caseData.type === 'مجلس الدولة' ? 'أمام محكمة القضاء الإداري:' : 'محكمة ودائرة الاستئناف:'}</td>
                <td className="p-2">{caseData.courtSecondInstance || 'غير مقيد'} {caseData.circuitSecondInstance ? `- د/ ${caseData.circuitSecondInstance}` : ''} {caseData.venueSecondInstance ? `(${caseData.venueSecondInstance})` : ''}</td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="p-2 bg-slate-50 font-bold text-slate-700">{caseData.type === 'مجلس الدولة' ? 'طعن الإدارية العليا:' : 'رقم طعن النقض:'}</td>
                <td className="p-2 font-semibold">{caseData.cassationNumber ? `${caseData.cassationNumber} لسنة ${caseData.cassationYear || ''}` : 'غير مقيد'}</td>
                <td className="p-2 bg-slate-50 font-bold text-slate-700">{caseData.type === 'مجلس الدولة' ? 'أمام المحكمة الإدارية العليا:' : 'محكمة ودائرة النقض:'}</td>
                <td className="p-2">{caseData.courtCassation || 'غير مقيد'} {caseData.circuitCassation ? `- د/ ${caseData.circuitCassation}` : ''}</td>
              </tr>
              <tr className="border-b border-slate-100">
                <td className="p-2 bg-slate-50 font-bold text-slate-700">المحكمة والدائرة الحالية:</td>
                <td className="p-2 font-black text-slate-900">{caseData.court} - {caseData.circuit}</td>
                <td className="p-2 bg-slate-50 font-bold text-slate-700">{caseData.type === 'مجلس الدولة' ? 'تصنيف المحكمة ونوعها:' : 'درجة التقاضي ونوعها:'}</td>
                <td className="p-2 font-bold text-blue-800">{getCaseDegreeDisplayLabel(caseData.degree, caseData.type)} - ({caseData.type})</td>
              </tr>
              <tr>
                <td className="p-2 bg-slate-50 font-bold text-slate-700">حالة القضية ورقم الحصر:</td>
                <td className="p-2 font-bold text-emerald-700">{caseData.status} {caseData.enforcementNumber ? `| حصر رقم: ${caseData.enforcementNumber}` : ''}</td>
                <td className="p-2 bg-slate-50 font-bold text-slate-700">{caseData.isInvestigationActive ? 'عضو النيابة والمحامي المكلف:' : 'المحامي المكلف:'}</td>
                <td className="p-2 font-semibold">{caseData.isInvestigationActive && caseData.prosecutorName ? `النيابة: ${caseData.prosecutorName} | ` : ''}المكلف: (أستاذ عربي رميح)</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* SECTION 2: LITIGATION PARTIES */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="bg-amber-100/70 border-b border-amber-200 px-3.5 py-2 font-black text-[#78350f] flex items-center gap-2">
            <span>👥 ثانياً: أطراف الخصومة والنزاع القضائي</span>
          </div>
          <table className="w-full text-right border-collapse">
            <tbody>
              {caseData.clientsList && caseData.clientsList.length > 0 ? (
                caseData.clientsList.map((cl, idx) => (
                  <tr key={idx} className="border-b border-slate-100 bg-emerald-50/40">
                    <td className="p-2 font-bold text-emerald-900 w-1/4">الموكل رقم {idx + 1}:</td>
                    <td className="p-2 font-black text-emerald-950 w-2/4">{cl?.name || 'غير مدون'} {cl?.role ? `(${cl.role})` : ''}</td>
                    <td className="p-2 text-slate-600 w-1/4">هاتف: {cl?.phone || 'غير مدون'}</td>
                  </tr>
                ))
              ) : (
                <tr className="border-b border-slate-100 bg-emerald-50/40">
                  <td className="p-2 font-bold text-emerald-900 w-1/6">اسم الموكل:</td>
                  <td className="p-2 font-black text-emerald-950 w-2/6">{caseData.clientName}</td>
                  <td className="p-2 font-bold text-emerald-900 w-1/6">بيانات التواصل:</td>
                  <td className="p-2 text-slate-700 w-2/6">طبيعة الصفة القضائية بالدعوى</td>
                </tr>
              )}

              {caseData.opponentsList && caseData.opponentsList.length > 0 ? (
                caseData.opponentsList.map((opp, idx) => (
                  <tr key={idx} className="border-b border-slate-100 bg-rose-50/40">
                    <td className="p-2 font-bold text-rose-900 w-1/4">الخصم رقم {idx + 1}:</td>
                    <td className="p-2 font-black text-rose-950 w-2/4">{opp?.name || 'غير مدون'} ({opp?.role || 'خصم'})</td>
                    <td className="p-2 text-slate-600 w-1/4">عنوان: {opp?.address || 'غير مدون'} | محامي: {opp?.lawyer || 'لا يوجد'}</td>
                  </tr>
                ))
              ) : (
                <tr className="bg-rose-50/40">
                  <td className="p-2 font-bold text-rose-900 w-1/6">اسم الخصم:</td>
                  <td className="p-2 font-black text-rose-950 w-2/6">{caseData.opponent?.name || 'غير مدون'} ({caseData.opponent?.role || 'خصم'})</td>
                  <td className="p-2 font-bold text-rose-900 w-1/6">بيانات الخصم وكيله:</td>
                  <td className="p-2 text-slate-700 w-2/6">العنوان: {caseData.opponent?.address || 'غير مدون'} | المحامي: {caseData.opponent?.lawyer || 'لا يوجد'}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* SECTION 3: SUBJECT & LEGAL CLAIMS */}
        {(caseData.subject || caseData.notes) && (
          <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="bg-amber-100/70 border-b border-amber-200 px-3.5 py-2 font-black text-[#78350f]">
              📝 ثالثاً: موضوع الدعوى والطلبات المودعة
            </div>
            <div className="p-3 bg-slate-50/50 text-slate-800 leading-relaxed font-medium">
              {caseData.subject && <p className="mb-1.5"><strong className="text-slate-900">الموضوع والطلبات:</strong> {caseData.subject}</p>}
              {caseData.notes && <p className="text-slate-600"><strong className="text-slate-900">ملاحظات الملف والوقائع:</strong> {caseData.notes}</p>}
            </div>
          </div>
        )}

        {/* SECTION: INVESTIGATION & DETENTION DETAILS (ONLY WHEN INVESTIGATION IS ACTIVE) */}
        {!!caseData.isInvestigationActive && (
          <div className="border border-amber-300 rounded-xl overflow-hidden shadow-xs bg-amber-50/20">
            <div className="bg-amber-100/80 border-b border-amber-300 px-3.5 py-2 font-black text-[#78350f] flex justify-between items-center">
              <span>🛡️ بيانات ومحاضر مرحلة التحقيق والتجديد لدى النيابة العامة (مرفقة بالملف الشامل)</span>
              <span className="text-[10px] bg-amber-300 text-amber-950 px-2 py-0.5 rounded font-black">
                {caseData.investigationDefendantStatus === 'تمت الإحالة للمحاكمة' || caseData.status === 'محالة للمحاكمة الجنائية'
                  ? '🏛️ تمت الإحالة للمحكمة (مرفقة للعرض)'
                  : (caseData.investigationDefendantStatus || 'تحقيقات النيابة')
                }
              </span>
            </div>
            
            <div className="p-3 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 bg-white p-2.5 rounded-lg border border-amber-200">
                <div><strong>رقم وسنة التحقيق:</strong> <span className="font-mono font-bold text-amber-800">{caseData.investigationNumber ? `${caseData.investigationNumber} لسنة ${caseData.investigationYear || ''}` : 'قيد القيد'}</span></div>
                <div><strong>النيابة المختصة:</strong> {caseData.investigationAuthority || 'غير مدون'}</div>
                <div><strong>تاريخ بدء التحقيق:</strong> {caseData.investigationStartDate || 'غير مدون'}</div>
                <div><strong>حالة المتهم بالتحقيقات:</strong> <span className="font-bold">{caseData.investigationDefendantStatus || 'قيد التحقيق'}</span></div>
                {caseData.investigationNotes && (
                  <div className="col-span-2 text-slate-700 pt-1 border-t border-slate-100">
                    <strong>ملاحظات التحقيق والنيابة:</strong> {caseData.investigationNotes}
                  </div>
                )}
              </div>

              {/* Detention Renewals Table */}
              {caseData.detentionRenewals && caseData.detentionRenewals.length > 0 && (
                <div className="space-y-1">
                  <span className="font-bold text-[#78350f] text-[11px] block">⏳ سجل قرارات تجديد الحبس الاحتياطي:</span>
                  <table className="w-full text-right border-collapse bg-white border border-amber-200 rounded text-[11px]">
                    <thead>
                      <tr className="bg-amber-100/60 font-bold border-b border-amber-200">
                        <th className="p-1.5 w-1/12 text-center">#</th>
                        <th className="p-1.5 w-2/12">تاريخ التجديد</th>
                        <th className="p-1.5 w-3/12">القرار الصادر</th>
                        <th className="p-1.5 w-1/12">المدة</th>
                        <th className="p-1.5 w-2/12">جهة التجديد</th>
                        <th className="p-1.5 w-3/12">ملاحظات والتجديد القادم</th>
                      </tr>
                    </thead>
                    <tbody>
                      {caseData.detentionRenewals.map((ren, idx) => (
                        <tr key={ren.id || idx} className="border-b border-slate-100">
                          <td className="p-1.5 text-center font-bold text-slate-500">{ren.renewalNumber || idx + 1}</td>
                          <td className="p-1.5 font-bold font-mono text-amber-900">{ren.date || ren.renewalDate}</td>
                          <td className="p-1.5 font-bold text-slate-900">{ren.decision || 'تجديد حبس'}</td>
                          <td className="p-1.5 text-slate-700">{ren.duration || (ren.durationDays ? `${ren.durationDays} يوم` : '-')}</td>
                          <td className="p-1.5 text-slate-600">{ren.authority}</td>
                          <td className="p-1.5 text-slate-600 text-[10px]">
                            {ren.nextRenewalDate && <span className="font-semibold text-rose-800 ml-1">القادم: {ren.nextRenewalDate}</span>}
                            {ren.notes && <span className="text-slate-500">({ren.notes})</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Investigation Procedures Table */}
              {caseData.investigationProcedures && caseData.investigationProcedures.length > 0 && (
                <div className="space-y-1">
                  <span className="font-bold text-[#78350f] text-[11px] block">📋 سجل محاضر وتصرفات التحقيق بالنيابة:</span>
                  <table className="w-full text-right border-collapse bg-white border border-amber-200 rounded text-[11px]">
                    <thead>
                      <tr className="bg-amber-100/60 font-bold border-b border-amber-200">
                        <th className="p-1.5 text-center w-1/12">#</th>
                        <th className="p-1.5 w-2/12">تاريخ الإجراء</th>
                        <th className="p-1.5 w-3/12">نوع الإجراء / التصرف</th>
                        <th className="p-1.5 w-2/12">الجهة / النيابة</th>
                        <th className="p-1.5 w-2/12">القرار / النتيجة</th>
                        <th className="p-1.5 w-2/12">الملاحظات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {caseData.investigationProcedures.map((proc, idx) => (
                        <tr key={proc.id || idx} className="border-b border-slate-100">
                          <td className="p-1.5 text-center font-bold text-slate-500">{idx + 1}</td>
                          <td className="p-1.5 font-bold font-mono text-amber-900">{proc.sessionDate || '-'}</td>
                          <td className="p-1.5 font-bold text-slate-900">{proc.actionType}</td>
                          <td className="p-1.5 text-slate-700">{proc.authority}</td>
                          <td className="p-1.5 font-semibold text-emerald-800">{proc.decision || '-'}</td>
                          <td className="p-1.5 text-slate-600 text-[10px]">{proc.notes || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 4: COMPLETE SESSIONS & DECISIONS HISTORY */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="bg-amber-100/70 border-b border-amber-200 px-3.5 py-2 font-black text-[#78350f] flex justify-between items-center">
            <span>📅 رابعاً: السجل الزمني للجلسات وما تم فيها والقرارات القضائية</span>
            <span className="text-[10px] bg-amber-200/80 px-2 py-0.5 rounded text-amber-900 font-bold">إجمالي الجلسات: {caseSessions.length}</span>
          </div>
          {caseSessions.length === 0 ? (
            <p className="p-4 text-slate-500 italic text-center bg-slate-50">لا توجد جلسات أو إجراءات سابقة مؤرشفة بالملف القضائي.</p>
          ) : (
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <th className="p-2 w-1/12 text-center">#</th>
                  <th className="p-2 w-2/12">تاريخ الجلسة</th>
                  <th className="p-2 w-3/12">موضوع ومطلوب الجلسة</th>
                  <th className="p-2 w-3/12">ما تم بالجلسة والإجراء</th>
                  <th className="p-2 w-3/12">القرار القضائي المعتمد</th>
                </tr>
              </thead>
              <tbody>
                {caseSessions.map((sess, idx) => {
                  const isFuture = sess.date > new Date().toISOString().split('T')[0];
                  const whatHappenedText = isFuture ? 'جلسة قادمة (لم تنعقد بعد)' : (sess.whatHappened?.trim() || 'غير مدون');
                  const decisionText = isFuture ? 'جلسة قادمة' : (sess.decision?.trim() || 'غير مدون');
                  return (
                    <tr key={sess.id || idx} className={`border-b border-slate-100 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/60'}`}>
                      <td className="p-2 text-center font-bold text-slate-500">{idx + 1}</td>
                      <td className="p-2 font-bold text-amber-800 font-mono text-[11px]">{sess.date} {sess.time ? `(${sess.time})` : ''}</td>
                      <td className="p-2 text-slate-800 font-semibold">{sess.subject || 'جلسة نظر دعوى'}</td>
                      <td className="p-2 text-slate-600">{whatHappenedText}</td>
                      <td className="p-2 font-bold text-amber-900 bg-amber-50/50">{decisionText}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* SECTION 5: EXPERT REFERRAL DETAILS (IF REFERRED) */}
        {(caseData.isReferredToExperts || caseData.expertReferral?.isReferred || (caseData.expertReferral && (caseData.expertReferral.expertOffice || caseData.expertReferral.expertName))) && (
          <div className="border border-amber-300 rounded-xl overflow-hidden shadow-xs bg-amber-50/20">
            <div className="bg-amber-100/80 border-b border-amber-300 px-3.5 py-2 font-black text-[#78350f] flex justify-between items-center">
              <span>⚖️ خامساً: تفاصيل وبيانات إحالة الملف لمكتب خبراء وزارة العدل</span>
              <span className="text-[10px] bg-amber-300 text-amber-950 px-2 py-0.5 rounded font-black">
                {caseData.expertReferral?.status || 'قيد مباشرة الخبير'}
              </span>
            </div>
            
            <div className="p-3 space-y-3 text-xs">
              {/* Expert Meta Grid */}
              <div className="grid grid-cols-2 gap-2 bg-white p-2.5 rounded-lg border border-amber-200">
                <div><strong>مكتب الخبراء المختص:</strong> {caseData.expertReferral?.expertOffice || 'خبراء محكمة جنوب/شمال'}</div>
                <div><strong>اسم الخبير المباشر:</strong> {caseData.expertReferral?.expertName || 'لم يحدد بعد'} {caseData.expertReferral?.expertPhone ? `(${caseData.expertReferral.expertPhone})` : ''}</div>
                <div><strong>رقم ملف الخبراء:</strong> <span className="font-mono font-bold text-amber-800">{caseData.expertReferral?.fileNumber || 'غير مدون'}</span></div>
                <div><strong>تاريخ القرار الإحالة:</strong> {caseData.expertReferral?.referralDate || 'غير مدون'}</div>
                {caseData.expertReferral?.referralReason && (
                  <div className="col-span-2 text-slate-700 pt-1 border-t border-slate-100">
                    <strong>سبب الإحالة وقرار المحكمة:</strong> {caseData.expertReferral.referralReason}
                  </div>
                )}
                {caseData.expertReferral?.returnedToCourtAt && (
                  <div className="col-span-2 bg-emerald-50 text-emerald-900 p-1.5 rounded border border-emerald-200 font-bold">
                    ✅ تمت إعادة القضية للمحكمة بتاريخ: {caseData.expertReferral.returnedToCourtAt} {caseData.expertReferral.returnedToCourtNotes ? `(${caseData.expertReferral.returnedToCourtNotes})` : ''}
                  </div>
                )}
              </div>

              {/* Expert Sub-Sessions */}
              {caseData.expertReferral?.sessions && caseData.expertReferral.sessions.length > 0 && (
                <div className="space-y-1">
                  <span className="font-bold text-[#78350f] text-[11px] block">📅 جلسات ومواعيد المباشرة بالخبراء:</span>
                  <table className="w-full text-right border-collapse bg-white border border-amber-200 rounded">
                    <thead>
                      <tr className="bg-amber-100/60 font-bold border-b border-amber-200">
                        <th className="p-1.5 border border-amber-200">تاريخ الجلسة</th>
                        <th className="p-1.5 border border-amber-200">نوع الجلسة</th>
                        <th className="p-1.5 border border-amber-200">المكان</th>
                        <th className="p-1.5 border border-amber-200">ما تم بالجلسة والإجراء</th>
                      </tr>
                    </thead>
                    <tbody>
                      {caseData.expertReferral.sessions.map((es, idx) => (
                        <tr key={es.id || idx}>
                          <td className="p-1.5 border border-amber-100 font-bold font-mono text-amber-900">{es.date} {es.time ? `(${es.time})` : ''}</td>
                          <td className="p-1.5 border border-amber-100">{es.sessionType}</td>
                          <td className="p-1.5 border border-amber-100">{es.location || 'مكتب الخبير'}</td>
                          <td className="p-1.5 border border-amber-100 font-semibold">{es.decisionOrAction || (es.date > new Date().toISOString().split('T')[0] ? 'جلسة قادمة' : 'غير مدون')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Expert Documents Submitted */}
              {caseData.expertReferral?.documents && caseData.expertReferral.documents.length > 0 && (
                <div className="space-y-1">
                  <span className="font-bold text-[#78350f] text-[11px] block">📂 المستندات والمذكرات المودعة لدى الخبير:</span>
                  <table className="w-full text-right border-collapse bg-white border border-amber-200 rounded">
                    <thead>
                      <tr className="bg-amber-100/60 font-bold border-b border-amber-200">
                        <th className="p-1.5 border border-amber-200">اسم المستند</th>
                        <th className="p-1.5 border border-amber-200">تاريخ الإيداع</th>
                        <th className="p-1.5 border border-amber-200">ملاحظات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {caseData.expertReferral.documents.map((ed, idx) => (
                        <tr key={ed.id || idx}>
                          <td className="p-1.5 border border-amber-100 font-bold">📄 {ed.title}</td>
                          <td className="p-1.5 border border-amber-100 font-mono">{ed.submissionDate}</td>
                          <td className="p-1.5 border border-amber-100">{ed.notes || ed.submittedBy || 'مكتمل'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Expert Requests */}
              {caseData.expertReferral?.requests && caseData.expertReferral.requests.length > 0 && (
                <div className="space-y-1">
                  <span className="font-bold text-[#78350f] text-[11px] block">📝 طلبات الخبير والمستندات المطلوبة:</span>
                  <table className="w-full text-right border-collapse bg-white border border-amber-200 rounded">
                    <thead>
                      <tr className="bg-amber-100/60 font-bold border-b border-amber-200">
                        <th className="p-1.5 border border-amber-200">بيان المطلوب</th>
                        <th className="p-1.5 border border-amber-200">تاريخ الطلب والمهلة</th>
                        <th className="p-1.5 border border-amber-200">حالة التقديم</th>
                      </tr>
                    </thead>
                    <tbody>
                      {caseData.expertReferral.requests.map((er, idx) => (
                        <tr key={er.id || idx}>
                          <td className="p-1.5 border border-amber-100 font-semibold">{er.requestText}</td>
                          <td className="p-1.5 border border-amber-100 font-mono">{er.deadlineDate || er.requestedAt}</td>
                          <td className="p-1.5 border border-amber-100 font-bold">{er.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Expert Report Outcome */}
              {caseData.expertReferral?.report && caseData.expertReferral.report.summary && (
                <div className="bg-white p-2.5 rounded border border-amber-300 space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="font-black text-amber-950 text-xs">📊 ملخص ونتيجة تقرير الخبير النهائي:</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300">
                      {caseData.expertReferral.report.resultStatus || 'تم الإيداع'}
                    </span>
                  </div>
                  <p className="text-slate-800 leading-relaxed font-medium">{caseData.expertReferral.report.summary}</p>
                  {caseData.expertReferral.report.lawyerNotes && (
                    <p className="text-slate-600 text-[11px] pt-1 border-t border-slate-100">
                      <strong>تعقيب الدفاع:</strong> {caseData.expertReferral.report.lawyerNotes}
                    </p>
                  )}
                </div>
              )}

            </div>
          </div>
        )}

        {/* SECTION 6: FILED DOCUMENTS & ATTACHMENTS */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="bg-amber-100/70 border-b border-amber-200 px-3.5 py-2 font-black text-[#78350f] flex justify-between items-center">
            <span>📎 سادساً: المستندات والأوراق والمذكرات المودعة بالملف</span>
            <span className="text-[10px] bg-amber-200/80 px-2 py-0.5 rounded text-amber-900 font-bold">عدد المستندات: {filesList.length}</span>
          </div>
          {filesList.length === 0 ? (
            <p className="p-3 text-slate-500 italic text-center bg-slate-50">لا توجد مستندات إضافية مؤرشفة بالملف.</p>
          ) : (
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <th className="p-2 w-5/12">اسم المستند المرفق</th>
                  <th className="p-2 w-3/12">تصنيف المستند</th>
                  <th className="p-2 w-2/12">تاريخ الإيداع</th>
                  <th className="p-2 w-2/12">الحجم والناشر</th>
                </tr>
              </thead>
              <tbody>
                {filesList.map((f, idx) => (
                  <tr key={f.id || idx} className="border-b border-slate-100">
                    <td className="p-2 font-semibold text-slate-900">📄 {f.name}</td>
                    <td className="p-2"><span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-[10px] text-slate-700">{f.category || f.type || 'مستند قانوني'}</span></td>
                    <td className="p-2 font-mono text-[11px] text-slate-600">{f.uploadDate || '2026-01-01'}</td>
                    <td className="p-2 text-slate-500">{f.size || '1.2 MB'}{f.uploadedBy ? ` (${f.uploadedBy})` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* SECTION 7: FINANCIAL STATEMENT & FEES SUMMARY */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="bg-amber-100/70 border-b border-amber-200 px-3.5 py-2 font-black text-[#78350f] flex justify-between items-center">
            <span>💰 سابعاً: الموقف المالي وتصفية الأتعاب والرسوم</span>
            <span className="text-[10px] bg-emerald-700 text-white px-2.5 py-0.5 rounded font-black">الصافي المتبقي: {remainingFees.toLocaleString()} ج.م</span>
          </div>
          <table className="w-full text-right border-collapse">
            <tbody>
              <tr className="border-b border-slate-100">
                <td className="p-2.5 bg-slate-50 font-bold text-slate-700 w-1/4">إجمالي الأتعاب المقررة:</td>
                <td className="p-2.5 font-black text-blue-900 w-1/4">{caseData.totalFees ? `${caseData.totalFees.toLocaleString()} ج.م` : '0 ج.م'}</td>
                <td className="p-2.5 bg-slate-50 font-bold text-slate-700 w-1/4">المبلغ المسدد المقبوض:</td>
                <td className="p-2.5 font-black text-emerald-800 w-1/4">{totalPaid ? `${totalPaid.toLocaleString()} ج.م` : '0 ج.م'}</td>
              </tr>
              <tr>
                <td className="p-2.5 bg-slate-50 font-bold text-slate-700">مصروفات المحاكم الفعلية:</td>
                <td className="p-2.5 font-bold text-slate-800">{totalExpenses ? `${totalExpenses.toLocaleString()} ج.م` : '0 ج.م'}</td>
                <td className="p-2.5 bg-slate-50 font-bold text-slate-700">المبلغ الصافي المتبقي المطلوب:</td>
                <td className="p-2.5 font-black text-rose-700 bg-rose-50/50">{remainingFees ? `${remainingFees.toLocaleString()} ج.م` : '0 ج.م (خالص السداد)'}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* SECTION 8: NEXT HEARING & RECOMMENDATIONS */}
        <div className="border border-amber-300 rounded-xl p-3 bg-amber-50/40 flex justify-between items-center gap-4">
          <div>
            <span className="font-black text-[#78350f] text-xs block mb-0.5">📅 الجلسة القادمة وتوصية الدفاع:</span>
            <p className="text-slate-800 font-bold text-xs">
              {caseData.nextHearingDate ? `موعد الجلسة: ${caseData.nextHearingDate} ${caseData.nextHearingTime ? 'الساعة ' + caseData.nextHearingTime : ''}` : '❌ لم تحدد الجلسة القادمة بعد'}
            </p>
          </div>
          <div className="text-left font-semibold text-slate-600 text-[11px]">
            تاريخ إصدار التقرير الرسمي: {formattedDate}
          </div>
        </div>

      </div>

      {/* OFFICIAL STAMP & AUTHORIZATION SIGNATURES */}
      <div className="mt-10 pt-6 border-t border-slate-200 grid grid-cols-3 gap-4 text-center items-center">
        <div>
          <p className="font-black text-slate-900 text-xs">توقيع المستشار المسؤول:</p>
          <p className="mt-6 font-bold text-slate-700 text-xs">المحامي / عربي رميح</p>
          <div className="mt-2 border-b border-dotted border-slate-400 w-32 mx-auto"></div>
        </div>

        <div>
          <div className="w-24 h-24 mx-auto rounded-full border-4 border-double border-[#b45309] p-1 rotate-[-6deg] opacity-90 flex flex-col items-center justify-center text-[#b45309]">
            <div className="w-full h-full border border-dashed border-[#b45309] rounded-full flex flex-col items-center justify-center p-1">
              <span className="text-xs">⚖️</span>
              <span className="text-[8px] font-black leading-tight">مؤسسة رميح للمحاماة</span>
              <span className="text-[7px] font-bold">معتمد ورسمي</span>
            </div>
          </div>
        </div>

        <div>
          <p className="font-black text-slate-900 text-xs">اعتماد الإدارة العليا للمؤسسة:</p>
          <p className="mt-6 font-bold text-slate-700 text-xs">توقيع المدير العام</p>
          <div className="mt-2 border-b border-dotted border-slate-400 w-32 mx-auto"></div>
        </div>
      </div>

      {/* FOOTER */}
      <div className="mt-6 pt-3 border-t border-slate-100 flex justify-between items-center text-[9px] text-slate-400">
        <p>تم استخراج هذا التقرير إلكترونياً من بوابة مؤسسة رميح للمحاماة الذكية</p>
        <p>جميع الحقوق محفوظة © {new Date().getFullYear()}</p>
      </div>

    </div>
  );
}
