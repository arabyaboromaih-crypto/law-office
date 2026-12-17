/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef } from 'react';
import {
  HearingSession,
  Case,
  Client,
  Company,
  User,
  DetentionRenewalRecord,
  AgendaTicket,
  AgendaTicketAnnouncementResult,
  AgendaTicketReceiptStatus,
  AgendaTicketStatus,
  RequestNoticeRecord,
  ServiceTicket,
  ServiceTicketStatus
} from '../types';
import { 
  Calendar as CalendarIcon, Clock, Gavel, Search, Printer, 
  ChevronRight, ChevronLeft, CheckCircle2, AlertCircle, RefreshCw, X, FileText, Camera, Plus, Edit, FolderOpen, Trash2,
  Sparkles, Filter, ShieldAlert, CheckCircle, TrendingUp, Layers, MapPin, UserCheck, Scale, Building, Lock,
  ScrollText, BookmarkCheck, Link2, Eye, ExternalLink, Briefcase, Building2, User as UserIcon,
  CalendarPlus, Save, Loader2, Ticket, Paperclip, History
} from 'lucide-react';
import {
  AgendaFilterCategory,
  buildExecutedServiceTicketUpdate,
  buildPostponedServiceTicketUpdate,
  deduplicateServiceTickets,
  filterServiceTicketsForAgenda,
  formatServiceTicketTimeAr,
  getServiceTicketAgendaStatusMeta,
  getServiceTicketsForDate,
  isServiceTicketPostponedStatus,
  normalizeServiceTicketDate
} from '../utils/agendaServiceTicketsSync';
import { 
  extractHearingDate, 
  deduplicateSessions, 
  normalizeHearingDate, 
  findMatchingSession, 
  generateExpectedAutoSessionsForCase, 
  isCaseReferredToCourt,
  addDaysToDateString,
  getTodayDateString,
  resolveSessionActualType,
  isExplicitDetentionSessionRecord,
  normalizeTimeTo24Hour,
  formatSessionTimeDisplay,
  getStateCouncilTrackKind,
  getStateCouncilStageKind,
  getStateCouncilStageDisplayLabel,
  getStateCouncilTrackSlot
} from '../utils/hearingSync';
import { toAr } from '../utils/arabicNumbers';
import { CourtSelect } from '../utils/courts';
import { useBackHandler } from '../utils/navigationManager';
import { AddHearingModal } from './AddHearingModal';
import { getEffectiveStageInfo } from '../utils/stageUtils';
import SessionCard, { isExpertSession, isDetentionSession } from './SessionCard';
import DetentionRenewalsModal from './DetentionRenewalsModal';
import AgendaServiceTicketModal from './AgendaServiceTicketModal';
import { DeleteSessionPasswordModal } from './DeleteSessionPasswordModal';

interface AgendaPanelProps {
  sessions: HearingSession[];
  cases: Case[];
  clients?: Client[];
  companies?: Company[];
  users: User[];
  currentUser: User;
  onAddSession: (s: HearingSession) => Promise<void> | void;
  onUpdateSession: (s: HearingSession) => Promise<void> | void;
  onDeleteSession?: (sessionId: string) => void;
  onNavigateToTab?: (tabName: string) => void;
  onOpenLinkedRequestNotice?: (recordId: string, procedureType: AgendaTicket['procedureType']) => void;
  onSearchCase?: (query: string) => void;
  onOpenCaseFile?: (caseId: string) => void;
  onUpdateCase?: (c: Case) => Promise<void> | void;
  agendaTickets?: AgendaTicket[];
  requestsNotices?: RequestNoticeRecord[];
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
  serviceTickets?: ServiceTicket[];
  onSaveServiceTicket?: (ticket: ServiceTicket, isEdit: boolean) => Promise<ServiceTicket>;
  onOpenOriginalServiceTicket?: (ticketId: string) => void;
}

export default function AgendaPanel({ 
  sessions: rawSessions,
  cases,
  clients = [],
  companies = [],
  users,
  currentUser,
  onAddSession,
  onUpdateSession,
  onDeleteSession,
  onNavigateToTab,
  onOpenLinkedRequestNotice,
  onSearchCase,
  onOpenCaseFile,
  onUpdateCase,
  agendaTickets = [],
  requestsNotices = [],
  onSaveAgendaTicket,
  onUpdateAgendaTicketStatus,
  onDeleteAgendaTicket,
  serviceTickets = [],
  onSaveServiceTicket,
  onOpenOriginalServiceTicket
}: AgendaPanelProps) {
  // Unified Single Source of Truth: rawSessions strictly mirrors the live Firestore sessions collection
  const sessions = useMemo(() => {
    return deduplicateSessions(rawSessions || [], cases);
  }, [rawSessions, cases]);
  
  const getDynamicDateString = (date: Date, options: Intl.DateTimeFormatOptions) => {
    const system = localStorage.getItem('romeih_numbering_system') || 'arabic';
    const numberingSystem = system === 'english' ? 'latn' : 'arab';
    return date.toLocaleDateString('ar-EG', { ...options, numberingSystem });
  };

  const getLocalYYYYMMDD = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  
  // Setup Today String safely in local calendar
  const todayStr = useMemo(() => getTodayDateString(), []);

  // States
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('daily');
  const [currentDateState, setCurrentDateState] = useState(() => {
    const [y, m, d] = getTodayDateString().split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  }); // Baseline date at noon to prevent any timezone/DST drift
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCourt, setFilterCourt] = useState('الكل');
  const [filterLawyer, setFilterLawyer] = useState('الكل');
  const [filterCategory, setFilterCategory] = useState<AgendaFilterCategory>('all');
  const [ticketStatusFilter, setTicketStatusFilter] = useState<'all' | AgendaTicketStatus>('all');
  const [serviceTicketStatusFilter, setServiceTicketStatusFilter] = useState<'all' | ServiceTicketStatus>('all');
  const [selectedAgendaTicketId, setSelectedAgendaTicketId] = useState<string | null>(null);
  const [selectedServiceTicketId, setSelectedServiceTicketId] = useState<string | null>(null);
  const [cardSavingServiceTicketId, setCardSavingServiceTicketId] = useState<string | null>(null);
  const [cardPostponingServiceTicketId, setCardPostponingServiceTicketId] = useState<string | null>(null);
  const [cardPostponeDate, setCardPostponeDate] = useState<string>('');
  const [cardServiceTicketNotice, setCardServiceTicketNotice] = useState<{
    ticketId: string;
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const cardPostponeDateRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [isUpdatingTicketStatus, setIsUpdatingTicketStatus] = useState(false);
  const [ticketDetailFeedback, setTicketDetailFeedback] = useState<string | null>(null);
  const [ticketDetailError, setTicketDetailError] = useState<string | null>(null);

  // Edit / Outcome / Add Follow-up Date / Isolated Delete states inside Agenda Ticket modal
  const [isEditingAgendaTicket, setIsEditingAgendaTicket] = useState(false);
  const [editTicketTitle, setEditTicketTitle] = useState('');
  const [editTicketDate, setEditTicketDate] = useState('');
  const [editTicketDetails, setEditTicketDetails] = useState('');
  const [editTicketStatus, setEditTicketStatus] = useState<AgendaTicketStatus>('قيد المتابعة');
  const [editTicketWorkCompleted, setEditTicketWorkCompleted] = useState('');
  const [editTicketReceiptStatus, setEditTicketReceiptStatus] =
    useState<AgendaTicketReceiptStatus>('');
  const [editTicketAnnouncementResult, setEditTicketAnnouncementResult] =
    useState<AgendaTicketAnnouncementResult>('');
  const [editTicketNotes, setEditTicketNotes] = useState('');
  const [isSavingTicketEdit, setIsSavingTicketEdit] = useState(false);

  // Direct inline follow-up outcome & notes editor inside opened ticket
  const [outcomeWorkCompleted, setOutcomeWorkCompleted] = useState('');
  const [outcomeReceiptStatus, setOutcomeReceiptStatus] =
    useState<AgendaTicketReceiptStatus>('');
  const [outcomeAnnouncementResult, setOutcomeAnnouncementResult] =
    useState<AgendaTicketAnnouncementResult>('');
  const [outcomeFollowUpNotes, setOutcomeFollowUpNotes] = useState('');
  const [outcomeTicketStatus, setOutcomeTicketStatus] = useState<AgendaTicketStatus>('قيد المتابعة');
  const [isSavingTicketOutcome, setIsSavingTicketOutcome] = useState(false);

  const [isAddingExtraTicketDate, setIsAddingExtraTicketDate] = useState(false);
  const [extraTicketTitle, setExtraTicketTitle] = useState('');
  const [extraTicketDate, setExtraTicketDate] = useState('');
  const [extraTicketDetails, setExtraTicketDetails] = useState('');
  const [isSavingExtraTicket, setIsSavingExtraTicket] = useState(false);

  const [confirmDeleteAgendaTicket, setConfirmDeleteAgendaTicket] = useState<AgendaTicket | null>(null);
  const [isDeletingAgendaTicket, setIsDeletingAgendaTicket] = useState(false);

  // Post Session Outcome modal
  const [outcomeSession, setOutcomeSession] = useState<HearingSession | null>(null);
  const [pendingDeleteSession, setPendingDeleteSession] = useState<HearingSession | null>(null);
  const [decision, setDecision] = useState('');
  const [nextHearingDate, setNextHearingDate] = useState('');
  const [outcomeNextHearingTime, setOutcomeNextHearingTime] = useState('10:00');
  const [whatHappened, setWhatHappened] = useState('');
  const [requirements, setRequirements] = useState('');
  const [rollPhotoName, setRollPhotoName] = useState('');
  const [isRollUploaded, setIsRollUploaded] = useState(false);
  const [outcomeCourt, setOutcomeCourt] = useState('');
  const [outcomeCircuit, setOutcomeCircuit] = useState('');
  const [outcomeNextHearingCircuit, setOutcomeNextHearingCircuit] = useState('');
  const [outcomeDetentionStartDate, setOutcomeDetentionStartDate] = useState('');
  const [outcomeDetentionDurationDays, setOutcomeDetentionDurationDays] = useState(15);
  const [outcomeDetentionRenewalNumber, setOutcomeDetentionRenewalNumber] = useState<number | string>('');
  const [outcomeDetentionDecisionNumber, setOutcomeDetentionDecisionNumber] = useState('');
  const [outcomeDetentionNextAuthority, setOutcomeDetentionNextAuthority] = useState('');
  const [detentionModalCase, setDetentionModalCase] = useState<Case | null>(null);
  const [detentionModalInitialDate, setDetentionModalInitialDate] = useState<string | undefined>(undefined);
  const [isEditingOutcome, setIsEditingOutcome] = useState(false);
  const [isSubmittingOutcome, setIsSubmittingOutcome] = useState(false);

  const isModalReadOnly = !isEditingOutcome && !!outcomeSession && (
    isDetentionSession(outcomeSession, cases.find(c => c.id === outcomeSession.caseId), cases)
      ? (!!outcomeSession.decision && outcomeSession.decision.trim() !== '')
      : ((!!outcomeSession.decision && outcomeSession.decision.trim() !== '') || outcomeSession.status === 'completed')
  );

  // Edit Session States
  const [editingSession, setEditingSession] = useState<HearingSession | null>(null);
  const [editSessionCourt, setEditSessionCourt] = useState('');
  const [editSessionCircuit, setEditSessionCircuit] = useState('');
  const [editSessionVenue, setEditSessionVenue] = useState('');
  const [editSessionDate, setEditSessionDate] = useState('');
  const [editSessionTime, setEditSessionTime] = useState('');
  const [editSessionSubject, setEditSessionSubject] = useState('');
  const [editSessionLawyer, setEditSessionLawyer] = useState('');
  const [editSessionDecision, setEditSessionDecision] = useState('');
  const [editSessionNextHearingDate, setEditSessionNextHearingDate] = useState('');
  const [editSessionNextHearingTime, setEditSessionNextHearingTime] = useState('10:00');
  const [editSessionNextHearingCircuit, setEditSessionNextHearingCircuit] = useState('');
  const [editSessionWhatHappened, setEditSessionWhatHappened] = useState('');
  const [editSessionRequirements, setEditSessionRequirements] = useState('');
  const [editSessionNotes, setEditSessionNotes] = useState('');
  const [editSessionStatus, setEditSessionStatus] = useState<HearingSession['status']>('pending');
  const [editDetentionDurationDays, setEditDetentionDurationDays] = useState(15);
  const [editDetentionRenewalNumber, setEditDetentionRenewalNumber] = useState<number | string>('');
  const [editDetentionAuthority, setEditDetentionAuthority] = useState('');
  const [editDetentionStartDate, setEditDetentionStartDate] = useState('');
  const [editDetentionDecisionNumber, setEditDetentionDecisionNumber] = useState('');
  const [editDetentionNextAuthority, setEditDetentionNextAuthority] = useState('');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  // New Quick Session Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [newSessionDate, setNewSessionDate] = useState(getLocalYYYYMMDD(new Date()));
  const [newSessionTime, setNewSessionTime] = useState('09:00');
  const [newSessionSubject, setNewSessionSubject] = useState('');
  const [newSessionLawyer, setNewSessionLawyer] = useState('');
  const [newSessionCourt, setNewSessionCourt] = useState('');
  const [newSessionCircuit, setNewSessionCircuit] = useState('');
  
  // Detention Renewal Form State
  const [isNewSessionDetention, setIsNewSessionDetention] = useState(false);
  const [newDetentionAuthority, setNewDetentionAuthority] = useState('النيابة العامة');
  const [newDetentionDuration, setNewDetentionDuration] = useState(15);

  // Back button handlers
  useBackHandler(showAddModal, () => setShowAddModal(false));
  useBackHandler(!!outcomeSession, () => {
    setIsEditingOutcome(false);
    setOutcomeSession(null);
  });
  useBackHandler(!!editingSession, () => setEditingSession(null));
  useBackHandler(!!selectedAgendaTicketId && !confirmDeleteAgendaTicket, () => {
    setSelectedAgendaTicketId(null);
    setTicketDetailFeedback(null);
    setTicketDetailError(null);
    setIsEditingAgendaTicket(false);
    setIsAddingExtraTicketDate(false);
  });
  useBackHandler(!!confirmDeleteAgendaTicket, () => {
    if (!isDeletingAgendaTicket) setConfirmDeleteAgendaTicket(null);
  });
  useBackHandler(!!selectedServiceTicketId, () => setSelectedServiceTicketId(null));

  // renderSessionCategoryBadge

  const renderSessionCategoryBadge = (session: HearingSession, parentCase?: Case) => {
    const eff = getEffectiveStageInfo(parentCase, session);
    const isDetention = isDetentionSession(session, parentCase);
    const isExpert = isExpertSession(session);

    if (isDetention) {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-black px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-800 shadow-2xs shrink-0">
          <span className="w-5 h-5 rounded-full bg-rose-100 border border-rose-300 flex items-center justify-center shrink-0">
            <Lock className="w-3 h-3 text-rose-600" />
          </span>
          <span>تجديد حبس احتياطي</span>
          {session.detentionRenewalNumber && (
            <span className="text-[9px] bg-rose-200 text-rose-950 px-1.5 py-0.2 rounded-md font-black">
              تجديد #{session.detentionRenewalNumber}
            </span>
          )}
          {session.detentionDuration && (
            <span className="text-[9px] bg-rose-100 text-rose-900 border border-rose-200 px-1.5 py-0.2 rounded-md font-bold">
              {session.detentionDuration}
            </span>
          )}
          {session.detentionAuthority && (
            <span className="text-[9px] bg-rose-700 text-white px-2 py-0.5 rounded-full font-bold mr-1">
              {session.detentionAuthority}
            </span>
          )}
        </span>
      );
    }

    if (isExpert) {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-black px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 shadow-2xs shrink-0">
          <span className="w-5 h-5 rounded-full bg-indigo-100 border border-indigo-300 flex items-center justify-center shrink-0">
            <Scale className="w-3 h-3 text-indigo-600" />
          </span>
          <span>جلسة خبراء</span>
        </span>
      );
    }

    const scTrack = !isDetention && !isExpert ? getStateCouncilTrackKind(session, parentCase) : undefined;
    const scStage = scTrack ? (getStateCouncilStageKind(session, parentCase) || 'first') : undefined;
    const scStageLabel = scStage ? getStateCouncilStageDisplayLabel(scStage) : '';
    if (scTrack === 'commissioners') {
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-black px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-800 shadow-2xs shrink-0 max-w-full">
          <span className="w-5 h-5 rounded-full bg-teal-100 border border-teal-300 flex items-center justify-center shrink-0">
            <Scale className="w-3 h-3 text-teal-700" />
          </span>
          <span>جلسة هيئة مفوضي الدولة</span>
          {scStageLabel && (
            <span className="text-[10px] bg-white/95 border border-teal-300 text-teal-900 px-2 py-0.5 rounded-full font-black">
              {scStageLabel}
            </span>
          )}
        </span>
      );
    }

    if (scTrack === 'court') {
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-black px-3 py-1 rounded-full bg-sky-50 border border-sky-200 text-sky-800 shadow-2xs shrink-0 max-w-full">
          <span className="w-5 h-5 rounded-full bg-sky-100 border border-sky-300 flex items-center justify-center shrink-0">
            <Gavel className="w-3 h-3 text-sky-700" />
          </span>
          <span>جلسة المحكمة</span>
          {scStageLabel && (
            <span className="text-[10px] bg-white/95 border border-sky-300 text-sky-900 px-2 py-0.5 rounded-full font-black">
              {scStageLabel}
            </span>
          )}
        </span>
      );
    }

    return (
      <span className={`inline-flex items-center gap-1.5 text-[11px] font-black px-3 py-1 rounded-full border shadow-2xs shrink-0 ${eff.badgeStyle}`}>
        <span className="w-5 h-5 rounded-full bg-white/80 border border-current flex items-center justify-center shrink-0">
          <Gavel className="w-3 h-3 text-current" />
        </span>
        <span>{eff.badgeText}</span>
      </span>
    );
  };

  // Find sessions in files/detention/expert records that are NOT in sessions state
  const discoveredSessions: Array<{
    caseObj: Case;
    file: { id: string; name: string; type: string; category: string; uploadDate: string; size?: string; fileUrl: string };
    fileDate: string;
    suggestedSubject: string;
    isDetention?: boolean;
    detentionAuth?: string;
  }> = [];

  cases.forEach(c => {
    if (c.files) {
      c.files.forEach(file => {
        if (!file || !file.name) return;
        const fileDate = extractHearingDate(file.name);
        if (!fileDate) return;
        const exists = !!findMatchingSession(sessions, {
          caseId: c.id,
          caseNumber: c.caseNumberFirstInstance,
          caseYear: c.caseYearFirstInstance,
          opponentName: c.opponent?.name || 'غير محدد',
          date: fileDate,
          type: c.type
        }, c, cases);
        if (!exists) {
          discoveredSessions.push({
            caseObj: c,
            file,
            fileDate,
            suggestedSubject: `جلسة مستخرجة ومزامنة من مستند: ${file.name}`
          });
        }
      });
    }

    // Extract sessions from expert referral history
    if ((c.isReferredToExperts || c.expertReferral?.isReferred) && c.expertReferral?.sessions) {
      c.expertReferral.sessions.forEach(expSess => {
        if (!expSess.date) return;
        const normExpDate = normalizeHearingDate(expSess.date);
        const exists = !!findMatchingSession(sessions, {
          caseId: c.id,
          caseNumber: c.caseNumberFirstInstance,
          caseYear: c.caseYearFirstInstance,
          opponentName: c.opponent?.name,
          date: normExpDate,
          isExpertSession: true,
          type: 'expert'
        }, c, cases);
        if (!exists) {
          discoveredSessions.push({
            caseObj: c,
            file: { 
              id: expSess.id, 
              name: `جلسة خبراء: ${expSess.sessionType} (${expSess.location || 'مكتب الخبراء'})`, 
              type: 'expert', 
              category: 'expert', 
              uploadDate: expSess.date, 
              fileUrl: '#' 
            },
            fileDate: expSess.date,
            suggestedSubject: `جلسة خبرة (${expSess.sessionType}) - ${expSess.location || c.expertReferral?.expertOffice || 'مكتب الخبراء'}`
          });
        }
      });
    }

    // Extract sessions from detention renewals history (فقط عند تفعيل مرحلة التحقيق)
    if (c.isInvestigationActive && c.detentionRenewals && c.detentionRenewals.length > 0) {
      c.detentionRenewals.forEach((ren, idx) => {
        const renDate = ren.nextRenewalDate || ren.date || ren.renewalDate;
        if (!renDate) return;
        const normRenDate = normalizeHearingDate(renDate);
        const exists = !!findMatchingSession(sessions, {
          caseId: c.id,
          caseNumber: c.investigationNumber || c.caseNumberFirstInstance,
          caseYear: c.investigationYear || c.caseYearFirstInstance,
          opponentName: c.opponent?.name,
          date: normRenDate,
          isDetentionRenewal: true,
          type: 'detention'
        }, c, cases);
        if (!exists) {
          discoveredSessions.push({
            caseObj: c,
            file: {
              id: ren.id || `det-ren-${idx}`,
              name: `🔒 جلسة تجديد حبس احتياطي: ${ren.authority || 'النيابة/المحكمة'} (${ren.durationDays || 15} يوم)`,
              type: 'detention',
              category: 'تجديد حبس',
              uploadDate: renDate,
              fileUrl: '#'
            },
            fileDate: renDate,
            suggestedSubject: `جلسة تجديد حبس احتياطي (${ren.nextAuthority || ren.authority || 'جهة التجديد'})`,
            isDetention: true,
            detentionAuth: ren.nextAuthority || ren.authority
          });
        }
      });
    }
  });

  const handleAddSingleDiscoveredSession = async (item: typeof discoveredSessions[0]) => {
    const eff = getEffectiveStageInfo(item.caseObj);
    const newSession: HearingSession = {
      id: `session-sync-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      caseId: item.caseObj.id,
      caseNumber: item.isDetention && item.caseObj.investigationNumber ? item.caseObj.investigationNumber : (eff.caseNumber || item.caseObj.caseNumberFirstInstance),
      caseYear: item.isDetention && item.caseObj.investigationYear ? item.caseObj.investigationYear : (eff.caseYear || item.caseObj.caseYearFirstInstance),
      clientName: item.caseObj.clientName,
      opponentName: item.caseObj.opponent?.name || 'غير محدد',
      court: eff.court || item.caseObj.court,
      circuit: eff.circuit || item.caseObj.circuit,
      type: item.caseObj.type,
      date: item.fileDate,
      time: '09:00',
      subject: item.suggestedSubject,
      status: 'pending',
      assignedLawyerId: item.caseObj.assignedLawyerId || undefined,
      assignedLawyerName: users.find(u => u.id === item.caseObj.assignedLawyerId)?.fullName || undefined,
      notes: `تمت الإضافة والضم يدوياً للأجندة من واقع الملف المؤرخ: ${item.file?.name || ''}`
    };
    await onAddSession(newSession);
    alert(`تم ضم الجلسة المحددة المؤرخة في ${item.fileDate} لأجندة رصد الجلسات بنجاح!`);
  };

  // Distinct Courts & Lawyers for Filter
  const distinctCourts = Array.from(new Set(sessions.map(s => s.court)));
  const distinctLawyers = users.filter(u => u.role === 'lawyer' || u.role === 'admin');

  // Search/Filter Logic
  const filteredSessions = sessions.filter(s => {
    // Only hide sessions of explicitly archived cases
    const parentCase = cases.find(c => c.id === s.caseId);
    if (parentCase && parentCase.isArchived) {
      return false;
    }
    if (parentCase && !parentCase.isInvestigationActive && isExplicitDetentionSessionRecord(s)) {
      return false;
    }

    const eff = getEffectiveStageInfo(parentCase, s);

    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = !q ? true : (
      (s.clientName && s.clientName.toLowerCase().includes(q)) ||
      (s.opponentName && s.opponentName.toLowerCase().includes(q)) ||
      (s.caseNumber && s.caseNumber.toLowerCase().includes(q)) ||
      (eff.caseNumber && eff.caseNumber.toLowerCase().includes(q)) ||
      (s.caseYear && s.caseYear.toLowerCase().includes(q)) ||
      (eff.court && eff.court.toLowerCase().includes(q)) ||
      (eff.circuit && eff.circuit.toLowerCase().includes(q)) ||
      (parentCase?.caseNumberFirstInstance && parentCase.caseNumberFirstInstance.toLowerCase().includes(q)) ||
      (parentCase?.caseNumberSecondInstance && parentCase.caseNumberSecondInstance.toLowerCase().includes(q)) ||
      (parentCase?.cassationNumber && parentCase.cassationNumber.toLowerCase().includes(q)) ||
      (parentCase?.isInvestigationActive && parentCase?.investigationNumber && parentCase.investigationNumber.toLowerCase().includes(q)) ||
      (s.court && s.court.toLowerCase().includes(q)) ||
      (s.subject && s.subject.toLowerCase().includes(q)) ||
      (s.assignedLawyerName && s.assignedLawyerName.toLowerCase().includes(q)) ||
      (s.date && s.date.includes(q))
    );

    const matchesCourt = filterCourt === 'الكل' || filterCourt.trim() === '' || 
      (s.court && s.court.toLowerCase().includes(filterCourt.toLowerCase().trim())) ||
      (eff.court && eff.court.toLowerCase().includes(filterCourt.toLowerCase().trim()));
    const matchesLawyer = filterLawyer === 'الكل' || s.assignedLawyerId === filterLawyer;

    // Category filter check
    const isDet = isDetentionSession(s, parentCase, cases);
    let matchesCategory = true;
    if (filterCategory === 'requests_followup' || filterCategory === 'service_tickets') {
      matchesCategory = false;
    } else if (filterCategory === 'detention') {
      matchesCategory = isDet;
    } else if (filterCategory === 'expert') {
      matchesCategory = isExpertSession(s);
    } else if (filterCategory === 'regular') {
      matchesCategory = !isDet && !isExpertSession(s);
    }

    return matchesSearch && matchesCourt && matchesLawyer && matchesCategory;
  });

  // Independent Service & Booking Tickets (synced in real time from Tab 4 «التذاكر»)
  const uniqueServiceTickets = useMemo(
    () => deduplicateServiceTickets(serviceTickets),
    [serviceTickets]
  );

  const totalServiceTicketsCount = uniqueServiceTickets.length;

  const activeServiceTicketsCount = useMemo(
    () =>
      uniqueServiceTickets.filter(
        (t) => t.status !== 'تم التنفيذ' && t.status !== 'ملغاة'
      ).length,
    [uniqueServiceTickets]
  );

  const filteredServiceTickets = useMemo(
    () =>
      filterServiceTicketsForAgenda(uniqueServiceTickets, {
        filterCategory,
        searchQuery,
        filterLawyer,
        statusFilter: serviceTicketStatusFilter
      }),
    [uniqueServiceTickets, filterCategory, searchQuery, filterLawyer, serviceTicketStatusFilter]
  );

  const selectedServiceTicket = useMemo(
    () =>
      selectedServiceTicketId
        ? uniqueServiceTickets.find((t) => t.id === selectedServiceTicketId) || null
        : null,
    [uniqueServiceTickets, selectedServiceTicketId]
  );

  // Agenda Follow-up Tickets for Requests, Announcements & Warnings (independent from sessions)
  const requestsNoticesById = useMemo(() => {
    const map = new Map<string, RequestNoticeRecord>();
    for (const r of requestsNotices || []) {
      if (r && r.id) map.set(r.id, r);
    }
    return map;
  }, [requestsNotices]);

  const activeFollowUpTicketsCount = useMemo(
    () => (agendaTickets || []).filter((t) => t.status === 'قيد المتابعة').length,
    [agendaTickets]
  );

  const totalFollowUpTicketsCount = (agendaTickets || []).length;

  const filteredAgendaTickets = useMemo(() => {
    if (
      filterCategory === 'detention' ||
      filterCategory === 'expert' ||
      filterCategory === 'regular' ||
      filterCategory === 'service_tickets'
    ) {
      return [];
    }

    const q = searchQuery.toLowerCase().trim();
    return [...(agendaTickets || [])]
      .filter((ticket) => {
        if (ticketStatusFilter !== 'all' && ticket.status !== ticketStatusFilter) {
          return false;
        }
        if (!q) return true;
        const parentRecord = requestsNoticesById.get(ticket.recordId);
        const blob = [
          ticket.title,
          ticket.procedureType,
          ticket.referenceNumber,
          ticket.linkedEntityName,
          ticket.linkedEntitySubLabel,
          ticket.followUpDate,
          ticket.followUpDetails,
          ticket.workCompleted,
          ticket.receiptStatus,
          ticket.announcementResult,
          ticket.followUpNotes,
          ticket.status,
          parentRecord?.subject,
          parentRecord?.submittedAuthority,
          parentRecord?.bailiffOffice,
          parentRecord?.bailiffName
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return blob.includes(q);
      })
      .sort((a, b) => {
        // Active follow-ups first on same date, then chronological followUpDate
        const dateCmp = (a.followUpDate || '').localeCompare(b.followUpDate || '');
        if (dateCmp !== 0) return dateCmp;
        const weight = (st: AgendaTicketStatus) =>
          st === 'قيد المتابعة' ? 0 : st === 'تم التنفيذ' ? 1 : 2;
        return weight(a.status) - weight(b.status);
      });
  }, [agendaTickets, filterCategory, ticketStatusFilter, searchQuery, requestsNoticesById]);

  const selectedAgendaTicket = useMemo(
    () =>
      selectedAgendaTicketId
        ? (agendaTickets || []).find((t) => t.id === selectedAgendaTicketId) || null
        : null,
    [agendaTickets, selectedAgendaTicketId]
  );

  const syncOutcomeDraftFromTicket = (ticket: AgendaTicket) => {
    const isReq = ticket.procedureType === 'طلب';
    const receipt: AgendaTicketReceiptStatus = !isReq ? ticket.receiptStatus || '' : '';
    const annResult: AgendaTicketAnnouncementResult =
      !isReq && receipt === 'تم الاستلام' ? ticket.announcementResult || '' : '';
    setOutcomeWorkCompleted(isReq ? ticket.workCompleted || '' : '');
    setOutcomeReceiptStatus(receipt);
    setOutcomeAnnouncementResult(annResult);
    setOutcomeFollowUpNotes(ticket.followUpNotes || '');
    setOutcomeTicketStatus(ticket.status);
  };

  const closeAgendaTicketModal = () => {
    if (isSavingTicketEdit || isSavingTicketOutcome || isSavingExtraTicket || isDeletingAgendaTicket) return;
    setSelectedAgendaTicketId(null);
    setTicketDetailFeedback(null);
    setTicketDetailError(null);
    setIsEditingAgendaTicket(false);
    setIsAddingExtraTicketDate(false);
    setConfirmDeleteAgendaTicket(null);
  };

  const handleOpenTicketDetails = (ticket: AgendaTicket) => {
    setTicketDetailFeedback(null);
    setTicketDetailError(null);
    setIsEditingAgendaTicket(false);
    setIsAddingExtraTicketDate(false);
    setConfirmDeleteAgendaTicket(null);
    syncOutcomeDraftFromTicket(ticket);
    setSelectedAgendaTicketId(ticket.id);
  };

  const handleStartEditAgendaTicket = (ticket: AgendaTicket) => {
    const isReq = ticket.procedureType === 'طلب';
    const receipt: AgendaTicketReceiptStatus = !isReq ? ticket.receiptStatus || '' : '';
    const annResult: AgendaTicketAnnouncementResult =
      !isReq && receipt === 'تم الاستلام' ? ticket.announcementResult || '' : '';
    setTicketDetailError(null);
    setTicketDetailFeedback(null);
    setIsAddingExtraTicketDate(false);
    setEditTicketTitle(ticket.title);
    setEditTicketDate(ticket.followUpDate);
    setEditTicketDetails(ticket.followUpDetails || '');
    setEditTicketStatus(ticket.status);
    setEditTicketWorkCompleted(isReq ? ticket.workCompleted || '' : '');
    setEditTicketReceiptStatus(receipt);
    setEditTicketAnnouncementResult(annResult);
    setEditTicketNotes(ticket.followUpNotes || '');
    setIsEditingAgendaTicket(true);
  };

  const handleSaveTicketOutcome = async (
    e: React.FormEvent,
    ticket: AgendaTicket
  ) => {
    e.preventDefault();
    if (!onSaveAgendaTicket || isSavingTicketOutcome) return;
    setTicketDetailError(null);
    setTicketDetailFeedback(null);
    setIsSavingTicketOutcome(true);
    try {
      const nowIso = new Date().toISOString();
      const isReq = ticket.procedureType === 'طلب';
      const scopedReceipt: AgendaTicketReceiptStatus = !isReq ? outcomeReceiptStatus : '';
      const scopedAnnResult: AgendaTicketAnnouncementResult =
        !isReq && scopedReceipt === 'تم الاستلام' ? outcomeAnnouncementResult : '';

      const updatedPayload: AgendaTicket = {
        ...ticket,
        status: outcomeTicketStatus,
        workCompleted: isReq ? outcomeWorkCompleted.trim() : '',
        receiptStatus: scopedReceipt,
        announcementResult: scopedAnnResult,
        followUpNotes: outcomeFollowUpNotes.trim(),
        executedAt:
          outcomeTicketStatus === 'تم التنفيذ'
            ? ticket.executedAt || nowIso
            : ticket.executedAt || '',
        cancelledAt:
          outcomeTicketStatus === 'تم الإلغاء'
            ? ticket.cancelledAt || nowIso
            : ticket.cancelledAt || '',
        updatedAt: nowIso,
        updatedById: currentUser?.id || '',
        updatedByName: currentUser?.fullName || ''
      };
      const saved = await onSaveAgendaTicket(updatedPayload, true);
      syncOutcomeDraftFromTicket(saved);
      setTicketDetailFeedback(
        `تم حفظ نتيجة المتابعة والملاحظات لتذكرة «${saved.title}» وتأكيد تحديثها في قاعدة البيانات.`
      );
    } catch (err: any) {
      setTicketDetailError(err?.message || 'تعذر حفظ نتيجة متابعة التذكرة في قاعدة البيانات.');
    } finally {
      setIsSavingTicketOutcome(false);
    }
  };

  const handleSaveEditAgendaTicket = async (
    e: React.FormEvent,
    ticket: AgendaTicket
  ) => {
    e.preventDefault();
    if (!onSaveAgendaTicket || isSavingTicketEdit) return;
    const trimmedTitle = editTicketTitle.trim();
    const trimmedDate = editTicketDate.trim();
    if (!trimmedTitle) {
      setTicketDetailError('يرجى إدخال موضوع التذكرة.');
      return;
    }
    if (!trimmedDate) {
      setTicketDetailError('يرجى تحديد تاريخ المتابعة.');
      return;
    }

    setTicketDetailError(null);
    setTicketDetailFeedback(null);
    setIsSavingTicketEdit(true);
    try {
      const nowIso = new Date().toISOString();
      const isReq = ticket.procedureType === 'طلب';
      const scopedReceipt: AgendaTicketReceiptStatus = !isReq ? editTicketReceiptStatus : '';
      const scopedAnnResult: AgendaTicketAnnouncementResult =
        !isReq && scopedReceipt === 'تم الاستلام' ? editTicketAnnouncementResult : '';
      const updatedPayload: AgendaTicket = {
        ...ticket,
        title: trimmedTitle,
        followUpDate: trimmedDate,
        followUpDetails: editTicketDetails.trim(),
        status: editTicketStatus,
        workCompleted: isReq ? editTicketWorkCompleted.trim() : '',
        receiptStatus: scopedReceipt,
        announcementResult: scopedAnnResult,
        followUpNotes: editTicketNotes.trim(),
        executedAt:
          editTicketStatus === 'تم التنفيذ'
            ? ticket.executedAt || nowIso
            : ticket.executedAt || '',
        cancelledAt:
          editTicketStatus === 'تم الإلغاء'
            ? ticket.cancelledAt || nowIso
            : ticket.cancelledAt || '',
        updatedAt: nowIso,
        updatedById: currentUser?.id || '',
        updatedByName: currentUser?.fullName || ''
      };
      const saved = await onSaveAgendaTicket(updatedPayload, true);
      syncOutcomeDraftFromTicket(saved);
      setIsEditingAgendaTicket(false);
      setTicketDetailFeedback(
        `تم تعديل التذكرة «${saved.title}» إلى تاريخ (${saved.followUpDate}) وتأكيد الحفظ في قاعدة البيانات.`
      );
    } catch (err: any) {
      setTicketDetailError(err?.message || 'تعذر حفظ تعديلات التذكرة في قاعدة البيانات.');
    } finally {
      setIsSavingTicketEdit(false);
    }
  };

  const handleStartAddExtraTicketDate = (ticket: AgendaTicket) => {
    setTicketDetailError(null);
    setTicketDetailFeedback(null);
    setIsEditingAgendaTicket(false);
    // Do NOT transfer any outcome/notes/details from previous ticket
    setExtraTicketTitle(`متابعة ${ticket.procedureType} رقم ${ticket.referenceNumber}`);
    setExtraTicketDate('');
    setExtraTicketDetails('');
    setIsAddingExtraTicketDate(true);
  };

  const handleSaveExtraTicketDate = async (
    e: React.FormEvent,
    sourceTicket: AgendaTicket
  ) => {
    e.preventDefault();
    if (!onSaveAgendaTicket || isSavingExtraTicket) return;
    const trimmedTitle = extraTicketTitle.trim() || `متابعة ${sourceTicket.procedureType} رقم ${sourceTicket.referenceNumber}`;
    const trimmedDate = extraTicketDate.trim();
    if (!trimmedDate) {
      setTicketDetailError('يرجى تحديد تاريخ المتابعة الجديد.');
      return;
    }

    setTicketDetailError(null);
    setTicketDetailFeedback(null);
    setIsSavingExtraTicket(true);
    try {
      const nowIso = new Date().toISOString();
      const newTicket: AgendaTicket = {
        id: `ag_tkt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        recordId: sourceTicket.recordId,
        tabKey: sourceTicket.tabKey,
        procedureType: sourceTicket.procedureType,
        referenceNumber: sourceTicket.referenceNumber,
        linkedEntityType: sourceTicket.linkedEntityType,
        linkedEntityId: sourceTicket.linkedEntityId,
        linkedEntityName: sourceTicket.linkedEntityName,
        linkedEntitySubLabel: sourceTicket.linkedEntitySubLabel || '',
        title: trimmedTitle,
        followUpDate: trimmedDate,
        followUpDetails: extraTicketDetails.trim(),
        status: 'قيد المتابعة',
        workCompleted: '',
        receiptStatus: '',
        announcementResult: '',
        followUpNotes: '',
        executedAt: '',
        cancelledAt: '',
        createdAt: nowIso,
        updatedAt: nowIso,
        createdById: currentUser?.id || '',
        createdByName: currentUser?.fullName || '',
        updatedById: currentUser?.id || '',
        updatedByName: currentUser?.fullName || ''
      };
      const saved = await onSaveAgendaTicket(newTicket, false);
      setIsAddingExtraTicketDate(false);
      setTicketDetailFeedback(
        `تم إنشاء تذكرة متابعة إضافية مستقلة بتاريخ (${saved.followUpDate}) مع الاحتفاظ بالتذكرة الحالية دون نقل نتائجها.`
      );
    } catch (err: any) {
      setTicketDetailError(err?.message || 'تعذر إنشاء تذكرة المتابعة الإضافية.');
    } finally {
      setIsSavingExtraTicket(false);
    }
  };

  const handleConfirmDeleteAgendaTicket = async () => {
    if (!confirmDeleteAgendaTicket || !onDeleteAgendaTicket || isDeletingAgendaTicket) return;
    setTicketDetailError(null);
    setIsDeletingAgendaTicket(true);
    try {
      await onDeleteAgendaTicket({
        ticketId: confirmDeleteAgendaTicket.id,
        recordId: confirmDeleteAgendaTicket.recordId
      });
      setConfirmDeleteAgendaTicket(null);
      setSelectedAgendaTicketId(null);
      setTicketDetailFeedback(null);
    } catch (err: any) {
      setTicketDetailError(err?.message || 'تعذر حذف تذكرة المتابعة من قاعدة البيانات.');
      setConfirmDeleteAgendaTicket(null);
    } finally {
      setIsDeletingAgendaTicket(false);
    }
  };

  const handleChangeTicketStatusInModal = async (
    ticket: AgendaTicket,
    nextStatus: AgendaTicketStatus
  ) => {
    if (!onUpdateAgendaTicketStatus || isUpdatingTicketStatus || ticket.status === nextStatus) {
      return;
    }
    setTicketDetailFeedback(null);
    setTicketDetailError(null);
    setIsUpdatingTicketStatus(true);
    try {
      const updated = await onUpdateAgendaTicketStatus({
        ticketId: ticket.id,
        recordId: ticket.recordId,
        status: nextStatus
      });
      setOutcomeTicketStatus(updated.status);
      setTicketDetailFeedback(
        `تم تحديث حالة التذكرة إلى «${updated.status}» والاحتفاظ بها في السجل التاريخي بنجاح.`
      );
    } catch (err: any) {
      setTicketDetailError(err?.message || 'تعذر تحديث حالة التذكرة في قاعدة البيانات.');
    } finally {
      setIsUpdatingTicketStatus(false);
    }
  };

  const filteredDiscoveredSessions = discoveredSessions.filter(item => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      (item.caseObj?.clientName && item.caseObj.clientName.toLowerCase().includes(q)) ||
      (item.caseObj?.opponent?.name && item.caseObj.opponent.name.toLowerCase().includes(q)) ||
      (item.caseObj?.caseNumberFirstInstance && item.caseObj.caseNumberFirstInstance.toLowerCase().includes(q)) ||
      (item.caseObj?.court && item.caseObj.court.toLowerCase().includes(q)) ||
      (item.file?.name && item.file.name.toLowerCase().includes(q)) ||
      (item.fileDate && item.fileDate.includes(q))
    );
  });

  // KPI Statistics Counters
  const totalSessionsCount = sessions.filter(s => {
    const parentCase = cases.find(c => c.id === s.caseId);
    if (parentCase && !parentCase.isInvestigationActive && isExplicitDetentionSessionRecord(s)) return false;
    return !parentCase?.isArchived && !parentCase?.status?.includes('منتهية');
  }).length;
  const detentionSessionsCount = sessions.filter(s => {
    const parentCase = cases.find(c => c.id === s.caseId);
    return !parentCase?.isArchived && !!parentCase?.isInvestigationActive && isDetentionSession(s, parentCase, cases);
  }).length;
  const expertSessionsCount = sessions.filter(s => {
    const parentCase = cases.find(c => c.id === s.caseId);
    if (parentCase && !parentCase.isInvestigationActive && isExplicitDetentionSessionRecord(s)) return false;
    return !parentCase?.isArchived && isExpertSession(s);
  }).length;

  const todaySessionsCount = filteredSessions.filter(s => (normalizeHearingDate(s.date) || s.date) === todayStr).length;
  const tomorrowObj = new Date();
  tomorrowObj.setDate(tomorrowObj.getDate() + 1);
  const tomorrowStr = getLocalYYYYMMDD(tomorrowObj);
  const tomorrowSessionsCount = filteredSessions.filter(s => (normalizeHearingDate(s.date) || s.date) === tomorrowStr).length;
  const upcomingSessionsCount = filteredSessions.filter(s => (normalizeHearingDate(s.date) || s.date) > todayStr).length;
  const completedSessionsCount = filteredSessions.filter(s => (!!s.decision && s.decision.trim() !== '') || s.status === 'completed').length;
  const unrecordedSessions = sessions.filter(s => {
    const parentCase = cases.find(c => c.id === s.caseId);
    if (parentCase && parentCase.isArchived) {
      return false;
    }
    if (parentCase && !parentCase.isInvestigationActive && isExplicitDetentionSessionRecord(s)) {
      return false;
    }
    const isDet = isDetentionSession(s, parentCase, cases);
    const isEnded = (normalizeHearingDate(s.date) || s.date) <= todayStr;
    const hasRecordedDecision = isDet
      ? (!!s.decision && s.decision.trim() !== '')
      : ((!!s.decision && s.decision.trim() !== '') || s.status === 'completed');
    if (hasRecordedDecision) return false;

    // Also check if another record for the same case on the same date has already recorded a decision
    const normDate = normalizeHearingDate(s.date);
    const sIsExpert = isExpertSession(s);
    const sScTrack = !sIsExpert && !isDet ? getStateCouncilTrackKind(s, parentCase) : undefined;
    const sScStage = sScTrack ? (getStateCouncilStageKind(s, parentCase) || 'first') : undefined;
    const hasDecisionOnSameDate = sessions.some(other => 
      other.id !== s.id &&
      other.caseId === s.caseId && 
      normalizeHearingDate(other.date) === normDate && 
      (isExpertSession(other) === sIsExpert) &&
      (isDetentionSession(other, parentCase, cases) === isDet) &&
      getStateCouncilTrackKind(other, parentCase) === sScTrack &&
      (!sScTrack || (getStateCouncilStageKind(other, parentCase) || 'first') === sScStage) &&
      ((!!other.decision && other.decision.trim() !== '') || other.status === 'completed')
    );
    if (hasDecisionOnSameDate) return false;

    return isEnded;
  }).sort((a, b) => (normalizeHearingDate(b.date) || b.date).localeCompare(normalizeHearingDate(a.date) || a.date));

  const unrecordedSessionsCount = unrecordedSessions.length;

  // Navigation handlers
  const handleNext = () => {
    const newDate = new Date(currentDateState);
    if (viewMode === 'daily') {
      newDate.setDate(newDate.getDate() + 1);
    } else if (viewMode === 'weekly') {
      newDate.setDate(newDate.getDate() + 7);
    } else if (viewMode === 'yearly') {
      newDate.setFullYear(newDate.getFullYear() + 1);
    } else {
      newDate.setMonth(newDate.getMonth() + 1);
    }
    setCurrentDateState(newDate);
  };

  const handlePrev = () => {
    const newDate = new Date(currentDateState);
    if (viewMode === 'daily') {
      newDate.setDate(newDate.getDate() - 1);
    } else if (viewMode === 'weekly') {
      newDate.setDate(newDate.getDate() - 7);
    } else if (viewMode === 'yearly') {
      newDate.setFullYear(newDate.getFullYear() - 1);
    } else {
      newDate.setMonth(newDate.getMonth() - 1);
    }
    setCurrentDateState(newDate);
  };

  const handleGoToToday = () => {
    const [y, m, d] = todayStr.split('-').map(Number);
    setCurrentDateState(new Date(y, m - 1, d, 12, 0, 0));
  };

  // Daily View Filter
  const dateFormattedStr = getLocalYYYYMMDD(currentDateState);
  const dailySessionsList = filteredSessions.filter(s => (normalizeHearingDate(s.date) || s.date) === dateFormattedStr);
  const dailyTicketsList = filteredAgendaTickets.filter(t => t.followUpDate === dateFormattedStr);
  const dailyServiceTicketsList = getServiceTicketsForDate(filteredServiceTickets, dateFormattedStr);

  // Weekly View Dates Setup
  const getWeekDays = (start: Date) => {
    const days = [];
    const currentDay = start.getDay();
    const diff = start.getDate() - currentDay + (currentDay === 6 ? 0 : -1 - currentDay);
    const sundayStart = new Date(start);
    sundayStart.setDate(diff);

    for (let i = 0; i < 7; i++) {
      const day = new Date(sundayStart);
      day.setDate(sundayStart.getDate() + i);
      days.push(day);
    }
    return days;
  };
  const weekDays = getWeekDays(currentDateState);

  // Monthly View Calendar Cells
  const getMonthDays = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    
    const daysInMonth = lastDay.getDate();
    const startingDayIndex = (firstDay.getDay() + 1) % 7;
    
    const cells = [];
    for (let i = 0; i < startingDayIndex; i++) {
      cells.push(null);
    }
    for (let i = 1; i <= daysInMonth; i++) {
      cells.push(new Date(year, month, i));
    }
    return cells;
  };
  const monthCells = getMonthDays(currentDateState);

  // Yearly View Calendar Cells
  const getSpecificMonthDays = (year: number, monthIndex: number) => {
    const firstDay = new Date(year, monthIndex, 1);
    const lastDay = new Date(year, monthIndex + 1, 0);
    
    const daysInMonth = lastDay.getDate();
    const startingDayIndex = (firstDay.getDay() + 1) % 7;
    
    const cells = [];
    for (let i = 0; i < startingDayIndex; i++) {
      cells.push(null);
    }
    for (let i = 1; i <= daysInMonth; i++) {
      cells.push(new Date(year, monthIndex, i));
    }
    return cells;
  };

  // Helper to suggest/autofill circuit from the previous session of the same case
  const getSuggestedPreviousCircuit = (s: HearingSession, parentCase?: Case) => {
    if (s.nextHearingCircuit && s.nextHearingCircuit.trim()) {
      return s.nextHearingCircuit.trim();
    }
    if (s.circuit && s.circuit.trim()) {
      return s.circuit.trim();
    }
    const allSessions = (rawSessions && rawSessions.length > 0 ? rawSessions : sessions) || [];
    const caseSessions = allSessions
      .filter(item => item.caseId === s.caseId)
      .sort((a, b) => b.date.localeCompare(a.date));

    // Find the previous session of the same case that has a circuit
    const prevSession = caseSessions.find(item => item.id !== s.id && item.date <= s.date && ((item.circuit && item.circuit.trim()) || (item.nextHearingCircuit && item.nextHearingCircuit.trim())));
    if (prevSession) {
      return prevSession.circuit?.trim() || prevSession.nextHearingCircuit?.trim() || '';
    }
    return parentCase?.circuit?.trim() || '';
  };

  // Open Outcome Modal
  const handleOpenOutcome = (s: HearingSession) => {
    const parentCase = cases.find(c => c.id === s.caseId);
    const isDet = isDetentionSession(s, parentCase, cases);
    const hasRealDecision = !!s.decision && s.decision.trim() !== '';
    const normDate = normalizeHearingDate(s.date) || s.date;
    const isRecorded = isDet ? hasRealDecision : (hasRealDecision || s.status === 'completed');

    // منع فتح جلسات تجديد الحبس المستقبلية قبل حلول موعدها
    if (isDet && normDate > todayStr) {
      alert('لم يحن موعد الجلسة بعد.');
      return;
    }

    if (!isRecorded && normDate > todayStr) {
      alert('لا يمكن تسجيل قرار الجلسة قبل تاريخ انعقادها. تسجيل القرار متاح فقط في يوم انعقاد الجلسة أو بعدها.');
      return;
    }

    setIsEditingOutcome(false);
    setOutcomeSession(s);
    setDecision(s.decision || '');
    setNextHearingDate(s.nextHearingDate || '');
    setOutcomeNextHearingTime(normalizeTimeTo24Hour(s.nextHearingTime, '10:00'));
    const isExp = !isDet && isExpertSession(s);
    const isRegular = !isDet && !isExp;
    setOutcomeNextHearingCircuit(s.nextHearingCircuit || (isRegular ? getSuggestedPreviousCircuit(s, parentCase) : ''));
    setWhatHappened(s.whatHappened || '');
    setRequirements(s.requirements || '');
    setRollPhotoName(s.rollPhotoUrl ? (s.rollPhotoUrl === 'roll_attached_url' ? 'صورة رول الجلسة المرفوعة' : s.rollPhotoUrl) : '');
    setIsRollUploaded(!!s.rollPhotoUrl);
    if (isExp) {
      const refOffice = (parentCase?.expertReferral?.expertOffice || '').trim();
      setOutcomeCourt(s.expertOffice || s.court || refOffice || 'مكتب خبراء وزارة العدل');
      setOutcomeCircuit((s.circuit && s.circuit !== 'مكتب الخبراء' && s.circuit !== 'جلسة خبراء' ? s.circuit : '') || refOffice || '');
    } else {
      setOutcomeCourt(s.court || parentCase?.court || '');
      setOutcomeCircuit(s.circuit || parentCase?.circuit || '');
    }

    setOutcomeDetentionStartDate(s.detentionStartDate || parentCase?.detentionStartDate || '');
    setOutcomeDetentionDurationDays(s.detentionDurationDays || 15);
    setOutcomeDetentionRenewalNumber(s.detentionRenewalNumber !== undefined && s.detentionRenewalNumber !== null ? String(s.detentionRenewalNumber) : '');
    setOutcomeDetentionDecisionNumber(s.detentionDecisionNumber || '');
    setOutcomeDetentionNextAuthority(s.detentionNextAuthority || s.detentionAuthority || 'غرفة المشورة / النيابة');
  };

  // Submit Outcome
  const handleOutcomeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outcomeSession || isSubmittingOutcome) return;

    // 1. التحقق من بيانات قرار الجلسة أولاً
    const trimmedDecision = (decision || '').trim();
    if (!trimmedDecision) {
      alert('يرجى إدخال منطوق أو قرار الجلسة قبل الحفظ.');
      return;
    }

    try {
      setIsSubmittingOutcome(true);
      const parentCase = outcomeSession.caseId
        ? cases.find(c => c.id === outcomeSession.caseId)
        : cases.find(c => c.caseNumberFirstInstance === outcomeSession.caseNumber && (!outcomeSession.caseYear || c.caseYearFirstInstance === outcomeSession.caseYear));
      const isDet = isDetentionSession(outcomeSession, parentCase, cases);
      const isExp = isExpertSession(outcomeSession);
      const isRegular = !isDet && !isExp;
      const durDays = Number(outcomeDetentionDurationDays) || 15;

      const cleanNextHearingDate = nextHearingDate ? nextHearingDate.trim() : undefined;
      const effectiveStatus: 'completed' | 'postponed' = isDet
        ? 'completed'
        : (cleanNextHearingDate ? 'postponed' : 'completed');

      // 2. حفظ القرار على نفس الجلسة وتاريخها الأصلي دون نقل الجلسة أو تغيير تاريخها
      const updated: HearingSession = {
        ...outcomeSession,
        id: outcomeSession.id,
        date: outcomeSession.date,
        sessionType: outcomeSession.sessionType || (isDet ? 'جلسة تجديد حبس' : isExp ? 'جلسة خبراء' : 'جلسة عادية'),
        status: effectiveStatus,
        court: outcomeCourt || outcomeSession.court,
        circuit: outcomeCircuit || outcomeSession.circuit,
        expertOffice: isExp ? (outcomeCourt || outcomeSession.expertOffice || parentCase?.expertReferral?.expertOffice) : outcomeSession.expertOffice,
        decision: trimmedDecision,
        nextHearingDate: cleanNextHearingDate,
        nextHearingTime: isExp && cleanNextHearingDate
          ? normalizeTimeTo24Hour(outcomeNextHearingTime, '10:00')
          : outcomeSession.nextHearingTime,
        nextHearingCircuit: isRegular && nextHearingDate
          ? (outcomeNextHearingCircuit.trim() || undefined)
          : (isRegular ? (outcomeNextHearingCircuit.trim() || outcomeSession.nextHearingCircuit || undefined) : undefined),
        whatHappened: whatHappened ? whatHappened.trim() : undefined,
        requirements: requirements ? requirements.trim() : undefined,
        rollPhotoUrl: isRollUploaded ? (rollPhotoName || outcomeSession.rollPhotoUrl || 'roll_attached_url') : (rollPhotoName ? rollPhotoName : outcomeSession.rollPhotoUrl),
        isDetentionRenewal: isDet ? true : outcomeSession.isDetentionRenewal,
        detentionStartDate: isDet ? (outcomeDetentionStartDate || outcomeSession.detentionStartDate || parentCase?.detentionStartDate) : undefined,
        detentionDurationDays: isDet ? durDays : undefined,
        detentionDuration: isDet ? `${durDays} يوم` : undefined,
        detentionRenewalNumber: isDet ? (outcomeDetentionRenewalNumber ? Number(outcomeDetentionRenewalNumber) : outcomeSession.detentionRenewalNumber) : undefined,
        detentionDecisionNumber: isDet ? outcomeDetentionDecisionNumber : undefined,
        detentionAuthority: isDet ? (outcomeCourt || outcomeSession.court || outcomeSession.detentionAuthority || 'النيابة العامة') : undefined,
        detentionNextAuthority: isDet ? (outcomeDetentionNextAuthority || 'غرفة المشورة / النيابة') : undefined
      };

      // الحفظ الفعلي في Firestore وفي الحالة
      await onUpdateSession(updated);

      // إغلاق النافذة وتحديث العرض
      setIsEditingOutcome(false);
      setOutcomeSession(null);

      // 3. إظهار الإشعار فقط بعد نجاح الحفظ الفعلي
      alert('تم حفظ قرار الجلسة بنجاح');
    } catch (err: any) {
      console.error("Failed to save session outcome:", err);
      // 4. إذا فشل الحفظ: رسالة خطأ واضحة مع بقاء البيانات المدخلة وعدم فقدانها
      const errMsg = err?.message || 'حدث خطأ أثناء حفظ القرار في قاعدة البيانات. يرجى إعادة المحاولة.';
      alert(`تعذر حفظ قرار الجلسة: ${errMsg}`);
    } finally {
      setIsSubmittingOutcome(false);
    }
  };

  // Edit Session Handlers - Opens the dedicated Manual Session Edit Modal with all data prefilled
  const handleOpenEditSession = (s: HearingSession) => {
    const parentCase = cases.find(c => c.id === s.caseId);
    const resolvedType = resolveSessionActualType(s, parentCase);
    const isDet = resolvedType.kind === 'detention' || isDetentionSession(s, parentCase);

    const isExp = !isDet && resolvedType.kind === 'expert';
    const isRegular = !isDet && !isExp;
    const refOffice = (parentCase?.expertReferral?.expertOffice || '').trim();

    // For non-detention sessions only: if session decision was already recorded, edit decision using the Decision Modal directly
    if (!isDet && (s.decision || s.status === 'completed')) {
      setIsEditingOutcome(true);
      setOutcomeSession(s);
      setDecision(s.decision || '');
      setNextHearingDate(s.nextHearingDate || '');
      setOutcomeNextHearingTime(normalizeTimeTo24Hour(s.nextHearingTime, '10:00'));
      setOutcomeNextHearingCircuit(s.nextHearingCircuit || (isRegular ? getSuggestedPreviousCircuit(s, parentCase) : ''));
      setWhatHappened(s.whatHappened || '');
      setRequirements(s.requirements || '');
      setRollPhotoName(s.rollPhotoUrl ? (s.rollPhotoUrl === 'roll_attached_url' ? 'صورة رول الجلسة المرفوعة' : s.rollPhotoUrl) : '');
      setIsRollUploaded(!!s.rollPhotoUrl);
      if (isExp) {
        setOutcomeCourt(s.expertOffice || s.court || refOffice || 'مكتب خبراء وزارة العدل');
        setOutcomeCircuit((s.circuit && s.circuit !== 'مكتب الخبراء' && s.circuit !== 'جلسة خبراء' ? s.circuit : '') || refOffice || '');
      } else {
        setOutcomeCourt(s.court || parentCase?.court || '');
        setOutcomeCircuit(s.circuit || parentCase?.circuit || '');
      }
      setOutcomeDetentionStartDate(s.detentionStartDate || parentCase?.detentionStartDate || '');
      setOutcomeDetentionDurationDays(s.detentionDurationDays || 15);
      setOutcomeDetentionRenewalNumber(s.detentionRenewalNumber !== undefined && s.detentionRenewalNumber !== null ? String(s.detentionRenewalNumber) : '');
      setOutcomeDetentionDecisionNumber(s.detentionDecisionNumber || '');
      setOutcomeDetentionNextAuthority(s.detentionNextAuthority || s.detentionAuthority || 'غرفة المشورة / النيابة');
      return;
    }

    setEditingSession(s);
    const scTrack = isRegular ? getStateCouncilTrackKind(s, parentCase) : undefined;
    const scStage = scTrack ? (getStateCouncilStageKind(s, parentCase) || 'first') : undefined;
    if (isExp) {
      setEditSessionCourt(s.expertOffice || s.court || refOffice || 'مكتب خبراء وزارة العدل');
      setEditSessionCircuit((s.circuit && s.circuit !== 'مكتب الخبراء' && s.circuit !== 'جلسة خبراء' ? s.circuit : '') || refOffice || '');
      setEditSessionVenue(s.venue || '');
    } else {
      setEditSessionCourt(s.court || parentCase?.court || '');
      setEditSessionCircuit(s.circuit || parentCase?.circuit || '');
      setEditSessionVenue(s.venue || (scTrack && scStage ? getStateCouncilTrackSlot(parentCase, scStage, scTrack)?.venue : '') || '');
    }
    setEditSessionDate(s.date || '');
    setEditSessionTime(normalizeTimeTo24Hour(s.time, isExp ? '10:00' : '09:00'));
    setEditSessionSubject(s.subject || '');
    setEditSessionLawyer(s.assignedLawyerId || parentCase?.assignedLawyerId || '');
    setEditSessionDecision(s.decision || '');
    setEditSessionNextHearingDate(s.nextHearingDate || '');
    setEditSessionNextHearingTime(normalizeTimeTo24Hour(s.nextHearingTime, '10:00'));
    setEditSessionNextHearingCircuit(isRegular ? getSuggestedPreviousCircuit(s, parentCase) : '');
    setEditSessionWhatHappened(s.whatHappened || '');
    setEditSessionRequirements(s.requirements || '');
    setEditSessionNotes(s.notes || '');
    setEditSessionStatus(s.status || (s.decision ? 'completed' : 'pending'));

    setEditDetentionStartDate(s.detentionStartDate || parentCase?.detentionStartDate || '');
    setEditDetentionDurationDays(s.detentionDurationDays || 15);
    setEditDetentionRenewalNumber(s.detentionRenewalNumber !== undefined && s.detentionRenewalNumber !== null ? String(s.detentionRenewalNumber) : '');
    setEditDetentionDecisionNumber(s.detentionDecisionNumber || '');
    setEditDetentionAuthority(s.detentionAuthority || s.court || (isDet ? 'النيابة العامة' : ''));
    setEditDetentionNextAuthority(s.detentionNextAuthority || 'غرفة المشورة / النيابة');
  };

  const handleEditSessionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSession || isSubmittingEdit) return;

    const trimmedDate = normalizeHearingDate(editSessionDate) || (editSessionDate || '').trim();
    const trimmedSubject = (editSessionSubject || '').trim();
    const trimmedCircuit = (editSessionCircuit || '').trim();
    if (!trimmedDate) {
      alert('يرجى تحديد تاريخ الجلسة.');
      return;
    }
    if (!trimmedSubject) {
      alert('يرجى إدخال موضوع الجلسة.');
      return;
    }
    if (!trimmedCircuit) {
      alert('يرجى إدخال الدائرة أو مقر المباشرة.');
      return;
    }

    const assignedUser = users.find(u => u.id === editSessionLawyer);
    const parentCase = cases.find(c => c.id === editingSession.caseId);
    const resolvedType = resolveSessionActualType(editingSession, parentCase);
    const isDet = resolvedType.kind === 'detention' || isDetentionSession(editingSession, parentCase);
    const isExp = !isDet && resolvedType.kind === 'expert';

    const trimmedDecision = isDet ? '' : (editSessionDecision ? editSessionDecision.trim() : '');
    const hasDecision = !isDet && trimmedDecision !== '';
    const nextDate = isDet ? undefined : (editSessionNextHearingDate ? editSessionNextHearingDate.trim() : undefined);
    const durDays = Number(editDetentionDurationDays) || 15;

    const finalStatus: HearingSession['status'] = isDet
      ? (editingSession.decision && editingSession.decision.trim() !== ''
          ? (editingSession.status || 'completed')
          : editingSession.status === 'postponed'
          ? 'postponed'
          : 'pending')
      : hasDecision
      ? 'completed'
      : (nextDate ? 'postponed' : (editSessionStatus || editingSession.status || 'pending'));

    const updated: HearingSession = {
      ...editingSession,
      id: editingSession.id,
      court: (editSessionCourt || '').trim() || editingSession.court,
      circuit: trimmedCircuit,
      venue: !isDet && !isExp ? (editSessionVenue.trim() || undefined) : editingSession.venue,
      expertOffice: isExp ? ((editSessionCourt || '').trim() || editingSession.expertOffice || parentCase?.expertReferral?.expertOffice) : editingSession.expertOffice,
      date: trimmedDate,
      time: normalizeTimeTo24Hour(editSessionTime, isExp ? '10:00' : '09:00'),
      subject: trimmedSubject,
      assignedLawyerId: editSessionLawyer || undefined,
      assignedLawyerName: assignedUser ? assignedUser.fullName : (editSessionLawyer ? editingSession.assignedLawyerName : undefined),
      status: finalStatus,
      decision: isDet ? (editingSession.decision || undefined) : (hasDecision ? trimmedDecision : undefined),
      nextHearingDate: isDet ? (editingSession.nextHearingDate || undefined) : (nextDate || undefined),
      nextHearingTime: isExp && nextDate
        ? normalizeTimeTo24Hour(editSessionNextHearingTime, '10:00')
        : (!isDet ? undefined : editingSession.nextHearingTime),
      nextHearingCircuit: (!isDet && !isExp && nextDate)
        ? (editSessionNextHearingCircuit.trim() || undefined)
        : (!isDet && !isExp ? (editSessionNextHearingCircuit.trim() || undefined) : undefined),
      whatHappened: editSessionWhatHappened.trim() || undefined,
      requirements: editSessionRequirements.trim() || undefined,
      notes: editSessionNotes.trim() || undefined,

      // Detention fields
      isDetentionRenewal: isDet ? true : editingSession.isDetentionRenewal,
      detentionAuthority: isDet ? (editDetentionAuthority.trim() || editSessionCourt.trim() || editingSession.detentionAuthority || 'النيابة العامة') : editingSession.detentionAuthority,
      detentionNextAuthority: isDet ? (editDetentionNextAuthority.trim() || 'غرفة المشورة / النيابة') : editingSession.detentionNextAuthority,
      detentionDurationDays: isDet ? durDays : editingSession.detentionDurationDays,
      detentionDuration: isDet ? `${durDays} يوم` : editingSession.detentionDuration,
      detentionRenewalNumber: isDet ? (editDetentionRenewalNumber !== '' ? Number(editDetentionRenewalNumber) : editingSession.detentionRenewalNumber) : editingSession.detentionRenewalNumber,
      detentionDecisionNumber: isDet ? (editDetentionDecisionNumber.trim() || undefined) : editingSession.detentionDecisionNumber,
      detentionStartDate: isDet ? (editDetentionStartDate || editingSession.detentionStartDate || parentCase?.detentionStartDate) : editingSession.detentionStartDate,

      // Expert fields
      isExpertSession: isExp ? true : editingSession.isExpertSession,
      sessionType: editingSession.sessionType || (isDet ? 'جلسة تجديد حبس' : isExp ? 'جلسة خبراء' : 'جلسة عادية')
    };

    try {
      setIsSubmittingEdit(true);
      await onUpdateSession(updated);
      setEditingSession(null);
      alert('تم حفظ تعديلات الجلسة في قاعدة البيانات بنجاح');
    } catch (err: any) {
      console.error('Failed to update session:', err);
      const errMsg = err?.message || 'حدث خطأ أثناء حفظ التعديلات في قاعدة البيانات. يرجى المحاولة مرة أخرى.';
      alert(`تعذر حفظ تعديلات الجلسة: ${errMsg}`);
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  // Full Agenda Print Handler - Comprehensive, Alternating Two-Color Strips with Full Case Details
  const handlePrintAgenda = (scope: string) => {
    let printTitle = '';
    let printSubtitle = '';
    let printData: HearingSession[] = [];

    const formatArabicDateWithDay = (dateStr: string) => {
      if (!dateStr) return '';
      try {
        const parts = dateStr.split('-').map(Number);
        if (parts.length === 3) {
          const dateObj = new Date(parts[0], parts[1] - 1, parts[2]);
          return dateObj.toLocaleDateString('ar-EG', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          });
        }
      } catch {
        // fallback
      }
      return dateStr;
    };

    if (scope === 'today') {
      const targetDate = viewMode === 'daily' ? getLocalYYYYMMDD(currentDateState) : todayStr;
      const formattedDate = formatArabicDateWithDay(targetDate);
      printTitle = `أجندة رول الجلسات ليوم ${formattedDate}`;
      printSubtitle = `الموافق: ${targetDate}`;
      printData = filteredSessions.filter(s => s.date === targetDate);
    } else if (scope === 'week') {
      const weekStr = weekDays.map(d => getLocalYYYYMMDD(d));
      const fromFormatted = formatArabicDateWithDay(weekStr[0]);
      const toFormatted = formatArabicDateWithDay(weekStr[6]);
      printTitle = `أجندة رول الجلسات الأسبوعية`;
      printSubtitle = `من ${fromFormatted} (${weekStr[0]}) إلى ${toFormatted} (${weekStr[6]})`;
      printData = filteredSessions.filter(s => weekStr.includes(s.date));
    } else {
      const monthName = currentDateState.toLocaleString('ar-EG', { month: 'long', year: 'numeric' });
      printTitle = `أجندة رول الجلسات الشهرية`;
      printSubtitle = `عن شهر ${monthName}`;
      printData = filteredSessions.filter(s => {
        const sDate = new Date(s.date);
        return sDate.getMonth() === currentDateState.getMonth() && sDate.getFullYear() === currentDateState.getFullYear();
      });
    }

    // Chronologically sort sessions by date and time
    const sortedPrintData = [...printData].sort((a, b) => {
      const dateCompare = (a.date || '').localeCompare(b.date || '');
      if (dateCompare !== 0) return dateCompare;
      return (a.time || '').localeCompare(b.time || '');
    });

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      const nowStr = new Date().toLocaleString('ar-EG', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      const totalCount = sortedPrintData.length;
      const regularCount = sortedPrintData.filter(s => !isExpertSession(s) && !isDetentionSession(s, cases.find(c => c.id === s.caseId), cases)).length;
      const expertCount = sortedPrintData.filter(s => isExpertSession(s)).length;
      const detentionCount = sortedPrintData.filter(s => isDetentionSession(s, cases.find(c => c.id === s.caseId), cases)).length;

      printWindow.document.write(`
        <!DOCTYPE html>
        <html lang="ar" dir="rtl">
          <head>
            <meta charset="utf-8" />
            <title>${printTitle} - ${printSubtitle}</title>
            <style>
              @page {
                size: A4 portrait;
                margin: 12mm 12mm 14mm 12mm;
              }
              *, *:before, *:after {
                box-sizing: border-box;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              body {
                font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif;
                direction: rtl;
                text-align: right;
                background-color: #ffffff;
                color: #0f172a;
                margin: 0;
                padding: 15px;
                line-height: 1.5;
                font-size: 14px;
              }

              /* Top Action Bar for screen */
              .action-bar {
                background: #0f172a;
                color: #ffffff;
                padding: 12px 20px;
                border-radius: 10px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                margin-bottom: 20px;
                box-shadow: 0 4px 10px rgba(0,0,0,0.15);
              }
              .action-bar button {
                padding: 8px 18px;
                font-size: 14px;
                font-weight: bold;
                border: none;
                border-radius: 8px;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                gap: 6px;
                transition: all 0.2s;
              }
              .btn-print {
                background: #f59e0b;
                color: #0f172a;
              }
              .btn-print:hover {
                background: #d97706;
              }
              .btn-close {
                background: #334155;
                color: #ffffff;
              }
              .btn-close:hover {
                background: #475569;
              }

              /* Header */
              .header {
                border-bottom: 2.5px solid #0f172a;
                padding-bottom: 14px;
                margin-bottom: 18px;
                display: flex;
                justify-content: space-between;
                align-items: center;
              }
              .header-title-box h1 {
                margin: 0 0 4px 0;
                font-size: 21px;
                font-weight: 900;
                color: #0f172a;
              }
              .header-title-box h2 {
                margin: 0 0 4px 0;
                font-size: 16px;
                font-weight: 800;
                color: #b45309;
              }
              .header-title-box p {
                margin: 0;
                font-size: 13px;
                color: #475569;
                font-weight: 600;
              }
              .header-meta {
                text-align: left;
                font-size: 12.5px;
                color: #334155;
                line-height: 1.4;
              }

              /* Stats Summary Bar */
              .stats-bar {
                display: grid;
                grid-template-columns: repeat(4, 1fr);
                gap: 10px;
                margin-bottom: 18px;
              }
              .stat-box {
                background: #f8fafc;
                border: 1px solid #cbd5e1;
                border-radius: 8px;
                padding: 8px 12px;
                text-align: center;
              }
              .stat-box .stat-num {
                font-size: 17px;
                font-weight: 900;
                color: #0f172a;
              }
              .stat-box .stat-label {
                font-size: 12px;
                font-weight: 700;
                color: #475569;
              }

              /* Alternating Session Strips */
              .sessions-container {
                display: flex;
                flex-direction: column;
                gap: 12px;
              }
              .session-strip {
                border-radius: 10px;
                padding: 14px 16px;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                transition: all 0.2s;
              }
              /* Strip Color 1 (Odd rows): White */
              .strip-color-1 {
                background-color: #ffffff;
                border: 1.5px solid #cbd5e1;
                border-right: 6px solid #0f172a;
              }
              /* Strip Color 2 (Even rows): Soft Slate Gray */
              .strip-color-2 {
                background-color: #f1f5f9;
                border: 1.5px solid #94a3b8;
                border-right: 6px solid #475569;
              }

              /* Strip Top Header */
              .strip-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                flex-wrap: wrap;
                gap: 8px;
                border-bottom: 1px dashed #94a3b8;
                padding-bottom: 8px;
                margin-bottom: 10px;
              }
              .strip-header-right {
                display: flex;
                align-items: center;
                gap: 10px;
                flex-wrap: wrap;
              }
              .seq-badge {
                background: #0f172a;
                color: #ffffff;
                font-size: 13.5px;
                font-weight: 900;
                padding: 3px 10px;
                border-radius: 6px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
              }
              .date-badge {
                font-size: 14px;
                font-weight: 800;
                color: #0f172a;
                background: #e2e8f0;
                padding: 3px 10px;
                border-radius: 6px;
                border: 1px solid #cbd5e1;
              }
              .type-badge {
                font-size: 13px;
                font-weight: 800;
                padding: 3px 10px;
                border-radius: 6px;
                display: inline-flex;
                align-items: center;
                gap: 4px;
                background: #fed7aa;
                color: #9a3412;
                border: 1px solid #fdba74;
              }
              .type-badge.expert {
                background: #e0e7ff;
                color: #3730a3;
                border: 1px solid #c7d2fe;
              }
              .type-badge.detention {
                background: #fee2e2;
                color: #991b1b;
                border: 1px solid #fca5a5;
              }
              .type-badge.appeal {
                background: #fef3c7;
                color: #92400e;
                border: 1px solid #fde68a;
              }
              .type-badge.cassation {
                background: #f3e8ff;
                color: #6b21a8;
                border: 1px solid #e9d5ff;
              }
              .lawyer-badge {
                font-size: 13px;
                font-weight: 700;
                color: #1e293b;
                background: #e2e8f0;
                padding: 3px 10px;
                border-radius: 6px;
                border: 1px solid #cbd5e1;
              }

              /* Strip Body Grid */
              .strip-body {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 14px;
              }
              @media (max-width: 768px) {
                .strip-body {
                  grid-template-columns: 1fr;
                }
              }

              /* Info Cards Inside Strip */
              .info-card {
                background: rgba(255, 255, 255, 0.7);
                border: 1px solid #cbd5e1;
                border-radius: 8px;
                padding: 10px 12px;
                font-size: 13.5px;
              }
              .strip-color-1 .info-card {
                background: #f8fafc;
              }
              .strip-color-2 .info-card {
                background: #ffffff;
              }

              .card-title {
                font-size: 13.5px;
                font-weight: 800;
                color: #0f172a;
                margin-bottom: 6px;
                border-bottom: 1px solid #e2e8f0;
                padding-bottom: 4px;
                display: flex;
                align-items: center;
                justify-content: space-between;
              }

              .data-row {
                margin-bottom: 4px;
                display: flex;
                align-items: flex-start;
                gap: 6px;
                line-height: 1.4;
              }
              .data-label {
                font-weight: 800;
                color: #334155;
                min-width: 85px;
                flex-shrink: 0;
              }
              .data-value {
                font-weight: 700;
                color: #0f172a;
                flex-grow: 1;
                word-break: break-word;
              }
              .highlight-case {
                font-size: 14.5px;
                font-weight: 900;
                color: #b45309;
              }

              /* Stage Badges inside card */
              .stage-tag {
                display: inline-block;
                padding: 2px 7px;
                border-radius: 4px;
                font-size: 12px;
                font-weight: 800;
                margin-left: 4px;
              }
              .stage-tag-first { background: #e2e8f0; color: #1e293b; border: 1px solid #cbd5e1; }
              .stage-tag-appeal { background: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
              .stage-tag-cassation { background: #f3e8ff; color: #6b21a8; border: 1px solid #e9d5ff; }
              .stage-tag-expert { background: #e0e7ff; color: #3730a3; border: 1px solid #c7d2fe; }

              /* Bottom Full-Width Section */
              .strip-footer {
                margin-top: 10px;
                padding-top: 8px;
                border-top: 1px solid #cbd5e1;
                display: flex;
                flex-direction: column;
                gap: 5px;
                font-size: 13.5px;
              }
              .subject-box {
                background: #f8fafc;
                border: 1px solid #cbd5e1;
                border-radius: 6px;
                padding: 8px 10px;
              }
              .strip-color-2 .subject-box {
                background: #ffffff;
              }
              .decision-box {
                background: #ecfdf5;
                border: 1px solid #a7f3d0;
                color: #065f46;
                border-radius: 6px;
                padding: 8px 10px;
                font-weight: 700;
              }

              /* Print Media Rules */
              @media print {
                .action-bar {
                  display: none !important;
                }
                body {
                  padding: 0 !important;
                  background: #ffffff !important;
                }
                .session-strip {
                  margin-bottom: 12px !important;
                  box-shadow: none !important;
                }
              }
            </style>
          </head>
          <body>
            <!-- Action Bar (Hidden in Print) -->
            <div class="action-bar">
              <div>
                <strong style="font-size: 16px;">🖨️ معاينة طباعة رول الأجندة القضائية</strong>
                <span style="margin-right: 12px; font-size: 13px; color: #94a3b8;">(${totalCount} جلسة مدرجة)</span>
              </div>
              <div style="display: flex; gap: 8px;">
                <button class="btn-print" onclick="window.print()">🖨️ طباعة الرول الآن / حفظ كـ PDF</button>
                <button class="btn-close" onclick="window.close()">✖️ إغلاق النافذة</button>
              </div>
            </div>

            <!-- Report Header -->
            <div class="header">
              <div class="header-title-box">
                <h1>مؤسسة رميح لأعمال المحاماة والاستشارات القانونية</h1>
                <h2>${printTitle}</h2>
                <p>${printSubtitle}</p>
              </div>
              <div class="header-meta">
                <div><strong>تاريخ الاستخراج:</strong> ${nowStr}</div>
                <div><strong>المستخدم:</strong> ${currentUser?.fullName || 'إدارة النظام'}</div>
                <div><strong>إجمالي الجلسات:</strong> ${totalCount} جلسة</div>
              </div>
            </div>

            <!-- Stats Bar -->
            <div class="stats-bar">
              <div class="stat-box">
                <div class="stat-num">${totalCount}</div>
                <div class="stat-label">إجمالي الجلسات</div>
              </div>
              <div class="stat-box">
                <div class="stat-num">${regularCount}</div>
                <div class="stat-label">جلسات المحاكم</div>
              </div>
              <div class="stat-box">
                <div class="stat-num">${expertCount}</div>
                <div class="stat-label">جلسات الخبراء</div>
              </div>
              <div class="stat-box">
                <div class="stat-num">${detentionCount}</div>
                <div class="stat-label">تجديدات الحبس والتحقيق</div>
              </div>
            </div>

            <!-- Sessions Container (Alternating Strips) -->
            <div class="sessions-container">
              ${sortedPrintData.length === 0 ? `
                <div style="text-align:center; padding: 40px; border: 2px dashed #cbd5e1; border-radius: 10px; font-size: 16px; font-weight: bold; color: #64748b;">
                  لا توجد جلسات مدرجة في هذا النطاق الزمني المحدد.
                </div>
              ` : 
                sortedPrintData.map((s, idx) => {
                  const c = cases.find(item => item.id === s.caseId);
                  const eff = getEffectiveStageInfo(c, s);

                  // Strip color class (Two alternating colors only)
                  const stripColorClass = (idx % 2 === 0) ? 'strip-color-1' : 'strip-color-2';

                  // Determine precise session type and badge from database record
                  const actualType = resolveSessionActualType(s, c);
                  const isDet = actualType.kind === 'detention' || isDetentionSession(s, c, cases);
                  const isExp = !isDet && actualType.kind === 'expert';
                  const isStateCouncil = c?.type === 'مجلس الدولة';
                  const scTrack = !isDet && !isExp ? getStateCouncilTrackKind(s, c) : undefined;
                  const scStage = scTrack ? (getStateCouncilStageKind(s, c) || 'first') : undefined;
                  const scStageLabel = scStage ? getStateCouncilStageDisplayLabel(scStage) : '';
                  const isCas = (s.court && (s.court.includes('نقض') || s.court.includes('الإدارية العليا'))) || (c && c.degree === 'نقض' && !isExp && !isDet);
                  const isApp = (s.court && (s.court.includes('استئناف') || s.court.includes('مستأنف') || s.court.includes('ثاني درجة'))) || (c && c.degree === 'استئناف' && !isExp && !isDet);

                  let sessionTypeBadge = `<span class="type-badge">⚖️ ${actualType.label}</span>`;
                  if (isExp) {
                    sessionTypeBadge = `<span class="type-badge expert">🔍 ${actualType.label}</span>`;
                  } else if (isDet) {
                    sessionTypeBadge = `<span class="type-badge detention">🔒 ${actualType.label}</span>`;
                  } else if (scTrack === 'commissioners') {
                    sessionTypeBadge = `<span class="type-badge" style="background:#f0fdfa;color:#115e59;border-color:#99f6e4;">⚖️ جلسة هيئة مفوضي الدولة (${scStageLabel})</span>`;
                  } else if (scTrack === 'court') {
                    sessionTypeBadge = `<span class="type-badge" style="background:#f0f9ff;color:#075985;border-color:#bae6fd;">🏛️ جلسة المحكمة (${scStageLabel})</span>`;
                  } else if (s.sessionType) {
                    sessionTypeBadge = `<span class="type-badge">⚖️ ${actualType.label}</span>`;
                  } else if (isCas) {
                    sessionTypeBadge = `<span class="type-badge cassation">🏛️ ${isStateCouncil ? 'أمام المحكمة الإدارية العليا' : 'جلسة طعن بالنقض'}</span>`;
                  } else if (isApp) {
                    sessionTypeBadge = `<span class="type-badge appeal">📜 ${isStateCouncil ? 'أمام محكمة القضاء الإداري' : 'جلسة استئناف'}</span>`;
                  }

                  // 1. First Instance Details
                  const firstNum = c?.caseNumberFirstInstance || (isStateCouncil ? '' : s.caseNumber) || 'غير مسجل';
                  const firstYear = c?.caseYearFirstInstance || (isStateCouncil ? '' : s.caseYear) || '';
                  const firstCourt = c?.courtFirstInstance || (c && !c.caseNumberSecondInstance && !c.cassationNumber ? c.court : '') || (isStateCouncil ? 'المحاكم الإدارية' : (s.court || 'المحكمة المختصة'));
                  const firstCircuit = c?.circuitFirstInstance || (c && !c.caseNumberSecondInstance && !c.cassationNumber ? c.circuit : '') || (isStateCouncil ? 'غير محدد' : (s.circuit || 'الدائرة المختصة'));

                  // 2. Appeal / Second Instance Details (if exists)
                  const hasAppeal = !!(c?.caseNumberSecondInstance || c?.caseYearSecondInstance || c?.courtSecondInstance || (s.court && (s.court.includes('استئناف') || s.court.includes('مستأنف') || s.court.includes('القضاء الإداري'))));
                  const appealNum = c?.caseNumberSecondInstance || (s.court?.includes('استئناف') || s.court?.includes('القضاء الإداري') ? s.caseNumber : '');
                  const appealYear = c?.caseYearSecondInstance || (s.court?.includes('استئناف') || s.court?.includes('القضاء الإداري') ? s.caseYear : '');
                  const appealCourt = c?.courtSecondInstance || (s.court?.includes('استئناف') || s.court?.includes('القضاء الإداري') ? s.court : (isStateCouncil ? 'محكمة القضاء الإداري' : 'محكمة الاستئناف'));
                  const appealCircuit = c?.circuitSecondInstance || (s.court?.includes('استئناف') || s.court?.includes('القضاء الإداري') ? s.circuit : '');

                  // 3. Cassation / Supreme Administrative Court Details (if exists)
                  const hasCassation = !!(c?.cassationNumber || c?.cassationYear || c?.courtCassation || (s.court && (s.court.includes('نقض') || s.court.includes('الإدارية العليا'))));
                  const cassationNum = c?.cassationNumber || (s.court?.includes('نقض') || s.court?.includes('الإدارية العليا') ? s.caseNumber : '');
                  const cassationYear = c?.cassationYear || (s.court?.includes('نقض') || s.court?.includes('الإدارية العليا') ? s.caseYear : '');
                  const cassationCourt = c?.courtCassation || (s.court?.includes('نقض') || s.court?.includes('الإدارية العليا') ? s.court : (isStateCouncil ? 'المحكمة الإدارية العليا' : 'محكمة النقض'));
                  const cassationCircuit = c?.circuitCassation || (s.court?.includes('نقض') || s.court?.includes('الإدارية العليا') ? s.circuit : '');

                  // 4. Investigation Details (حصرياً عند تفعيل مرحلة التحقيق)
                  const hasInvestigation = !!c?.isInvestigationActive;
                  const invNum = c?.investigationNumber || '';
                  const invYear = c?.investigationYear || '';
                  const invAuth = s.detentionAuthority || c?.investigationAuthority || '';

                  // 5. Expert Referral Details (if exists)
                  const hasExpertInfo = isExp || !!(c?.isReferredToExperts || c?.expertReferral?.isReferred);
                  const expertOffice = c?.expertReferral?.expertOffice || (isExp ? s.court : '');
                  const expertName = c?.expertReferral?.expertName || '';
                  const expertPhone = c?.expertReferral?.expertPhone || '';

                  // 6. Clients List
                  const mainClientName = s.clientName || c?.clientName || 'غير محدد';
                  const mainClientRole = (c?.clientsList && c.clientsList.length > 0 ? c.clientsList[0]?.role : '') || 'الموكل';
                  const extraClients = (c?.clientsList || []).filter(cl => cl && cl.name && cl.name.trim() !== mainClientName.trim());

                  // 7. Opponents List (All opponents)
                  const mainOpponentName = s.opponentName || c?.opponent?.name || 'غير محدد';
                  const mainOpponentRole = c?.opponent?.role || 'الخصم';
                  const mainOpponentLawyer = c?.opponent?.lawyer || '';
                  const mainOpponentLawyerPhone = c?.opponent?.lawyerPhone || '';
                  const mainOpponentPhone = c?.opponent?.phone || '';
                  const extraOpponents = (c?.opponentsList || []).filter(op => op && op.name && op.name.trim() !== mainOpponentName.trim());

                  // Formatted Date and Time
                  const sessionFullDate = formatArabicDateWithDay(s.date);

                  return `
                    <div class="session-strip ${stripColorClass}">
                      <!-- Header Row of Strip -->
                      <div class="strip-header">
                        <div class="strip-header-right">
                          <span class="seq-badge">#${idx + 1}</span>
                          <span class="date-badge">📅 ${sessionFullDate} &nbsp;|&nbsp; ⏰ الساعة ${formatSessionTimeDisplay(s.time) || s.time || '09:00 ص'}</span>
                          ${sessionTypeBadge}
                          ${c?.type ? `<span class="type-badge" style="background:#e2e8f0;color:#0f172a;border-color:#cbd5e1;">📁 نوع الدعوى: ${c.type}</span>` : ''}
                        </div>
                        <div>
                          <span class="lawyer-badge">👤 المحامي المكلف: <strong>${s.assignedLawyerName || 'غير محدد'}</strong></span>
                        </div>
                      </div>

                      <!-- Strip Body: 2 Balanced Columns -->
                      <div class="strip-body">
                        <!-- Right Column: Case Litigation Stages & Courts -->
                        <div class="info-card">
                          <div class="card-title">
                            <span>${isStateCouncil ? '🏛️ بيانات القيد وتصنيف المحاكم' : '🏛️ بيانات القيد ومراحل التقاضي'}</span>
                            ${c?.officeFileNo ? `<span style="color:#b45309;font-size:12.5px;font-weight:900;">ملف مكتب: ${c.officeFileNo}</span>` : ''}
                          </div>

                          <!-- First Instance / Administrative Courts Block -->
                          <div class="data-row">
                            <span class="data-label"><span class="stage-tag stage-tag-first">${isStateCouncil ? 'أمام المحاكم الإدارية' : 'أول درجة'}</span></span>
                            <span class="data-value highlight-case">${firstNum === 'غير مسجل' ? 'غير مسجل' : `رقم ${firstNum}`}${firstYear ? ` لسنة ${firstYear}` : ''}</span>
                          </div>
                          <div class="data-row" style="margin-bottom: 6px;">
                            <span class="data-label" style="font-size:12px;color:#64748b;">المحكمة والدائرة:</span>
                            <span class="data-value" style="font-size:12.5px;color:#334155;">${firstCourt} - الدائرة: ${firstCircuit}</span>
                          </div>

                          <!-- Appeal / Administrative Justice Court Block (if exists) -->
                          ${hasAppeal ? `
                            <div class="data-row" style="border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                              <span class="data-label"><span class="stage-tag stage-tag-appeal">${isStateCouncil ? 'أمام محكمة القضاء الإداري' : 'الاستئناف'}</span></span>
                              <span class="data-value highlight-case" style="color:#92400e;">${appealNum ? `رقم ${appealNum}` : (isStateCouncil ? 'قيد القضاء الإداري' : 'قيد الاستئناف')}${appealYear ? ` لسنة ${appealYear}` : ''}</span>
                            </div>
                            <div class="data-row" style="margin-bottom: 6px;">
                              <span class="data-label" style="font-size:12px;color:#64748b;">المحكمة والدائرة:</span>
                              <span class="data-value" style="font-size:12.5px;color:#334155;">${appealCourt} - الدائرة: ${appealCircuit || 'غير محدد'}</span>
                            </div>
                          ` : ''}

                          <!-- Cassation / Supreme Administrative Court Block (if exists) -->
                          ${hasCassation ? `
                            <div class="data-row" style="border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                              <span class="data-label"><span class="stage-tag stage-tag-cassation">${isStateCouncil ? 'أمام المحكمة الإدارية العليا' : 'النقض'}</span></span>
                              <span class="data-value highlight-case" style="color:#6b21a8;">${cassationNum ? `طعن رقم ${cassationNum}` : 'قيد الطعن'}${cassationYear ? ` لسنة ${cassationYear}` : ''}</span>
                            </div>
                            <div class="data-row" style="margin-bottom: 6px;">
                              <span class="data-label" style="font-size:12px;color:#64748b;">المحكمة والدائرة:</span>
                              <span class="data-value" style="font-size:12.5px;color:#334155;">${cassationCourt} - الدائرة: ${cassationCircuit || 'غير محدد'}</span>
                            </div>
                          ` : ''}

                          <!-- Investigation Block (if exists) -->
                          ${hasInvestigation ? `
                            <div class="data-row" style="border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                              <span class="data-label"><span class="stage-tag stage-tag-first">التحقيق</span></span>
                              <span class="data-value" style="color:#991b1b;font-weight:bold;">محضر رقم ${invNum || 'غير مسجل'} لسنة ${invYear || ''} (${invAuth || 'النيابة العامة'})</span>
                            </div>
                          ` : ''}

                          <!-- Expert Block (if exists) -->
                          ${hasExpertInfo ? `
                            <div class="data-row" style="border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                              <span class="data-label"><span class="stage-tag stage-tag-expert">مكتب الخبراء</span></span>
                              <span class="data-value" style="color:#3730a3;font-weight:bold;">${expertOffice || 'مكتب الخبراء المختص'} ${expertName ? `(الخبير: ${expertName}${expertPhone ? ' - هاتف: ' + expertPhone : ''})` : ''}</span>
                            </div>
                          ` : ''}

                          <!-- Current Hearing Location -->
                          <div class="data-row" style="border-top: 1.5px solid #cbd5e1; padding-top: 6px; margin-top: 6px;">
                            <span class="data-label" style="color:#0f172a;font-weight:900;">📍 مقر الجلسة:</span>
                            <span class="data-value" style="color:#0f172a;font-weight:800;">${s.court} &nbsp;|&nbsp; الدائرة: ${s.circuit || 'الرئيسية'}${s.venue ? ` &nbsp;|&nbsp; مقر الانعقاد: ${s.venue}` : ''}</span>
                          </div>
                        </div>

                        <!-- Left Column: Parties (Clients & All Opponents) -->
                        <div class="info-card">
                          <div class="card-title">
                            <span>👥 أطراف الدعوى والخصوم</span>
                          </div>

                          <!-- Clients Section -->
                          <div class="data-row">
                            <span class="data-label" style="color:#065f46;">👤 الموكل(ون):</span>
                            <div class="data-value">
                              <span style="font-weight:900;color:#065f46;">${mainClientName}</span> 
                              ${mainClientRole ? `<small style="color:#047857;">(${mainClientRole})</small>` : ''}
                              ${extraClients.length > 0 ? `
                                <div style="font-size:12.5px;color:#047857;margin-top:2px;">
                                  ${extraClients.map(ec => `+ ${ec?.name || ''} ${ec?.role ? '(' + ec.role + ')' : ''}`).join(' ، ')}
                                </div>
                              ` : ''}
                            </div>
                          </div>

                          <!-- Opponents Section (All Opponents with Lawyers) -->
                          <div class="data-row" style="border-top: 1px dashed #cbd5e1; padding-top: 6px; margin-top: 6px;">
                            <span class="data-label" style="color:#991b1b;">⚖️ الخصوم:</span>
                            <div class="data-value">
                              <span style="font-weight:900;color:#991b1b;">${mainOpponentName}</span> 
                              ${mainOpponentRole ? `<small style="color:#b91c1c;">(${mainOpponentRole})</small>` : ''}
                              ${mainOpponentLawyer ? `
                                <div style="font-size:12.5px;color:#7f1d1d;margin-top:2px;">
                                  محامي الخصم: <strong>${mainOpponentLawyer}</strong> ${mainOpponentLawyerPhone ? `(هاتف: ${mainOpponentLawyerPhone})` : ''}
                                </div>
                              ` : ''}
                              ${mainOpponentPhone ? `<div style="font-size:12px;color:#7f1d1d;">هاتف الخصم: ${mainOpponentPhone}</div>` : ''}

                              <!-- Extra Opponents -->
                              ${extraOpponents.length > 0 ? `
                                <div style="font-size:12.5px;color:#991b1b;margin-top:4px;border-top:1px dotted #fca5a5;padding-top:2px;">
                                  ${extraOpponents.map(eop => `
                                    <div>+ <strong>${eop?.name || ''}</strong> ${eop?.role ? '(' + eop.role + ')' : ''} ${eop?.lawyer ? `- محاميه: ${eop.lawyer}` : ''}</div>
                                  `).join('')}
                                </div>
                              ` : ''}
                            </div>
                          </div>
                        </div>
                      </div>

                      <!-- Bottom Full-Width Details: Subject, Requests, Decisions & Notes -->
                      <div class="strip-footer">
                        <div class="subject-box">
                          <div style="font-weight:800;color:#0f172a;margin-bottom:2px;">
                            🎯 موضوع الجلسة والطلبات المحددة:
                          </div>
                          <div style="font-weight:700;color:#1e293b;line-height:1.4;">
                            ${s.subject || 'حضور ومرافعة وتقديم مذكرات ومستندات'}
                          </div>
                          ${s.requirements ? `
                            <div style="font-size:12.5px;color:#b45309;font-weight:700;margin-top:3px;">
                              📌 المطلوب بالجلسة: ${s.requirements}
                            </div>
                          ` : ''}
                        </div>

                        ${s.decision ? `
                          <div class="decision-box">
                            <div><strong>⚖️ القرار الصادر بالجلسة:</strong> ${s.decision}</div>
                            ${s.nextHearingDate ? `<div style="margin-top:3px;font-size:13px;color:#065f46;"><strong>📅 تأجلت لجلسة:</strong> ${formatArabicDateWithDay(s.nextHearingDate)} (${s.nextHearingDate})</div>` : ''}
                          </div>
                        ` : ''}

                        ${s.notes && s.notes !== s.subject ? `
                          <div style="font-size:12.5px;color:#475569;font-weight:600;padding:2px 4px;">
                            📝 ملاحظات: ${s.notes}
                          </div>
                        ` : ''}
                      </div>
                    </div>
                  `;
                }).join('')
              }
            </div>

            <script>
              window.onload = function() {
                // Auto trigger print dialogue
                setTimeout(function() {
                  window.print();
                }, 350);
              };
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();
    }
  };

  const renderSessionStatusAndActions = (session: HearingSession) => {
    const parentCase = cases.find(c => c.id === session.caseId);
    const isDet = isDetentionSession(session, parentCase, cases);
    const sessNormDate = normalizeHearingDate(session.date) || session.date;
    const isToday = sessNormDate === todayStr;
    const isPast = sessNormDate < todayStr;
    const isFuture = sessNormDate > todayStr;
    const hasDecision = !!session.decision && session.decision.trim() !== '';

    // جلسات تجديد الحبس: القرار لا يُعتبر مسجلاً إلا بوجود نص القرار الفعلي، ولا يُستعرض القرار قبل تسجيله
    const isDecisionRecorded = isDet
      ? hasDecision
      : (hasDecision || session.status === 'completed');
    const isPostponed = isDet
      ? (hasDecision && !!session.nextHearingDate)
      : (session.status === 'postponed' || (session.decision && session.nextHearingDate));

    const sIsExp = isExpertSession(session);
    const sScTrack = !isDet && !sIsExp ? getStateCouncilTrackKind(session, parentCase) : undefined;
    const sScStage = sScTrack ? (getStateCouncilStageKind(session, parentCase) || 'first') : undefined;
    const hasRecordedDecisionOnSameDate = !isDet && !isDecisionRecorded && sessions.some(
      s => s.id !== session.id &&
        s.caseId === session.caseId &&
        (normalizeHearingDate(s.date) || s.date) === sessNormDate &&
        isExpertSession(s) === sIsExp &&
        getStateCouncilTrackKind(s, parentCase) === sScTrack &&
        (!sScTrack || (getStateCouncilStageKind(s, parentCase) || 'first') === sScStage) &&
        ((!!s.decision && s.decision.trim() !== '') || s.status === 'completed')
    );

    // Status Badge
    let statusBadge = null;
    if (isDecisionRecorded) {
      statusBadge = (
        <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200/90 px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-3xs">
          <span className="w-5 h-5 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          </span>
          <span>تم تسجيل القرار</span>
        </span>
      );
    } else if (isPostponed) {
      statusBadge = (
        <span className="text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-3xs">
          <span className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center shrink-0">
            <Clock className="w-3.5 h-3.5 text-slate-600" />
          </span>
          <span>جلسة مؤجلة</span>
        </span>
      );
    } else if (isToday) {
      statusBadge = (
        <span className="text-xs font-black text-amber-950 bg-amber-100 border border-amber-300 px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-2xs">
          <span className="w-5 h-5 rounded-full bg-amber-200 flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-amber-800 animate-spin-slow" />
          </span>
          <span>الجلسة اليوم</span>
        </span>
      );
    } else if (isFuture) {
      statusBadge = (
        <span className="text-xs font-bold text-blue-800 bg-blue-50 border border-blue-200/80 px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-3xs">
          <span className="w-5 h-5 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
            <CalendarIcon className="w-3.5 h-3.5 text-blue-600" />
          </span>
          <span>جلسة قادمة</span>
        </span>
      );
    } else if (isPast) {
      statusBadge = (
        <span className="text-xs font-bold text-rose-800 bg-rose-50 border border-rose-200/80 px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-3xs">
          <span className="w-5 h-5 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
            <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
          </span>
          <span>جلسة سابقة (بانتظار القرار)</span>
        </span>
      );
    }

    // Buttons/Actions
    return (
      <div className="shrink-0 flex flex-wrap items-center gap-2">
        {/* 1. Status Badge */}
        {statusBadge}

        {/* 2. Edit button */}
        {currentUser?.permissions?.editSession && (
          <button
            onClick={() => handleOpenEditSession(session)}
            className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs py-2 px-3 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-3xs active:scale-95 border border-slate-200/80"
            title={isDecisionRecorded ? "تعديل قرار الجلسة والمنطوق" : "تعديل تفاصيل الجلسة يدوياً"}
          >
            <span className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
              isDecisionRecorded ? 'bg-amber-200 text-amber-900' : 'bg-white'
            }`}>
              <Edit className="w-3 h-3 text-slate-600" />
            </span>
            <span>{isDecisionRecorded ? 'تعديل القرار' : 'تعديل'}</span>
          </button>
        )}

        {/* 3. Record or View Decision Button */}
        {(() => {
          if (isDet) {
            if (isFuture) {
              return (
                <span 
                  className="text-xs text-slate-500 font-bold bg-slate-100/80 border border-slate-200 px-3 py-1.5 rounded-xl flex items-center gap-1"
                  title="تسجيل القرار متاح فقط في يوم انعقاد الجلسة أو بعدها"
                >
                  <span className="text-slate-400">⏳</span>
                  <span>لم يحن موعد الجلسة</span>
                </span>
              );
            }

            if (hasDecision) {
              return (
                <button
                  onClick={() => handleOpenOutcome(session)}
                  className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-xs py-2 px-3.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-3xs active:scale-95"
                  title="استعراض قرار الجلسة (للعرض فقط)"
                >
                  <span className="w-4 h-4 rounded-full bg-emerald-200/80 flex items-center justify-center shrink-0">
                    <FileText className="w-3 h-3 text-emerald-800" />
                  </span>
                  <span>استعراض القرار</span>
                </button>
              );
            }

            return currentUser?.permissions?.recordSessionDecision ? (
              <button
                onClick={() => handleOpenOutcome(session)}
                className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs py-2 px-3.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
              >
                <span className="w-4 h-4 rounded-full bg-amber-400/80 flex items-center justify-center shrink-0">
                  <Gavel className="w-3 h-3 text-slate-950" />
                </span>
                <span>تسجيل القرار</span>
              </button>
            ) : (
              <span className="text-xs text-rose-800 font-bold bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl flex items-center gap-1">
                <span>بانتظار تسجيل القرار</span>
              </span>
            );
          }

          if (isDecisionRecorded) {
            return (
              <button
                onClick={() => handleOpenOutcome(session)}
                className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-xs py-2 px-3.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-3xs active:scale-95"
                title="عرض واستعراض قرار الجلسة (للعرض فقط)"
              >
                <span className="w-4 h-4 rounded-full bg-emerald-200/80 flex items-center justify-center shrink-0">
                  <FileText className="w-3 h-3 text-emerald-800" />
                </span>
                <span>استعراض القرار</span>
              </button>
            );
          } else if (hasRecordedDecisionOnSameDate) {
            return (
              <span className="text-xs text-amber-900 font-bold bg-amber-50 border border-amber-300/80 px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-3xs">
                <span>⚠️ تم تسجيل قرار اليوم هذه القضية</span>
              </span>
            );
          } else if (isToday || isPast) {
            return currentUser?.permissions?.recordSessionDecision ? (
              <button
                onClick={() => handleOpenOutcome(session)}
                className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs py-2 px-3.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
              >
                <span className="w-4 h-4 rounded-full bg-amber-400/80 flex items-center justify-center shrink-0">
                  <Gavel className="w-3 h-3 text-slate-950" />
                </span>
                <span>تسجيل القرار</span>
              </button>
            ) : null;
          } else {
            return (
              <span 
                className="text-xs text-slate-500 font-bold bg-slate-100/80 border border-slate-200 px-3 py-1.5 rounded-xl flex items-center gap-1"
                title="تسجيل القرار متاح فقط في يوم انعقاد الجلسة أو بعدها"
              >
                <span className="text-slate-400">⏳</span>
                <span>لم يحن موعد الجلسة</span>
              </span>
            );
          }
        })()}

        {/* 4. Delete Session Button */}
        {currentUser?.permissions?.deleteSession !== false && (
          <button
            type="button"
            onClick={() => setPendingDeleteSession(session)}
            className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/90 font-bold text-xs py-2 px-3 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-3xs active:scale-95"
            title="حذف الجلسة نهائياً من الأجندة"
          >
            <span className="w-4 h-4 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
              <Trash2 className="w-3 h-3 text-rose-600" />
            </span>
            <span>حذف</span>
          </button>
        )}
      </div>
    );
  };

  // Helper styles and renderer for distinct Agenda Follow-up Ticket cards
  const getTicketStatusMeta = (status: AgendaTicketStatus) => {
    if (status === 'تم التنفيذ') {
      return {
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        cardAccent: 'bg-emerald-50/30 border-emerald-200 hover:border-emerald-300'
      };
    }
    if (status === 'تم الإلغاء') {
      return {
        badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
        cardAccent: 'bg-rose-50/25 border-rose-200 opacity-85'
      };
    }
    return {
      badgeClass: 'bg-teal-50 text-teal-900 border-teal-200',
      cardAccent: 'bg-white border-teal-200 hover:border-teal-400'
    };
  };

  const getTicketProcedurePillClass = (procedureType: AgendaTicket['procedureType']) => {
    if (procedureType === 'طلب') return 'bg-sky-50 text-sky-900 border-sky-200';
    if (procedureType === 'إعلان') return 'bg-violet-50 text-violet-900 border-violet-200';
    return 'bg-orange-50 text-orange-900 border-orange-200';
  };

  const renderAgendaTicketsSection = (
    ticketsList: AgendaTicket[],
    sectionHeading: string,
    emptyMessage: string
  ) => {
    return (
      <div className="bg-teal-50/35 border border-teal-200 rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-teal-200/80 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <BookmarkCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-sm font-black text-teal-950">
                  تذاكر المتابعة
                </h4>
                <span className="text-[11px] font-mono tabular-nums font-black text-teal-800 bg-teal-100 border border-teal-200 px-2 py-0.5 rounded-md">
                  {toAr(ticketsList.length)}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-teal-800/85 mt-0.5">{sectionHeading}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'قيد المتابعة', label: 'قيد المتابعة' },
                { id: 'تم التنفيذ', label: 'تم التنفيذ' },
                { id: 'تم الإلغاء', label: 'تم الإلغاء' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTicketStatusFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg border text-[10px] font-black transition-colors cursor-pointer ${
                  ticketStatusFilter === opt.id
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-teal-900 border-teal-200 hover:bg-teal-100/70'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {ticketsList.length === 0 ? (
          <div className="text-center py-8 px-4 bg-white border border-dashed border-teal-200 rounded-xl text-xs text-teal-800/80 font-bold">
            {emptyMessage}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {ticketsList.map((ticket) => {
              const statusMeta = getTicketStatusMeta(ticket.status);
              const linkedRecord = requestsNoticesById.get(ticket.recordId);
              const linkLabel =
                ticket.linkedEntityType === 'case'
                  ? 'قضية'
                  : ticket.linkedEntityType === 'client'
                  ? 'موكل'
                  : ticket.linkedEntityType === 'company'
                  ? 'شركة'
                  : '';
              return (
                <div
                  key={ticket.id}
                  onClick={() => handleOpenTicketDetails(ticket)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenTicketDetails(ticket);
                    }
                  }}
                  className={`rounded-2xl border p-3.5 transition-all cursor-pointer hover:shadow-sm flex flex-col justify-between gap-2.5 ${statusMeta.cardAccent}`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${getTicketProcedurePillClass(
                            ticket.procedureType
                          )}`}
                        >
                          {ticket.procedureType}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums font-black bg-slate-100 text-slate-800 border border-slate-200 px-2 py-0.5 rounded-md">
                          رقم {linkedRecord?.referenceNumber || ticket.referenceNumber}
                        </span>
                      </div>

                      <span
                        className={`text-[10px] font-black px-2.5 py-0.5 rounded-md border shrink-0 ${statusMeta.badgeClass}`}
                      >
                        {ticket.status}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h5 className="text-xs sm:text-sm font-black text-slate-900 leading-snug">
                        {ticket.title}
                      </h5>
                      {ticket.followUpDetails && (
                        <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                          {ticket.followUpDetails}
                        </p>
                      )}

                      {/* نتيجة المتابعة والملاحظات بوضوح في أجندة اليوم */}
                      {ticket.procedureType === 'طلب' ? (
                        (ticket.workCompleted || ticket.followUpNotes) && (
                          <div className="space-y-1 pt-1">
                            {ticket.workCompleted && (
                              <div className="bg-sky-50/80 border border-sky-200 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-800">
                                <span className="font-black text-sky-900">ما تم إنجازه: </span>
                                <span className="line-clamp-2">{ticket.workCompleted}</span>
                              </div>
                            )}
                            {ticket.followUpNotes && (
                              <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] text-slate-700">
                                <span className="font-black text-slate-800">ملاحظات: </span>
                                <span className="line-clamp-1">{ticket.followUpNotes}</span>
                              </div>
                            )}
                          </div>
                        )
                      ) : (
                        (ticket.receiptStatus || ticket.announcementResult || ticket.followUpNotes) && (
                          <div className="space-y-1.5 pt-1">
                            {(ticket.receiptStatus || ticket.announcementResult) && (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {ticket.receiptStatus && (
                                  <span
                                    className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${
                                      ticket.receiptStatus === 'تم الاستلام'
                                        ? 'bg-sky-50 text-sky-800 border-sky-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    الاستلام: {ticket.receiptStatus}
                                  </span>
                                )}
                                {ticket.receiptStatus === 'تم الاستلام' && (
                                  <span
                                    className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${
                                      ticket.announcementResult === 'تم الإعلان'
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : ticket.announcementResult === 'لم يتم الإعلان'
                                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    الإعلان: {ticket.announcementResult || 'لم تُحدد النتيجة بعد'}
                                  </span>
                                )}
                              </div>
                            )}
                            {ticket.followUpNotes && (
                              <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] text-slate-700">
                                <span className="font-black text-slate-800">ملاحظات: </span>
                                <span className="line-clamp-2">{ticket.followUpNotes}</span>
                              </div>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="font-mono tabular-nums font-black text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md">
                        {ticket.followUpDate}
                      </span>
                      {(linkedRecord?.linkedEntityName || ticket.linkedEntityName) && (
                        <span className="text-slate-700 font-bold truncate max-w-[230px]">
                          {linkLabel ? `${linkLabel}: ` : ''}
                          {linkedRecord?.linkedEntityName || ticket.linkedEntityName}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenLinkedRequestNotice) {
                            onOpenLinkedRequestNotice(ticket.recordId, ticket.procedureType);
                          } else {
                            onNavigateToTab?.('requests');
                          }
                        }}
                        className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[10px] font-black inline-flex items-center gap-1 cursor-pointer transition-colors shadow-3xs"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span>
                          {ticket.procedureType === 'طلب'
                            ? 'فتح الطلب'
                            : ticket.procedureType === 'إعلان'
                            ? 'فتح الإعلان'
                            : 'فتح الإنذار'}
                        </span>
                      </button>

                      <span className="text-[10px] font-black text-teal-700 inline-flex items-center gap-1 shrink-0">
                        <Eye className="w-3 h-3" />
                        <span>التذكرة</span>
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // Helper renderer for Independent Category: «التذاكر» (Service & Booking Tickets synced in real time)
  const handleJumpToOriginalServiceTicket = (ticketId: string) => {
    if (!ticketId) return;
    setSelectedServiceTicketId(null);
    if (onOpenOriginalServiceTicket) {
      onOpenOriginalServiceTicket(ticketId);
    } else {
      onNavigateToTab?.('requests');
    }
  };

  const handleCardServiceTicketStatusChange = async (
    ticket: ServiceTicket,
    nextStatus: 'قيد التنفيذ' | 'تم التنفيذ'
  ) => {
    if (!onSaveServiceTicket || cardSavingServiceTicketId === ticket.id) return;
    setCardServiceTicketNotice(null);
    setCardPostponingServiceTicketId((prev) => (prev === ticket.id ? null : prev));
    setCardSavingServiceTicketId(ticket.id);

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

      const saved = await onSaveServiceTicket(updatedPayload, true);
      setCardServiceTicketNotice({
        ticketId: ticket.id,
        type: 'success',
        message:
          nextStatus === 'تم التنفيذ'
            ? `تم التنفيذ بتاريخ (${saved.executedDate || getTodayDateString()}) وحفظه فوراً.`
            : 'تم تحديث الحالة إلى «قيد التنفيذ».'
      });
    } catch (err: any) {
      setCardServiceTicketNotice({
        ticketId: ticket.id,
        type: 'error',
        message: err?.message || 'تعذر حفظ حالة التذكرة في قاعدة البيانات.'
      });
    } finally {
      setCardSavingServiceTicketId(null);
    }
  };

  const handleOpenCardPostponePicker = (ticket: ServiceTicket) => {
    const baseDate = normalizeServiceTicketDate(ticket.executionDate) || getTodayDateString();
    setCardServiceTicketNotice(null);
    setCardPostponeDate(baseDate);
    setCardPostponingServiceTicketId(ticket.id);
    setTimeout(() => {
      const el = cardPostponeDateRefs.current[ticket.id];
      if (!el) return;
      try {
        el.showPicker?.();
      } catch {
        el.focus();
      }
    }, 60);
  };

  const handleConfirmCardPostpone = async (ticket: ServiceTicket) => {
    if (!onSaveServiceTicket || cardSavingServiceTicketId === ticket.id) return;
    const cleanDate = normalizeServiceTicketDate(cardPostponeDate);
    if (!cleanDate) {
      setCardServiceTicketNotice({
        ticketId: ticket.id,
        type: 'error',
        message: 'يرجى تحديد الموعد الجديد للتنفيذ أولاً.'
      });
      return;
    }

    setCardServiceTicketNotice(null);
    setCardSavingServiceTicketId(ticket.id);
    try {
      const updatedPayload = buildPostponedServiceTicketUpdate(ticket, {
        newDate: cleanDate,
        actingUser: currentUser
      });
      const saved = await onSaveServiceTicket(updatedPayload, true);
      setCardPostponingServiceTicketId(null);
      setCardServiceTicketNotice({
        ticketId: ticket.id,
        type: 'success',
        message: `تم التأجيل إلى (${saved.executionDate}) مع حفظ الموعد السابق في السجل.`
      });
    } catch (err: any) {
      setCardServiceTicketNotice({
        ticketId: ticket.id,
        type: 'error',
        message: err?.message || 'تعذر حفظ موعد التأجيل الجديد.'
      });
    } finally {
      setCardSavingServiceTicketId(null);
    }
  };

  const renderServiceTicketsSection = (
    ticketsList: ServiceTicket[],
    sectionHeading: string,
    emptyMessage: string
  ) => {
    return (
      <div className="bg-sky-50/40 border border-sky-200 rounded-2xl p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-sky-200/80 pb-3">
          <div className="flex items-center gap-2.5 cases-preserve-gap">
            <div className="w-9 h-9 rounded-xl bg-sky-700 text-white flex items-center justify-center shrink-0">
              <Ticket className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-sm font-black text-sky-950">
                  التذاكر
                </h4>
                <span className="text-[11px] font-mono tabular-nums font-black text-sky-900 bg-sky-100 border border-sky-200 px-2 py-0.5 rounded-md">
                  {toAr(ticketsList.length)}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-sky-900/80 mt-0.5">{sectionHeading}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'جديدة', label: 'جديدة' },
                { id: 'قيد التنفيذ', label: 'قيد التنفيذ' },
                { id: 'تم الحجز', label: 'تم الحجز' },
                { id: 'تم التنفيذ', label: 'تم التنفيذ' },
                { id: 'تم التأجيل', label: 'تم التأجيل' },
                { id: 'ملغاة', label: 'ملغاة' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setServiceTicketStatusFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg border text-[10px] font-black transition-colors cursor-pointer ${
                  serviceTicketStatusFilter === opt.id
                    ? 're-dark-btn bg-sky-700 text-white border-sky-700'
                    : 'bg-white text-sky-950 border-sky-200 hover:bg-sky-100/70'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {ticketsList.length === 0 ? (
          <div className="text-center py-8 px-4 bg-white border border-dashed border-sky-200 rounded-xl text-xs text-sky-900/80 font-bold">
            {emptyMessage}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {ticketsList.map((ticket) => {
              const statusMeta = getServiceTicketAgendaStatusMeta(ticket.status);
              const formattedTime = formatServiceTicketTimeAr(ticket.executionTime);
              const normDate = normalizeServiceTicketDate(ticket.executionDate);
              const attachmentsCount = Array.isArray(ticket.attachments) ? ticket.attachments.length : 0;
              const postponementCount = Array.isArray(ticket.postponementHistory)
                ? ticket.postponementHistory.length
                : 0;
              const isSavingThisCard = cardSavingServiceTicketId === ticket.id;
              const isPostponingThisCard = cardPostponingServiceTicketId === ticket.id;
              const cardNotice =
                cardServiceTicketNotice?.ticketId === ticket.id ? cardServiceTicketNotice : null;
              const linkedCaseObj =
                ticket.linkedEntityType === 'case' && ticket.linkedEntityId
                  ? cases.find((c) => c.id === ticket.linkedEntityId) || null
                  : null;
              const linkLabel =
                ticket.linkedEntityType === 'case'
                  ? 'القضية المرتبطة'
                  : ticket.linkedEntityType === 'client'
                  ? 'الموكل المرتبط'
                  : ticket.linkedEntityType === 'company'
                  ? 'الشركة المرتبطة'
                  : '';

              return (
                <div
                  key={ticket.id}
                  onClick={() => setSelectedServiceTicketId(ticket.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedServiceTicketId(ticket.id);
                    }
                  }}
                  className={`rounded-2xl border p-3.5 sm:p-4 transition-all cursor-pointer hover:shadow-md flex flex-col justify-between gap-3 ${statusMeta.cardAccent}`}
                >
                  {/* 1. Identity Header + Task Title */}
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono tabular-nums font-black px-2 py-0.5 rounded-md bg-slate-900 text-amber-300">
                          {ticket.ticketNumber}
                        </span>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md border bg-sky-50 text-sky-900 border-sky-200">
                          {ticket.ticketType || ticket.ticketTypeCategory}
                        </span>
                      </div>

                      <span
                        className={`text-[10px] font-black px-2.5 py-0.5 rounded-md border shrink-0 ${statusMeta.badgeClass}`}
                      >
                        {ticket.status}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h5 className="text-xs sm:text-sm font-black text-slate-950 leading-snug">
                        {ticket.title}
                      </h5>
                      {ticket.details && (
                        <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                          {ticket.details}
                        </p>
                      )}
                    </div>

                    {/* 2. Date & Linked Case Summary Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div className="bg-sky-50/80 border border-sky-200/90 rounded-xl px-2.5 py-2 space-y-0.5">
                        <span className="text-[10px] font-bold text-sky-900/80 block">
                          موعد التنفيذ المجدول
                        </span>
                        <div className="font-mono tabular-nums font-black text-sky-950 flex items-center gap-1 cases-preserve-gap">
                          <CalendarIcon className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                          <span>{normDate || 'غير محدد'}</span>
                          {formattedTime ? <span>• {formattedTime}</span> : null}
                        </div>
                        {ticket.status === 'تم التنفيذ' && ticket.executedDate && (
                          <div className="text-[10px] font-mono font-black text-emerald-700">
                            نُفّذ في: {ticket.executedDate}
                          </div>
                        )}
                        {(ticket.previousExecutionDate || postponementCount > 0) && (
                          <div className="text-[10px] font-mono font-bold text-amber-800 flex items-center gap-1 cases-preserve-gap">
                            <History className="w-3 h-3 shrink-0" />
                            <span>
                              الموعد السابق: {ticket.previousExecutionDate || '—'}
                              {postponementCount > 1 ? ` (${toAr(postponementCount)})` : ''}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 space-y-0.5">
                        <span className="text-[10px] font-bold text-slate-500 block">
                          {linkLabel || 'الارتباط'}
                        </span>
                        {ticket.linkedEntityType && ticket.linkedEntityId ? (
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0">
                              <span className="font-black text-slate-900 block truncate">
                                {ticket.linkedEntityName}
                              </span>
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
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenCaseFile(linkedCaseObj.id);
                                }}
                                className="re-dark-btn px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-amber-300 rounded-md text-[10px] font-black shrink-0 cursor-pointer"
                              >
                                ملف القضية
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-500 font-semibold block">بدون ارتباط</span>
                        )}
                      </div>
                    </div>

                    {/* 3. Basic Metadata Pills */}
                    {(ticket.competentAuthority || ticket.assigneeName || attachmentsCount > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700">
                        {ticket.competentAuthority && (
                          <span className="inline-flex items-center gap-1 bg-white/95 border border-slate-200 px-2 py-0.5 rounded-md font-bold cases-preserve-gap">
                            <MapPin className="w-3 h-3 text-sky-700 shrink-0" />
                            <span>{ticket.competentAuthority}</span>
                          </span>
                        )}
                        {ticket.assigneeName && (
                          <span className="inline-flex items-center gap-1 bg-white/95 border border-slate-200 px-2 py-0.5 rounded-md font-bold cases-preserve-gap">
                            <UserCheck className="w-3 h-3 text-sky-700 shrink-0" />
                            <span>{ticket.assigneeName}</span>
                          </span>
                        )}
                        {attachmentsCount > 0 && (
                          <span className="inline-flex items-center gap-1 bg-white/95 border border-slate-200 px-2 py-0.5 rounded-md font-bold cases-preserve-gap">
                            <Paperclip className="w-3 h-3 text-amber-600 shrink-0" />
                            <span>{toAr(attachmentsCount)} مرفق</span>
                          </span>
                        )}
                      </div>
                    )}

                    {ticket.notes && (
                      <div className="bg-amber-50/45 border border-amber-200/75 rounded-lg px-2.5 py-1 text-[11px] text-slate-700">
                        <span className="font-black text-amber-900">ملاحظات: </span>
                        <span className="line-clamp-1">{ticket.notes}</span>
                      </div>
                    )}
                  </div>

                  {/* 4. Interactive «حالة التذكرة» Control Field + Inline Calendar Rescheduler */}
                  {onSaveServiceTicket && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                      className="bg-slate-50/90 border border-slate-200/90 rounded-xl p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-slate-800">حالة التذكرة:</span>
                        {isSavingThisCard && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-800">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>جاري الحفظ...</span>
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          disabled={isSavingThisCard}
                          onClick={() => void handleCardServiceTicketStatusChange(ticket, 'قيد التنفيذ')}
                          className={`min-h-[34px] px-2 py-1 rounded-lg border text-[11px] font-black flex items-center justify-center gap-1 cursor-pointer transition-all cases-preserve-gap ${
                            ticket.status === 'قيد التنفيذ'
                              ? 're-dark-btn bg-blue-600 text-white border-blue-600 shadow-3xs'
                              : 'bg-white hover:bg-blue-50 text-blue-950 border-blue-200'
                          }`}
                        >
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>قيد التنفيذ</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSavingThisCard}
                          onClick={() => void handleCardServiceTicketStatusChange(ticket, 'تم التنفيذ')}
                          className={`min-h-[34px] px-2 py-1 rounded-lg border text-[11px] font-black flex items-center justify-center gap-1 cursor-pointer transition-all cases-preserve-gap ${
                            ticket.status === 'تم التنفيذ'
                              ? 're-dark-btn bg-emerald-600 text-white border-emerald-600 shadow-3xs'
                              : 'bg-white hover:bg-emerald-50 text-emerald-950 border-emerald-200'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>تم التنفيذ</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSavingThisCard}
                          onClick={() => handleOpenCardPostponePicker(ticket)}
                          className={`min-h-[34px] px-2 py-1 rounded-lg border text-[11px] font-black flex items-center justify-center gap-1 cursor-pointer transition-all cases-preserve-gap ${
                            isPostponingThisCard || isServiceTicketPostponedStatus(ticket.status)
                              ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-3xs'
                              : 'bg-white hover:bg-amber-50 text-amber-950 border-amber-200'
                          }`}
                        >
                          <CalendarIcon className="w-3 h-3 shrink-0" />
                          <span>تم التأجيل</span>
                        </button>
                      </div>

                      {isPostponingThisCard && (
                        <div className="bg-amber-50 border border-amber-300 rounded-xl p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[11px] font-black text-amber-950 flex items-center gap-1 cases-preserve-gap">
                              <CalendarIcon className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <span>اختر الموعد الجديد للتنفيذ:</span>
                            </span>
                            {normDate && (
                              <span className="text-[10px] font-mono font-bold text-amber-900 bg-white border border-amber-200 px-1.5 py-0.5 rounded">
                                السابق: {normDate}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const el = cardPostponeDateRefs.current[ticket.id];
                                if (!el) return;
                                try {
                                  el.showPicker?.();
                                } catch {
                                  el.focus();
                                }
                              }}
                              title="فتح التقويم"
                              aria-label="أيقونة تقويم تحديد الموعد الجديد"
                              className="min-h-[36px] px-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <CalendarIcon className="w-4 h-4" />
                            </button>
                            <input
                              ref={(el) => {
                                cardPostponeDateRefs.current[ticket.id] = el;
                              }}
                              type="date"
                              value={cardPostponeDate}
                              onChange={(e) => setCardPostponeDate(e.target.value)}
                              aria-label="تاريخ التأجيل الجديد"
                              className="flex-1 min-w-0 min-h-[36px] px-2.5 py-1 bg-white border border-amber-300 rounded-lg text-xs font-mono font-bold text-slate-900"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingThisCard}
                              onClick={() => setCardPostponingServiceTicketId(null)}
                              className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 rounded-lg text-[11px] font-bold cursor-pointer"
                            >
                              إلغاء
                            </button>
                            <button
                              type="button"
                              disabled={isSavingThisCard}
                              onClick={() => void handleConfirmCardPostpone(ticket)}
                              className="re-dark-btn px-3 py-1 bg-slate-900 hover:bg-slate-800 text-amber-300 rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer cases-preserve-gap"
                            >
                              <Save className="w-3 h-3 shrink-0" />
                              <span>حفظ الموعد</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {cardNotice && (
                        <div
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold flex items-center justify-between gap-2 ${
                            cardNotice.type === 'success'
                              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                              : 'bg-rose-50 border border-rose-200 text-rose-900'
                          }`}
                        >
                          <span>{cardNotice.message}</span>
                          <button
                            type="button"
                            onClick={() => setCardServiceTicketNotice(null)}
                            className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 5. Footer Actions */}
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleJumpToOriginalServiceTicket(ticket.id);
                      }}
                      className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[11px] font-black inline-flex items-center gap-1 cursor-pointer transition-colors shadow-3xs cases-preserve-gap"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span>فتح التذكرة الأصلية</span>
                    </button>

                    <span className="text-[11px] font-black text-sky-800 inline-flex items-center gap-1 shrink-0 cases-preserve-gap">
                      <Eye className="w-3.5 h-3.5" />
                      <span>فتح ومتابعة / تعديل التذكرة</span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 animate-fadeIn" dir="rtl">
      
      {/* Visual Header KPI Metric Dashboard Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-4 sm:p-5 text-white shadow-lg border border-slate-800 relative overflow-hidden">
        {/* Subtle decorative glow elements */}
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 right-10 w-64 h-64 bg-blue-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 border-b border-slate-800/80 pb-4 mb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 bg-amber-500/20 border border-amber-500/30 rounded-full flex items-center justify-center text-amber-400 shrink-0 shadow-inner">
                <CalendarIcon className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-black tracking-tight text-white flex items-center gap-2">
                  أجندة رول الجلسات القضائية
                </h2>
                <p className="text-xs text-slate-400 font-medium">
                  متابعة دقيقة لمواعيد الجلسات، القضايا، الرول اليومي، وتسجيل القرارات القضائية فور صدورها
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-stretch lg:self-auto">
            {currentUser.permissions.addSession && (
              <button
                onClick={() => {
                  const activeCases = cases.filter(c => !c.isArchived);
                  if (activeCases.length === 0) {
                    alert('يرجى أولاً إدخال قضايا نشطة لتتمكن من جدولة جلسات لها.');
                    return;
                  }
                  const firstCase = activeCases[0];
                  setSelectedCaseId(firstCase.id);
                  setNewSessionCourt(firstCase.court || '');
                  setNewSessionCircuit(firstCase.circuit || '');
                  setNewSessionDate(todayStr);
                  setNewSessionTime('09:00');
                  setNewSessionSubject('');
                  setNewSessionLawyer('');
                  setShowAddModal(true);
                }}
                className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs py-2.5 px-4 rounded-xl shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer active:scale-98"
              >
                <div className="w-5 h-5 bg-amber-400/80 rounded-full flex items-center justify-center shrink-0">
                  <Plus className="w-3.5 h-3.5 text-slate-950" />
                </div>
                <span>إضافة جلسة للرول</span>
              </button>
            )}
          </div>
        </div>

        {/* KPI Metric Badges */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 relative z-10">
          
          <div 
            onClick={() => setFilterCategory('all')}
            className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
              filterCategory === 'all'
                ? 'bg-amber-500/20 border-amber-400 text-amber-300 ring-1 ring-amber-400/30'
                : 'bg-slate-800/60 border-slate-700/60 hover:bg-slate-800'
            }`}
          >
            <div>
              <span className="text-[10px] text-slate-400 block font-medium">إجمالي الجلسات</span>
              <strong className="text-base sm:text-lg font-black text-white">{toAr(totalSessionsCount)}</strong>
            </div>
            <div className="w-8 h-8 bg-slate-700/50 rounded-full flex items-center justify-center text-slate-300 shrink-0">
              <Layers className="w-4 h-4" />
            </div>
          </div>

          <div 
            onClick={() => setFilterCategory('detention')}
            className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
              filterCategory === 'detention'
                ? 'bg-rose-500/30 border-rose-400 text-rose-200 ring-2 ring-rose-400/40'
                : 'bg-slate-800/60 border-rose-900/40 hover:bg-rose-950/40'
            }`}
          >
            <div>
              <span className="text-[10px] text-rose-300 font-bold block flex items-center gap-1">
                تجديد الحبس 🔒
              </span>
              <strong className="text-base sm:text-lg font-black text-rose-400">{toAr(detentionSessionsCount)}</strong>
            </div>
            <div className="w-8 h-8 bg-rose-500/20 rounded-full flex items-center justify-center text-rose-400 shrink-0">
              <ShieldAlert className="w-4 h-4 animate-pulse" />
            </div>
          </div>

          <div 
            onClick={() => setFilterCategory('expert')}
            className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
              filterCategory === 'expert'
                ? 'bg-indigo-500/30 border-indigo-400 text-indigo-200 ring-2 ring-indigo-400/40'
                : 'bg-slate-800/60 border-indigo-900/40 hover:bg-indigo-950/40'
            }`}
          >
            <div>
              <span className="text-[10px] text-indigo-300 font-bold block">جلسات الخبراء ⚖️</span>
              <strong className="text-base sm:text-lg font-black text-indigo-300">{toAr(expertSessionsCount)}</strong>
            </div>
            <div className="w-8 h-8 bg-indigo-500/20 rounded-full flex items-center justify-center text-indigo-400 shrink-0">
              <Scale className="w-4 h-4" />
            </div>
          </div>

          <div
            onClick={() =>
              setFilterCategory((prev) =>
                prev === 'requests_followup' ? 'all' : 'requests_followup'
              )
            }
            className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
              filterCategory === 'requests_followup'
                ? 'bg-teal-500/30 border-teal-400 text-teal-100 ring-2 ring-teal-400/50'
                : 'bg-slate-800/60 border-teal-800/60 hover:bg-teal-950/40'
            }`}
            title="تذاكر المتابعة"
          >
            <div className="min-w-0">
              <span className="text-[10px] text-teal-300 font-bold block leading-tight">
                تذاكر المتابعة
              </span>
              <strong className="text-base sm:text-lg font-black font-mono tabular-nums text-teal-300 block mt-0.5">
                {toAr(activeFollowUpTicketsCount)}
                <span className="text-[10px] font-semibold text-teal-200/80 mr-1">
                  / {toAr(totalFollowUpTicketsCount)}
                </span>
              </strong>
            </div>
            <div className="w-8 h-8 bg-teal-500/20 rounded-full flex items-center justify-center text-teal-300 shrink-0">
              <BookmarkCheck className="w-4 h-4" />
            </div>
          </div>

          <div
            onClick={() =>
              setFilterCategory((prev) =>
                prev === 'service_tickets' ? 'all' : 'service_tickets'
              )
            }
            className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
              filterCategory === 'service_tickets'
                ? 'bg-sky-500/30 border-sky-400 text-sky-100 ring-2 ring-sky-400/50'
                : 'bg-slate-800/60 border-sky-800/60 hover:bg-sky-950/40'
            }`}
            title="التذاكر"
          >
            <div className="min-w-0">
              <span className="text-[10px] text-sky-300 font-bold block leading-tight">
                التذاكر
              </span>
              <strong className="text-base sm:text-lg font-black font-mono tabular-nums text-sky-300 block mt-0.5">
                {toAr(activeServiceTicketsCount)}
                <span className="text-[10px] font-semibold text-sky-200/80 mr-1">
                  / {toAr(totalServiceTicketsCount)}
                </span>
              </strong>
            </div>
            <div className="w-8 h-8 bg-sky-500/20 rounded-full flex items-center justify-center text-sky-300 shrink-0">
              <Ticket className="w-4 h-4" />
            </div>
          </div>

          <div className={`p-3 rounded-xl border flex items-center justify-between transition-all ${
            todaySessionsCount > 0 
              ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 ring-1 ring-amber-500/30' 
              : 'bg-slate-800/60 border-slate-700/60'
          }`}>
            <div>
              <span className="text-[10px] text-amber-200/80 block font-medium">جلسات اليوم 🔥</span>
              <strong className="text-base sm:text-lg font-black text-amber-400">{toAr(todaySessionsCount)}</strong>
            </div>
            <div className="w-8 h-8 bg-amber-500/20 rounded-full flex items-center justify-center text-amber-400 shrink-0">
              <Clock className="w-4 h-4" />
            </div>
          </div>

          <div className={`p-3 rounded-xl border flex items-center justify-between transition-all ${
            tomorrowSessionsCount > 0 
              ? 'bg-amber-600/30 border-amber-400/80 text-amber-300 ring-2 ring-amber-400/30 animate-pulse' 
              : 'bg-slate-800/60 border-slate-700/60'
          }`}>
            <div>
              <span className="text-[10px] text-amber-200/90 block font-medium">جلسات الغد 🔔</span>
              <strong className="text-base sm:text-lg font-black text-amber-300">{toAr(tomorrowSessionsCount)}</strong>
            </div>
            <div className="w-8 h-8 bg-amber-500/20 rounded-full flex items-center justify-center text-amber-400 shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>

          <div className="bg-slate-800/60 border border-slate-700/60 p-3 rounded-xl flex items-center justify-between">
            <div>
              <span className="text-[10px] text-blue-300/80 block font-medium">جلسات قادمة 🔵</span>
              <strong className="text-base sm:text-lg font-black text-blue-400">{toAr(upcomingSessionsCount)}</strong>
            </div>
            <div className="w-8 h-8 bg-blue-500/20 rounded-full flex items-center justify-center text-blue-400 shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>

          <div className="bg-slate-800/60 border border-slate-700/60 p-3 rounded-xl flex items-center justify-between">
            <div>
              <span className="text-[10px] text-emerald-300/80 block font-medium">تم تسجيل القرار 🟢</span>
              <strong className="text-base sm:text-lg font-black text-emerald-400">{toAr(completedSessionsCount)}</strong>
            </div>
            <div className="w-8 h-8 bg-emerald-500/20 rounded-full flex items-center justify-center text-emerald-400 shrink-0">
              <CheckCircle className="w-4 h-4" />
            </div>
          </div>

          <div 
            onClick={() => {
              const el = document.getElementById('unrecorded-sessions-section');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }}
            className={`p-3 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
              unrecordedSessionsCount > 0 
                ? 'bg-gradient-to-r from-rose-950/80 to-slate-900 border-2 border-rose-500 text-white shadow-lg ring-2 ring-rose-500/40 hover:border-rose-400' 
                : 'bg-slate-800/80 border border-slate-700/80'
            }`}
            title="الانتقال إلى قسم جلسات بانتظار تسجيل القرار"
          >
            <div>
              <span className="text-xs text-rose-300 block font-black flex items-center gap-1">
                <span>لم يُسجل قرارها</span>
                <span className="animate-pulse text-rose-400">⚠️</span>
              </span>
              <strong className="text-lg sm:text-xl font-black text-white block mt-0.5" style={{ color: '#ffffff' }}>
                {toAr(unrecordedSessionsCount)} <span className="text-xs font-bold text-rose-200">جلسة</span>
              </strong>
            </div>
            <div className="w-9 h-9 bg-rose-500/30 border border-rose-400/60 rounded-xl flex items-center justify-center text-rose-300 shrink-0 shadow-sm">
              <AlertCircle className="w-5 h-5 text-rose-300 animate-pulse" />
            </div>
          </div>

        </div>
      </div>

      {/* Tomorrow Hearings Alert Banner */}
      {(() => {
        const tomorrowSessionsList = filteredSessions.filter(s => (normalizeHearingDate(s.date) || s.date) === tomorrowStr);

        return (
          <div className={`rounded-2xl p-4 transition-all border shadow-2xs ${
            tomorrowSessionsCount > 0 
              ? 'bg-gradient-to-r from-amber-500/10 via-amber-400/5 to-amber-500/10 border-amber-300/80 ring-1 ring-amber-400/20' 
              : 'bg-slate-50 border-slate-200/90'
          }`}>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-200/60 pb-3">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  tomorrowSessionsCount > 0 ? 'bg-amber-100 border border-amber-300 text-amber-800' : 'bg-slate-200 text-slate-600'
                }`}>
                  <ShieldAlert className={`w-5 h-5 ${tomorrowSessionsCount > 0 ? 'text-amber-700 animate-bounce' : 'text-slate-500'}`} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 flex flex-wrap items-center gap-2">
                    <span>تنبيه جلسات الغد</span>
                    <span className="text-xs font-mono font-bold text-amber-950 bg-amber-200/90 border border-amber-300 px-2.5 py-0.5 rounded-full">
                      {getDynamicDateString(tomorrowObj, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                    </span>
                  </h3>
                  <p className="text-xs font-medium text-slate-600 mt-0.5">
                    {tomorrowSessionsCount > 0
                      ? `يوجد عدد (${toAr(tomorrowSessionsCount)}) جلسات قضائية مجدولة ليوم الغد بجدول الأجندة والرول.`
                      : `لا توجد جلسات مجدولة ليوم الغد (${tomorrowStr}).`
                    }
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                <button
                  onClick={() => {
                    setViewMode('daily');
                    setCurrentDateState(tomorrowObj);
                  }}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-black text-xs py-2 px-3.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                  title="الانتقال إلى أجندة يوم الغد فوراً"
                >
                  <CalendarIcon className="w-3.5 h-3.5" />
                  <span>عرض رول الغد ({toAr(tomorrowSessionsCount)})</span>
                </button>
              </div>
            </div>

            {/* List of Tomorrow Sessions if any */}
            {tomorrowSessionsList.length > 0 && (
              <div className="mt-3 space-y-2">
                <span className="text-[11px] font-black text-amber-950 block mb-1">
                  📋 الجلسات المقرر عقدها غداً ({toAr(tomorrowSessionsList.length)}):
                </span>
                <div className="space-y-2.5 max-h-64 overflow-y-auto pl-1">
                  {tomorrowSessionsList.map((session) => (
                    <SessionCard
                      key={session.id}
                      session={session}
                      cases={cases}
                      currentUser={currentUser}
                      todayStr={todayStr}
                      sessions={sessions}
                      onOpenOutcome={handleOpenOutcome}
                      onOpenEditSession={handleOpenEditSession}
                      onDeleteSession={onDeleteSession}
                      onSearchCase={onSearchCase}
                      onNavigateToTab={onNavigateToTab}
                      onOpenCaseFile={onOpenCaseFile}
                      onOpenDetentionModal={(c, initDate) => {
                        const effCase = c?.isInvestigationActive ? c : (c ? { ...c, isInvestigationActive: true } : null);
                        if (effCase) {
                          setDetentionModalCase(effCase);
                          setDetentionModalInitialDate(initDate);
                        }
                      }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Search and Action Filter Bar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-2xs">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          
          {/* Smart Search */}
          <div className="relative flex-1">
            <span className="absolute right-3.5 top-3 text-slate-400">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              placeholder="البحث بأجندة الجلسات: التاريخ، المحكمة، الموكل، رقم القضية، المحامي..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-4 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:bg-white placeholder:text-slate-400 transition-all font-medium"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-3 top-2.5 text-slate-400 hover:text-slate-600 text-xs font-bold"
              >
                ✕
              </button>
            )}
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <input
                type="text"
                placeholder="تصفية بالمحكمة يدوياً..."
                value={filterCourt === 'الكل' ? '' : filterCourt}
                onChange={(e) => setFilterCourt(e.target.value || 'الكل')}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:bg-white placeholder:text-slate-400 w-44 text-right font-medium"
              />
              {filterCourt !== 'الكل' && filterCourt !== '' && (
                <button
                  type="button"
                  onClick={() => setFilterCourt('الكل')}
                  className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-600 font-bold text-xs"
                  title="مسح الفلترة"
                >
                  ✕
                </button>
              )}
            </div>

            <div>
              <select
                value={filterLawyer}
                onChange={(e) => setFilterLawyer(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:bg-white font-medium text-slate-700"
              >
                <option value="الكل">كل المحامين</option>
                {distinctLawyers.map(l => (
                  <option key={l.id} value={l.id}>{l.fullName}</option>
                ))}
              </select>
            </div>
          </div>

        </div>

        {/* Category Filter Tabs Bar (Visually distinguishing Sessions vs Requests/Announcements/Warnings Follow-up) */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-black text-slate-600 ml-1">التصنيف:</span>
          {(
            [
              {
                key: 'all',
                label: 'الكل (الجلسات + المتابعة)',
                activeClass: 'bg-slate-900 text-white border-slate-900',
                idleClass: 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              },
              {
                key: 'regular',
                label: 'جلسات المحاكم',
                activeClass: 'bg-amber-500 text-slate-950 border-amber-500',
                idleClass: 'bg-amber-50/70 text-amber-900 border-amber-200 hover:bg-amber-100/70'
              },
              {
                key: 'expert',
                label: 'جلسات الخبراء',
                activeClass: 'bg-indigo-600 text-white border-indigo-600',
                idleClass: 'bg-indigo-50/70 text-indigo-900 border-indigo-200 hover:bg-indigo-100/70'
              },
              {
                key: 'detention',
                label: 'تجديد الحبس الاحتياطي',
                activeClass: 'bg-rose-600 text-white border-rose-600',
                idleClass: 'bg-rose-50/70 text-rose-900 border-rose-200 hover:bg-rose-100/70'
              },
              {
                key: 'requests_followup',
                label: `تذاكر المتابعة (${toAr(totalFollowUpTicketsCount)})`,
                activeClass: 'bg-teal-600 text-white border-teal-600 shadow-xs',
                idleClass: 'bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100'
              },
              {
                key: 'service_tickets',
                label: `التذاكر (${toAr(totalServiceTicketsCount)})`,
                activeClass: 'bg-sky-700 text-white border-sky-700 shadow-xs',
                idleClass: 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100'
              }
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterCategory(tab.key)}
              className={`px-3 py-1.5 rounded-xl border text-[11px] font-black transition-all cursor-pointer ${
                filterCategory === tab.key ? tab.activeClass : tab.idleClass
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Discovered Sessions Pending Integration Banner */}
      {discoveredSessions.length > 0 && (
        <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-amber-500/10 border border-amber-500/30 rounded-2xl p-4 space-y-3 shadow-2xs animate-fadeIn">
          <div className="flex items-center justify-between border-b border-amber-500/20 pb-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-amber-100 border border-amber-300 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-amber-700 animate-spin-slow" />
              </div>
              <h4 className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                رصد جلسات ذكية معلّقة لم يتم ضمها لجدول الأجندة ({filteredDiscoveredSessions.length} من {discoveredSessions.length})
              </h4>
            </div>
            <span className="text-[10px] text-amber-950 bg-amber-300 border border-amber-400 px-2.5 py-0.5 rounded-full font-black shadow-3xs">
              مزامنة فورية
            </span>
          </div>

          {filteredDiscoveredSessions.length === 0 ? (
            <div className="text-center py-4 text-slate-500 text-xs font-medium">
              <p>لا توجد جلسات مرصودة معلقة تطابق كلمة البحث.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-[160px] overflow-y-auto pr-1">
              {filteredDiscoveredSessions.map((item, idx) => {
                const eff = getEffectiveStageInfo(item.caseObj);
                return (
                <div 
                  key={idx} 
                  className="bg-white border border-amber-200/80 p-2.5 rounded-xl flex items-center justify-between gap-3 shadow-3xs hover:border-amber-500 transition-all"
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[9px] font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded font-mono">
                        قضية {eff.caseNumber || item.caseObj.caseNumberFirstInstance} ({eff.badgeText})
                      </span>
                      <span className="text-[9px] font-black text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded font-mono">
                        {item.fileDate}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-slate-900 truncate">{item.caseObj?.clientName || 'الموكل'}</p>
                    <p className="text-[9px] text-slate-500 truncate font-mono">الملف: {item.file?.name || 'مستند'}</p>
                  </div>

                  <button
                    onClick={() => handleAddSingleDiscoveredSession(item)}
                    className="bg-slate-950 hover:bg-slate-800 text-amber-400 font-bold text-[10px] py-1.5 px-2.5 rounded-lg flex items-center gap-1 cursor-pointer transition-all shrink-0 active:scale-95 shadow-3xs"
                  >
                    <Plus className="w-3 h-3 text-amber-400" />
                    <span>ضم</span>
                  </button>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Agenda Section: Calendar Controls & Views */}
      <div className="space-y-6">

      {/* Calendar View Controls Bar */}
      <div className="re-dark-panel bg-gradient-to-br from-slate-900 via-[#0e1d33] to-slate-900 border-2 border-amber-500/30 rounded-2xl p-4 sm:p-5 flex flex-col xl:flex-row items-center justify-between gap-4 shadow-xl text-white">
        
        {/* Navigation buttons & Current Date Display */}
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 w-full xl:w-auto">
          <div className="flex items-center gap-1.5 bg-slate-800/80 border border-slate-700/80 p-1 rounded-2xl shadow-inner">
            <button 
              onClick={handlePrev}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 border border-amber-500/30 rounded-xl transition-all active:scale-95 cursor-pointer shadow-xs"
              title="السابق"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            
            <button 
              onClick={handleNext}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 border border-amber-500/30 rounded-xl transition-all active:scale-95 cursor-pointer shadow-xs"
              title="التالي"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <span className="font-black text-white text-xs sm:text-sm md:text-base px-3 py-1.5 bg-slate-800/90 border border-slate-700 rounded-xl shadow-xs text-center" style={{ color: '#ffffff' }}>
            {viewMode === 'daily' && `رول يوم: ${getDynamicDateString(currentDateState, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`}
            {viewMode === 'weekly' && `أسبوع: ${getDynamicDateString(weekDays[0], { month: 'short', day: 'numeric' })} - ${getDynamicDateString(weekDays[6], { month: 'short', day: 'numeric', year: 'numeric' })}`}
            {viewMode === 'monthly' && `${getDynamicDateString(currentDateState, { month: 'long', year: 'numeric' })}`}
            {viewMode === 'yearly' && `عام: ${toAr(currentDateState.getFullYear())}`}
          </span>

          <button 
            onClick={handleGoToToday}
            className="text-xs sm:text-sm bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black border border-amber-400/80 px-3.5 py-2 rounded-xl transition-all cursor-pointer shadow-md active:scale-95"
          >
            اليوم القضائي
          </button>
        </div>

        {/* Print Options */}
        <div className="flex flex-wrap items-center justify-center gap-2 w-full xl:w-auto">
          <button
            onClick={() => handlePrintAgenda('today')}
            className="bg-slate-800/90 hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/40 text-xs sm:text-sm py-2 px-3 sm:px-3.5 rounded-xl font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95"
            title="طباعة رول جدول جلسات اليوم"
          >
            <Printer className="w-3.5 h-3.5 text-amber-400" />
            <span>طباعة اليوم</span>
          </button>
          <button
            onClick={() => handlePrintAgenda('week')}
            className="bg-slate-800/90 hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/40 text-xs sm:text-sm py-2 px-3 sm:px-3.5 rounded-xl font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95"
            title="طباعة رول جدول جلسات الأسبوع"
          >
            <Printer className="w-3.5 h-3.5 text-amber-400" />
            <span>طباعة الأسبوع</span>
          </button>
          <button
            onClick={() => handlePrintAgenda('month')}
            className="bg-slate-800/90 hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-500/40 text-xs sm:text-sm py-2 px-3 sm:px-3.5 rounded-xl font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95"
            title="طباعة رول جدول جلسات الشهر بالكامل"
          >
            <Printer className="w-3.5 h-3.5 text-amber-400" />
            <span>طباعة الشهر</span>
          </button>
        </div>

        {/* View Mode Tabs */}
        <div className="flex flex-wrap items-center justify-center bg-slate-950/90 p-1.5 rounded-xl border border-slate-700/80 shadow-inner gap-1 w-full xl:w-auto">
          <button
            onClick={() => setViewMode('daily')}
            className={`text-xs sm:text-sm px-3.5 py-1.5 rounded-lg font-black transition-all duration-200 cursor-pointer ${
              viewMode === 'daily' 
                ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md border border-amber-400/50' 
                : 'text-slate-200 hover:text-white hover:bg-slate-800/60 font-bold'
            }`}
          >
            عرض يومي
          </button>
          <button
            onClick={() => setViewMode('weekly')}
            className={`text-xs sm:text-sm px-3.5 py-1.5 rounded-lg font-black transition-all duration-200 cursor-pointer ${
              viewMode === 'weekly' 
                ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md border border-amber-400/50' 
                : 'text-slate-200 hover:text-white hover:bg-slate-800/60 font-bold'
            }`}
          >
            عرض أسبوعي
          </button>
          <button
            onClick={() => setViewMode('monthly')}
            className={`text-xs sm:text-sm px-3.5 py-1.5 rounded-lg font-black transition-all duration-200 cursor-pointer ${
              viewMode === 'monthly' 
                ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md border border-amber-400/50' 
                : 'text-slate-200 hover:text-white hover:bg-slate-800/60 font-bold'
            }`}
          >
            شهري (التقويم)
          </button>
          <button
            onClick={() => setViewMode('yearly')}
            className={`text-xs sm:text-sm px-3.5 py-1.5 rounded-lg font-black transition-all duration-200 cursor-pointer ${
              viewMode === 'yearly' 
                ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md border border-amber-400/50' 
                : 'text-slate-200 hover:text-white hover:bg-slate-800/60 font-bold'
            }`}
          >
            عرض سنوي
          </button>
        </div>

      </div>

      {/* Main Agenda Views Content */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 min-h-[420px] shadow-2xs">
        
        {searchQuery.trim() !== '' ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-2">
              <h3 className="text-xs font-black text-slate-800 flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                  <Search className="w-3.5 h-3.5 text-amber-700" />
                </div>
                <span>
                  نتائج البحث العام في الأجندة ({filteredSessions.length} جلسة •{' '}
                  {filteredAgendaTickets.length} تذكرة متابعة •{' '}
                  {filteredServiceTickets.length} تذكرة)
                </span>
              </h3>
              <button 
                onClick={() => setSearchQuery('')} 
                className="text-xs text-amber-700 hover:text-amber-900 font-bold"
              >
                مسح البحث والعودة للتقويم
              </button>
            </div>
            
            {filteredSessions.length === 0 &&
            filteredAgendaTickets.length === 0 &&
            filteredServiceTickets.length === 0 ? (
              <div className="text-center py-16 text-slate-400 text-xs border border-dashed border-slate-200 rounded-2xl space-y-3">
                <AlertCircle className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="font-bold">لا توجد أي جلسات أو تذاكر تطابق كلمة البحث "{searchQuery}" في الأجندة.</p>
              </div>
            ) : (
              <>
                {filteredSessions.length > 0 && (
                  <div className="space-y-3.5">
                    {filteredSessions.map((session) => (
                      <SessionCard
                        key={session.id}
                        session={session}
                        cases={cases}
                        currentUser={currentUser}
                        todayStr={todayStr}
                        sessions={sessions}
                        onOpenOutcome={handleOpenOutcome}
                        onOpenEditSession={handleOpenEditSession}
                        onDeleteSession={onDeleteSession}
                        onSearchCase={onSearchCase}
                        onNavigateToTab={onNavigateToTab}
                        onOpenCaseFile={onOpenCaseFile}
                        onOpenDetentionModal={(c, initDate) => {
                          const effCase = c?.isInvestigationActive ? c : (c ? { ...c, isInvestigationActive: true } : null);
                          if (effCase) {
                            setDetentionModalCase(effCase);
                            setDetentionModalInitialDate(initDate);
                          }
                        }}
                      />
                    ))}
                  </div>
                )}

                {(filterCategory === 'all' || filterCategory === 'requests_followup') &&
                  (filteredAgendaTickets.length > 0 || filterCategory === 'requests_followup') &&
                  renderAgendaTicketsSection(
                    filteredAgendaTickets,
                    'تذاكر متابعة الطلبات والإعلانات والإنذارات المطابقة للبحث (اضغط على التذكرة لفتح تفاصيل الإجراء)',
                    'لا توجد تذاكر متابعة تطابق كلمة البحث الحالية.'
                  )}

                {(filterCategory === 'all' || filterCategory === 'service_tickets') &&
                  (filteredServiceTickets.length > 0 || filterCategory === 'service_tickets') &&
                  renderServiceTicketsSection(
                    filteredServiceTickets,
                    'تذاكر الحجوزات والمواعيد المطابقة للبحث (اضغط على التذكرة لعرضها أو فتح التذكرة الأصلية)',
                    'لا توجد تذاكر تطابق كلمة البحث الحالية.'
                  )}
              </>
            )}
          </div>
        ) : (
          <>
            {/* VIEW: DAILY */}
            {viewMode === 'daily' && (
              <div className="space-y-5">
                {filterCategory !== 'requests_followup' && filterCategory !== 'service_tickets' && (
                  <>
                    {dailySessionsList.length === 0 &&
                    dailyTicketsList.length === 0 &&
                    dailyServiceTicketsList.length === 0 ? (
                      <div className="text-center py-16 text-slate-400 text-xs border border-dashed border-slate-200 rounded-2xl space-y-3">
                        <CalendarIcon className="w-10 h-10 text-slate-300 mx-auto" />
                        <p className="font-bold">لا توجد جلسات أو تذاكر مجدولة ليوم {dateFormattedStr} في الأجندة.</p>
                      </div>
                    ) : dailySessionsList.length === 0 ? (
                      <div className="text-center py-4 px-4 text-slate-500 text-xs bg-slate-50 border border-dashed border-slate-200 rounded-xl font-bold">
                        لا توجد جلسات محاكم أو خبراء مجدولة ليوم {dateFormattedStr}.
                      </div>
                    ) : (
                      <div className="space-y-3.5">
                        {dailySessionsList.map((session) => (
                          <SessionCard
                            key={session.id}
                            session={session}
                            cases={cases}
                            currentUser={currentUser}
                            todayStr={todayStr}
                            sessions={sessions}
                            onOpenOutcome={handleOpenOutcome}
                            onOpenEditSession={handleOpenEditSession}
                            onDeleteSession={onDeleteSession}
                            onSearchCase={onSearchCase}
                            onNavigateToTab={onNavigateToTab}
                            onOpenCaseFile={onOpenCaseFile}
                            onOpenDetentionModal={(c, initDate) => {
                              if (c?.isInvestigationActive) {
                                setDetentionModalCase(c);
                                setDetentionModalInitialDate(initDate);
                              }
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}

                {filterCategory === 'requests_followup'
                  ? renderAgendaTicketsSection(
                      dailyTicketsList,
                      `تذاكر المتابعة المجدولة ليوم ${dateFormattedStr} (اضغط على التذكرة لفتح تفاصيل الطلب أو الإعلان أو الإنذار المرتبط)`,
                      `لا توجد تذاكر متابعة مجدولة ليوم ${dateFormattedStr}.`
                    )
                  : filterCategory === 'all' && dailyTicketsList.length > 0
                  ? renderAgendaTicketsSection(
                      dailyTicketsList,
                      `تذاكر المتابعة المجدولة ليوم ${dateFormattedStr} (مستقلة عن جلسات المحاكم والخبراء)`,
                      ''
                    )
                  : null}

                {filterCategory === 'service_tickets'
                  ? renderServiceTicketsSection(
                      dailyServiceTicketsList,
                      `التذاكر المجدولة ليوم ${dateFormattedStr} (تصنيف مستقل عن الجلسات ويمكن فتح التذكرة الأصلية مباشرة)`,
                      `لا توجد تذاكر مجدولة ليوم ${dateFormattedStr}.`
                    )
                  : filterCategory === 'all' && dailyServiceTicketsList.length > 0
                  ? renderServiceTicketsSection(
                      dailyServiceTicketsList,
                      `التذاكر المجدولة ليوم ${dateFormattedStr} (مستقلة عن جلسات المحاكم والخبراء وتُحدَّث فوريًا من قسم التذاكر)`,
                      ''
                    )
                  : null}
              </div>
            )}

            {/* VIEW: WEEKLY */}
            {viewMode === 'weekly' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
                  {weekDays.map((day) => {
                    const dayStr = getLocalYYYYMMDD(day);
                    const daySessions = filteredSessions.filter(s => (normalizeHearingDate(s.date) || s.date) === dayStr);
                    const dayTickets = filteredAgendaTickets.filter(t => t.followUpDate === dayStr);
                    const dayServiceTickets = getServiceTicketsForDate(filteredServiceTickets, dayStr);
                    const isToday = dayStr === todayStr;

                    return (
                      <div 
                        key={dayStr} 
                        className={`p-3 rounded-2xl border flex flex-col justify-between min-h-[170px] transition-all ${
                          isToday 
                            ? 'bg-amber-500/10 border-amber-400 shadow-xs ring-1 ring-amber-400/30' 
                            : 'bg-slate-50/70 border-slate-200/80 hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between border-b border-slate-200 pb-2 mb-2">
                            <span className={`text-xs font-black ${isToday ? 'text-amber-950' : 'text-slate-800'}`}>
                              {getDynamicDateString(day, { weekday: 'short' })}
                            </span>
                            <span className={`text-[10px] font-mono font-bold ${
                              isToday 
                                ? 'bg-amber-500 text-slate-950 font-black px-2 py-0.5 rounded-lg shadow-3xs' 
                                : 'text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200'
                            }`}>
                              {toAr(day.getDate())}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            {daySessions.map((s) => {
                              const parentCase = cases.find(c => c.id === s.caseId);
                              const eff = getEffectiveStageInfo(parentCase, s);
                              const actualType = resolveSessionActualType(s, parentCase);
                              return (
                              <div 
                                key={s.id} 
                                onClick={() => {
                                  setViewMode('daily');
                                  setCurrentDateState(day);
                                }}
                                className={`p-2 rounded-xl border text-[10px] transition-all cursor-pointer ${
                                  s.status === 'completed' || !!s.decision
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                    : isToday
                                      ? 'bg-white border-amber-300 hover:border-amber-500 shadow-3xs'
                                      : 'bg-white border-slate-200 hover:border-blue-400 shadow-3xs'
                                }`}
                              >
                                <span className="font-black text-slate-900 block truncate">
                                  🕒 {formatSessionTimeDisplay(s.time) || s.time} - قضية {eff.caseNumber || s.caseNumber}
                                </span>
                                <span className="text-slate-600 font-bold block truncate">{s.clientName}</span>
                                <span className="text-slate-500 block truncate text-[9px]">{eff.court} ({actualType.label})</span>
                              </div>
                              );
                            })}

                            {dayTickets.map((t) => (
                              <div
                                key={t.id}
                                onClick={() => handleOpenTicketDetails(t)}
                                className={`p-2 rounded-xl border text-[10px] transition-all cursor-pointer shadow-3xs ${
                                  t.status === 'تم التنفيذ'
                                    ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                                    : t.status === 'تم الإلغاء'
                                    ? 'bg-rose-50/80 border-rose-200 text-rose-900 opacity-80'
                                    : 'bg-teal-50/95 border-teal-200 hover:border-teal-400 text-teal-950'
                                }`}
                              >
                                <span className="font-black text-teal-800 block truncate">
                                  متابعة {t.procedureType} ({t.referenceNumber})
                                </span>
                                <span className="font-bold text-slate-900 block truncate">{t.title}</span>
                                <span className="text-[9px] font-black text-teal-700 block truncate">
                                  {t.status}
                                </span>
                              </div>
                            ))}

                            {dayServiceTickets.map((st) => {
                              const stMeta = getServiceTicketAgendaStatusMeta(st.status);
                              const stTime = formatServiceTicketTimeAr(st.executionTime);
                              return (
                                <div
                                  key={st.id}
                                  onClick={() => setSelectedServiceTicketId(st.id)}
                                  className={`p-2 rounded-xl border text-[10px] transition-all cursor-pointer shadow-3xs ${stMeta.cardAccent}`}
                                >
                                  <span className="font-mono font-black text-sky-900 block truncate">
                                    🎫 {st.ticketNumber} • {st.ticketType || st.ticketTypeCategory}
                                  </span>
                                  <span className="font-bold text-slate-900 block truncate">{st.title}</span>
                                  <span className="text-[9px] font-black text-sky-800 block truncate">
                                    {st.status}{stTime ? ` • ${stTime}` : ''}
                                  </span>
                                </div>
                              );
                            })}

                            {daySessions.length === 0 &&
                            dayTickets.length === 0 &&
                            dayServiceTickets.length === 0 && (
                              <span className="text-[10px] text-slate-400 block text-center py-6 font-medium">
                                {filterCategory === 'requests_followup'
                                  ? 'لا توجد متابعات'
                                  : filterCategory === 'service_tickets'
                                  ? 'لا توجد تذاكر'
                                  : 'لا توجد جلسات'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* VIEW: MONTHLY (CALENDAR) */}
            {viewMode === 'monthly' && (
              <div className="space-y-4">
                
                {/* Days header standard Sat to Fri */}
                <div className="grid grid-cols-7 gap-1.5 text-center font-black text-xs text-slate-700 mb-2 border-b border-slate-200 pb-2.5">
                  <div>السبت</div>
                  <div>الأحد</div>
                  <div>الاثنين</div>
                  <div>الثلاثاء</div>
                  <div>الأربعاء</div>
                  <div>الخميس</div>
                  <div>الجمعة</div>
                </div>

                <div className="grid grid-cols-7 gap-1.5">
                  {monthCells.map((day, idx) => {
                    if (!day) return <div key={`empty-${idx}`} className="bg-slate-50/20 rounded-xl min-h-[85px]" />;
                    
                    const dStr = getLocalYYYYMMDD(day);
                    const daySessions = filteredSessions.filter(s => (normalizeHearingDate(s.date) || s.date) === dStr);
                    const dayTickets = filteredAgendaTickets.filter(t => t.followUpDate === dStr);
                    const dayServiceTickets = getServiceTicketsForDate(filteredServiceTickets, dStr);
                    const isToday = dStr === todayStr;

                    return (
                      <div
                        key={dStr}
                        onClick={() => {
                          setViewMode('daily');
                          setCurrentDateState(day);
                        }}
                        className={`p-2 rounded-xl border min-h-[95px] flex flex-col justify-between transition-all cursor-pointer ${
                          isToday 
                            ? 'bg-gradient-to-b from-amber-500/20 to-amber-50/50 border-amber-400 ring-1 ring-amber-400/20 shadow-xs' 
                            : 'bg-slate-50/50 border-slate-200 hover:border-amber-400 hover:bg-white'
                        }`}
                      >
                        <span className={`text-[10px] font-mono font-black self-end ${
                          isToday 
                            ? 'bg-amber-500 text-slate-950 px-2 py-0.5 rounded-lg shadow-3xs' 
                            : 'text-slate-700'
                        }`}>
                          {day.getDate()}
                        </span>

                        <div className="mt-1 space-y-1">
                          {daySessions.slice(0, 2).map((s) => (
                            <span 
                              key={s.id} 
                              className={`block text-[9px] font-bold px-1.5 py-0.5 rounded-lg truncate shadow-3xs ${
                                s.status === 'completed' || !!s.decision 
                                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-200' 
                                  : 'bg-amber-100 text-amber-950 border border-amber-300/60'
                              }`}
                            >
                              {formatSessionTimeDisplay(s.time) || s.time} | {s.clientName}
                            </span>
                          ))}
                          {daySessions.length > 2 && (
                            <span className="text-[8px] text-amber-800 bg-amber-50 font-black block text-center rounded py-0.5">
                              +{daySessions.length - 2} جلسات أخرى
                            </span>
                          )}
                          {dayTickets.slice(0, 2).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenTicketDetails(t);
                              }}
                              className="w-full text-right block text-[9px] font-black px-1.5 py-0.5 rounded-lg truncate shadow-3xs bg-teal-100 hover:bg-teal-200 text-teal-950 border border-teal-300 cursor-pointer"
                            >
                              📌 {t.procedureType} | {t.title}
                            </button>
                          ))}
                          {dayTickets.length > 2 && (
                            <span className="text-[8px] text-teal-800 bg-teal-50 font-black block text-center rounded py-0.5">
                              +{dayTickets.length - 2} تذكرة متابعة
                            </span>
                          )}
                          {dayServiceTickets.slice(0, 2).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedServiceTicketId(st.id);
                              }}
                              className={`w-full text-right block text-[9px] font-black px-1.5 py-0.5 rounded-lg truncate shadow-3xs border cursor-pointer ${getServiceTicketAgendaStatusMeta(st.status).chipClass}`}
                            >
                              🎫 {st.ticketNumber} | {st.title}
                            </button>
                          ))}
                          {dayServiceTickets.length > 2 && (
                            <span className="text-[8px] text-sky-900 bg-sky-50 font-black block text-center rounded py-0.5">
                              +{dayServiceTickets.length - 2} تذكرة أخرى
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* VIEW: YEARLY (ANNUAL CALENDAR) */}
            {viewMode === 'yearly' && (
              <div className="space-y-6">
                
                {/* Statistics Card for the Year */}
                {(() => {
                  const selectedYear = currentDateState.getFullYear();
                  const yearSessions = filteredSessions.filter(s => {
                    const sDate = new Date(s.date);
                    return sDate.getFullYear() === selectedYear;
                  });
                  const yearTickets = filteredAgendaTickets.filter(t => {
                    const y = Number(String(t.followUpDate || '').slice(0, 4));
                    return y === selectedYear;
                  });
                  const yearServiceTickets = filteredServiceTickets.filter(t => {
                    const y = Number(normalizeServiceTicketDate(t.executionDate).slice(0, 4));
                    return y === selectedYear;
                  });
                  const completedYearSessions = yearSessions.filter(s => s.status === 'completed' || !!s.decision);
                  const pendingYearSessions = yearSessions.filter(s => s.status !== 'completed' && !s.decision);

                  return (
                    <div className="bg-slate-900 text-white border border-slate-800 p-4 rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-center shadow-lg">
                      <div className="bg-slate-800/80 p-3 rounded-xl border border-slate-700/80">
                        <span className="text-xs text-slate-400 block mb-1 font-medium">إجمالي الجلسات في {selectedYear}</span>
                        <strong className="text-xl text-white block font-black">{toAr(yearSessions.length)} جلسة</strong>
                      </div>
                      <div className="bg-emerald-950/40 border border-emerald-500/30 p-3 rounded-xl">
                        <span className="text-xs text-emerald-300 block mb-1 font-medium">جلسات منجزة معتمدة</span>
                        <strong className="text-xl text-emerald-400 block font-black">{toAr(completedYearSessions.length)} جلسة</strong>
                      </div>
                      <div className="bg-amber-950/40 border border-amber-500/30 p-3 rounded-xl">
                        <span className="text-xs text-amber-300 block mb-1 font-medium">جلسات قادمة / معلقة</span>
                        <strong className="text-xl text-amber-400 block font-black">{toAr(pendingYearSessions.length)} جلسة</strong>
                      </div>
                      <div className="bg-teal-950/40 border border-teal-500/40 p-3 rounded-xl">
                        <span className="text-xs text-teal-300 block mb-1 font-medium">تذاكر المتابعة</span>
                        <strong className="text-xl text-teal-300 block font-black font-mono tabular-nums">{toAr(yearTickets.length)} تذكرة</strong>
                      </div>
                      <div className="bg-sky-950/40 border border-sky-500/40 p-3 rounded-xl">
                        <span className="text-xs text-sky-300 block mb-1 font-medium">التذاكر</span>
                        <strong className="text-xl text-sky-300 block font-black font-mono tabular-nums">{toAr(yearServiceTickets.length)} تذكرة</strong>
                      </div>
                    </div>
                  );
                })()}

                {/* 12-Month Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {Array.from({ length: 12 }).map((_, mIdx) => {
                    const year = currentDateState.getFullYear();
                    const monthDays = getSpecificMonthDays(year, mIdx);
                    
                    const monthSessions = filteredSessions.filter(s => {
                      const sDate = new Date(s.date);
                      return sDate.getFullYear() === year && sDate.getMonth() === mIdx;
                    });
                    const monthPrefix = `${year}-${String(mIdx + 1).padStart(2, '0')}`;
                    const monthTickets = filteredAgendaTickets.filter(t =>
                      String(t.followUpDate || '').startsWith(monthPrefix)
                    );
                    const monthServiceTickets = filteredServiceTickets.filter(t =>
                      normalizeServiceTicketDate(t.executionDate).startsWith(monthPrefix)
                    );

                    const arabicMonthNames = [
                      'يناير (1)', 'فبراير (2)', 'مارس (3)', 'أبريل (4)', 'مايو (5)', 'يونيو (6)',
                      'يوليو (7)', 'أغسطس (8)', 'سبتمبر (9)', 'أكتوبر (10)', 'نوفمبر (11)', 'ديسمبر (12)'
                    ];

                    return (
                      <div 
                        key={mIdx} 
                        className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-3xs hover:border-amber-400 transition-all flex flex-col justify-between"
                      >
                        <div>
                          {/* Month Header */}
                          <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2.5 gap-1 flex-wrap">
                            <h4 className="font-black text-slate-900 text-xs">
                              {arabicMonthNames[mIdx]}
                            </h4>
                            <div className="flex items-center gap-1 flex-wrap">
                              {monthSessions.length > 0 && (
                                <span className="text-[10px] font-black text-amber-900 bg-amber-100 px-2 py-0.5 rounded-full shadow-3xs">
                                  {toAr(monthSessions.length)} جلسة
                                </span>
                              )}
                              {monthTickets.length > 0 && (
                                <span className="text-[10px] font-black text-teal-900 bg-teal-100 border border-teal-200 px-2 py-0.5 rounded-full shadow-3xs">
                                  {toAr(monthTickets.length)} متابعة
                                </span>
                              )}
                              {monthServiceTickets.length > 0 && (
                                <span className="text-[10px] font-black text-sky-900 bg-sky-100 border border-sky-200 px-2 py-0.5 rounded-full shadow-3xs">
                                  {toAr(monthServiceTickets.length)} تذكرة
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Mini Calendar Header (Days) */}
                          <div className="grid grid-cols-7 gap-1 text-center font-bold text-[9px] text-slate-500 mb-1">
                            <div>سبت</div>
                            <div>أحد</div>
                            <div>اثن</div>
                            <div>ثلا</div>
                            <div>أرب</div>
                            <div>خمي</div>
                            <div>جمع</div>
                          </div>

                          {/* Days Grid */}
                          <div className="grid grid-cols-7 gap-1 text-center">
                            {monthDays.map((day, dIdx) => {
                              if (!day) return <div key={`empty-${mIdx}-${dIdx}`} className="aspect-square bg-slate-50/10" />;
                              
                              const dStr = getLocalYYYYMMDD(day);
                              const daySessions = filteredSessions.filter(s => (normalizeHearingDate(s.date) || s.date) === dStr);
                              const dayTickets = filteredAgendaTickets.filter(t => t.followUpDate === dStr);
                              const dayServiceTickets = getServiceTicketsForDate(filteredServiceTickets, dStr);
                              const hasSessions = daySessions.length > 0;
                              const hasTickets = dayTickets.length > 0;
                              const hasServiceTickets = dayServiceTickets.length > 0;
                              const isToday = dStr === todayStr;

                              return (
                                <button
                                  key={dStr}
                                  type="button"
                                  onClick={() => {
                                    setCurrentDateState(day);
                                    setViewMode('daily');
                                  }}
                                  title={`${getDynamicDateString(day, { day: 'numeric', month: 'numeric', year: 'numeric' })} - ${toAr(daySessions.length)} جلسة • ${toAr(dayTickets.length)} متابعة • ${toAr(dayServiceTickets.length)} تذكرة`}
                                  className={`aspect-square rounded-lg text-[9px] font-mono flex items-center justify-center transition-all cursor-pointer ${
                                    isToday 
                                      ? 'bg-amber-500 text-slate-950 font-black scale-105 shadow-3xs ring-1 ring-amber-400' 
                                      : hasSessions 
                                        ? 'bg-amber-100 hover:bg-amber-200 text-amber-950 font-bold border border-amber-300' 
                                        : hasServiceTickets
                                        ? 'bg-sky-100 hover:bg-sky-200 text-sky-950 font-bold border border-sky-300'
                                        : hasTickets
                                        ? 'bg-teal-100 hover:bg-teal-200 text-teal-950 font-bold border border-teal-300'
                                        : 'text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  {toAr(day.getDate())}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Month Sessions, Follow-up Tickets & Service Tickets quick peek if any */}
                        {(monthSessions.length > 0 || monthTickets.length > 0 || monthServiceTickets.length > 0) && (
                          <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1 max-h-[95px] overflow-y-auto">
                            {monthSessions.slice(0, 2).map(s => (
                              <div 
                                key={s.id}
                                onClick={() => {
                                  setCurrentDateState(new Date(s.date));
                                  setViewMode('daily');
                                }}
                                className="text-[8px] bg-slate-50 hover:bg-amber-50 hover:text-amber-950 rounded-lg p-1 flex justify-between gap-1 items-center cursor-pointer border border-slate-100 transition-colors"
                              >
                                <span className="font-bold truncate max-w-[85px]">{s.clientName}</span>
                                <span className="text-slate-500 text-[7px] font-mono whitespace-nowrap">{s.date.substring(5)}</span>
                              </div>
                            ))}
                            {monthTickets.slice(0, 2).map(t => (
                              <div
                                key={t.id}
                                onClick={() => handleOpenTicketDetails(t)}
                                className="text-[8px] bg-teal-50 hover:bg-teal-100 text-teal-950 rounded-lg p-1 flex justify-between gap-1 items-center cursor-pointer border border-teal-200 transition-colors"
                              >
                                <span className="font-black truncate max-w-[95px]">📌 {t.title}</span>
                                <span className="text-teal-700 text-[7px] font-mono whitespace-nowrap">{t.followUpDate.substring(5)}</span>
                              </div>
                            ))}
                            {monthServiceTickets.slice(0, 2).map(st => (
                              <div
                                key={st.id}
                                onClick={() => setSelectedServiceTicketId(st.id)}
                                className="text-[8px] bg-sky-50 hover:bg-sky-100 text-sky-950 rounded-lg p-1 flex justify-between gap-1 items-center cursor-pointer border border-sky-200 transition-colors"
                              >
                                <span className="font-black truncate max-w-[95px]">🎫 {st.ticketNumber} • {st.title}</span>
                                <span className="text-sky-700 text-[7px] font-mono whitespace-nowrap">{normalizeServiceTicketDate(st.executionDate).substring(5)}</span>
                              </div>
                            ))}
                            {(monthSessions.length > 2 || monthTickets.length > 2 || monthServiceTickets.length > 2) && (
                              <button
                                onClick={() => {
                                  setCurrentDateState(new Date(year, mIdx, 1));
                                  setViewMode('monthly');
                                }}
                                className="text-[8px] text-amber-700 hover:text-amber-900 font-bold block text-center w-full mt-1"
                              >
                                عرض تفاصيل الشهر ({toAr(monthSessions.length)} جلسة / {toAr(monthTickets.length)} متابعة / {toAr(monthServiceTickets.length)} تذكرة)
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

      </div>

      {/* قسم جلسات بانتظار تسجيل القرار (أسفل رول الجلسات مباشرة) */}
      <div id="unrecorded-sessions-section" className="re-dark-panel bg-[#091528] border-2 border-rose-500/50 rounded-2xl p-4 sm:p-6 text-white shadow-2xl space-y-4 transition-all">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-rose-500/30 pb-4">
          <div className="flex items-center gap-3">
            {/* Animated visual alert badge */}
            <div className="relative flex items-center justify-center shrink-0">
              {unrecordedSessions.length > 0 && (
                <span className="absolute inline-flex h-10 w-10 rounded-full bg-rose-500/40 animate-ping" />
              )}
              <div className="relative w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-rose-700 text-white flex items-center justify-center shadow-md">
                <AlertCircle className="w-5 h-5 text-white animate-pulse" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-black !text-white leading-tight" style={{ color: '#ffffff' }}>
                  جلسات بانتظار تسجيل القرار
                </h3>
                <span className={`text-xs font-black px-3 py-1 rounded-full ${
                  unrecordedSessions.length > 0
                    ? 'bg-rose-500/30 !text-rose-200 border border-rose-400/50 ring-1 ring-rose-500/30'
                    : 'bg-emerald-500/30 !text-emerald-200 border border-emerald-400/50'
                }`} style={{ color: unrecordedSessions.length > 0 ? '#fecdd3' : '#a7f3d0' }}>
                  {toAr(unrecordedSessions.length)} {unrecordedSessions.length === 1 ? 'جلسة' : 'جلسات'}
                </span>
              </div>
              <p className="text-xs !text-slate-200 mt-1 font-medium leading-relaxed" style={{ color: '#e2e8f0' }}>
                الجلسات المنتهية التي تقتضي تسديد قرار المحكمة أو منطوق الحكم لتحديث حالة القضية والسجل القضائي.
              </p>
            </div>
          </div>

          {unrecordedSessions.length > 0 && (
            <div className="text-left shrink-0">
              <span className="inline-flex items-center gap-2 text-xs !text-amber-200 font-bold bg-gradient-to-r from-amber-500/20 to-amber-600/20 border border-amber-400/50 px-3.5 py-1.5 rounded-xl shadow-md" style={{ color: '#fef08a' }}>
                <Clock className="w-4 h-4 !text-amber-300" style={{ color: '#fde047' }} />
                <span>تتطلب إجراء تسديد القرار</span>
              </span>
            </div>
          )}
        </div>

        {/* Section Content */}
        {unrecordedSessions.length === 0 ? (
          <div className="text-center py-8 px-4 bg-slate-800/50 border border-emerald-500/20 rounded-xl space-y-2">
            <div className="w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-emerald-300">
              جميع الجلسات المنتهية مسجّل قرارها رسمياً
            </p>
            <p className="text-xs text-slate-400">
              لا توجد أي جلسات متأخرة أو بانتظار تسديد المنطوق والقرار في الأجندة حالياً.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {unrecordedSessions.map((session) => (
              <div key={session.id} className="relative group">
                <div className="absolute top-0 right-0 bottom-0 w-1.5 bg-rose-500 rounded-r-2xl z-10" />
                <div className="bg-slate-900/95 border border-rose-500/30 hover:border-rose-500/60 rounded-2xl p-1 transition-all">
                  <SessionCard
                    session={session}
                    cases={cases}
                    currentUser={currentUser}
                    todayStr={todayStr}
                    sessions={sessions}
                    onOpenOutcome={handleOpenOutcome}
                    onOpenEditSession={handleOpenEditSession}
                    onDeleteSession={onDeleteSession}
                    onSearchCase={onSearchCase}
                    onNavigateToTab={onNavigateToTab}
                    onOpenCaseFile={onOpenCaseFile}
                    onOpenDetentionModal={(c, initDate) => {
                      if (c?.isInvestigationActive) {
                        setDetentionModalCase(c);
                        setDetentionModalInitialDate(initDate);
                      }
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>

      {/* Outcome Update Modal (بعد انتهاء الجلسة) */}
      {outcomeSession && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          {(() => {
            const outcomeParentCase = cases.find(c => c.id === outcomeSession.caseId);
            const isDet = isDetentionSession(outcomeSession, outcomeParentCase);
            const isExp = isExpertSession(outcomeSession);

            return (
              <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto animate-fadeIn">
                <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-4">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      isDet
                        ? 'bg-rose-100 border border-rose-300 text-rose-800'
                        : isExp 
                        ? 'bg-indigo-100 border border-indigo-300 text-indigo-800' 
                        : 'bg-amber-100 border border-amber-300 text-amber-800'
                    }`}>
                      {isDet ? <Lock className="w-4 h-4 text-rose-700" /> : isExp ? <Scale className="w-4 h-4 text-indigo-800" /> : <Gavel className="w-4 h-4 text-amber-800" />}
                    </div>
                    <span>
                      {isModalReadOnly
                        ? isDet
                          ? 'تفاصيل قرار جلسة تجديد الحبس الاحتياطي المعتمد'
                          : isExp
                          ? 'تفاصيل إجراء وقرار جلسة الخبراء المعتمد'
                          : 'تفاصيل قرار الجلسة والمنطوق المعتمد'
                        : isEditingOutcome
                        ? isDet
                          ? `تعديل بيانات وقرار جلسة تجديد الحبس (قضية رقم ${outcomeSession.caseNumber})`
                          : isExp
                          ? `تعديل بيانات وإجراء جلسة الخبير (قضية رقم ${outcomeSession.caseNumber})`
                          : `تعديل بيانات وقرار الجلسة (قضية رقم ${outcomeSession.caseNumber})`
                        : isDet
                        ? `نموذج قرار جلسة تجديد الحبس الاحتياطي (قضية رقم ${outcomeSession.caseNumber})`
                        : isExp
                        ? `نموذج إثبات إجراء وقرار جلسة الخبير (قضية رقم ${outcomeSession.caseNumber})`
                        : `نموذج قرار الجلسة والطعن (قضية رقم ${outcomeSession.caseNumber})`}
                    </span>
                  </h3>
                  <button
                    onClick={() => {
                      setIsEditingOutcome(false);
                      setOutcomeSession(null);
                    }}
                    className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {isModalReadOnly && (
                  <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 p-3 rounded-2xl text-xs flex flex-wrap items-center justify-between gap-2 shadow-3xs mb-4">
                    <div className="flex items-center gap-2 font-black">
                      <FileText className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>استعراض قرار الجلسة (للعرض فقط كسجل تاريخي محمي)</span>
                    </div>
                    <span className="text-[11px] bg-white text-emerald-800 border border-emerald-300 px-2.5 py-1 rounded-xl font-black shrink-0">
                      لتعديل القرار: استخدم زر «التعديل» المخصص للجلسة
                    </span>
                  </div>
                )}
                {isEditingOutcome && (
                  <div className="bg-amber-50 border border-amber-300 text-amber-950 p-3 rounded-2xl text-xs flex items-center gap-2 shadow-3xs mb-4">
                    <Edit className="w-4 h-4 text-amber-800 shrink-0" />
                    <span className="font-black">وضع تعديل القرار: سيتم تحديث هذا السجل التاريخي دون إنشاء سجلات مكررة.</span>
                  </div>
                )}

                <form onSubmit={handleOutcomeSubmit} className="space-y-4">
                  {/* Detention-Specific Information Block */}
                  {isDet && (
                    <div className="bg-rose-50/90 border border-rose-200 p-3.5 rounded-2xl space-y-3">
                      <div className="flex items-center justify-between text-xs font-black text-rose-900 border-b border-rose-200 pb-2">
                        <span className="flex items-center gap-1.5">
                          <Lock className="w-4 h-4 text-rose-700" />
                          <span>بيانات الحبس الاحتياطي والتجديد</span>
                        </span>
                        <span className="text-[10px] bg-rose-200 text-rose-950 px-2 py-0.5 rounded-md">
                          تحديث تلقائي للملف والأجندة
                        </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">تاريخ بداية الحبس</label>
                      <input
                        type="date"
                        value={outcomeDetentionStartDate}
                        onChange={(e) => setOutcomeDetentionStartDate(e.target.value)}
                        disabled={isModalReadOnly}
                        className="w-full px-2.5 py-1.5 bg-white border border-rose-200 rounded-xl text-xs font-mono font-bold text-slate-800 disabled:bg-slate-100"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">مدة التجديد (يوم)</label>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          value={outcomeDetentionDurationDays}
                          onChange={(e) => setOutcomeDetentionDurationDays(Number(e.target.value))}
                          disabled={isModalReadOnly}
                          className="w-16 px-2 py-1.5 bg-white border border-rose-200 rounded-xl text-xs font-mono font-bold text-center text-slate-800 disabled:bg-slate-100"
                        />
                        {!isModalReadOnly && (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setOutcomeDetentionDurationDays(4);
                                if (outcomeSession?.date) {
                                  setNextHearingDate(addDaysToDateString(outcomeSession.date, 4));
                                }
                              }}
                              className={`px-1.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                outcomeDetentionDurationDays === 4 ? 'bg-rose-700 text-white' : 'bg-white border border-rose-200 text-rose-900'
                              }`}
                            >
                              4ي
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOutcomeDetentionDurationDays(15);
                                if (outcomeSession?.date) {
                                  setNextHearingDate(addDaysToDateString(outcomeSession.date, 15));
                                }
                              }}
                              className={`px-1.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                outcomeDetentionDurationDays === 15 ? 'bg-rose-700 text-white' : 'bg-white border border-rose-200 text-rose-900'
                              }`}
                            >
                              15ي
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOutcomeDetentionDurationDays(45);
                                if (outcomeSession?.date) {
                                  setNextHearingDate(addDaysToDateString(outcomeSession.date, 45));
                                }
                              }}
                              className={`px-1.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                outcomeDetentionDurationDays === 45 ? 'bg-rose-700 text-white' : 'bg-white border border-rose-200 text-rose-900'
                              }`}
                            >
                              45ي
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">رقم جلسة/قرار التجديد</label>
                      <input
                        type="text"
                        placeholder="مثال: 2 أو قرار رقم 5"
                        value={outcomeDetentionRenewalNumber}
                        onChange={(e) => setOutcomeDetentionRenewalNumber(e.target.value)}
                        disabled={isModalReadOnly}
                        className="w-full px-2.5 py-1.5 bg-white border border-rose-200 rounded-xl text-xs font-bold text-slate-800 disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">جهة ونوع التجديد القادم</label>
                    <select
                      value={outcomeDetentionNextAuthority}
                      onChange={(e) => setOutcomeDetentionNextAuthority(e.target.value)}
                      disabled={isModalReadOnly}
                      className="w-full px-3 py-1.5 bg-white border border-rose-200 rounded-xl text-xs font-bold text-slate-900 disabled:bg-slate-100"
                    >
                      <option value="النيابة العامة">النيابة العامة</option>
                      <option value="تجديد جزئي">تجديد جزئي</option>
                      <option value="تجديد غرفة مشورة">تجديد غرفة مشورة</option>
                      <option value="تجديد جنايات">تجديد جنايات</option>
                      <option value="تجديد جنايات غرفة">تجديد جنايات غرفة</option>
                      <option value="تجديد 150 يوم">تجديد 150 يوم</option>
                      <option value="استئناف أمر الحبس">استئناف أمر الحبس</option>
                      {outcomeDetentionNextAuthority && !["النيابة العامة", "تجديد جزئي", "تجديد غرفة مشورة", "تجديد جنايات", "تجديد جنايات غرفة", "تجديد 150 يوم", "استئناف أمر الحبس"].includes(outcomeDetentionNextAuthority) && (
                        <option value={outcomeDetentionNextAuthority}>{outcomeDetentionNextAuthority}</option>
                      )}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 bg-amber-500/10 p-3.5 rounded-2xl border border-amber-500/20">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {isDet ? 'سلطة التحقيق / جهة التجديد' : isExpertSession(outcomeSession) ? 'مكتب أو جهة الخبراء' : 'المحكمة'}
                  </label>
                  {isModalReadOnly ? (
                    <input
                      type="text"
                      value={outcomeCourt}
                      readOnly
                      className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs text-right font-bold text-slate-700"
                    />
                  ) : isExpertSession(outcomeSession) ? (
                    <input
                      type="text"
                      value={outcomeCourt}
                      onChange={(e) => setOutcomeCourt(e.target.value)}
                      placeholder="مكتب الخبراء المختص"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-right font-bold"
                    />
                  ) : (
                    <CourtSelect
                      value={outcomeCourt}
                      onChange={setOutcomeCourt}
                      placeholder={isDet ? 'النيابة العامة / جهة التحقيق' : 'المحكمة المنعقدة أمامها'}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-right font-bold"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {isDet ? 'الدائرة / الغرفة' : isExpertSession(outcomeSession) ? 'مكان أو مقر المباشرة' : 'الدائرة (يدوياً)'}
                  </label>
                  <input
                    type="text"
                    value={outcomeCircuit}
                    onChange={(e) => setOutcomeCircuit(e.target.value)}
                    required
                    disabled={isModalReadOnly}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold disabled:bg-slate-100 disabled:text-slate-600"
                    placeholder={isDet ? 'دائرة تجديد الحبس' : isExpertSession(outcomeSession) ? 'مقر الخبير أو موقع المعاينة' : 'الدائرة القضائية'}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  {isDet
                    ? 'قرار سلطة التحقيق / المحكمة في تجديد الحبس'
                    : isExpertSession(outcomeSession)
                    ? 'القرار أو الإجراء المتخذ بجلسة الخبير'
                    : 'منطوق قرار المحكمة (رول الجلسة)'}
                </label>
                <textarea
                  placeholder={
                    isDet
                      ? 'مثال: تجديد حبس المتهم 15 يوماً على ذمة التحقيقات مع مراعاة المواعيد القانونية...'
                      : isExpertSession(outcomeSession)
                      ? 'مثال: تم إيداع المستندات وتأجيل المباشرة للانتقال والمعاينة الميدانية...'
                      : 'مثال: التأجيل لجلسة 2 يوليو لتقديم المستندات والطب الشرعي أو الحكم التمهيدي...'
                  }
                  value={decision}
                  onChange={(e) => setDecision(e.target.value)}
                  required={!isEditingOutcome}
                  disabled={isModalReadOnly}
                  rows={2.5}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium disabled:bg-slate-100 disabled:text-slate-700"
                />

                {/* Quick decision buttons for Detention */}
                {isDet && !isModalReadOnly && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDecision('تجديد حبس المتهم 4 أيام على ذمة التحقيقات');
                        setOutcomeDetentionDurationDays(4);
                        if (outcomeSession?.date) {
                          setNextHearingDate(addDaysToDateString(outcomeSession.date, 4));
                        }
                      }}
                      className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-lg text-[11px] font-bold cursor-pointer transition-all"
                    >
                      تجديد 4 أيام
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDecision('تجديد حبس المتهم 15 يوماً على ذمة التحقيقات');
                        setOutcomeDetentionDurationDays(15);
                        if (outcomeSession?.date) {
                          setNextHearingDate(addDaysToDateString(outcomeSession.date, 15));
                        }
                      }}
                      className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-lg text-[11px] font-bold cursor-pointer transition-all"
                    >
                      تجديد 15 يوماً
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDecision('تجديد حبس المتهم 45 يوماً على ذمة التحقيقات');
                        setOutcomeDetentionDurationDays(45);
                        if (outcomeSession?.date) {
                          setNextHearingDate(addDaysToDateString(outcomeSession.date, 45));
                        }
                      }}
                      className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-lg text-[11px] font-bold cursor-pointer transition-all"
                    >
                      تجديد 45 يوماً
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecision('إخلاء سبيل المتهم بكفالة مالية')}
                      className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold cursor-pointer transition-all"
                    >
                      إخلاء سبيل بكفالة
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecision('إخلاء سبيل المتهم بضمان محل إقامته')}
                      className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold cursor-pointer transition-all"
                    >
                      إخلاء سبيل بضمان الإقامة
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecision('تأجيل نظر التجديد لتعذر إحضار المتهم من محبسه')}
                      className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold cursor-pointer transition-all"
                    >
                      تأجيل لتعذر الإحضار
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecision('استمرار حبس المتهم')}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-lg text-[11px] font-bold cursor-pointer transition-all"
                    >
                      استمرار الحبس
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDecision('إحالة القضية للمحكمة');
                        setOutcomeDetentionDurationDays(0);
                      }}
                      className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-300 rounded-lg text-[11px] font-black cursor-pointer transition-all flex items-center gap-1"
                    >
                      <Gavel className="w-3.5 h-3.5 text-indigo-700" />
                      <span>إحالة للمحكمة</span>
                    </button>
                  </div>
                )}
                {isDet && !isModalReadOnly && (decision.includes('إحالة للمحكمة') || decision.includes('إحالة للمحاكمة')) && (
                  <div className="mt-2 bg-indigo-50 border border-indigo-200 text-indigo-900 p-2.5 rounded-xl text-xs flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>سيتم تلقائياً إلغاء جلسات التجديد القادمة وحفظ السجل التاريخي، وتحويل موعد الجلسة القادمة (إن وجد) إلى جلسة محاكمة عادية.</span>
                  </div>
                )}
              </div>

              {!isExpertSession(outcomeSession) && !isDet ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        تحديد الجلسة القادمة (إن وجد)
                      </label>
                      <input
                        type="date"
                        value={nextHearingDate}
                        onChange={(e) => setNextHearingDate(e.target.value)}
                        disabled={isModalReadOnly}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono disabled:bg-slate-100 disabled:text-slate-700 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center justify-between">
                        <span>الدائرة</span>
                        <span className="text-[10px] font-normal text-slate-500">مقترحة من الجلسة السابقة ويمكن تعديلها</span>
                      </label>
                      <input
                        type="text"
                        value={outcomeNextHearingCircuit}
                        onChange={(e) => setOutcomeNextHearingCircuit(e.target.value)}
                        disabled={isModalReadOnly}
                        placeholder="الدائرة القضائية للجلسة القادمة..."
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-700 font-bold text-slate-900"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">حالة الجلسة الحالية</label>
                    <div className="text-xs bg-emerald-50 text-emerald-900 p-2.5 rounded-xl border border-emerald-200 font-black">
                      {isModalReadOnly
                        ? '✓ قرار معتمد في ملف القضية والتحديثات منتهية'
                        : '✓ سيتم قيدها كـ "مكتملة ومؤرشفة بالرول"'}
                    </div>
                  </div>
                </div>
              ) : isExpertSession(outcomeSession) ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        يوم وتاريخ جلسة الخبير القادمة (إن وجد)
                      </label>
                      <input
                        type="date"
                        value={nextHearingDate}
                        onChange={(e) => setNextHearingDate(e.target.value)}
                        disabled={isModalReadOnly}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono disabled:bg-slate-100 disabled:text-slate-700 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center justify-between">
                        <span>ساعة جلسة الخبير القادمة</span>
                        {outcomeNextHearingTime && (
                          <span className="text-[10px] font-bold text-indigo-700">
                            {formatSessionTimeDisplay(outcomeNextHearingTime)}
                          </span>
                        )}
                      </label>
                      <input
                        type="time"
                        value={normalizeTimeTo24Hour(outcomeNextHearingTime, '10:00')}
                        onChange={(e) => setOutcomeNextHearingTime(e.target.value)}
                        disabled={isModalReadOnly}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono disabled:bg-slate-100 disabled:text-slate-700 font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">حالة الجلسة الحالية</label>
                    <div className="text-xs bg-emerald-50 text-emerald-900 p-2.5 rounded-xl border border-emerald-200 font-black">
                      {isModalReadOnly
                        ? '✓ إجراء معتمد ومثبت في سجل الخبير'
                        : '✓ سيتم قيدها كـ "جلسة خبرة منجزة ومسجلة"'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      تاريخ الجلسة القادمة (إن وجد)
                    </label>
                    <input
                      type="date"
                      value={nextHearingDate}
                      onChange={(e) => setNextHearingDate(e.target.value)}
                      disabled={isModalReadOnly}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono disabled:bg-slate-100 disabled:text-slate-700 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">حالة الجلسة الحالية</label>
                    <div className="text-xs bg-emerald-50 text-emerald-900 p-2.5 rounded-xl border border-emerald-200 font-black">
                      {isModalReadOnly
                        ? '✓ قرار معتمد في ملف القضية والتحديثات منتهية'
                        : '✓ سيتم قيدها كـ "مكتملة ومؤرشفة بالرول"'}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  {isExpertSession(outcomeSession) ? 'ما تم تفصيلاً أمام الخبير والمناقشة' : 'ما تم تفصيلاً في جلسة اليوم ومرافعتنا'}
                </label>
                <textarea
                  placeholder={
                    isExpertSession(outcomeSession)
                      ? 'اكتب ما تم من معاينات، سماع أقوال، أو تقديم مستندات أمام الخبير...'
                      : 'اكتب تفاصيل مرافعة الدفاع ودفوع الخصوم بالجلسة...'
                  }
                  value={whatHappened}
                  onChange={(e) => setWhatHappened(e.target.value)}
                  rows={2}
                  disabled={isModalReadOnly}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium disabled:bg-slate-100 disabled:text-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  {isExpertSession(outcomeSession)
                    ? 'المستندات أو المذكرات المطلوبة لتقديمها للخبير'
                    : 'المطلوب تجهيزه وصياغته قبل الجلسة القادمة'}
                </label>
                <textarea
                  placeholder={
                    isExpertSession(outcomeSession)
                      ? 'مثال: تقديم أصول العقود، إعداد مذكرة حسابية فنية، تقديم إفادة السجل العيني...'
                      : 'مثال: كتابة مذكرة الرد على تقرير الخبير، تقديم شهادة وفاة...'
                  }
                  value={requirements}
                  onChange={(e) => setRequirements(e.target.value)}
                  rows={2}
                  disabled={isModalReadOnly}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium disabled:bg-slate-100 disabled:text-slate-700"
                />
              </div>

              {/* Upload roll photo simulation */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-dashed border-slate-300 text-center">
                <div className="w-10 h-10 rounded-full bg-amber-100 border border-amber-300 flex items-center justify-center mx-auto mb-1.5 shrink-0">
                  <Camera className="w-5 h-5 text-amber-800" />
                </div>
                <p className="text-xs font-black text-slate-900">
                  {isExpertSession(outcomeSession) ? 'صورة محضر جلسة الخبير أو قرار المعاينة' : 'صورة رول الجلسة أو منطوق الحكم المرفق'}
                </p>
                {!isModalReadOnly && (
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {isExpertSession(outcomeSession) ? 'اضغط لمحاكاة التقاط صورة محضر الخبير أو الرفع' : 'اضغط لمحاكاة التقاط الصورة بالهاتف المحمول أو الرفع'}
                  </p>
                )}
                
                <div className="mt-3 flex items-center justify-center gap-2">
                  <input
                    type="text"
                    placeholder={isExpertSession(outcomeSession) ? 'مثال: expert_session_report.jpg' : 'مثال: roll_session_26_6.jpg'}
                    value={rollPhotoName}
                    onChange={(e) => setRollPhotoName(e.target.value)}
                    disabled={isModalReadOnly}
                    className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono w-56 disabled:bg-slate-100 disabled:text-slate-600 font-bold"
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
                        alert(isExpertSession(outcomeSession) ? 'تمت محاكاة إرفاق صورة محضر جلسة الخبير.' : 'تمت محاكاة رفع صورة رول الجلسة وإرفاقها بالمنطوق.');
                      }}
                      className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs py-1.5 px-3 rounded-xl cursor-pointer shadow-xs active:scale-95"
                    >
                      إرفاق الصورة
                    </button>
                  )}
                </div>

                {(isRollUploaded || (isModalReadOnly && rollPhotoName)) && (
                  <p className="text-[10px] text-emerald-700 font-black mt-2 flex items-center justify-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>تم إرفاق رول الجلسة وصورة القرار بنجاح.</span>
                  </p>
                )}
              </div>

              <div className="flex justify-between items-center pt-3 border-t border-slate-100">
                {isModalReadOnly ? (
                  <span className="text-xs text-amber-900 font-black bg-amber-100 border border-amber-300 px-3 py-1.5 rounded-xl">
                    🔒 المنطوق معتمد في السجل القضائي
                  </span>
                ) : (
                  <span />
                )}
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingOutcome(false);
                      setOutcomeSession(null);
                    }}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-4 py-2 rounded-xl font-bold transition-all cursor-pointer"
                  >
                    {isModalReadOnly ? 'إغلاق' : 'إلغاء'}
                  </button>
                  {!isModalReadOnly && (
                    <button
                      type="submit"
                      disabled={isSubmittingOutcome}
                      className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs px-5 py-2 rounded-xl shadow-md cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                      title="حفظ تسجيل قرار الجلسة"
                    >
                      {isSubmittingOutcome ? 'جاري الحفظ...' : (isEditingOutcome ? 'حفظ تسجيل التعديلات' : 'حفظ تسجيل')}
                    </button>
                  )}
                </div>
              </div>

            </form>
          </div>
            );
          })()}
        </div>
      )}

      {/* Modal: Quick Add Session */}
      <AddHearingModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        cases={cases}
        users={users}
        onAddSession={async (newSess, detentionMeta) => {
          await onAddSession(newSess);
          if (detentionMeta?.isDetention && onUpdateCase) {
            const targetCase = cases.find(c => c.id === newSess.caseId);
            if (targetCase && targetCase.isInvestigationActive) {
              const normNewDate = normalizeHearingDate(newSess.date);
              const renId = detentionMeta.renewalId || newSess.detentionRenewalId || `ren-${targetCase.id}-${normNewDate}`;
              const existingRenewals = targetCase.detentionRenewals || [];
              const matchedRenIdx = existingRenewals.findIndex(r => 
                r.id === renId || normalizeHearingDate(r.date || r.renewalDate) === normNewDate
              );
              let updatedRenewals: DetentionRenewalRecord[];
              if (matchedRenIdx >= 0) {
                updatedRenewals = [...existingRenewals];
                updatedRenewals[matchedRenIdx] = {
                  ...updatedRenewals[matchedRenIdx],
                  renewalDate: normNewDate,
                  date: normNewDate,
                  authority: detentionMeta.authority || updatedRenewals[matchedRenIdx].authority || 'النيابة العامة',
                  durationDays: detentionMeta.duration || updatedRenewals[matchedRenIdx].durationDays || 15,
                  notes: newSess.subject || updatedRenewals[matchedRenIdx].notes || 'جلسة تجديد حبس'
                };
              } else {
                updatedRenewals = [
                  ...existingRenewals,
                  {
                    id: renId,
                    renewalDate: normNewDate,
                    date: normNewDate,
                    nextRenewalDate: '',
                    authority: detentionMeta.authority || 'النيابة العامة',
                    durationDays: detentionMeta.duration || 15,
                    notes: newSess.subject || 'جلسة تجديد حبس مضافة من أجندة الجلسات'
                  }
                ];
              }
              await onUpdateCase({
                ...targetCase,
                isInvestigationActive: targetCase.isInvestigationActive,
                nextHearingDate: targetCase.nextHearingDate || normNewDate,
                noUpcomingHearing: false,
                detentionRenewals: updatedRenewals
              });
            }
          }
          if (newSess.sessionType === 'جلسة خبراء' && onUpdateCase) {
            const targetCase = cases.find(c => c.id === newSess.caseId);
            if (targetCase) {
              const existingExp = targetCase.expertReferral || { isReferred: true, sessions: [] };
              const normExpDate = normalizeHearingDate(newSess.date);
              const existingExpSessions = existingExp.sessions || [];
              const hasExpOnDate = existingExpSessions.some(es => normalizeHearingDate(es.date) === normExpDate);
              const resolvedOffice = (existingExp.expertOffice || '').trim() || newSess.expertOffice || newSess.court || 'مكتب خبراء وزارة العدل';
              const resolvedVenue = (newSess.circuit || '').trim() || resolvedOffice;
              await onUpdateCase({
                ...targetCase,
                isReferredToExperts: true,
                noUpcomingHearing: false,
                expertReferral: {
                  ...existingExp,
                  isReferred: true,
                  expertOffice: resolvedOffice,
                  sessions: hasExpOnDate ? existingExpSessions : [
                    ...existingExpSessions,
                    {
                      id: newSess.expertSessionId || `exp-sess-${targetCase.id}-${normExpDate}`,
                      date: normExpDate,
                      time: normalizeTimeTo24Hour(newSess.time, '10:00'),
                      sessionType: 'جلسة خبراء',
                      location: resolvedVenue,
                      decisionOrAction: '',
                      status: 'pending',
                      notes: newSess.subject || 'جلسة خبراء مضافة من الأجندة'
                    }
                  ]
                }
              });
            }
          }
          setShowAddModal(false);
        }}
      />

      {/* Edit Session Modal (تعديل الجلسة يدوياً) */}
      {editingSession && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto text-right animate-fadeIn" dir="rtl">
            
            {(() => {
              const editParentCase = cases.find(c => c.id === editingSession.caseId);
              const isDet = isDetentionSession(editingSession, editParentCase);
              const isExp = isExpertSession(editingSession) || (!editingSession.sessionType && (!!editParentCase?.isReferredToExperts || !!editParentCase?.expertReferral?.isReferred));

              return (
                <>
                  <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-4">
                    <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                        isDet
                          ? 'bg-rose-100 border border-rose-300 text-rose-800'
                          : 'bg-amber-100 border border-amber-300 text-amber-800'
                      }`}>
                        {isDet ? (
                          <Lock className="w-4 h-4 text-rose-700" />
                        ) : (
                          <Edit className="w-4 h-4 text-amber-800" />
                        )}
                      </div>
                      <span>
                        {isDet
                          ? `تعديل بيانات جلسة تجديد الحبس الاحتياطي (دعوى ${editingSession.caseNumber})`
                          : `تعديل بيانات الجلسة يدوياً (قضية رقم ${editingSession.caseNumber})`}
                      </span>
                    </h3>
                    <button
                      onClick={() => setEditingSession(null)}
                      className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {isDet && (
                    <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between text-xs text-rose-900 shadow-3xs">
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-full bg-rose-200 border border-rose-300 flex items-center justify-center shrink-0">
                          <Lock className="w-4 h-4 text-rose-800" />
                        </span>
                        <div>
                          <div className="font-black text-xs text-rose-950">جلسة تجديد حبس احتياطي</div>
                          <div className="text-[11px] text-rose-700">تعديل الميعاد وسلطة التجديد وبيانات الحضور مع الاحتفاظ بتصنيف التجديد</div>
                        </div>
                      </div>
                      {editDetentionRenewalNumber ? (
                        <span className="bg-rose-700 text-white text-[10px] font-black px-2.5 py-1 rounded-full shadow-3xs">
                          تجديد #{editDetentionRenewalNumber}
                        </span>
                      ) : null}
                    </div>
                  )}

                  <form onSubmit={handleEditSessionSubmit} className="space-y-4">
                    {isDet && (
                      <div className="grid grid-cols-2 gap-3 bg-rose-50/50 p-3 rounded-2xl border border-rose-200/80">
                        <div>
                          <label className="block text-xs font-bold text-rose-900 mb-1 text-right">سلطة وجهة التجديد</label>
                          <input
                            type="text"
                            value={editDetentionAuthority}
                            onChange={(e) => setEditDetentionAuthority(e.target.value)}
                            placeholder="مثال: قاضي المعارضات / محكمة الجنايات"
                            className="w-full px-3 py-2 bg-white border border-rose-300 rounded-xl text-xs font-semibold text-right"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-rose-900 mb-1 text-right">مدة التجديد التقديرية (بالأيام)</label>
                          <input
                            type="number"
                            min={1}
                            max={45}
                            value={editDetentionDurationDays}
                            onChange={(e) => setEditDetentionDurationDays(Number(e.target.value))}
                            className="w-full px-3 py-2 bg-white border border-rose-300 rounded-xl text-xs font-mono font-bold text-right"
                          />
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1 text-right">
                          {isDet ? 'المحكمة أو جهة الانعقاد' : isExp ? 'مكتب أو جهة الخبراء' : 'المحكمة'}
                        </label>
                        {isExp ? (
                          <input
                            type="text"
                            value={editSessionCourt}
                            onChange={(e) => setEditSessionCourt(e.target.value)}
                            placeholder="مثال: مكتب خبراء شمال القاهرة"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-right font-bold"
                          />
                        ) : (
                          <CourtSelect
                            value={editSessionCourt}
                            onChange={setEditSessionCourt}
                            placeholder={isDet ? 'مثال: محكمة جنح مستأنف / النيابة' : 'مثال: محكمة أسرة التجمع الخامس'}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-right font-bold"
                          />
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1 text-right">
                          {isDet ? 'الدائرة أو الغرفة' : isExp ? 'مقر المباشرة / مكان الانعقاد' : 'الدائرة (يدوياً)'}
                        </label>
                        <input
                          type="text"
                          value={editSessionCircuit}
                          onChange={(e) => setEditSessionCircuit(e.target.value)}
                          required
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-right"
                          placeholder={isDet ? 'مثال: غرفة المشورة' : isExp ? 'مقر مكتب الخبراء أو مكان المعاينة' : 'مثال: الدائرة 3 إيجارات'}
                        />
                      </div>
                    </div>

                    {!isDet && !isExp && (editParentCase?.type === 'مجلس الدولة' || !!getStateCouncilTrackKind(editingSession, editParentCase)) && (
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1 text-right">مقر الانعقاد (مجلس الدولة)</label>
                        <input
                          type="text"
                          value={editSessionVenue}
                          onChange={(e) => setEditSessionVenue(e.target.value)}
                          placeholder="مثال: مجمع محاكم مجلس الدولة بالعباسية / الدقي"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-right"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1 text-right">
                          {isExp ? 'يوم وتاريخ الجلسة' : 'تاريخ الجلسة'}
                        </label>
                        <input
                          type="date"
                          value={editSessionDate}
                          onChange={(e) => setEditSessionDate(e.target.value)}
                          required
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold text-right"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1 text-right flex items-center justify-between">
                          <span>توقيت الجلسة (الساعة)</span>
                          {editSessionTime && (
                            <span className="text-[10px] font-bold text-amber-700">
                              {formatSessionTimeDisplay(editSessionTime)}
                            </span>
                          )}
                        </label>
                        <input
                          type="time"
                          value={normalizeTimeTo24Hour(editSessionTime, isExp ? '10:00' : '09:00')}
                          onChange={(e) => setEditSessionTime(e.target.value)}
                          required
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold text-right"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1 text-right">
                        {isDet ? 'موضوع جلسة التجديد وطلبات الدفاع' : 'موضوع الجلسة والطلبات المطلوبة'}
                      </label>
                      <input
                        type="text"
                        value={editSessionSubject}
                        onChange={(e) => setEditSessionSubject(e.target.value)}
                        required
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-right"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1 text-right">المحامي المسؤول والمكلف بالحضور</label>
                      <select
                        value={editSessionLawyer}
                        onChange={(e) => setEditSessionLawyer(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-right"
                      >
                        <option value="">اختر محامياً</option>
                        {distinctLawyers.map(l => (
                          <option key={l.id} value={l.id}>{l.fullName} ({l.title})</option>
                        ))}
                      </select>
                    </div>

                    {/* Decision, Next Hearing Date & Outcome Details (for court/expert sessions only; detention decisions are recorded solely via «تسجيل القرار») */}
                    <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-3">
                      <div className="flex items-center gap-1.5 font-black text-xs text-slate-900 border-b border-slate-200/80 pb-2">
                        <FileText className="w-3.5 h-3.5 text-amber-600" />
                        <span>{isDet ? 'تفاصيل إضافية وملاحظات جلسة التجديد (اختياري)' : 'القرار والمنطوق وتفاصيل المتابعة (اختياري)'}</span>
                      </div>

                      {!isDet && (
                        <>
                          <div>
                            <label className="block text-xs font-bold text-slate-800 mb-1 text-right">
                              قرار الجلسة / ما انتهت إليه
                            </label>
                            <textarea
                              value={editSessionDecision}
                              onChange={(e) => setEditSessionDecision(e.target.value)}
                              rows={2}
                              placeholder="مثال: حجز الدعوى للحكم، أو التأجيل للمستندات..."
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-right font-medium resize-none"
                            />
                          </div>

                          {!isExp ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-bold text-slate-800 mb-1 text-right">تحديد الجلسة القادمة (إن وجدت)</label>
                                <input
                                  type="date"
                                  value={editSessionNextHearingDate}
                                  onChange={(e) => setEditSessionNextHearingDate(e.target.value)}
                                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-right"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-slate-800 mb-1 text-right flex items-center justify-between">
                                  <span>الدائرة</span>
                                  <span className="text-[10px] font-normal text-slate-500">مقترحة من الجلسة السابقة ويمكن تعديلها</span>
                                </label>
                                <input
                                  type="text"
                                  value={editSessionNextHearingCircuit}
                                  onChange={(e) => setEditSessionNextHearingCircuit(e.target.value)}
                                  placeholder="أدخل أو عدّل الدائرة..."
                                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-right text-slate-900"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-bold text-slate-800 mb-1 text-right">يوم وتاريخ الجلسة القادمة (إن وجدت)</label>
                                <input
                                  type="date"
                                  value={editSessionNextHearingDate}
                                  onChange={(e) => setEditSessionNextHearingDate(e.target.value)}
                                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-right"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-slate-800 mb-1 text-right flex items-center justify-between">
                                  <span>ساعة الجلسة القادمة</span>
                                  {editSessionNextHearingTime && (
                                    <span className="text-[10px] font-bold text-indigo-700">
                                      {formatSessionTimeDisplay(editSessionNextHearingTime)}
                                    </span>
                                  )}
                                </label>
                                <input
                                  type="time"
                                  value={normalizeTimeTo24Hour(editSessionNextHearingTime, '10:00')}
                                  onChange={(e) => setEditSessionNextHearingTime(e.target.value)}
                                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-right"
                                />
                              </div>
                            </div>
                          )}

                          <div>
                            <label className="block text-xs font-bold text-slate-800 mb-1 text-right">حالة الجلسة</label>
                            <select
                              value={editSessionDecision ? 'completed' : (editSessionNextHearingDate ? 'postponed' : editSessionStatus)}
                              onChange={(e) => setEditSessionStatus(e.target.value as HearingSession['status'])}
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-right"
                            >
                              <option value="pending">قادمة / قيد الانتظار</option>
                              <option value="completed">منتهية (تم إثبات القرار)</option>
                              <option value="postponed">مؤجلة لجلسة قادمة</option>
                            </select>
                          </div>
                        </>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1 text-right">ما تم بالجلسة والإجراءات</label>
                        <input
                          type="text"
                          value={editSessionWhatHappened}
                          onChange={(e) => setEditSessionWhatHappened(e.target.value)}
                          placeholder="مثال: حضر الأستاذ ومعه المستندات وطلب أجلاً للمذكرات"
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-right"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1 text-right">الطلبات والمطلوب للجلسة القادمة</label>
                        <input
                          type="text"
                          value={editSessionRequirements}
                          onChange={(e) => setEditSessionRequirements(e.target.value)}
                          placeholder="مثال: إعلان بالدعوى الفرعية وسداد الأمانة"
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-right"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1 text-right">ملاحظات إضافية</label>
                        <input
                          type="text"
                          value={editSessionNotes}
                          onChange={(e) => setEditSessionNotes(e.target.value)}
                          placeholder="أي ملاحظات أو تنبيهات إضافية للمكتب"
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-right"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={isSubmittingEdit}
                        onClick={() => setEditingSession(null)}
                        className="bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs px-4 py-2 rounded-xl font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmittingEdit}
                        className={`font-black text-xs px-5 py-2 rounded-xl shadow-md cursor-pointer active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed ${
                          isDet
                            ? 'bg-rose-700 hover:bg-rose-800 text-white'
                            : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950'
                        }`}
                      >
                        {isSubmittingEdit
                          ? 'جاري الحفظ...'
                          : isDet
                          ? 'حفظ تعديلات جلسة التجديد'
                          : 'حفظ التعديلات'}
                      </button>
                    </div>
                  </form>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Detention Renewals Modal for comprehensive case renewals */}
      {detentionModalCase && detentionModalCase.isInvestigationActive && onUpdateCase && (
        <DetentionRenewalsModal
          isOpen={!!detentionModalCase && !!detentionModalCase.isInvestigationActive}
          initialDate={detentionModalInitialDate}
          onClose={() => {
            setDetentionModalCase(null);
            setDetentionModalInitialDate(undefined);
          }}
          caseData={detentionModalCase}
          onUpdateCase={async (updated) => {
            await onUpdateCase(updated);
            setDetentionModalCase(updated);
          }}
          currentUser={currentUser}
          onUpdateSession={onUpdateSession}
          sessions={sessions}
        />
      )}

      {/* Linked Request / Announcement / Warning Details Modal opened from an Agenda Ticket */}
      {selectedAgendaTicket && (
        <div
          className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs z-[110] flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={closeAgendaTicketModal}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-teal-200 overflow-hidden my-auto animate-scaleUp max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
            dir="rtl"
          >
            {/* Modal Header */}
            <div className="bg-gradient-to-l from-teal-900 via-teal-800 to-slate-900 text-white p-4 sm:p-5 flex items-start justify-between gap-3 shrink-0">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-teal-500/25 border border-teal-400/50 flex items-center justify-center text-teal-200 shrink-0">
                  <BookmarkCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-teal-500 text-slate-950">
                      تذاكر المتابعة
                    </span>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-white/15 text-teal-100 border border-white/20">
                      {selectedAgendaTicket.procedureType} رقم{' '}
                      {selectedAgendaTicket.referenceNumber}
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-base font-black text-white leading-snug">
                    {selectedAgendaTicket.title}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={closeAgendaTicketModal}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {ticketDetailError && (
                <div
                  role="alert"
                  className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{ticketDetailError}</span>
                </div>
              )}

              {ticketDetailFeedback && (
                <div
                  role="status"
                  className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 flex items-start gap-2 text-xs font-bold"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{ticketDetailFeedback}</span>
                </div>
              )}

              {/* 1. Ticket Follow-up Card with View / Edit / Add Another Date / Delete */}
              <div className="bg-teal-50/50 border border-teal-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-teal-200/80 pb-2.5">
                  <div className="flex items-center gap-2 text-xs font-black text-teal-950">
                    <BookmarkCheck className="w-4 h-4 text-teal-700" />
                    <span>بيانات تذكرة المتابعة بالأجندة</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-md border text-[11px] font-black ${
                        getTicketStatusMeta(selectedAgendaTicket.status).badgeClass
                      }`}
                    >
                      {selectedAgendaTicket.status}
                    </span>
                    {onSaveAgendaTicket && !isEditingAgendaTicket && (
                      <button
                        type="button"
                        onClick={() => handleStartEditAgendaTicket(selectedAgendaTicket)}
                        className="px-2.5 py-1 bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit className="w-3 h-3" />
                        <span>تعديل التذكرة</span>
                      </button>
                    )}
                    {onSaveAgendaTicket && !isAddingExtraTicketDate && (
                      <button
                        type="button"
                        onClick={() => handleStartAddExtraTicketDate(selectedAgendaTicket)}
                        className="px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CalendarPlus className="w-3 h-3" />
                        <span>إضافة تاريخ متابعة آخر</span>
                      </button>
                    )}
                    {onDeleteAgendaTicket && (
                      <button
                        type="button"
                        onClick={() => {
                          setTicketDetailError(null);
                          setConfirmDeleteAgendaTicket(selectedAgendaTicket);
                        }}
                        className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>حذف التذكرة</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Edit Ticket Form */}
                {isEditingAgendaTicket ? (
                  <form
                    onSubmit={(e) => void handleSaveEditAgendaTicket(e, selectedAgendaTicket)}
                    className="bg-white border border-teal-200 rounded-xl p-3.5 space-y-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <span className="font-black text-slate-900">تعديل بيانات التذكرة</span>
                      <button
                        type="button"
                        onClick={() => setIsEditingAgendaTicket(false)}
                        disabled={isSavingTicketEdit}
                        className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">موضوع التذكرة *</label>
                      <input
                        type="text"
                        required
                        value={editTicketTitle}
                        onChange={(e) => setEditTicketTitle(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">تاريخ المتابعة *</label>
                        <input
                          type="date"
                          required
                          value={editTicketDate}
                          onChange={(e) => setEditTicketDate(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">حالة التذكرة</label>
                        <select
                          value={editTicketStatus}
                          onChange={(e) => setEditTicketStatus(e.target.value as AgendaTicketStatus)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600"
                        >
                          <option value="قيد المتابعة">قيد المتابعة</option>
                          <option value="تم التنفيذ">تم التنفيذ</option>
                          <option value="تم الإلغاء">تم الإلغاء</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">تفاصيل ما يجب متابعته</label>
                      <textarea
                        rows={2}
                        value={editTicketDetails}
                        onChange={(e) => setEditTicketDetails(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    {selectedAgendaTicket.procedureType === 'طلب' ? (
                      <div className="space-y-3 bg-sky-50/50 border border-sky-200 rounded-xl p-3">
                        <div className="font-black text-sky-950">متابعة تنفيذ الطلب</div>
                        <div>
                          <label className="block font-bold text-slate-800 mb-1">
                            ما تم إنجازه من عمل
                          </label>
                          <textarea
                            rows={2}
                            value={editTicketWorkCompleted}
                            onChange={(e) => setEditTicketWorkCompleted(e.target.value)}
                            placeholder="سجّل ما تم اتخاذه من إجراءات أو ما تم إنجازه بشأن الطلب..."
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-800 mb-1">ملاحظات (اختياري)</label>
                          <textarea
                            rows={2}
                            value={editTicketNotes}
                            onChange={(e) => setEditTicketNotes(e.target.value)}
                            placeholder="أي ملاحظات إضافية..."
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3 bg-teal-50/40 border border-teal-200 rounded-xl p-3">
                        <div className="font-black text-teal-950">
                          {selectedAgendaTicket.procedureType === 'إعلان'
                            ? 'متابعة استلام ونتيجة الإعلان'
                            : 'متابعة استلام ونتيجة الإنذار'}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-bold text-slate-800 mb-1">حالة الاستلام</label>
                            <select
                              value={editTicketReceiptStatus}
                              onChange={(e) => {
                                const nextReceipt = e.target.value as AgendaTicketReceiptStatus;
                                setEditTicketReceiptStatus(nextReceipt);
                                if (nextReceipt !== 'تم الاستلام') {
                                  setEditTicketAnnouncementResult('');
                                }
                              }}
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600"
                            >
                              <option value="">-- لم تُحدد حالة الاستلام بعد --</option>
                              <option value="تم الاستلام">تم الاستلام</option>
                              <option value="لم يتم الاستلام">لم يتم الاستلام</option>
                            </select>
                          </div>
                          {editTicketReceiptStatus === 'تم الاستلام' && (
                            <div>
                              <label className="block font-bold text-slate-800 mb-1">
                                نتيجة الإعلان (مستقلة عن الاستلام)
                              </label>
                              <select
                                value={editTicketAnnouncementResult}
                                onChange={(e) =>
                                  setEditTicketAnnouncementResult(
                                    e.target.value as AgendaTicketAnnouncementResult
                                  )
                                }
                                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600"
                              >
                                <option value="">-- حدد نتيجة الإعلان --</option>
                                <option value="تم الإعلان">تم الإعلان</option>
                                <option value="لم يتم الإعلان">لم يتم الإعلان</option>
                              </select>
                            </div>
                          )}
                        </div>
                        <div>
                          <label className="block font-bold text-slate-800 mb-1">ملاحظات</label>
                          <textarea
                            rows={2}
                            value={editTicketNotes}
                            onChange={(e) => setEditTicketNotes(e.target.value)}
                            placeholder={
                              selectedAgendaTicket.procedureType === 'إعلان'
                                ? 'سجّل أي تفاصيل تخص الإعلان أو المحضر أو سبب عدم الإعلان...'
                                : 'سجّل تفاصيل الإنذار وما تم بشأنه...'
                            }
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSavingTicketEdit}
                        onClick={() => setIsEditingAgendaTicket(false)}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        disabled={isSavingTicketEdit}
                        className="px-4 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white rounded-xl font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isSavingTicketEdit ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>{isSavingTicketEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="bg-white rounded-xl border border-teal-100 p-2.5">
                        <span className="text-[10px] text-slate-500 block">تاريخ المتابعة</span>
                        <strong className="font-mono tabular-nums font-black text-teal-900">
                          {selectedAgendaTicket.followUpDate}
                        </strong>
                      </div>
                      <div className="bg-white rounded-xl border border-teal-100 p-2.5">
                        <span className="text-[10px] text-slate-500 block">الجهة / العنصر المرتبط</span>
                        <strong className="font-bold text-xs text-slate-800 block truncate">
                          {selectedAgendaTicket.linkedEntityName || 'بدون ارتباط'}
                        </strong>
                      </div>
                    </div>

                    {selectedAgendaTicket.followUpDetails && (
                      <div className="bg-white rounded-xl border border-teal-100 p-3 text-xs">
                        <span className="text-[10px] font-bold text-slate-500 block mb-1">
                          تفاصيل ما يجب متابعته
                        </span>
                        <p className="text-slate-800 font-semibold leading-relaxed whitespace-pre-line">
                          {selectedAgendaTicket.followUpDetails}
                        </p>
                      </div>
                    )}

                    {/* تسجيل / عرض وتعديل نتيجة التنفيذ والملاحظات وفق نوع الإجراء */}
                    {onSaveAgendaTicket ? (
                      <form
                        onSubmit={(e) => void handleSaveTicketOutcome(e, selectedAgendaTicket)}
                        className="bg-white rounded-xl border border-teal-200 p-3.5 space-y-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                          <span className="font-black text-slate-900">
                            {selectedAgendaTicket.procedureType === 'طلب'
                              ? 'نتيجة المتابعة وما تم إنجازه من عمل'
                              : selectedAgendaTicket.procedureType === 'إعلان'
                              ? 'حالة الاستلام ونتيجة الإعلان والملاحظات'
                              : 'حالة الاستلام ونتيجة الإنذار والملاحظات'}
                          </span>
                          <span className="text-[10px] text-slate-500 font-semibold">
                            تحفظ داخل هذه التذكرة فقط
                          </span>
                        </div>

                        {selectedAgendaTicket.procedureType === 'طلب' ? (
                          <div className="space-y-3">
                            <div>
                              <label className="block font-bold text-slate-800 mb-1">
                                ما تم إنجازه من عمل
                              </label>
                              <textarea
                                rows={3}
                                value={outcomeWorkCompleted}
                                onChange={(e) => setOutcomeWorkCompleted(e.target.value)}
                                placeholder="سجّل ما تم اتخاذه من إجراءات أو ما تم إنجازه بشأن الطلب..."
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                              />
                            </div>
                            <div>
                              <label className="block font-bold text-slate-800 mb-1">
                                ملاحظات (اختياري)
                              </label>
                              <textarea
                                rows={2}
                                value={outcomeFollowUpNotes}
                                onChange={(e) => setOutcomeFollowUpNotes(e.target.value)}
                                placeholder="أي ملاحظات إضافية حول الطلب..."
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block font-bold text-slate-800 mb-1">
                                  حالة الاستلام
                                </label>
                                <select
                                  value={outcomeReceiptStatus}
                                  onChange={(e) => {
                                    const nextReceipt = e.target.value as AgendaTicketReceiptStatus;
                                    setOutcomeReceiptStatus(nextReceipt);
                                    if (nextReceipt !== 'تم الاستلام') {
                                      setOutcomeAnnouncementResult('');
                                    }
                                  }}
                                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600 cursor-pointer"
                                >
                                  <option value="">-- لم تُحدد حالة الاستلام بعد --</option>
                                  <option value="تم الاستلام">تم الاستلام</option>
                                  <option value="لم يتم الاستلام">لم يتم الاستلام</option>
                                </select>
                              </div>

                              {outcomeReceiptStatus === 'تم الاستلام' && (
                                <div>
                                  <label className="block font-bold text-slate-800 mb-1">
                                    نتيجة الإعلان
                                  </label>
                                  <select
                                    value={outcomeAnnouncementResult}
                                    onChange={(e) =>
                                      setOutcomeAnnouncementResult(
                                        e.target.value as AgendaTicketAnnouncementResult
                                      )
                                    }
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600 cursor-pointer"
                                  >
                                    <option value="">-- حدد نتيجة الإعلان --</option>
                                    <option value="تم الإعلان">تم الإعلان</option>
                                    <option value="لم يتم الإعلان">لم يتم الإعلان</option>
                                  </select>
                                </div>
                              )}
                            </div>

                            {outcomeReceiptStatus === 'تم الاستلام' && (
                              <p className="text-[11px] text-teal-800/85 font-semibold">
                                تنبيه: استلام {selectedAgendaTicket.procedureType} لا يعني إتمام الإعلان؛ يجب تسجيل نتيجة الإعلان بشكل مستقل.
                              </p>
                            )}

                            <div>
                              <label className="block font-bold text-slate-800 mb-1">ملاحظات</label>
                              <textarea
                                rows={2}
                                value={outcomeFollowUpNotes}
                                onChange={(e) => setOutcomeFollowUpNotes(e.target.value)}
                                placeholder={
                                  selectedAgendaTicket.procedureType === 'إعلان'
                                    ? 'سجّل أي تفاصيل تخص الإعلان أو المحضر أو سبب عدم الإعلان...'
                                    : 'سجّل تفاصيل الإنذار وما تم بشأنه...'
                                }
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-slate-100">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-700">حالة التنفيذ:</span>
                            <select
                              value={outcomeTicketStatus}
                              onChange={(e) =>
                                setOutcomeTicketStatus(e.target.value as AgendaTicketStatus)
                              }
                              className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-teal-600 cursor-pointer"
                            >
                              <option value="قيد المتابعة">قيد المتابعة</option>
                              <option value="تم التنفيذ">تم التنفيذ</option>
                              <option value="تم الإلغاء">تم الإلغاء</option>
                            </select>
                          </div>

                          <button
                            type="submit"
                            disabled={isSavingTicketOutcome}
                            className="min-h-[36px] px-4 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {isSavingTicketOutcome ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Save className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isSavingTicketOutcome ? 'جاري الحفظ...' : 'حفظ نتيجة المتابعة'}
                            </span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="space-y-2 text-xs">
                        {selectedAgendaTicket.procedureType === 'طلب' ? (
                          <>
                            {selectedAgendaTicket.workCompleted && (
                              <div className="bg-white rounded-xl border border-sky-200 p-3">
                                <span className="text-[10px] font-bold text-sky-800 block mb-1">
                                  ما تم إنجازه من عمل
                                </span>
                                <p className="text-slate-800 whitespace-pre-line">
                                  {selectedAgendaTicket.workCompleted}
                                </p>
                              </div>
                            )}
                            {selectedAgendaTicket.followUpNotes && (
                              <div className="bg-white rounded-xl border border-slate-200 p-3">
                                <span className="text-[10px] font-bold text-slate-500 block mb-1">
                                  ملاحظات
                                </span>
                                <p className="text-slate-700 whitespace-pre-line">
                                  {selectedAgendaTicket.followUpNotes}
                                </p>
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            {(selectedAgendaTicket.receiptStatus ||
                              selectedAgendaTicket.announcementResult) && (
                              <div className="flex items-center gap-2 flex-wrap">
                                {selectedAgendaTicket.receiptStatus && (
                                  <span className="px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 font-black">
                                    الاستلام: {selectedAgendaTicket.receiptStatus}
                                  </span>
                                )}
                                {selectedAgendaTicket.receiptStatus === 'تم الاستلام' && (
                                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-black">
                                    نتيجة الإعلان:{' '}
                                    {selectedAgendaTicket.announcementResult || 'لم تُحدد بعد'}
                                  </span>
                                )}
                              </div>
                            )}
                            {selectedAgendaTicket.followUpNotes && (
                              <div className="bg-white rounded-xl border border-slate-200 p-3">
                                <span className="text-[10px] font-bold text-slate-500 block mb-1">
                                  ملاحظات
                                </span>
                                <p className="text-slate-700 whitespace-pre-line">
                                  {selectedAgendaTicket.followUpNotes}
                                </p>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* Inline Add Another Follow-up Date Form */}
                {isAddingExtraTicketDate && (
                  <form
                    onSubmit={(e) => void handleSaveExtraTicketDate(e, selectedAgendaTicket)}
                    className="bg-white border border-teal-300 rounded-xl p-3.5 space-y-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-teal-100 pb-2">
                      <span className="font-black text-teal-950">
                        إضافة تاريخ متابعة آخر (تذكرة مستقلة لنفس {selectedAgendaTicket.procedureType})
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsAddingExtraTicketDate(false)}
                        disabled={isSavingExtraTicket}
                        className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">تاريخ المتابعة الجديد *</label>
                        <input
                          type="date"
                          required
                          value={extraTicketDate}
                          onChange={(e) => setExtraTicketDate(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">موضوع التذكرة *</label>
                        <input
                          type="text"
                          required
                          value={extraTicketTitle}
                          onChange={(e) => setExtraTicketTitle(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">تفاصيل ما يجب متابعته</label>
                      <textarea
                        rows={2}
                        value={extraTicketDetails}
                        onChange={(e) => setExtraTicketDetails(e.target.value)}
                        placeholder="حدد تفاصيل المتابعة للموعد الجديد (تبدأ بدون نقل بيانات التذكرة السابقة)..."
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSavingExtraTicket}
                        onClick={() => setIsAddingExtraTicketDate(false)}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        disabled={isSavingExtraTicket}
                        className="px-4 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white rounded-xl font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isSavingExtraTicket ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>{isSavingExtraTicket ? 'جاري الحفظ...' : 'حفظ التذكرة'}</span>
                      </button>
                    </div>
                  </form>
                )}

                {onUpdateAgendaTicketStatus && !isEditingAgendaTicket && (
                  <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-teal-900">
                      تحديث سريع لحالة التذكرة (تُحفظ التذاكر المنفذة كسجل تاريخي):
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(['قيد المتابعة', 'تم التنفيذ', 'تم الإلغاء'] as AgendaTicketStatus[]).map(
                        (st) => (
                          <button
                            key={st}
                            type="button"
                            disabled={isUpdatingTicketStatus || selectedAgendaTicket.status === st}
                            onClick={() =>
                              void handleChangeTicketStatusInModal(selectedAgendaTicket, st)
                            }
                            className={`px-3 py-1.5 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-55 ${
                              selectedAgendaTicket.status === st
                                ? getTicketStatusMeta(st).badgeClass
                                : 'bg-white hover:bg-teal-100 text-slate-800 border-teal-200'
                            }`}
                          >
                            {st}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Direct Open Action Replacing Embedded Linked Record Details */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs font-bold text-slate-700">
                  الانتقال المباشر إلى السجل المرتبط في قسم الطلبات والإعلانات والإنذارات
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const targetRecordId = selectedAgendaTicket.recordId;
                    const targetProcedureType = selectedAgendaTicket.procedureType;
                    closeAgendaTicketModal();
                    if (onOpenLinkedRequestNotice) {
                      onOpenLinkedRequestNotice(targetRecordId, targetProcedureType);
                    } else {
                      onNavigateToTab?.('requests');
                    }
                  }}
                  className="min-h-[40px] px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs transition-colors shrink-0"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>
                    {selectedAgendaTicket.procedureType === 'طلب'
                      ? 'فتح الطلب'
                      : selectedAgendaTicket.procedureType === 'إعلان'
                      ? 'فتح الإعلان'
                      : 'فتح الإنذار'}
                  </span>
                </button>
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={closeAgendaTicketModal}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Isolated Confirmation Modal for Deleting Only the Selected Agenda Follow-up Ticket */}
      {confirmDeleteAgendaTicket && (
        <div
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-[120] flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingAgendaTicket) setConfirmDeleteAgendaTicket(null);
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
                <h4 className="text-sm font-black text-slate-900">تأكيد حذف تذكرة المتابعة</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  هل أنت متأكد من حذف التذكرة «{confirmDeleteAgendaTicket.title}» المجدولة بتاريخ{' '}
                  <span className="font-mono font-bold">{confirmDeleteAgendaTicket.followUpDate}</span>؟
                </p>
              </div>
            </div>

            <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3 text-[11px] text-rose-900 font-semibold leading-relaxed">
              لن يتم حذف {confirmDeleteAgendaTicket.procedureType} رقم ({confirmDeleteAgendaTicket.referenceNumber}) أو أي تذاكر متابعة أخرى مرتبطة به.
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingAgendaTicket}
                onClick={() => setConfirmDeleteAgendaTicket(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isDeletingAgendaTicket}
                onClick={() => void handleConfirmDeleteAgendaTicket()}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isDeletingAgendaTicket ? (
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

      {/* Full Interactive Service Ticket Modal opened from Agenda «التذاكر» */}
      <AgendaServiceTicketModal
        ticket={selectedServiceTicket}
        cases={cases}
        clients={clients}
        companies={companies}
        users={users}
        currentUser={currentUser}
        onClose={() => setSelectedServiceTicketId(null)}
        onSaveTicket={onSaveServiceTicket}
        onOpenOriginalTicket={handleJumpToOriginalServiceTicket}
        onOpenCaseFile={onOpenCaseFile}
      />

      <DeleteSessionPasswordModal
        isOpen={!!pendingDeleteSession}
        session={pendingDeleteSession}
        currentUser={currentUser}
        onClose={() => setPendingDeleteSession(null)}
        onConfirmDelete={async () => {
          if (pendingDeleteSession && onDeleteSession) {
            await onDeleteSession(pendingDeleteSession.id);
          }
        }}
      />
    </div>
  );
}
