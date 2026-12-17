/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Case, Client, CaseType, LitigationDegree, User, CaseFile, Company, CompanyPartner, CompanyDoc, HearingSession, LegalTask, CaseClient, Opponent, DetentionRenewalRecord, CaseNote, RequestNoticeRecord, RequestNoticeAttachment, AgendaTicket, AgendaTicketStatus, RequestNoticeProcedureType, AuditLog } from '../types';
import CaseNoteModal from './CaseNoteModal';
import { 
  Search, Plus, FilePlus2, RotateCcw, Gavel, FileText, UserCheck, Calendar, Archive, Eye, Printer, Download,
  Trash2, PlusCircle, Paperclip, CheckCircle, HelpCircle, X, ShieldAlert, Coins, Scale,
  Building2, Phone, Mail, MapPin, UserPlus, Users, FileUp, AlertTriangle, AlertCircle, MessageSquare, Upload, RefreshCw,
  ZoomIn, ZoomOut, RotateCw, Maximize2, Minimize2, ChevronRight, ChevronLeft, ChevronDown, ChevronUp,
  ArrowRight, Globe, FolderOpen, Briefcase, Link, Clock, Lock, Check
} from 'lucide-react';
import { 
  BaseModal, FormCard, SectionHeader, FormGrid, FormField, 
  PrimaryButton, SecondaryButton, DangerButton 
} from './FormComponents';
import { suggestHearingSession, checkIfRelatesToHearing, extractHearingDate, getClosestUpcomingSession, resolveSessionActualType } from '../utils/hearingSync';
import { saveFileToIndexedDB, getFileFromIndexedDB, deleteFileFromIndexedDB, deleteStoredR2File, getProxiedUrl, uploadToR2 } from '../utils/fileStorage';
import { getEffectiveStageInfo, computeCaseDegree, getCaseDegreeDisplayLabel } from '../utils/stageUtils';
import { getStateCouncilStageTracks } from '../utils/hearingSync';
import MultiUploadManager from './MultiUploadManager';
import { toAr } from '../utils/arabicNumbers';
import { CourtSelect } from '../utils/courts';
import { ref, uploadBytes, getDownloadURL, deleteObject, uploadBytesResumable } from "firebase/storage";
import { storage } from "../services/firebase";
import SmartCaseFile from './SmartCaseFile';
import { validateNationalId } from '../utils/validation';
import { useBackHandler } from '../utils/navigationManager';
import { generateCaseReportHTML } from '../utils/caseReportGenerator';
import { 
  generateAllCasesComprehensiveReportHTML, 
  generateAllCompaniesComprehensiveReportHTML, 
  openPrintReportWindow 
} from '../utils/comprehensivePdfReportGenerator';
import { ComprehensiveCaseReportModal } from './ComprehensiveCaseReportModal';
import { DetentionRenewalsModal } from './DetentionRenewalsModal';
import CaseDocumentsModal, { extractR2StorageKey, buildR2DeleteTarget } from './CaseDocumentsModal';
import DocumentViewerModal from './DocumentViewerModal';
import WhatsAppShareButton from './WhatsAppShareButton';
import SearchableClientDropdown from './SearchableClientDropdown';
import { isExpertSession, isDetentionSession } from './SessionCard';

/**
 * Uploads a file securely and reliably to Cloudflare R2 using a presigned URL.
 * This ensures files are permanently stored in the cloud, bypassing serverless payload limits.
 */
function uploadFile(
  storageRef: any,
  file: File,
  fileId: string,
  onSaveToFirestore?: (downloadURL: string) => Promise<void>
): Promise<string> {
  return new Promise(async (resolve, reject) => {
    console.log(`[R2 Presigned Upload]: Starting upload for file "${file.name}" (ID: ${fileId})...`);

    try {
      const downloadURL = await uploadToR2(file);

      // Call onSaveToFirestore directly with the cloud URL so it gets saved to Firestore
      if (onSaveToFirestore) {
        await onSaveToFirestore(downloadURL);
        console.log("[Firestore Sync]: Saved permanent cloud URL successfully.");
      }

      resolve(downloadURL);
    } catch (error: any) {
      console.error("[R2 Presigned Upload Error]:", error);
      reject(error);
    }
  });
}

interface CasesPanelProps {
  cases: Case[];
  clients: Client[];
  companies: Company[];
  users: User[];
  currentUser: User;
  onAddCase: (c: Case) => Promise<void> | void;
  onUpdateCase: (c: Case) => Promise<void> | void;
  onArchiveCase: (caseId: string, reason: string, notes: string) => void;
  onDeleteCase: (caseId: string, reason: string, passwordConfirm: string) => boolean;
  onAddCompany: (co: Company) => void;
  onUpdateCompany: (co: Company) => Promise<void> | void;
  onArchiveCompany: (coId: string, reason: string, notes: string) => void;
  onDeleteCompany: (companyId: string) => void;
  onAddClient?: (c: Client) => Promise<void> | void;
  onUpdateClient?: (c: Client) => Promise<void> | void;
  onAddAuditLog?: (user: User, action: string, details: string, extras?: any) => void;
  onAddTask?: (task: LegalTask) => void;
  sessions?: HearingSession[];
  onAddSession?: (session: HearingSession) => Promise<void> | void;
  onUpdateSession?: (session: HearingSession) => void;
  onDeleteSession?: (sessionId: string) => void;
  tasks?: LegalTask[];
  onNavigateToTab?: (tab: string) => void;
  externalSearchQuery?: string;
  onClearExternalSearch?: () => void;
  selectedCaseId?: string | null;
  onClearSelectedCaseId?: () => void;
  returnToClient?: { id: string; name: string } | null;
  onSetReturnToClient?: (ret: { id: string; name: string } | null) => void;
  onSetSelectedClientIdForReturn?: (id: string | null) => void;
  requestsNotices?: RequestNoticeRecord[];
  agendaTickets?: AgendaTicket[];
  auditLogs?: AuditLog[];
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

// Cache the PDF worker blob URL globally to bypass iframe CORS/sandboxing in popup windows
let cachedPdfWorkerBlobUrl = '';

const getPdfWorkerBlobUrl = async (): Promise<string> => {
  if (cachedPdfWorkerBlobUrl) return cachedPdfWorkerBlobUrl;
  const urls = [
    '/pdf.worker.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js',
    'https://unpkg.com/pdfjs-dist@3.4.120/build/pdf.worker.min.js'
  ];
  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        const text = await response.text();
        const blob = new Blob([text], { type: 'application/javascript' });
        cachedPdfWorkerBlobUrl = URL.createObjectURL(blob);
        return cachedPdfWorkerBlobUrl;
      }
    } catch (e) {
      console.warn(`Failed to fetch PDF worker from ${url}, trying next:`, e);
    }
  }
  return '/pdf.worker.min.js';
};

import PartyRoleSelect, { capacityOptions, SearchableDropdown } from './PartyRoleSelect';

export default function CasesPanel({ 
  cases, clients, companies, users, currentUser, onAddCase, onUpdateCase, onArchiveCase, onDeleteCase,
  onAddCompany, onUpdateCompany, onArchiveCompany, onDeleteCompany,
  onAddClient, onUpdateClient, onAddAuditLog, onAddTask,
  sessions = [], onAddSession, onUpdateSession, onDeleteSession, tasks = [], onNavigateToTab,
  externalSearchQuery, onClearExternalSearch, selectedCaseId, onClearSelectedCaseId,
  returnToClient, onSetReturnToClient, onSetSelectedClientIdForReturn,
  requestsNotices = [], agendaTickets = [], auditLogs = [], onOpenLinkedRequestNotice,
  onSaveRequestNotice, onUpdateRequestNoticeAttachments, onSaveAgendaTicket, onUpdateAgendaTicketStatus, onDeleteAgendaTicket
}: CasesPanelProps) {
  
  // Tab within panel: Cases vs Companies
  const [activeSubTab, setActiveSubTab] = useState<'cases' | 'companies'>('cases');

  // States
  const [searchQuery, setSearchQuery] = useState('');

  // States for recording/editing court decisions within CasesPanel
  const [decisionSession, setDecisionSession] = useState<HearingSession | null>(null);
  const [decisionText, setDecisionText] = useState('');
  const [decisionNextHearingDate, setDecisionNextHearingDate] = useState('');
  const [decisionNextHearingTime, setDecisionNextHearingTime] = useState('09:00');
  const [rollPhotoUrl, setRollPhotoUrl] = useState('');

  // Effect to automatically open case document viewer when navigated with a specific caseId
  useEffect(() => {
    if (selectedCaseId && cases.length > 0) {
      const targetCase = cases.find(c => c.id === selectedCaseId);
      if (targetCase) {
        setShowDocViewer(targetCase);
        setDocViewerTab('docs');
      }
    } else if (externalSearchQuery && cases.length > 0) {
      const targetCase = cases.find(c => c.id === externalSearchQuery) || cases.find(c => c.caseNumberFirstInstance === externalSearchQuery);
      if (targetCase) {
        setShowDocViewer(targetCase);
        setDocViewerTab('docs');
      }
    }
  }, [selectedCaseId, externalSearchQuery, cases]);


  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('الكل');
  const [selectedDegreeFilter, setSelectedDegreeFilter] = useState<string>('الكل');
  const [selectedCourtFilter, setSelectedCourtFilter] = useState<string>('الكل');
  const [onlyInvestigationFilter, setOnlyInvestigationFilter] = useState<boolean>(false);

  // Company management states
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [activeCompanyFormTab, setActiveCompanyFormTab] = useState<'primary' | 'partners' | 'documents' | 'tasks' | 'clients'>('primary');
  const [companyStageTab, setCompanyStageTab] = useState<'establishment' | 'post-establishment'>('establishment');
  const [selectedClientToLink, setSelectedClientToLink] = useState('');
  const [showNewClientForm, setShowNewClientForm] = useState(false);

  // Quick Client creation states
  const [newClientName, setNewClientName] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newClientNationalId, setNewClientNationalId] = useState('');
  const [newClientAddress, setNewClientAddress] = useState('');
  const [newClientJob, setNewClientJob] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientNotes, setNewClientNotes] = useState('');

  // Quick Task creation states
  const [companyTaskTitle, setCompanyTaskTitle] = useState('');
  const [companyTaskDesc, setCompanyTaskDesc] = useState('');
  const [companyTaskDueDate, setCompanyTaskDueDate] = useState(new Date().toISOString().split('T')[0]);
  const [companyTaskAssignedTo, setCompanyTaskAssignedTo] = useState('');
  const [companyTaskPriority, setCompanyTaskPriority] = useState<'عاجلة' | 'عالية' | 'متوسطة' | 'منخفضة'>('متوسطة');

  // Archive Company Modal
  const [archiveCoTarget, setArchiveCoTarget] = useState<Company | null>(null);
  const [archiveCoReason, setArchiveCoReason] = useState('انتهاء التعاقد مع المكتب');
  const [customArchiveCoReason, setCustomArchiveCoReason] = useState('');
  const [archiveCoNotes, setArchiveCoNotes] = useState('');
  const [archiveCoPassword, setArchiveCoPassword] = useState('');
  const [archiveCoError, setArchiveCoError] = useState('');

  // View Company Documents Modal
  const [viewDocsCompany, setViewDocsCompany] = useState<Company | null>(null);

  // Company form states
  const [coName, setCoName] = useState('');
  const [coType, setCoType] = useState('شركة مساهمة');
  const [coRegister, setCoRegister] = useState('');
  const [coTaxCard, setCoTaxCard] = useState('');
  const [coVat, setCoVat] = useState('');
  const [coActivity, setCoActivity] = useState('');
  const [coAddress, setCoAddress] = useState('');
  const [coPhone, setCoPhone] = useState('');
  const [coOfficeFileNumber, setCoOfficeFileNumber] = useState('');
  const [coPartners, setCoPartners] = useState<CompanyPartner[]>([]);

  // Partner Form State (Temp)
  const [partName, setPartName] = useState('');
  const [partPercentage, setPartPercentage] = useState(50);
  const [partShare, setPartShare] = useState(1000000);
  const [partId, setPartId] = useState('');
  const [partPhone, setPartPhone] = useState('');
  const [partAddress, setPartAddress] = useState('');
  const [registerPartnerAsClient, setRegisterPartnerAsClient] = useState(true);
  const [autofillClientId, setAutofillClientId] = useState('');

  // Corporate doc form state (Temp) and IDs
  const [currentCompanyId, setCurrentCompanyId] = useState<string>('');
  const [isCompanyDocUploading, setIsCompanyDocUploading] = useState<boolean>(false);
  const [docName, setDocName] = useState('');
  const [docType, setDocType] = useState<'pdf' | 'word' | 'image'>('pdf');
  const [companyDocsList, setCompanyDocsList] = useState<CompanyDoc[]>([]);
  const [stagedCompanyFile, setStagedCompanyFile] = useState<{
    file?: File;
    fileUrl: string;
    type: 'pdf' | 'word' | 'image';
    size: string;
    originalName: string;
  } | null>(null);
  const companyFileInputRef = useRef<HTMLInputElement>(null);

  const [stagedSessionFile, setStagedSessionFile] = useState<{
    file?: File;
    fileUrl: string;
    type: 'pdf' | 'word' | 'image';
    size: string;
    originalName: string;
  } | null>(null);
  const sessionFileInputRef = useRef<HTMLInputElement>(null);

  // Delete company verification states
  const [deleteCompanyTarget, setDeleteCompanyTarget] = useState<Company | null>(null);
  const [deleteCompanyPassword, setDeleteCompanyPassword] = useState('');
  const [deleteCompanyError, setDeleteCompanyError] = useState('');

  // Edit / Add Modal state
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingCase, setEditingCase] = useState<Case | null>(null);
  const [activeFormTab, setActiveFormTab] = useState<'investigation' | 'judicial' | 'litigants' | 'financials' | 'attachments'>('investigation');

  // File Viewer & Print Modal
  const [showDocViewer, setShowDocViewer] = useState<Case | null>(null);
  const [docViewerTab, setDocViewerTab] = useState<'docs' | 'sessions'>('docs');
  const [showReportViewer, setShowReportViewer] = useState<Case | null>(null);
  const [detentionModalCase, setDetentionModalCase] = useState<Case | null>(null);
  const [documentsModalCase, setDocumentsModalCase] = useState<Case | null>(null);
  const [noteModalCase, setNoteModalCase] = useState<Case | null>(null);
  const [viewingCaseFile, setViewingCaseFile] = useState<{ file: CaseFile; caseData?: Case } | null>(null);

  // Inline Session Creation inside Case Viewer
  const [showAddSessionForm, setShowAddSessionForm] = useState(false);
  const [newSessDate, setNewSessDate] = useState('');
  const [newSessTime, setNewSessTime] = useState('09:00');
  const [newSessSubject, setNewSessSubject] = useState('');
  const [newSessLawyerId, setNewSessLawyerId] = useState('');

  // Archive Modal State
  const [archiveTarget, setArchiveTarget] = useState<Case | null>(null);
  const [archiveReason, setArchiveReason] = useState('صدر حكم نهائي');
  const [customArchiveReason, setCustomArchiveReason] = useState('');
  const [archiveNotes, setArchiveNotes] = useState('');
  const [archivePassword, setArchivePassword] = useState('');
  const [archiveError, setArchiveError] = useState('');

  // Permanent Delete Modal State (Only Super Admin)
  const [deleteTarget, setDeleteTarget] = useState<Case | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [deleteError, setDeleteError] = useState('');

  // Back button handlers for modals and viewers
  useBackHandler(showFormModal, () => {
    if (!editingCase) {
      saveNewCaseDraftNow();
    }
    setShowFormModal(false);
    setEditingCase(null);
  });
  useBackHandler(!!showDocViewer, () => setShowDocViewer(null));
  useBackHandler(!!showReportViewer, () => setShowReportViewer(null));
  useBackHandler(!!detentionModalCase, () => setDetentionModalCase(null));
  useBackHandler(!!documentsModalCase, () => setDocumentsModalCase(null));
  useBackHandler(!!noteModalCase, () => setNoteModalCase(null));
  useBackHandler(showCompanyModal, () => setShowCompanyModal(false));
  useBackHandler(showNewClientForm, () => setShowNewClientForm(false));
  useBackHandler(showAddSessionForm, () => setShowAddSessionForm(false));
  useBackHandler(!!archiveTarget, () => setArchiveTarget(null));
  useBackHandler(!!deleteTarget, () => setDeleteTarget(null));
  useBackHandler(!!decisionSession, () => setDecisionSession(null));
  useBackHandler(!!editingCompany, () => setEditingCompany(null));
  useBackHandler(!!archiveCoTarget, () => setArchiveCoTarget(null));
  useBackHandler(!!viewDocsCompany, () => setViewDocsCompany(null));
  useBackHandler(!!deleteCompanyTarget, () => setDeleteCompanyTarget(null));

  // Form Fields
  const [officeFileNo, setOfficeFileNo] = useState('');
  const [caseNo1st, setCaseNo1st] = useState('');
  const [caseYear1st, setCaseYear1st] = useState('2026');
  const [totalCaseNumber, setTotalCaseNumber] = useState('');
  const [administrativeNumber, setAdministrativeNumber] = useState('');
  const [administrativeYear, setAdministrativeYear] = useState('');
  const [misdemeanorNumber, setMisdemeanorNumber] = useState('');
  const [misdemeanorYear, setMisdemeanorYear] = useState('');
  const [caseNo2nd, setCaseNo2nd] = useState('');
  const [caseYear2nd, setCaseYear2nd] = useState('');
  const [cassationNumber, setCassationNumber] = useState('');
  const [cassationYear, setCassationYear] = useState('');
  const [court1st, setCourt1st] = useState('');
  const [venue1st, setVenue1st] = useState('');
  const [circuit1st, setCircuit1st] = useState('');
  const [court2nd, setCourt2nd] = useState('');
  const [venue2nd, setVenue2nd] = useState('');
  const [circuit2nd, setCircuit2nd] = useState('');
  const [courtCass, setCourtCass] = useState('');
  const [venueCass, setVenueCass] = useState('');
  const [circuitCass, setCircuitCass] = useState('');
  const [showAppealSection, setShowAppealSection] = useState(false);
  const [showCassationSection, setShowCassationSection] = useState(false);

  // First Instance Follow-up & Next Hearing (مستقلة لمرحلة أول درجة)
  const [noHearingSpecified1st, setNoHearingSpecified1st] = useState(false);
  const [nextHearing1st, setNextHearing1st] = useState('');
  const [nextHearingTime1st, setNextHearingTime1st] = useState('09:00');
  const [status1st, setStatus1st] = useState('متداولة بجلسات المحكمة');
  const [enforcementNo1st, setEnforcementNo1st] = useState('');

  // Appeal Follow-up & Next Hearing (مستقلة لمرحلة الاستئناف)
  const [noHearingSpecified2nd, setNoHearingSpecified2nd] = useState(false);
  const [nextHearing2nd, setNextHearing2nd] = useState('');
  const [nextHearingTime2nd, setNextHearingTime2nd] = useState('09:00');
  const [status2nd, setStatus2nd] = useState('متداولة بجلسات المحكمة');
  const [enforcementNo2nd, setEnforcementNo2nd] = useState('');

  // Cassation Follow-up & Next Hearing (مستقلة لمرحلة الطعن بالنقض)
  const [noHearingSpecifiedCass, setNoHearingSpecifiedCass] = useState(false);
  const [nextHearingCass, setNextHearingCass] = useState('');
  const [nextHearingTimeCass, setNextHearingTimeCass] = useState('09:00');
  const [statusCass, setStatusCass] = useState('متداولة بجلسات المحكمة');
  const [enforcementNoCass, setEnforcementNoCass] = useState('');

  const [caseType, setCaseType] = useState<CaseType>('جنح');
  const [customCaseType, setCustomCaseType] = useState('');
  // State Council dual independent sessions (قضايا مجلس الدولة فقط) — المراحل الثلاث
  const [sc1Enabled, setSc1Enabled] = useState(false);
  const [sc2Enabled, setSc2Enabled] = useState(false);
  const [sc3Enabled, setSc3Enabled] = useState(false);
  const [scCommDate, setScCommDate] = useState('');
  const [scCommTime, setScCommTime] = useState('09:00');
  const [scCommCircuit, setScCommCircuit] = useState('');
  const [scCommVenue, setScCommVenue] = useState('');
  const [scCourtDate, setScCourtDate] = useState('');
  const [scCourtTime, setScCourtTime] = useState('09:00');
  const [scCourtCircuit, setScCourtCircuit] = useState('');
  const [scCourtVenue, setScCourtVenue] = useState('');

  const [sc2CommDate, setSc2CommDate] = useState('');
  const [sc2CommTime, setSc2CommTime] = useState('09:00');
  const [sc2CommCircuit, setSc2CommCircuit] = useState('');
  const [sc2CommVenue, setSc2CommVenue] = useState('');
  const [sc2CourtDate, setSc2CourtDate] = useState('');
  const [sc2CourtTime, setSc2CourtTime] = useState('09:00');
  const [sc2CourtCircuit, setSc2CourtCircuit] = useState('');
  const [sc2CourtVenue, setSc2CourtVenue] = useState('');

  const [sc3CommDate, setSc3CommDate] = useState('');
  const [sc3CommTime, setSc3CommTime] = useState('09:00');
  const [sc3CommCircuit, setSc3CommCircuit] = useState('');
  const [sc3CommVenue, setSc3CommVenue] = useState('');
  const [sc3CourtDate, setSc3CourtDate] = useState('');
  const [sc3CourtTime, setSc3CourtTime] = useState('09:00');
  const [sc3CourtCircuit, setSc3CourtCircuit] = useState('');
  const [sc3CourtVenue, setSc3CourtVenue] = useState('');
  const [court, setCourt] = useState('');
  const [circuit, setCircuit] = useState('');
  const [noHearingSpecified, setNoHearingSpecified] = useState(false);
  const [nextHearing, setNextHearing] = useState('');
  const [nextHearingTime, setNextHearingTime] = useState('09:00');
  const [status, setStatus] = useState('متداولة بجلسات المحكمة');
  const [clientName, setClientName] = useState('');
  const [oppName, setOppName] = useState('');
  const [oppRole, setOppRole] = useState('مدعى عليه / خصم');
  const [oppAddress, setOppAddress] = useState('');
  const [oppLawyer, setOppLawyer] = useState('');
  const [oppPhone, setOppPhone] = useState('');
  const [oppLawyerPhone, setOppLawyerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [caseSubject, setCaseSubject] = useState('');
  const [prosecutor, setProsecutor] = useState('');
  const [enforcementNo, setEnforcementNo] = useState('');
  const [degree, setDegree] = useState<LitigationDegree>('أول درجة');
  const [totalFees, setTotalFees] = useState(15000);
  const [paidFees, setPaidFees] = useState(5000);
  const [assignedLawyer, setAssignedLawyer] = useState('');
  const [formClients, setFormClients] = useState<CaseClient[]>([]);
  const [formOpponents, setFormOpponents] = useState<Opponent[]>([]);

  // Expert Referral Form Fields
  const [isReferredToExperts, setIsReferredToExperts] = useState(false);
  const [expertReferralDate, setExpertReferralDate] = useState('');
  const [expertCourtOrCircuit, setExpertCourtOrCircuit] = useState('');
  const [expertReferralReason, setExpertReferralReason] = useState('');
  const [expertOffice, setExpertOffice] = useState('');
  const [expertFileNumber, setExpertFileNumber] = useState('');
  const [expertName, setExpertName] = useState('');
  const [expertFirstSessionDate, setExpertFirstSessionDate] = useState('');
  const [expertNotes, setExpertNotes] = useState('');

  // Investigation stage state
  const [isInvestigationActive, setIsInvestigationActive] = useState<boolean>(false);
  const [investigationNumber, setInvestigationNumber] = useState<string>('');
  const [investigationYear, setInvestigationYear] = useState<string>('2025');
  const [investigationAuthority, setInvestigationAuthority] = useState<string>('');
  const [investigationStartDate, setInvestigationStartDate] = useState<string>('');
  const [investigationDefendantStatus, setInvestigationDefendantStatus] = useState<string>('محبوس احتياطياً');
  const [detentionRenewals, setDetentionRenewals] = useState<DetentionRenewalRecord[]>([]);
  const [investigationNotes, setInvestigationNotes] = useState<string>('');
  const [showCancelInvestigationConfirm, setShowCancelInvestigationConfirm] = useState<boolean>(false);

  // Case ID and file upload status
  const [currentCaseId, setCurrentCaseId] = useState<string>('');
  const [isFileUploading, setIsFileUploading] = useState<boolean>(false);

  // Document Upload simulator state
  const [uploadedFiles, setUploadedFiles] = useState<CaseFile[]>([]);
  const [stagedDeviceFile, setStagedDeviceFile] = useState<{
    file?: File;
    fileUrl: string;
    type: 'pdf' | 'word' | 'image' | 'doc';
    size: string;
    originalName: string;
  } | null>(null);
  const [newFileName, setNewFileName] = useState('');
  const [newFileCategory, setNewFileCategory] = useState<string>('صحيفة دعوى');
  const [newFileType, setNewFileType] = useState<'pdf' | 'word' | 'image'>('pdf');
  const [newFileUploader, setNewFileUploader] = useState(currentUser?.fullName || '');
  useEffect(() => {
    setNewFileUploader(currentUser?.fullName || currentUser?.username || '');
  }, [currentUser?.id, currentUser?.fullName, currentUser?.username]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Manual Client Modal state (إضافة موكل يدويًا من نافذة القضية)
  const [showManualClientModal, setShowManualClientModal] = useState(false);
  const [manualClientTargetIndex, setManualClientTargetIndex] = useState<number>(0);
  const [manualClientName, setManualClientName] = useState('');
  const [manualClientRole, setManualClientRole] = useState('مدعي');
  const [manualClientNationalId, setManualClientNationalId] = useState('');
  const [manualClientPhone, setManualClientPhone] = useState('');
  const [manualClientSecondaryPhone, setManualClientSecondaryPhone] = useState('');
  const [manualClientJob, setManualClientJob] = useState('');
  const [manualClientAddress, setManualClientAddress] = useState('');
  const [manualClientEmail, setManualClientEmail] = useState('');
  const [manualClientNotes, setManualClientNotes] = useState('');
  const [manualClientCompanyId, setManualClientCompanyId] = useState('');
  const [isSavingManualClient, setIsSavingManualClient] = useState(false);
  const [manualClientSuccessMsg, setManualClientSuccessMsg] = useState('');
  const [isSubmittingCase, setIsSubmittingCase] = useState(false);

  // Toast notification state
  const [toast, setToast] = useState<{
    show: boolean;
    message: string;
    type: 'success' | 'error' | 'info';
  }>({ show: false, message: '', type: 'success' });

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => {
      setToast(prev => ({ ...prev, show: false }));
    }, 4500);
  };
  useBackHandler(showManualClientModal, () => setShowManualClientModal(false));

  // Filter out archived ones (memoized to prevent lag during modal typing)
  const activeCases = useMemo(() => cases.filter(c => !c.isArchived), [cases]);

  // Get distinct values for filter selectors
  const allCaseTypes = useMemo(() => Array.from(new Set(activeCases.map(c => c.type))), [activeCases]);
  const allCourts = useMemo(() => Array.from(new Set(activeCases.map(c => c.court))), [activeCases]);

  // Filter Logic (memoized so keystrokes inside the Case Modal do not re-filter/re-render all cards)
  const filteredCases = useMemo(() => activeCases.filter(c => {
    const matchesSearch = 
      (c.clientName || '').includes(searchQuery) ||
      (c.officeFileNo && c.officeFileNo.includes(searchQuery)) ||
      (c.caseNumberFirstInstance || '').includes(searchQuery) ||
      (c.totalCaseNumber && c.totalCaseNumber.includes(searchQuery)) ||
      (c.administrativeNumber && c.administrativeNumber.includes(searchQuery)) ||
      (c.misdemeanorNumber && c.misdemeanorNumber.includes(searchQuery)) ||
      (c.caseNumberSecondInstance && c.caseNumberSecondInstance.includes(searchQuery)) ||
      (c.court || '').includes(searchQuery) ||
      (c.opponent?.name || '').includes(searchQuery) ||
      (c.opponent?.phone || '').includes(searchQuery) ||
      (c.opponent?.lawyer && c.opponent.lawyer.includes(searchQuery)) ||
      (c.opponent?.lawyerPhone && c.opponent.lawyerPhone.includes(searchQuery)) ||
      (c.type || '').includes(searchQuery) ||
      (c.clientsList && c.clientsList.some(cl => 
        (cl?.name || '').includes(searchQuery) || 
        (cl?.phone && cl.phone.includes(searchQuery)) || 
        (cl?.email && cl.email.includes(searchQuery))
      )) ||
      (c.opponentsList && c.opponentsList.some(opp => 
        (opp?.name || '').includes(searchQuery) || 
        (opp?.phone && opp.phone.includes(searchQuery)) || 
        (opp.lawyer && opp.lawyer.includes(searchQuery)) || 
        (opp.lawyerPhone && opp.lawyerPhone.includes(searchQuery))
      ));

    const matchesType = selectedTypeFilter === 'الكل' || c.type === selectedTypeFilter;
    const matchesDegree = selectedDegreeFilter === 'الكل' || c.degree === selectedDegreeFilter;
    const matchesCourt = selectedCourtFilter === 'الكل' || c.court === selectedCourtFilter;
    const matchesInvestigation = !onlyInvestigationFilter || !!c.isInvestigationActive;

    return matchesSearch && matchesType && matchesDegree && matchesCourt && matchesInvestigation;
  }), [activeCases, searchQuery, selectedTypeFilter, selectedDegreeFilter, selectedCourtFilter, onlyInvestigationFilter]);

  // Filter Active Companies
  const activeCompanies = useMemo(() => companies.filter(c => !c.isArchived), [companies]);

  // Filter companies based on searchQuery
  const filteredCompanies = useMemo(() => activeCompanies.filter(co => {
    if (!co) return false;
    const q = (searchQuery || '').trim();
    if (!q) return true;
    const matchesSearch = 
      (co.name || '').includes(q) ||
      (co.commercialRegister || '').includes(q) ||
      (co.taxCard || '').includes(q) ||
      (co.activityType || '').includes(q);
    return matchesSearch;
  }), [activeCompanies, searchQuery]);

  const handleDeleteCompanySubmit = () => {
    if (!deleteCompanyTarget) return;
    if (!deleteCompanyPassword) {
      setDeleteCompanyError('كلمة المرور مطلوبة للتأكيد النهائي');
      return;
    }
    const userPassword = currentUser.password || currentUser.phone;
    if (deleteCompanyPassword !== userPassword) {
      setDeleteCompanyError('كلمة المرور غير صحيحة. يرجى إدخال كلمة سر الدخول الخاصة بك.');
      return;
    }
    onDeleteCompany(deleteCompanyTarget.id);
    setDeleteCompanyTarget(null);
    setDeleteCompanyPassword('');
    setDeleteCompanyError('');
  };

  // Add Partner to Company Form
  const handleAddPartner = () => {
    if (!partName) {
      alert('يرجى ملء اسم الشريك أولاً');
      return;
    }

    let finalPartId = partId;
    if (partId && partId.trim().length > 0) {
      const { isValid, normalizedValue } = validateNationalId(partId);
      if (!isValid) {
        alert('الرقم القومي يجب أن يتكون من 14 رقمًا صحيحة.');
        return;
      }
      finalPartId = normalizedValue;
    }

    const partner: CompanyPartner = {
      name: partName,
      participationPercentage: Number(partPercentage),
      shareValue: Number(partShare),
      nationalId: finalPartId,
      phone: partPhone,
      address: partAddress
    };
    setCoPartners([...coPartners, partner]);

    // Integrate with clients database if selected
    if (registerPartnerAsClient) {
      const targetCompanyId = currentCompanyId || (editingCompany ? editingCompany.id : `company-${Date.now()}`);
      const existingCl = clients.find(c => c && ((partPhone && c.phone === partPhone) || c.name === partName));
      if (existingCl) {
        if (onUpdateClient) {
          onUpdateClient({ ...existingCl, companyId: targetCompanyId });
        }
      } else {
        if (onAddClient) {
          const newCl: Client = {
            id: `client-${Date.now()}`,
            name: partName,
            phone: partPhone,
            nationalId: finalPartId || undefined,
            address: partAddress,
            job: 'شريك وممثل قانوني',
            companyId: targetCompanyId
          };
          onAddClient(newCl);
        }
      }
    }

    setPartName('');
    setPartId('');
    setPartPhone('');
    setPartAddress('');
    setAutofillClientId('');
  };

  // Link Partner as Client in Database
  const handleLinkPartnerAsClient = (partner: CompanyPartner) => {
    const targetCompanyId = currentCompanyId || (editingCompany ? editingCompany.id : `company-${Date.now()}`);
    const existingCl = clients.find(c => c && ((partner?.phone && c.phone === partner.phone) || c.name === partner?.name));
    if (existingCl) {
      if (onUpdateClient) {
        onUpdateClient({ ...existingCl, companyId: targetCompanyId });
        alert('تم ربط الشريك كـ موكل للشركة بنجاح!');
      }
    } else {
      if (onAddClient) {
        const newCl: Client = {
          id: `client-${Date.now()}`,
          name: partner.name,
          phone: partner.phone || '',
          nationalId: partner.nationalId || undefined,
          address: partner.address || '',
          job: 'شريك وممثل قانوني للشركة',
          companyId: targetCompanyId
        };
        onAddClient(newCl);
        alert('تم تسجيل الشريك كـ موكل جديد وربطه بالشركة تلقائياً بنجاح!');
      }
    }
  };

  // Remove Partner from Company Form
  const handleRemovePartner = (index: number) => {
    setCoPartners(coPartners.filter((_, i) => i !== index));
  };

  // Add Document to Company Form
  const handleAddCompanyDoc = () => {
    if (!docName) {
      alert('يرجى كتابة اسم المستند القانوني المرفق');
      return;
    }

    const todayStr = new Date().toISOString().split('T')[0];

    if (stagedCompanyFile) {
      if (!stagedCompanyFile.file) return;

      setIsCompanyDocUploading(true);

      const fileToUpload = stagedCompanyFile.file;
      const newDocId = `cd-${Date.now()}`;

      // Structured storage path companies/{companyId}/documents/{fileName}
      const fileExt = fileToUpload.name.split('.').pop() || '';
      const cleanNameWithoutSpaces = docName.trim().replace(/[\s/\\?%*:|"<>]+/g, '_');
      const sanitizedFileName = `${cleanNameWithoutSpaces}.${fileExt}`;

      const storagePath = `companies/${currentCompanyId || `company-${Date.now()}`}/documents/${sanitizedFileName}`;
      const storageRef = ref(storage, storagePath);

      uploadFile(storageRef, fileToUpload, newDocId, async (downloadURL) => {
        const newDoc: CompanyDoc = {
          id: newDocId,
          name: docName.trim(),
          type: (docType as any) === 'doc' ? 'pdf' : (docType as any),
          uploadDate: todayStr,
          fileUrl: downloadURL,
          storagePath: storagePath,
          downloadURL: downloadURL
        };

        if (editingCompany) {
          setCompanyDocsList(prev => {
            const exists = prev.some(d => d.id === newDocId);
            const newList = exists
              ? prev.map(d => d.id === newDocId ? { ...d, fileUrl: downloadURL, downloadURL: downloadURL } : d)
              : [...prev, newDoc];

            const updatedCompany = { ...editingCompany, documents: newList };
            onUpdateCompany(updatedCompany);
            return newList;
          });
        } else {
          setCompanyDocsList(prev => {
            const exists = prev.some(d => d.id === newDocId);
            return exists
              ? prev.map(d => d.id === newDocId ? { ...d, fileUrl: downloadURL, downloadURL: downloadURL } : d)
              : [...prev, newDoc];
          });
        }
      })
      .then(() => {
        setDocName('');
        setStagedCompanyFile(null);
        setIsCompanyDocUploading(false);
        alert('✅ تم رفع المستند القانوني وحفظه بنجاح!');
      })
      .catch((err) => {
        alert(`❌ فشل رفع ملف الشركة: ${err.message || err}`);
        setIsCompanyDocUploading(false);
      });
    } else {
      // Manual upload simulation with auto-generated link
      const newDocId = `cd-${Date.now()}`;
      const newDoc: CompanyDoc = {
        id: newDocId,
        name: docName.trim(),
        type: docType,
        uploadDate: todayStr,
        fileUrl: '#'
      };

      const newList = [...companyDocsList, newDoc];
      setCompanyDocsList(newList);

      if (editingCompany) {
        const updatedCompany = { ...editingCompany, documents: newList };
        onUpdateCompany(updatedCompany);
      }

      setDocName('');
    }
  };

  // Real company file upload from device
  const handleCompanyDeviceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Detect file type from extension
    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    let detectedType: 'pdf' | 'word' | 'image' = 'pdf';
    if (fileExtension === 'pdf') {
      detectedType = 'pdf';
    } else if (['doc', 'docx'].includes(fileExtension || '')) {
      detectedType = 'word';
    } else if (['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'].includes(fileExtension || '')) {
      detectedType = 'image';
    }

    const objectUrl = URL.createObjectURL(file);
    const sizeInMB = (file.size / (1024 * 1024)).toFixed(2);
    const originalCleanName = file.name.split('.').slice(0, -1).join('.') || file.name;
    
    setStagedCompanyFile({
      file,
      fileUrl: objectUrl,
      type: detectedType,
      size: `${sizeInMB} MB`,
      originalName: originalCleanName
    });

    // Pre-fill the form inputs so the user can easily review or edit them
    setDocName(originalCleanName);
    setDocType(detectedType);
    
    // Clear input value so same file can be uploaded again if needed
    e.target.value = '';
  };

  // Real session file upload from device
  const handleSessionDeviceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    let detectedType: 'pdf' | 'word' | 'image' = 'pdf';
    if (fileExtension === 'pdf') {
      detectedType = 'pdf';
    } else if (['doc', 'docx'].includes(fileExtension || '')) {
      detectedType = 'word';
    } else if (['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'].includes(fileExtension || '')) {
      detectedType = 'image';
    }

    const objectUrl = URL.createObjectURL(file);
    const sizeInMB = (file.size / (1024 * 1024)).toFixed(2);
    const originalCleanName = file.name.split('.').slice(0, -1).join('.') || file.name;
    
    setStagedSessionFile({
      file,
      fileUrl: objectUrl,
      type: detectedType,
      size: `${sizeInMB} MB`,
      originalName: originalCleanName
    });

    setRollPhotoUrl(file.name);
    e.target.value = '';
  };

  // Remove Document from Company Form
  const handleRemoveCompanyDoc = (docId: string) => {
    const docToDelete = companyDocsList.find(d => d.id === docId);
    if (docToDelete) {
      const r2Target = buildR2DeleteTarget(docToDelete);
      if (r2Target.key || r2Target.url) {
        deleteStoredR2File(r2Target).catch(err => {
          console.warn("Failed to delete company doc from R2 storage:", err);
        });
      }
      if (docToDelete.id) {
        deleteFileFromIndexedDB(docToDelete.id).catch(() => {});
      }
      if (
        docToDelete.storagePath &&
        !docToDelete.storagePath.startsWith('uploads/') &&
        !docToDelete.storagePath.startsWith('companies/docs/')
      ) {
        const storageRef = ref(storage, docToDelete.storagePath);
        deleteObject(storageRef).catch(err => {
          console.warn("Failed to delete company doc from storage:", err);
        });
      }
    }

    const newList = companyDocsList.filter(d => d.id !== docId);
    setCompanyDocsList(newList);

    if (editingCompany) {
      const updatedCompany = { ...editingCompany, documents: newList };
      onUpdateCompany(updatedCompany);
    }
  };

  // View Company Document via direct in-app popup modal
  const handleViewCompanyDoc = (doc: CompanyDoc, _company?: Company) => {
    setViewingCaseFile({ file: doc as any });
  };

  // Open Company Form Modal
  const handleOpenCompanyForm = (company: Company | null) => {
    setEditingCompany(company);
    setStagedCompanyFile(null);
    setDocName('');
    setActiveCompanyFormTab('primary');
    setCompanyStageTab(company?.stage || 'establishment');
    setSelectedClientToLink('');
    setShowNewClientForm(false);
    
    // Reset Quick Client fields
    setNewClientName('');
    setNewClientPhone('');
    setNewClientNationalId('');
    setNewClientAddress('');
    setNewClientJob('');
    setNewClientEmail('');
    setNewClientNotes('');

    // Reset Quick Task fields
    setCompanyTaskTitle('');
    setCompanyTaskDesc('');
    setCompanyTaskDueDate(new Date().toISOString().split('T')[0]);
    setCompanyTaskAssignedTo('');
    setCompanyTaskPriority('متوسطة');

    if (company) {
      setCoName(company.name);
      setCoType(company.companyType || 'شركة مساهمة');
      setCoRegister(company.commercialRegister);
      setCoTaxCard(company.taxCard);
      setCoVat(company.vatCertificate || '');
      setCoActivity(company.activityType);
      setCoAddress(company.address);
      setCoPhone(company.phone);
      setCoOfficeFileNumber(company.officeFileNumber || '');
      setCoPartners(company.partners || []);
      setCompanyDocsList(company.documents || []);
      setCurrentCompanyId(company.id);
    } else {
      setCoName('');
      setCoType('شركة مساهمة');
      setCoRegister('');
      setCoTaxCard('');
      setCoVat('');
      setCoActivity('');
      setCoAddress('');
      setCoPhone('');
      setCoOfficeFileNumber('');
      setCoPartners([]);
      setCompanyDocsList([]);
      setCurrentCompanyId(`company-${Date.now()}`);
    }
    setShowCompanyModal(true);
  };

  // Submit Company Form
  const handleCompanySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!coName) {
      alert('يرجى كتابة اسم الشركة أولاً');
      return;
    }
    if (coPartners.length === 0) {
      alert('يرجى إضافة شريك واحد على الأقل للشركة أولاً باسمه');
      return;
    }

    const companyData: Company = {
      id: currentCompanyId || (editingCompany ? editingCompany.id : `company-${Date.now()}`),
      name: coName,
      companyType: coType,
      commercialRegister: coRegister,
      taxCard: coTaxCard,
      vatCertificate: coVat || undefined,
      activityType: coActivity,
      address: coAddress,
      phone: coPhone,
      officeFileNumber: coOfficeFileNumber || undefined,
      partners: coPartners,
      documents: companyDocsList,
      stage: companyStageTab,
      isArchived: editingCompany ? editingCompany.isArchived : false
    };

    // Ensure the first partner is automatically registered as a client and linked to this company
    if (coPartners.length > 0) {
      const firstPartner = coPartners[0];
      const targetCompanyId = companyData.id;
      const existingCl = clients.find(c => c && ((firstPartner?.phone && c.phone === firstPartner.phone) || c.name === firstPartner?.name));
      if (existingCl) {
        if (existingCl.companyId !== targetCompanyId && onUpdateClient) {
          onUpdateClient({ ...existingCl, companyId: targetCompanyId });
        }
      } else {
        if (onAddClient) {
          const newCl: Client = {
            id: `client-${Date.now()}`,
            name: firstPartner?.name || 'شريك',
            phone: firstPartner?.phone || '',
            nationalId: firstPartner?.nationalId || undefined,
            address: firstPartner?.address || '',
            job: 'شريك رئيسي وممثل قانوني للشركة',
            companyId: targetCompanyId
          };
          onAddClient(newCl);
        }
      }
    }

    if (editingCompany) {
      onUpdateCompany(companyData);
    } else {
      onAddCompany(companyData);
    }
    setShowCompanyModal(false);
  };

  // Handle Archive Company
  const handleArchiveCoSubmit = () => {
    if (!archiveCoTarget) return;
    if (!archiveCoPassword) {
      setArchiveCoError('كلمة المرور مطلوبة للتأكيد النهائي');
      return;
    }
    const userPassword = currentUser.password || currentUser.phone;
    if (archiveCoPassword !== userPassword) {
      setArchiveCoError('كلمة المرور غير صحيحة. يرجى إدخال كلمة سر الدخول الخاصة بك.');
      return;
    }
    const finalReason = archiveCoReason === 'سبب آخر' ? customArchiveCoReason : archiveCoReason;
    onArchiveCompany(archiveCoTarget.id, finalReason || 'انتهاء التعاقد', archiveCoNotes);
    setArchiveCoTarget(null);
    setArchiveCoPassword('');
    setArchiveCoError('');
  };

  // Print Complete Company Profile
  const handlePrintCompanyProfile = (co: Company) => {
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
          <head>
            <title>الملف القانوني لشركة - ${co.name}</title>
            <style>
              @page {
                size: A4;
                margin: 15mm;
              }
              @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap');
              body { font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; text-align: right; padding: 20px; line-height: 1.8; }
              .header { text-align: center; border-bottom: 2px solid #b45309; padding-bottom: 15px; margin-bottom: 35px; }
              .header h1 { margin: 0; font-size: 24px; color: #b45309; }
              .section-title { font-size: 16px; font-weight: bold; background-color: #f1f5f9; padding: 6px 12px; margin-top: 25px; border-right: 4px solid #b45309; }
              table { width: 100%; border-collapse: collapse; margin-top: 15px; }
              td, th { border: 1px solid #cbd5e1; padding: 10px; font-size: 13px; text-align: right; }
              th { background-color: #f8fafc; font-weight: bold; }
            </style>
          </head>
          <body>
            <div class="header">
              <h1>مؤسسة رميح للمحاماة والاستشارات القانونية</h1>
              <p>الملف القانوني وسجل التأسيس والشركاء للشركات التجارية والخدمية</p>
            </div>

            <div class="section-title">بيانات القيد والتسجيل الضريبي</div>
            <table>
              <tr>
                <th style="width: 25%">اسم الشركة الكلي</th>
                <td><strong>${co.name}</strong></td>
                <th style="width: 25%">السجل التجاري</th>
                <td>${co.commercialRegister}</td>
              </tr>
              <tr>
                <th>البطاقة الضريبية</th>
                <td>${co.taxCard}</td>
                <th>شهادة القيمة المضافة</th>
                <td>${co.vatCertificate || 'لا توجد'}</td>
              </tr>
              <tr>
                <th>طبيعة النشاط والترخيص</th>
                <td>${co.activityType}</td>
                <th>هاتف الاتصال</th>
                <td>${co.phone}</td>
              </tr>
              <tr>
                <th>المقر الرئيسي / العنوان</th>
                <td colspan="3">${co.address}</td>
              </tr>
              <tr>
                <th>رقم ملف الشركة بالمكتب</th>
                <td colspan="3"><strong>${co.officeFileNumber || 'غير مسجل'}</strong></td>
              </tr>
            </table>

            <div class="section-title">بيانات الشركاء والحصص الرأسمالية</div>
            <table>
              <thead>
                <tr>
                  <th>اسم الشريك</th>
                  <th>نسبة المشاركة</th>
                  <th>قيمة الحصة الرأسمالية</th>
                  <th>الرقم القومي</th>
                  <th>الهاتف</th>
                </tr>
              </thead>
              <tbody>
                ${co.partners.map(p => `
                  <tr>
                    <td><strong>${p.name}</strong></td>
                    <td>${p.participationPercentage}%</td>
                    <td>${p.shareValue.toLocaleString()} ج.م</td>
                    <td>${p.nationalId}</td>
                    <td>${p.phone}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>

            <div class="section-title">سجل المستندات ووثائق التأسيس المرفقة</div>
            <table>
              <thead>
                <tr>
                  <th>اسم المستند</th>
                  <th>نوع الملف</th>
                  <th>تاريخ الإيداع القانوني بمكتبنا</th>
                </tr>
              </thead>
              <tbody>
                ${co.documents.map(d => `
                  <tr>
                    <td>${d.name}</td>
                    <td>${d.type.toUpperCase()}</td>
                    <td>${d.uploadDate}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>

            <script>window.print();</script>
          </body>
        </html>
      `);
      printWindow.document.close();
    }
  };

  // Auto-save draft protection for new case creation (prevents accidental data loss)
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const newCaseDraftKey = `romaih_new_case_draft_v1_${currentUser?.id || 'default'}`;

  const buildNewCaseDraftSnapshot = () => ({
    officeFileNo,
    caseNo1st,
    caseYear1st,
    totalCaseNumber,
    administrativeNumber,
    administrativeYear,
    misdemeanorNumber,
    misdemeanorYear,
    caseNo2nd,
    caseYear2nd,
    cassationNumber,
    cassationYear,
    court1st,
    venue1st,
    circuit1st,
    court2nd,
    venue2nd,
    circuit2nd,
    courtCass,
    venueCass,
    circuitCass,
    showAppealSection,
    showCassationSection,
    caseType,
    customCaseType,
    sc1Enabled,
    sc2Enabled,
    sc3Enabled,
    scCommDate,
    scCommTime,
    scCommCircuit,
    scCommVenue,
    scCourtDate,
    scCourtTime,
    scCourtCircuit,
    scCourtVenue,
    sc2CommDate,
    sc2CommTime,
    sc2CommCircuit,
    sc2CommVenue,
    sc2CourtDate,
    sc2CourtTime,
    sc2CourtCircuit,
    sc2CourtVenue,
    sc3CommDate,
    sc3CommTime,
    sc3CommCircuit,
    sc3CommVenue,
    sc3CourtDate,
    sc3CourtTime,
    sc3CourtCircuit,
    sc3CourtVenue,
    noHearingSpecified1st,
    nextHearing1st,
    nextHearingTime1st,
    status1st,
    enforcementNo1st,
    noHearingSpecified2nd,
    nextHearing2nd,
    nextHearingTime2nd,
    status2nd,
    enforcementNo2nd,
    noHearingSpecifiedCass,
    nextHearingCass,
    nextHearingTimeCass,
    statusCass,
    enforcementNoCass,
    formClients,
    formOpponents,
    notes,
    caseSubject,
    prosecutor,
    totalFees,
    paidFees,
    assignedLawyer,
    uploadedFiles,
    currentCaseId,
    isReferredToExperts,
    isInvestigationActive,
    investigationNumber,
    investigationYear,
    investigationAuthority,
    investigationStartDate,
    investigationDefendantStatus,
    detentionRenewals,
    investigationNotes,
    expertReferralDate,
    expertCourtOrCircuit,
    expertReferralReason,
    expertOffice,
    expertFileNumber,
    expertName,
    expertFirstSessionDate,
    expertNotes,
    activeFormTab,
  });

  const hasMeaningfulDraftContent = (d: ReturnType<typeof buildNewCaseDraftSnapshot>): boolean => {
    return Boolean(
      (d.officeFileNo || '').trim() ||
      (d.caseNo1st || '').trim() ||
      (d.caseType === 'مجلس الدولة' && (d.caseYear1st || '').trim()) ||
      (d.totalCaseNumber || '').trim() ||
      (d.administrativeNumber || '').trim() ||
      (d.misdemeanorNumber || '').trim() ||
      (d.caseNo2nd || '').trim() ||
      (d.caseYear2nd || '').trim() ||
      (d.cassationNumber || '').trim() ||
      (d.cassationYear || '').trim() ||
      (d.caseType === 'مجلس الدولة' && (d.sc1Enabled || d.sc2Enabled || d.sc3Enabled)) ||
      (d.court1st || '').trim() ||
      (d.venue1st || '').trim() ||
      (d.circuit1st || '').trim() ||
      (d.court2nd || '').trim() ||
      (d.courtCass || '').trim() ||
      (d.scCommDate || '').trim() ||
      (d.scCommCircuit || '').trim() ||
      (d.scCommVenue || '').trim() ||
      (d.scCourtDate || '').trim() ||
      (d.scCourtCircuit || '').trim() ||
      (d.scCourtVenue || '').trim() ||
      (d.sc2CommDate || '').trim() ||
      (d.sc2CommCircuit || '').trim() ||
      (d.sc2CommVenue || '').trim() ||
      (d.sc2CourtDate || '').trim() ||
      (d.sc2CourtCircuit || '').trim() ||
      (d.sc2CourtVenue || '').trim() ||
      (d.sc3CommDate || '').trim() ||
      (d.sc3CommCircuit || '').trim() ||
      (d.sc3CommVenue || '').trim() ||
      (d.sc3CourtDate || '').trim() ||
      (d.sc3CourtCircuit || '').trim() ||
      (d.sc3CourtVenue || '').trim() ||
      (d.nextHearing1st || '').trim() ||
      (d.nextHearing2nd || '').trim() ||
      (d.nextHearingCass || '').trim() ||
      (d.notes || '').trim() ||
      (d.caseSubject || '').trim() ||
      (d.prosecutor || '').trim() ||
      (d.enforcementNo1st || '').trim() ||
      (d.customCaseType || '').trim() ||
      d.showAppealSection ||
      d.showCassationSection ||
      d.isInvestigationActive ||
      (d.investigationNumber || '').trim() ||
      d.isReferredToExperts ||
      (d.formClients || []).some(cl => (cl?.name || '').trim() !== '') ||
      (d.formOpponents || []).some(opp => (opp?.name || '').trim() !== '') ||
      (d.uploadedFiles || []).length > 0
    );
  };

  const clearNewCaseDraftStorage = () => {
    try {
      localStorage.removeItem(newCaseDraftKey);
    } catch {
      // ignore storage quota / privacy errors
    }
    setHasRestoredDraft(false);
  };

  const saveNewCaseDraftNow = () => {
    if (editingCase) return;
    try {
      const snapshot = buildNewCaseDraftSnapshot();
      if (hasMeaningfulDraftContent(snapshot)) {
        localStorage.setItem(newCaseDraftKey, JSON.stringify(snapshot));
      } else {
        localStorage.removeItem(newCaseDraftKey);
      }
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (!showFormModal || editingCase) return;
    const timer = window.setTimeout(() => {
      saveNewCaseDraftNow();
    }, 350);
    return () => window.clearTimeout(timer);
  });

  const resetNewCaseFields = () => {
    setEditingCase(null);
    setOfficeFileNo('');
    setCaseNo1st('');
    setCaseYear1st('2026');
    setTotalCaseNumber('');
    setAdministrativeNumber('');
    setAdministrativeYear('');
    setMisdemeanorNumber('');
    setMisdemeanorYear('');
    setCaseNo2nd('');
    setCaseYear2nd('');
    setCassationNumber('');
    setCassationYear('');
    setCourt1st('');
    setVenue1st('');
    setCircuit1st('');
    setCourt2nd('');
    setVenue2nd('');
    setCircuit2nd('');
    setCourtCass('');
    setVenueCass('');
    setCircuitCass('');
    setShowAppealSection(false);
    setShowCassationSection(false);
    setCaseType('جنح');
    setCustomCaseType('');
    setSc1Enabled(false);
    setSc2Enabled(false);
    setSc3Enabled(false);
    setScCommDate('');
    setScCommTime('09:00');
    setScCommCircuit('');
    setScCommVenue('');
    setScCourtDate('');
    setScCourtTime('09:00');
    setScCourtCircuit('');
    setScCourtVenue('');
    setSc2CommDate('');
    setSc2CommTime('09:00');
    setSc2CommCircuit('');
    setSc2CommVenue('');
    setSc2CourtDate('');
    setSc2CourtTime('09:00');
    setSc2CourtCircuit('');
    setSc2CourtVenue('');
    setSc3CommDate('');
    setSc3CommTime('09:00');
    setSc3CommCircuit('');
    setSc3CommVenue('');
    setSc3CourtDate('');
    setSc3CourtTime('09:00');
    setSc3CourtCircuit('');
    setSc3CourtVenue('');
    setCourt('');
    setCircuit('');
    setNoHearingSpecified(false);
    setNextHearing('');
    setNextHearingTime('09:00');
    setStatus('متداولة بجلسات المحكمة');
    setEnforcementNo('');

    // Reset First Instance follow-up
    setNoHearingSpecified1st(false);
    setNextHearing1st('');
    setNextHearingTime1st('09:00');
    setStatus1st('متداولة بجلسات المحكمة');
    setEnforcementNo1st('');

    // Reset Appeal follow-up
    setNoHearingSpecified2nd(false);
    setNextHearing2nd('');
    setNextHearingTime2nd('09:00');
    setStatus2nd('متداولة بجلسات المحكمة');
    setEnforcementNo2nd('');

    // Reset Cassation follow-up
    setNoHearingSpecifiedCass(false);
    setNextHearingCass('');
    setNextHearingTimeCass('09:00');
    setStatusCass('متداولة بجلسات المحكمة');
    setEnforcementNoCass('');
    setClientName('');
    setFormClients([{
      name: '',
      role: 'مدعي',
      phone: '',
      email: '',
      id: ''
    }]);
    setOppName('');
    setFormOpponents([{
      name: '',
      role: 'مدعى عليه',
      address: '',
      phone: '',
      lawyer: '',
      lawyerPhone: '',
      notes: ''
    }]);
    setOppRole('مدعى عليه');
    setOppAddress('');
    setOppLawyer('');
    setOppPhone('');
    setOppLawyerPhone('');
    setNotes('');
    setCaseSubject('');
    setProsecutor('');
    setEnforcementNo('');
    setDegree('أول درجة');
    setTotalFees(15000);
    setPaidFees(5000);
    setAssignedLawyer(users.find(u => u.role === 'lawyer')?.id || '');
    setUploadedFiles([]);
    setCurrentCaseId(`case-${Date.now()}`);
    setStagedDeviceFile(null);
    setNewFileName('');
    setIsReferredToExperts(false);
    setIsInvestigationActive(false);
    setInvestigationNumber('');
    setInvestigationYear('2025');
    setInvestigationAuthority('');
    setInvestigationStartDate('');
    setInvestigationDefendantStatus('محبوس احتياطياً');
    setDetentionRenewals([]);
    setInvestigationNotes('');
    setShowCancelInvestigationConfirm(false);
    setExpertReferralDate('');
    setExpertCourtOrCircuit('');
    setExpertReferralReason('');
    setExpertOffice('');
    setExpertFileNumber('');
    setExpertName('');
    setExpertFirstSessionDate('');
    setExpertNotes('');
    setActiveFormTab('judicial');
    setHasRestoredDraft(false);
  };

  // Open Form for Adding (restoring any unsaved draft automatically so user work is never lost)
  const handleOpenAdd = () => {
    resetNewCaseFields();
    try {
      const savedRaw = localStorage.getItem(newCaseDraftKey);
      if (savedRaw) {
        const d = JSON.parse(savedRaw);
        if (d && typeof d === 'object' && hasMeaningfulDraftContent(d)) {
          setOfficeFileNo(d.officeFileNo || '');
          setCaseNo1st(d.caseNo1st || '');
          setCaseYear1st(d.caseType === 'مجلس الدولة' ? (d.caseYear1st || '') : (d.caseYear1st || '2026'));
          setTotalCaseNumber(d.totalCaseNumber || '');
          setAdministrativeNumber(d.administrativeNumber || '');
          setAdministrativeYear(d.administrativeYear || '');
          setMisdemeanorNumber(d.misdemeanorNumber || '');
          setMisdemeanorYear(d.misdemeanorYear || '');
          setCaseNo2nd(d.caseNo2nd || '');
          setCaseYear2nd(d.caseYear2nd || '');
          setCassationNumber(d.cassationNumber || '');
          setCassationYear(d.cassationYear || '');
          setCourt1st(d.court1st || '');
          setVenue1st(d.venue1st || '');
          setCircuit1st(d.circuit1st || '');
          setCourt2nd(d.court2nd || '');
          setVenue2nd(d.venue2nd || '');
          setCircuit2nd(d.circuit2nd || '');
          setCourtCass(d.courtCass || '');
          setVenueCass(d.venueCass || '');
          setCircuitCass(d.circuitCass || '');
          setShowAppealSection(Boolean(d.showAppealSection));
          setShowCassationSection(Boolean(d.showCassationSection));
          setCaseType((d.caseType || 'جنح') as CaseType);
          setCustomCaseType(d.customCaseType || '');
          setSc1Enabled(Boolean(
            d.sc1Enabled ||
            (d.caseType === 'مجلس الدولة' && ((d.caseNo1st || '').trim() || (d.caseYear1st || '').trim())) ||
            (d.scCommDate || '').trim() || (d.scCommCircuit || '').trim() || (d.scCommVenue || '').trim() ||
            (d.scCourtDate || '').trim() || (d.scCourtCircuit || '').trim() || (d.scCourtVenue || '').trim()
          ));
          setSc2Enabled(Boolean(
            d.sc2Enabled ||
            (d.caseType === 'مجلس الدولة' && ((d.caseNo2nd || '').trim() || (d.caseYear2nd || '').trim())) ||
            (d.sc2CommDate || '').trim() || (d.sc2CommCircuit || '').trim() || (d.sc2CommVenue || '').trim() ||
            (d.sc2CourtDate || '').trim() || (d.sc2CourtCircuit || '').trim() || (d.sc2CourtVenue || '').trim()
          ));
          setSc3Enabled(Boolean(
            d.sc3Enabled ||
            (d.caseType === 'مجلس الدولة' && ((d.cassationNumber || '').trim() || (d.cassationYear || '').trim())) ||
            (d.sc3CommDate || '').trim() || (d.sc3CommCircuit || '').trim() || (d.sc3CommVenue || '').trim() ||
            (d.sc3CourtDate || '').trim() || (d.sc3CourtCircuit || '').trim() || (d.sc3CourtVenue || '').trim()
          ));
          setScCommDate(d.scCommDate || '');
          setScCommTime(d.scCommTime || '09:00');
          setScCommCircuit(d.scCommCircuit || '');
          setScCommVenue(d.scCommVenue || '');
          setScCourtDate(d.scCourtDate || '');
          setScCourtTime(d.scCourtTime || '09:00');
          setScCourtCircuit(d.scCourtCircuit || '');
          setScCourtVenue(d.scCourtVenue || '');
          setSc2CommDate(d.sc2CommDate || '');
          setSc2CommTime(d.sc2CommTime || '09:00');
          setSc2CommCircuit(d.sc2CommCircuit || '');
          setSc2CommVenue(d.sc2CommVenue || '');
          setSc2CourtDate(d.sc2CourtDate || '');
          setSc2CourtTime(d.sc2CourtTime || '09:00');
          setSc2CourtCircuit(d.sc2CourtCircuit || '');
          setSc2CourtVenue(d.sc2CourtVenue || '');
          setSc3CommDate(d.sc3CommDate || '');
          setSc3CommTime(d.sc3CommTime || '09:00');
          setSc3CommCircuit(d.sc3CommCircuit || '');
          setSc3CommVenue(d.sc3CommVenue || '');
          setSc3CourtDate(d.sc3CourtDate || '');
          setSc3CourtTime(d.sc3CourtTime || '09:00');
          setSc3CourtCircuit(d.sc3CourtCircuit || '');
          setSc3CourtVenue(d.sc3CourtVenue || '');
          setNoHearingSpecified1st(Boolean(d.noHearingSpecified1st));
          setNextHearing1st(d.nextHearing1st || '');
          setNextHearingTime1st(d.nextHearingTime1st || '09:00');
          setStatus1st(d.status1st || 'متداولة بجلسات المحكمة');
          setEnforcementNo1st(d.enforcementNo1st || '');
          setNoHearingSpecified2nd(Boolean(d.noHearingSpecified2nd));
          setNextHearing2nd(d.nextHearing2nd || '');
          setNextHearingTime2nd(d.nextHearingTime2nd || '09:00');
          setStatus2nd(d.status2nd || 'متداولة بجلسات المحكمة');
          setEnforcementNo2nd(d.enforcementNo2nd || '');
          setNoHearingSpecifiedCass(Boolean(d.noHearingSpecifiedCass));
          setNextHearingCass(d.nextHearingCass || '');
          setNextHearingTimeCass(d.nextHearingTimeCass || '09:00');
          setStatusCass(d.statusCass || 'متداولة بجلسات المحكمة');
          setEnforcementNoCass(d.enforcementNoCass || '');
          if (Array.isArray(d.formClients) && d.formClients.length > 0) {
            setFormClients(d.formClients);
          }
          if (Array.isArray(d.formOpponents) && d.formOpponents.length > 0) {
            setFormOpponents(d.formOpponents);
          }
          setNotes(d.notes || '');
          setCaseSubject(d.caseSubject || '');
          setProsecutor(d.prosecutor || '');
          if (typeof d.totalFees === 'number') setTotalFees(d.totalFees);
          if (typeof d.paidFees === 'number') setPaidFees(d.paidFees);
          if (d.assignedLawyer !== undefined) setAssignedLawyer(d.assignedLawyer);
          if (Array.isArray(d.uploadedFiles)) setUploadedFiles(d.uploadedFiles);
          if (d.currentCaseId) setCurrentCaseId(d.currentCaseId);
          setIsReferredToExperts(Boolean(d.isReferredToExperts));
          setIsInvestigationActive(Boolean(d.isInvestigationActive));
          setInvestigationNumber(d.investigationNumber || '');
          setInvestigationYear(d.investigationYear || '2025');
          setInvestigationAuthority(d.investigationAuthority || '');
          setInvestigationStartDate(d.investigationStartDate || '');
          setInvestigationDefendantStatus(d.investigationDefendantStatus || 'محبوس احتياطياً');
          if (Array.isArray(d.detentionRenewals)) setDetentionRenewals(d.detentionRenewals);
          setInvestigationNotes(d.investigationNotes || '');
          setExpertReferralDate(d.expertReferralDate || '');
          setExpertCourtOrCircuit(d.expertCourtOrCircuit || '');
          setExpertReferralReason(d.expertReferralReason || '');
          setExpertOffice(d.expertOffice || '');
          setExpertFileNumber(d.expertFileNumber || '');
          setExpertName(d.expertName || '');
          setExpertFirstSessionDate(d.expertFirstSessionDate || '');
          setExpertNotes(d.expertNotes || '');
          if (d.activeFormTab && (d.activeFormTab !== 'investigation' || d.isInvestigationActive)) {
            setActiveFormTab(d.activeFormTab);
          }
          setHasRestoredDraft(true);
        }
      }
    } catch {
      // ignore parse errors
    }
    setShowFormModal(true);
  };

  // Open Form for Editing
  const handleOpenEdit = (c: Case) => {
    setHasRestoredDraft(false);
    setEditingCase(c);
    setOfficeFileNo(c.officeFileNo || '');
    setCaseNo1st(c.caseNumberFirstInstance);
    setCaseYear1st(c.caseYearFirstInstance);
    setTotalCaseNumber(c.totalCaseNumber || '');
    setAdministrativeNumber(c.administrativeNumber || '');
    setAdministrativeYear(c.administrativeYear || '');
    setMisdemeanorNumber(c.misdemeanorNumber || '');
    setMisdemeanorYear(c.misdemeanorYear || '');
    setCaseNo2nd(c.caseNumberSecondInstance || '');
    setCaseYear2nd(c.caseYearSecondInstance || '');
    setCassationNumber(c.cassationNumber || '');
    setCassationYear(c.cassationYear || '');
    setCourt1st(c.courtFirstInstance || (c.degree === 'أول درجة' ? c.court : '') || '');
    setVenue1st(c.venueFirstInstance || '');
    setCircuit1st(c.circuitFirstInstance || (c.degree === 'أول درجة' ? c.circuit : '') || '');
    setCourt2nd(c.courtSecondInstance || (c.degree === 'استئناف' ? c.court : '') || '');
    setVenue2nd(c.venueSecondInstance || '');
    setCircuit2nd(c.circuitSecondInstance || (c.degree === 'استئناف' ? c.circuit : '') || '');
    setCourtCass(c.courtCassation || (c.degree === 'نقض' ? c.court : '') || '');
    setVenueCass(c.venueCassation || '');
    setCircuitCass(c.circuitCassation || (c.degree === 'نقض' ? c.circuit : '') || '');
    const sc1Tracks = c.type === 'مجلس الدولة' ? getStateCouncilStageTracks(c, 'first') : undefined;
    const sc2Tracks = c.type === 'مجلس الدولة' ? getStateCouncilStageTracks(c, 'second') : undefined;
    const sc3Tracks = c.type === 'مجلس الدولة' ? getStateCouncilStageTracks(c, 'supreme') : undefined;
    setShowAppealSection(!!(
      c.caseNumberSecondInstance ||
      c.courtSecondInstance ||
      c.degree === 'استئناف' ||
      sc2Tracks?.commissioners?.date ||
      sc2Tracks?.court?.date ||
      sc2Tracks?.commissioners?.circuit ||
      sc2Tracks?.court?.circuit
    ));
    setShowCassationSection(!!(
      c.cassationNumber ||
      c.courtCassation ||
      c.degree === 'نقض' ||
      sc3Tracks?.commissioners?.date ||
      sc3Tracks?.court?.date ||
      sc3Tracks?.commissioners?.circuit ||
      sc3Tracks?.court?.circuit
    ));
    const standardCaseTypes = ['جنايات', 'جنائي', 'جنح', 'جنح طفل', 'جنح مرور', 'جنح مالية', 'جنح اقتصادية', 'تهرب ضريبي', 'ادارى', 'إداري', 'مخالفات', 'مدني', 'تجاري', 'تجارى', 'عمال', 'تعويضات', 'إيجارات', 'أحوال شخصية', 'صحة توقيع', 'مجلس الدولة', 'تنفيذ', 'إشكالات', 'منازعات تنفيذ'];
    if (c.type && standardCaseTypes.includes(c.type)) {
      setCaseType(c.type as CaseType);
      setCustomCaseType('');
    } else {
      setCaseType('أخرى');
      setCustomCaseType(c.type || '');
    }
    const scComm = sc1Tracks?.commissioners;
    const scCourt = sc1Tracks?.court;
    setSc1Enabled(!!(
      (c.type === 'مجلس الدولة' && ((c.caseNumberFirstInstance && c.caseNumberFirstInstance !== 'قيد القيد') || (c.caseYearFirstInstance && c.courtFirstInstance === 'المحاكم الإدارية'))) ||
      scComm?.date || scComm?.circuit || scComm?.venue ||
      scCourt?.date || scCourt?.circuit || scCourt?.venue
    ));
    setSc2Enabled(!!(
      (c.type === 'مجلس الدولة' && (c.caseNumberSecondInstance || c.caseYearSecondInstance)) ||
      sc2Tracks?.commissioners?.date || sc2Tracks?.commissioners?.circuit || sc2Tracks?.commissioners?.venue ||
      sc2Tracks?.court?.date || sc2Tracks?.court?.circuit || sc2Tracks?.court?.venue
    ));
    setSc3Enabled(!!(
      (c.type === 'مجلس الدولة' && (c.cassationNumber || c.cassationYear)) ||
      sc3Tracks?.commissioners?.date || sc3Tracks?.commissioners?.circuit || sc3Tracks?.commissioners?.venue ||
      sc3Tracks?.court?.date || sc3Tracks?.court?.circuit || sc3Tracks?.court?.venue
    ));
    setScCommDate(scComm?.date || '');
    setScCommTime(scComm?.time || '09:00');
    setScCommCircuit(scComm?.circuit || '');
    setScCommVenue(scComm?.venue || '');
    setScCourtDate(scCourt?.date || '');
    setScCourtTime(scCourt?.time || '09:00');
    setScCourtCircuit(scCourt?.circuit || '');
    setScCourtVenue(scCourt?.venue || '');

    setSc2CommDate(sc2Tracks?.commissioners?.date || '');
    setSc2CommTime(sc2Tracks?.commissioners?.time || '09:00');
    setSc2CommCircuit(sc2Tracks?.commissioners?.circuit || '');
    setSc2CommVenue(sc2Tracks?.commissioners?.venue || '');
    setSc2CourtDate(sc2Tracks?.court?.date || '');
    setSc2CourtTime(sc2Tracks?.court?.time || '09:00');
    setSc2CourtCircuit(sc2Tracks?.court?.circuit || '');
    setSc2CourtVenue(sc2Tracks?.court?.venue || '');

    setSc3CommDate(sc3Tracks?.commissioners?.date || '');
    setSc3CommTime(sc3Tracks?.commissioners?.time || '09:00');
    setSc3CommCircuit(sc3Tracks?.commissioners?.circuit || '');
    setSc3CommVenue(sc3Tracks?.commissioners?.venue || '');
    setSc3CourtDate(sc3Tracks?.court?.date || '');
    setSc3CourtTime(sc3Tracks?.court?.time || '09:00');
    setSc3CourtCircuit(sc3Tracks?.court?.circuit || '');
    setSc3CourtVenue(sc3Tracks?.court?.venue || '');
    setCourt(c.court);
    setCircuit(c.circuit);
    const isNoHearing = !c.nextHearingDate || !!c.noUpcomingHearing;
    setNoHearingSpecified(isNoHearing);
    if (isNoHearing) {
      setNextHearing('');
      setNextHearingTime('09:00');
    } else {
      const upcoming = getClosestUpcomingSession(c, sessions);
      const resolvedNextHearing = upcoming.hasUpcoming ? (upcoming.date || '') : (c.nextHearingDate || '');
      const resolvedNextHearingTime = upcoming.hasUpcoming ? (upcoming.time || '09:00') : (c.nextHearingTime || '09:00');
      setNextHearing(resolvedNextHearing);
      setNextHearingTime(resolvedNextHearingTime);
    }
    setStatus(c.status);
    setEnforcementNo(c.enforcementNumber || '');

    // 1. First Instance Follow-up & Next Hearing
    const hasExplicit1st = c.nextHearingDate1st !== undefined || c.status1st !== undefined || c.noHearingSpecified1st !== undefined;
    const isNoHearing1st = hasExplicit1st
      ? (!c.nextHearingDate1st || !!c.noHearingSpecified1st)
      : (!c.nextHearingDate || !!c.noUpcomingHearing);
    setNoHearingSpecified1st(isNoHearing1st);
    setNextHearing1st(isNoHearing1st ? '' : (c.nextHearingDate1st || c.nextHearingDate || ''));
    setNextHearingTime1st(isNoHearing1st ? '09:00' : (c.nextHearingTime1st || c.nextHearingTime || '09:00'));
    setStatus1st(c.status1st || (c.degree === 'أول درجة' ? c.status : '') || 'متداولة بجلسات المحكمة');
    setEnforcementNo1st(c.enforcementNo1st || (c.degree === 'أول درجة' ? (c.enforcementNumber || '') : ''));

    // 2. Appeal Follow-up & Next Hearing
    const isNoHearing2nd = !c.nextHearingDate2nd || !!c.noHearingSpecified2nd;
    setNoHearingSpecified2nd(isNoHearing2nd);
    setNextHearing2nd(isNoHearing2nd ? '' : (c.nextHearingDate2nd || (c.degree === 'استئناف' ? (c.nextHearingDate || '') : '')));
    setNextHearingTime2nd(isNoHearing2nd ? '09:00' : (c.nextHearingTime2nd || (c.degree === 'استئناف' ? (c.nextHearingTime || '09:00') : '09:00')));
    setStatus2nd(c.status2nd || (c.degree === 'استئناف' ? c.status : '') || 'متداولة بجلسات المحكمة');
    setEnforcementNo2nd(c.enforcementNo2nd || (c.degree === 'استئناف' ? (c.enforcementNumber || '') : ''));

    // 3. Cassation Follow-up & Next Hearing
    const isNoHearingCass = !c.nextHearingDateCassation || !!c.noHearingSpecifiedCassation;
    setNoHearingSpecifiedCass(isNoHearingCass);
    setNextHearingCass(isNoHearingCass ? '' : (c.nextHearingDateCassation || (c.degree === 'نقض' ? (c.nextHearingDate || '') : '')));
    setNextHearingTimeCass(isNoHearingCass ? '09:00' : (c.nextHearingTimeCassation || (c.degree === 'نقض' ? (c.nextHearingTime || '09:00') : '09:00')));
    setStatusCass(c.statusCassation || (c.degree === 'نقض' ? c.status : '') || 'متداولة بجلسات المحكمة');
    setEnforcementNoCass(c.enforcementNoCassation || (c.degree === 'نقض' ? (c.enforcementNumber || '') : ''));
    setClientName(c.clientName);
    const matchedClient = clients.find(cl => cl && (cl.id === c.clientId || cl.name === c.clientName));
    const loadedClients: CaseClient[] = c.clientsList && c.clientsList.length > 0
      ? c.clientsList
      : [{
          name: c.clientName,
          role: 'مدعي',
          phone: matchedClient?.phone || '',
          email: matchedClient?.email || '',
          id: c.clientId
        }];
    setFormClients(loadedClients);

    const opp = c.opponent || { name: '', role: 'مدعى عليه', address: '', lawyer: '', phone: '', lawyerPhone: '', notes: '' };
    setOppName(opp?.name || '');
    setOppRole(opp?.role || 'مدعى عليه');
    setOppAddress(opp?.address || '');
    setOppLawyer(opp?.lawyer || '');
    setOppPhone(opp?.phone || '');
    setOppLawyerPhone(opp?.lawyerPhone || '');
    
    const loadedOpponents: Opponent[] = c.opponentsList && c.opponentsList.length > 0
      ? c.opponentsList
      : [{
          name: opp?.name || '',
          role: opp?.role || 'مدعى عليه',
          address: opp?.address || '',
          lawyer: opp.lawyer || '',
          phone: opp.phone || '',
          lawyerPhone: opp.lawyerPhone || '',
          notes: opp.notes || ''
        }];
    setFormOpponents(loadedOpponents);
    setNotes(c.notes || '');
    setCaseSubject(c.subject || '');
    setProsecutor(c.prosecutorName || '');
    setEnforcementNo(c.enforcementNumber || '');
    setDegree(c.degree);
    setTotalFees(c.totalFees);
    setPaidFees(c.paidFees);
    setAssignedLawyer(c.assignedLawyerId || '');
    setUploadedFiles(c.files || []);
    setCurrentCaseId(c.id);
    setStagedDeviceFile(null);
    setNewFileName('');
    setIsReferredToExperts(!!(c.isReferredToExperts || c.expertReferral?.isReferred));
    setIsInvestigationActive(!!c.isInvestigationActive);
    setInvestigationNumber(c.investigationNumber || '');
    setInvestigationYear(c.investigationYear || '2025');
    setInvestigationAuthority(c.investigationAuthority || '');
    setInvestigationStartDate(c.investigationStartDate || '');
    setInvestigationDefendantStatus(c.investigationDefendantStatus || 'محبوس احتياطياً');
    setDetentionRenewals(c.detentionRenewals || []);
    setInvestigationNotes(c.investigationNotes || '');
    setExpertReferralDate(c.expertReferral?.referralDate || '');
    setExpertCourtOrCircuit(c.expertReferral?.courtOrCircuit || c.court || '');
    setExpertReferralReason(c.expertReferral?.referralReason || '');
    setExpertOffice(c.expertReferral?.expertOffice || '');
    setExpertFileNumber(c.expertReferral?.fileNumber || '');
    setExpertName(c.expertReferral?.expertName || '');
    setExpertFirstSessionDate(c.expertReferral?.firstSessionDate || '');
    setExpertNotes(c.expertReferral?.notes || '');
    setActiveFormTab(c.isInvestigationActive ? 'investigation' : 'judicial');
    setShowFormModal(true);
  };

  const addFormClient = () => {
    setFormClients([
      ...formClients,
      { name: '', role: 'مدعي', phone: '', email: '' }
    ]);
  };

  const updateFormClient = (index: number, updated: Partial<CaseClient>) => {
    const updatedList = [...formClients];
    updatedList[index] = { ...updatedList[index], ...updated };
    setFormClients(updatedList);
  };

  const removeFormClient = (index: number) => {
    if (formClients.length <= 1) {
      alert('يجب الإبقاء على موكل واحد على الأقل.');
      return;
    }
    setFormClients(formClients.filter((_, i) => i !== index));
  };

  // Open Manual Client Addition Modal
  const handleOpenManualClientModal = (targetIndex: number = 0) => {
    setManualClientTargetIndex(targetIndex);
    const existingRole = (targetIndex >= 0 && formClients[targetIndex]?.role) ? formClients[targetIndex].role : 'مدعي';
    const existingName = (targetIndex >= 0 && formClients[targetIndex]?.name) ? formClients[targetIndex].name : '';
    setManualClientName(existingName);
    setManualClientRole(existingRole || 'مدعي');
    setManualClientNationalId('');
    setManualClientPhone((targetIndex >= 0 && formClients[targetIndex]?.phone) || '');
    setManualClientSecondaryPhone('');
    setManualClientJob('');
    setManualClientAddress('');
    setManualClientEmail((targetIndex >= 0 && formClients[targetIndex]?.email) || '');
    setManualClientNotes('');
    setManualClientCompanyId('');
    setShowManualClientModal(true);
  };

  // Save Manual Client to Database & Link to Current Case
  const handleSaveManualClient = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSavingManualClient) return;

    const trimmedName = manualClientName.trim();
    if (!trimmedName) {
      alert('⚠️ يرجى إدخال اسم الموكل بالكامل.');
      return;
    }

    const trimmedPhone = manualClientPhone.trim();

    let finalClientNationalId = manualClientNationalId.trim();
    if (finalClientNationalId.length > 0) {
      const { isValid, normalizedValue } = validateNationalId(finalClientNationalId);
      if (!isValid) {
        alert('⚠️ الرقم القومي يجب أن يتكون من 14 رقمًا صحيحًا.');
        return;
      }
      finalClientNationalId = normalizedValue;
    }

    // Duplicate check: check if an existing client has the same national ID OR same name and phone to prevent duplicate records
    const existingClient = (clients || []).find(c => {
      if (!c) return false;
      if (finalClientNationalId && c.nationalId) {
        const { normalizedValue: existingNatId } = validateNationalId(c.nationalId);
        if (existingNatId && existingNatId === finalClientNationalId) return true;
        if (c.nationalId.trim() === finalClientNationalId) return true;
      }
      if (trimmedPhone && c.phone && c.phone.trim() === trimmedPhone && (c.name || '').trim() === trimmedName) {
        return true;
      }
      if (!finalClientNationalId && !trimmedPhone && (c.name || '').trim() === trimmedName) {
        return true;
      }
      return false;
    });

    setIsSavingManualClient(true);
    try {
      const targetClientId = existingClient ? existingClient.id : `client-${Date.now()}`;
      const clientObj: Client = {
        id: targetClientId,
        name: trimmedName,
        nationalId: finalClientNationalId || existingClient?.nationalId || undefined,
        phone: trimmedPhone || existingClient?.phone || '',
        secondaryPhone: manualClientSecondaryPhone.trim() || existingClient?.secondaryPhone || undefined,
        email: manualClientEmail.trim() || existingClient?.email || undefined,
        address: manualClientAddress.trim() || existingClient?.address || '',
        job: manualClientJob.trim() || existingClient?.job || '',
        notes: manualClientNotes.trim() || existingClient?.notes || undefined,
        companyId: manualClientCompanyId || existingClient?.companyId || undefined
      };

      // Save to Firestore database & local state
      if (existingClient && onUpdateClient) {
        await onUpdateClient(clientObj);
      } else if (onAddClient) {
        await onAddClient(clientObj);
      } else {
        throw new Error('خدمة حفظ الموكل غير متاحة حالياً');
      }

      // Automatically link to current case form
      const newCaseClient: CaseClient = {
        name: clientObj.name,
        phone: clientObj.phone,
        email: clientObj.email || '',
        id: clientObj.id,
        role: manualClientRole || 'مدعي'
      };

      if (manualClientTargetIndex >= 0 && manualClientTargetIndex < formClients.length) {
        updateFormClient(manualClientTargetIndex, {
          name: clientObj.name,
          phone: clientObj.phone,
          email: clientObj.email || '',
          id: clientObj.id,
          role: manualClientRole || formClients[manualClientTargetIndex]?.role || 'مدعي'
        });
      } else {
        // Quick action or appended client
        if (formClients.length === 1 && (!formClients[0]?.name || !formClients[0].name.trim())) {
          updateFormClient(0, {
            name: clientObj.name,
            phone: clientObj.phone,
            email: clientObj.email || '',
            id: clientObj.id,
            role: manualClientRole || 'مدعي'
          });
        } else {
          setFormClients(prev => [
            ...prev,
            newCaseClient
          ]);
        }
      }

      if (manualClientTargetIndex <= 0 || !clientName.trim()) {
        setClientName(clientObj?.name || '');
      }

      // Clear input fields
      setManualClientName('');
      setManualClientNationalId('');
      setManualClientPhone('');
      setManualClientSecondaryPhone('');
      setManualClientJob('');
      setManualClientAddress('');
      setManualClientEmail('');
      setManualClientNotes('');
      setManualClientCompanyId('');

      // Close modal
      setShowManualClientModal(false);

      // ONLY after real successful database execution: show exact success notification
      showToast('تم حفظ الموكل بنجاح', 'success');
      setManualClientSuccessMsg('تم حفظ الموكل بنجاح');
      setTimeout(() => setManualClientSuccessMsg(''), 5000);
    } catch (err: any) {
      console.error('Failed to save manual client in database:', err);
      showToast(`فشل حفظ الموكل في قاعدة البيانات: ${err?.message || 'يرجى المحاولة مرة أخرى'}`, 'error');
      alert('⚠️ حدث خطأ أثناء حفظ الموكل في قاعدة البيانات. يرجى التحقق من الاتصال والمحاولة مرة أخرى.');
    } finally {
      setIsSavingManualClient(false);
    }
  };

  const addFormOpponent = () => {
    setFormOpponents([
      ...formOpponents,
      { name: '', role: 'مدعى عليه', address: '', phone: '', lawyer: '', lawyerPhone: '' }
    ]);
  };

  const updateFormOpponent = (index: number, updated: Partial<Opponent>) => {
    const updatedList = [...formOpponents];
    updatedList[index] = { ...updatedList[index], ...updated };
    setFormOpponents(updatedList);
  };

  const removeFormOpponent = (index: number) => {
    setFormOpponents(formOpponents.filter((_, i) => i !== index));
  };

  // Handle Form Submit (Add or Edit)
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmittingCase) return;

    // Filter out empty clients
    const validClients = formClients.filter(cl => cl && cl.name && cl.name.trim() !== '');
    if (validClients.length === 0) {
      setActiveFormTab('litigants');
      alert('⚠️ تنبيه هام: يرجى تحديد واختيار الموكل (أطراف الدعوى) للتمكن من حفظ القضية وتسجيلها.');
      return;
    }

    // Filter out empty opponents
    const validOpponents = formOpponents.filter(opp => opp && opp.name && opp.name.trim() !== '');
    if (validOpponents.length === 0) {
      setActiveFormTab('litigants');
      alert('⚠️ تنبيه هام: يرجى إضافة واختيار اسم الخصم (أطراف الدعوى) للتمكن من حفظ القضية وتسجيلها.');
      return;
    }

    setIsSubmittingCase(true);
    try {
      const firstClient = validClients[0];
      const selectedClientId = clients.find(cl => cl && cl.name === firstClient?.name)?.id || firstClient?.id || `client-${Date.now()}`;
      const primaryClientName = firstClient?.name || 'موكل';

      const firstOpponent = validOpponents[0] || {
        name: 'غير محدد',
        role: 'مدعى عليه',
        address: '',
        lawyer: '',
        phone: '',
        lawyerPhone: ''
      };

      const actualCaseType = caseType === 'أخرى' && customCaseType ? customCaseType : caseType;

      const resolvedCaseId = currentCaseId || (editingCase ? editingCase.id : `case-${Date.now()}`);

      // Build independent State Council sessions payload ONLY when actualCaseType === 'مجلس الدولة'
      let stateCouncilSessionsPayload: Case['stateCouncilSessions'] | undefined = undefined;
      let sc1HasData = false;
      let sc2HasData = false;
      let sc3HasData = false;
      if (actualCaseType === 'مجلس الدولة') {
        const buildTrackObj = (
          dateStr: string,
          timeStr: string,
          circuitStr: string,
          venueStr: string,
          existingSessionId: string | undefined,
          fallbackSessionId: string
        ) => {
          const d = dateStr.trim();
          const cir = circuitStr.trim();
          const ven = venueStr.trim();
          if (!d && !cir && !ven) return undefined;
          return {
            ...(d ? { date: d, time: timeStr || '09:00' } : {}),
            ...(cir ? { circuit: cir } : {}),
            ...(ven ? { venue: ven } : {}),
            ...(d ? { sessionId: existingSessionId || fallbackSessionId } : {})
          };
        };

        const sc1Comm = sc1Enabled ? buildTrackObj(
          scCommDate, scCommTime, scCommCircuit, scCommVenue,
          editingCase?.stateCouncilSessions?.commissioners?.sessionId || editingCase?.stateCouncilSessions?.first?.commissioners?.sessionId,
          `session-sc-comm-${resolvedCaseId}`
        ) : undefined;
        const sc1Court = sc1Enabled ? buildTrackObj(
          scCourtDate, scCourtTime, scCourtCircuit, scCourtVenue,
          editingCase?.stateCouncilSessions?.court?.sessionId || editingCase?.stateCouncilSessions?.first?.court?.sessionId,
          `session-sc-court-${resolvedCaseId}`
        ) : undefined;

        const sc2Comm = sc2Enabled ? buildTrackObj(
          sc2CommDate, sc2CommTime, sc2CommCircuit, sc2CommVenue,
          editingCase?.stateCouncilSessions?.second?.commissioners?.sessionId,
          `session-sc-second-comm-${resolvedCaseId}`
        ) : undefined;
        const sc2Court = sc2Enabled ? buildTrackObj(
          sc2CourtDate, sc2CourtTime, sc2CourtCircuit, sc2CourtVenue,
          editingCase?.stateCouncilSessions?.second?.court?.sessionId,
          `session-sc-second-court-${resolvedCaseId}`
        ) : undefined;

        const sc3Comm = sc3Enabled ? buildTrackObj(
          sc3CommDate, sc3CommTime, sc3CommCircuit, sc3CommVenue,
          editingCase?.stateCouncilSessions?.supreme?.commissioners?.sessionId,
          `session-sc-supreme-comm-${resolvedCaseId}`
        ) : undefined;
        const sc3Court = sc3Enabled ? buildTrackObj(
          sc3CourtDate, sc3CourtTime, sc3CourtCircuit, sc3CourtVenue,
          editingCase?.stateCouncilSessions?.supreme?.court?.sessionId,
          `session-sc-supreme-court-${resolvedCaseId}`
        ) : undefined;

        sc1HasData = sc1Enabled && !!(sc1Comm || sc1Court);
        sc2HasData = sc2Enabled && !!(sc2Comm || sc2Court);
        sc3HasData = sc3Enabled && !!(sc3Comm || sc3Court);

        if (sc1HasData || sc2HasData || sc3HasData) {
          stateCouncilSessionsPayload = {
            ...(sc1Comm ? { commissioners: sc1Comm } : {}),
            ...(sc1Court ? { court: sc1Court } : {}),
            ...(sc1HasData ? {
              first: {
                ...(sc1Comm ? { commissioners: sc1Comm } : {}),
                ...(sc1Court ? { court: sc1Court } : {})
              }
            } : {}),
            ...(sc2HasData ? {
              second: {
                ...(sc2Comm ? { commissioners: sc2Comm } : {}),
                ...(sc2Court ? { court: sc2Court } : {})
              }
            } : {}),
            ...(sc3HasData ? {
              supreme: {
                ...(sc3Comm ? { commissioners: sc3Comm } : {}),
                ...(sc3Court ? { court: sc3Court } : {})
              }
            } : {})
          };
        }
      }

      // Calculate effective litigation degree automatically from active/registered stage
      const autoDegree = computeCaseDegree(
        {
          type: actualCaseType,
          caseNumberSecondInstance: actualCaseType === 'مجلس الدولة' ? (sc2Enabled ? (caseNo2nd.trim() || undefined) : undefined) : caseNo2nd,
          courtSecondInstance: actualCaseType === 'مجلس الدولة' ? (sc2Enabled && (sc2HasData || caseNo2nd.trim() || caseYear2nd.trim()) ? 'محكمة القضاء الإداري' : undefined) : court2nd,
          cassationNumber: actualCaseType === 'مجلس الدولة' ? (sc3Enabled ? (cassationNumber.trim() || undefined) : undefined) : cassationNumber,
          courtCassation: actualCaseType === 'مجلس الدولة' ? (sc3Enabled && (sc3HasData || cassationNumber.trim() || cassationYear.trim()) ? 'المحكمة الإدارية العليا' : undefined) : courtCass,
          stateCouncilSessions: stateCouncilSessionsPayload,
          isInvestigationActive: actualCaseType === 'مجلس الدولة' ? false : isInvestigationActive,
          investigationNumber: actualCaseType === 'مجلس الدولة' ? undefined : investigationNumber
        },
        actualCaseType === 'مجلس الدولة' ? false : showAppealSection,
        actualCaseType === 'مجلس الدولة' ? false : showCassationSection
      );

      // Determine primary court and circuit based on active litigation degree / State Council division
      let primaryCourt = court;
      let primaryCircuit = circuit;

      if (actualCaseType === 'مجلس الدولة') {
        if (autoDegree === 'نقض') {
          primaryCourt = 'المحكمة الإدارية العليا';
          primaryCircuit = (sc3Enabled ? (sc3CourtCircuit.trim() || sc3CommCircuit.trim()) : '') || 'دائرة المحكمة الإدارية العليا';
        } else if (autoDegree === 'استئناف') {
          primaryCourt = 'محكمة القضاء الإداري';
          primaryCircuit = (sc2Enabled ? (sc2CourtCircuit.trim() || sc2CommCircuit.trim()) : '') || 'دائرة القضاء الإداري';
        } else {
          primaryCourt = 'المحاكم الإدارية';
          primaryCircuit = (sc1Enabled ? (scCourtCircuit.trim() || scCommCircuit.trim()) : '') || 'الدائرة المختصة';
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

      // Build Expert Referral object if enabled
      let expertReferralData = editingCase?.expertReferral;
      if (isReferredToExperts) {
        expertReferralData = {
          ...(editingCase?.expertReferral || {}),
          isReferred: true,
          referralDate: expertReferralDate || new Date().toISOString().split('T')[0],
          courtOrCircuit: expertCourtOrCircuit || primaryCourt || '',
          referralReason: expertReferralReason,
          expertOffice: expertOffice,
          fileNumber: expertFileNumber,
          expertName: expertName,
          firstSessionDate: expertFirstSessionDate,
          notes: expertNotes,
          status: editingCase?.expertReferral?.status || 'قيد مباشرة الخبير'
        };
      }

      const isScCase = actualCaseType === 'مجلس الدولة';
      const isReferredToCourt = !isScCase && isInvestigationActive && (investigationDefendantStatus === 'تمت الإحالة للمحاكمة' || status === 'محالة للمحاكمة الجنائية' || status === 'محالة للمحكمة' || editingCase?.isReferredToCourt === true);
      const updatedCaseStatus = isScCase
        ? ((status1st && status1st.trim()) || (status && status.trim()) || 'متداولة بجلسات المحكمة')
        : isReferredToCourt
        ? 'محالة للمحكمة'
        : (isInvestigationActive
            ? 'قيد التحقيق'
            : ((isReferredToExperts && status === 'متداولة بجلسات المحكمة') ? 'محالة إلى الخبراء' : status));

      const finalCaseNo1st = isScCase
        ? (sc1Enabled ? (caseNo1st || '').trim() : '')
        : ((caseNo1st || '').trim() || (isInvestigationActive ? ((investigationNumber || '').trim() || 'قيد القيد') : 'قيد القيد'));
      const finalCaseYear1st = isScCase
        ? (sc1Enabled ? (caseYear1st || '').trim() : '')
        : ((caseYear1st || '').trim() || new Date().getFullYear().toString());
      const finalInvestigationNumber = (!isScCase && isInvestigationActive) ? ((investigationNumber || '').trim() || editingCase?.investigationNumber || 'قيد القيد') : editingCase?.investigationNumber;
      const finalInvestigationYear = (!isScCase && isInvestigationActive) ? (investigationYear || editingCase?.investigationYear || undefined) : editingCase?.investigationYear;

      // Resolve stage-specific next hearing & status values (skip duplicate stage hearing dates for مجلس الدولة)
      const finalNextHearing1st = isScCase ? undefined : (noHearingSpecified1st ? undefined : (nextHearing1st ? nextHearing1st.trim() : undefined));
      const finalNextHearingTime1st = isScCase ? undefined : (noHearingSpecified1st ? undefined : (nextHearingTime1st || undefined));
      const finalStatus1st = status1st || undefined;
      const finalEnforcementNo1st = enforcementNo1st ? enforcementNo1st.trim() : undefined;

      const finalNextHearing2nd = isScCase ? undefined : (noHearingSpecified2nd ? undefined : (nextHearing2nd ? nextHearing2nd.trim() : undefined));
      const finalNextHearingTime2nd = isScCase ? undefined : (noHearingSpecified2nd ? undefined : (nextHearingTime2nd || undefined));
      const finalStatus2nd = isScCase ? undefined : (status2nd || undefined);
      const finalEnforcementNo2nd = isScCase ? undefined : (enforcementNo2nd ? enforcementNo2nd.trim() : undefined);

      const finalNextHearingCass = isScCase ? undefined : (noHearingSpecifiedCass ? undefined : (nextHearingCass ? nextHearingCass.trim() : undefined));
      const finalNextHearingTimeCass = isScCase ? undefined : (noHearingSpecifiedCass ? undefined : (nextHearingTimeCass || undefined));
      const finalStatusCass = isScCase ? undefined : (statusCass || undefined);
      const finalEnforcementNoCass = isScCase ? undefined : (enforcementNoCass ? enforcementNoCass.trim() : undefined);

      // Determine top-level active hearing date and status according to active litigation degree
      let activeNextHearing = finalNextHearing1st;
      let activeNextHearingTime = finalNextHearingTime1st;
      let activeNoHearing = isScCase ? false : noHearingSpecified1st;
      let activeStatus = finalStatus1st || 'متداولة بجلسات المحكمة';
      let activeEnforcementNo = finalEnforcementNo1st;

      if (!isScCase) {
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
          if (isInvestigationActive && !isReferredToCourt && detentionRenewals && detentionRenewals.length > 0) {
            const pendingRenewals = detentionRenewals.filter(r => r.nextRenewalDate || (!r.decision && (r.renewalDate || r.date)));
            if (pendingRenewals.length > 0) {
              const lastRen = pendingRenewals[pendingRenewals.length - 1];
              activeNextHearing = lastRen.nextRenewalDate || lastRen.renewalDate || lastRen.date;
            }
          }
          activeStatus = 'قيد التحقيق';
        }
      }

      if (isScCase) {
        const trackCandidates = [
          sc1Enabled && scCommDate.trim() ? { date: scCommDate.trim(), time: scCommTime || '09:00' } : null,
          sc1Enabled && scCourtDate.trim() ? { date: scCourtDate.trim(), time: scCourtTime || '09:00' } : null,
          sc2Enabled && sc2CommDate.trim() ? { date: sc2CommDate.trim(), time: sc2CommTime || '09:00' } : null,
          sc2Enabled && sc2CourtDate.trim() ? { date: sc2CourtDate.trim(), time: sc2CourtTime || '09:00' } : null,
          sc3Enabled && sc3CommDate.trim() ? { date: sc3CommDate.trim(), time: sc3CommTime || '09:00' } : null,
          sc3Enabled && sc3CourtDate.trim() ? { date: sc3CourtDate.trim(), time: sc3CourtTime || '09:00' } : null
        ].filter(Boolean) as { date: string; time: string }[];
        if (trackCandidates.length > 0) {
          const todayStr = new Date().toISOString().split('T')[0];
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

      const caseData: Case = {
        id: resolvedCaseId,
        officeFileNo: officeFileNo || undefined,
        caseNumberFirstInstance: finalCaseNo1st,
        caseYearFirstInstance: finalCaseYear1st,
        totalCaseNumber: actualCaseType === 'جنايات' ? ((totalCaseNumber || '').trim() || undefined) : undefined,
        administrativeNumber: (actualCaseType === 'جنح') ? ((administrativeNumber || '').trim() || undefined) : undefined,
        administrativeYear: (actualCaseType === 'جنح') ? ((administrativeYear || '').trim() || undefined) : undefined,
        misdemeanorNumber: (actualCaseType === 'إداري' || actualCaseType === 'ادارى' || actualCaseType === 'اداري' || actualCaseType === 'إدارى') ? ((misdemeanorNumber || '').trim() || undefined) : undefined,
        misdemeanorYear: (actualCaseType === 'إداري' || actualCaseType === 'ادارى' || actualCaseType === 'اداري' || actualCaseType === 'إدارى') ? ((misdemeanorYear || '').trim() || undefined) : undefined,
        caseNumberSecondInstance: isScCase ? (sc2Enabled ? ((caseNo2nd || '').trim() || undefined) : undefined) : (caseNo2nd || undefined),
        caseYearSecondInstance: isScCase ? (sc2Enabled ? ((caseYear2nd || '').trim() || undefined) : undefined) : (caseYear2nd || undefined),
        cassationNumber: isScCase ? (sc3Enabled ? ((cassationNumber || '').trim() || undefined) : undefined) : (cassationNumber || undefined),
        cassationYear: isScCase ? (sc3Enabled ? ((cassationYear || '').trim() || undefined) : undefined) : (cassationYear || undefined),
        courtFirstInstance: isScCase ? (sc1Enabled && (sc1HasData || caseNo1st.trim() || caseYear1st.trim()) ? 'المحاكم الإدارية' : undefined) : (court1st || undefined),
        venueFirstInstance: isScCase ? (sc1Enabled ? ((scCourtVenue.trim() || scCommVenue.trim()) || undefined) : undefined) : (venue1st || undefined),
        circuitFirstInstance: isScCase ? (sc1Enabled ? ((scCourtCircuit.trim() || scCommCircuit.trim()) || undefined) : undefined) : (circuit1st || undefined),
        nextHearingDate1st: finalNextHearing1st,
        nextHearingTime1st: finalNextHearingTime1st,
        noHearingSpecified1st: isScCase ? false : noHearingSpecified1st,
        status1st: finalStatus1st,
        enforcementNo1st: finalEnforcementNo1st,
        courtSecondInstance: isScCase ? (sc2Enabled && (sc2HasData || caseNo2nd.trim() || caseYear2nd.trim()) ? 'محكمة القضاء الإداري' : undefined) : (court2nd || undefined),
        venueSecondInstance: isScCase ? (sc2Enabled ? ((sc2CourtVenue.trim() || sc2CommVenue.trim()) || undefined) : undefined) : (venue2nd || undefined),
        circuitSecondInstance: isScCase ? (sc2Enabled ? ((sc2CourtCircuit.trim() || sc2CommCircuit.trim()) || undefined) : undefined) : (circuit2nd || undefined),
        nextHearingDate2nd: finalNextHearing2nd,
        nextHearingTime2nd: finalNextHearingTime2nd,
        noHearingSpecified2nd: isScCase ? false : noHearingSpecified2nd,
        status2nd: finalStatus2nd,
        enforcementNo2nd: finalEnforcementNo2nd,
        courtCassation: isScCase ? (sc3Enabled && (sc3HasData || cassationNumber.trim() || cassationYear.trim()) ? 'المحكمة الإدارية العليا' : undefined) : (courtCass || undefined),
        venueCassation: isScCase ? (sc3Enabled ? ((sc3CourtVenue.trim() || sc3CommVenue.trim()) || undefined) : undefined) : (venueCass || undefined),
        circuitCassation: isScCase ? (sc3Enabled ? ((sc3CourtCircuit.trim() || sc3CommCircuit.trim()) || undefined) : undefined) : (circuitCass || undefined),
        nextHearingDateCassation: finalNextHearingCass,
        nextHearingTimeCassation: finalNextHearingTimeCass,
        noHearingSpecifiedCassation: isScCase ? false : noHearingSpecifiedCass,
        statusCassation: finalStatusCass,
        enforcementNoCassation: finalEnforcementNoCass,
        stateCouncilSessions: stateCouncilSessionsPayload,
        type: actualCaseType,
        court: primaryCourt,
        circuit: primaryCircuit,
        nextHearingDate: activeNextHearing,
        nextHearingTime: activeNextHearingTime,
        noUpcomingHearing: activeNoHearing,
        status: updatedCaseStatus || activeStatus,
        clientName: primaryClientName,
        clientId: selectedClientId,
        opponent: {
          name: firstOpponent.name || 'غير محدد',
          role: firstOpponent.role || 'مدعى عليه',
          address: firstOpponent.address || '',
          lawyer: firstOpponent.lawyer || '',
          phone: firstOpponent.phone || '',
          lawyerPhone: firstOpponent.lawyerPhone || ''
        },
        clientsList: validClients,
        opponentsList: validOpponents.length > 0 ? validOpponents : [firstOpponent],
        notes: notes || undefined,
        subject: caseSubject || undefined,
        prosecutorName: isInvestigationActive ? (prosecutor || undefined) : editingCase?.prosecutorName,
        enforcementNumber: activeEnforcementNo,
        degree: autoDegree,
        totalFees: Number(totalFees),
        paidFees: Number(paidFees),
        remainingFees: Number(totalFees) - Number(paidFees),
        payments: editingCase ? editingCase.payments : [
          {
            id: `pay-${Date.now()}`,
            amount: Number(paidFees),
            date: new Date().toISOString().split('T')[0],
            receiptNumber: `سند رقم ${Math.floor(1000 + Math.random() * 9000)}`,
            notes: 'مقدم دفع مالي مسجل عند فتح ملف القضية'
          }
        ],
        files: uploadedFiles || [],
        isArchived: editingCase ? editingCase.isArchived : false,
        assignedLawyerId: assignedLawyer || undefined,
        isReferredToExperts: isReferredToExperts,
        expertReferral: expertReferralData,
        isInvestigationActive: !!isInvestigationActive,
        isReferredToCourt: isInvestigationActive ? isReferredToCourt : !!editingCase?.isReferredToCourt,
        investigationNumber: isInvestigationActive ? (finalInvestigationNumber || editingCase?.investigationNumber || undefined) : editingCase?.investigationNumber,
        investigationYear: isInvestigationActive ? (finalInvestigationYear || editingCase?.investigationYear || undefined) : editingCase?.investigationYear,
        investigationAuthority: isInvestigationActive ? (investigationAuthority || editingCase?.investigationAuthority || undefined) : editingCase?.investigationAuthority,
        investigationStartDate: isInvestigationActive ? (investigationStartDate || editingCase?.investigationStartDate || undefined) : editingCase?.investigationStartDate,
        investigationDefendantStatus: isInvestigationActive
          ? (isReferredToCourt ? 'تمت الإحالة للمحاكمة' : (investigationDefendantStatus || editingCase?.investigationDefendantStatus || undefined))
          : editingCase?.investigationDefendantStatus,
        detentionRenewals: isInvestigationActive
          ? ((detentionRenewals && detentionRenewals.length > 0)
              ? detentionRenewals.map((r, idx) => ({
                  ...r,
                  id: r.id || `ren-${Date.now()}-${idx}`,
                  date: r.date || r.renewalDate || '',
                  renewalDate: r.renewalDate || r.date || '',
                  nextRenewalDate: isReferredToCourt ? undefined : (r.nextRenewalDate || ''),
                  durationDays: Number(r.durationDays) || 15,
                  duration: r.duration || (r.durationDays ? `${r.durationDays} يوم` : '15 يوم'),
                  authority: r.authority || 'النيابة العامة',
                  nextAuthority: isReferredToCourt ? undefined : (r.nextAuthority || ''),
                  decision: r.decision || '',
                  notes: r.notes || ''
                }))
              : (editingCase?.detentionRenewals || []))
          : (editingCase?.detentionRenewals || []),
        investigationNotes: isInvestigationActive ? (investigationNotes || editingCase?.investigationNotes || undefined) : editingCase?.investigationNotes,
        investigationProcedures: editingCase?.investigationProcedures || []
      };

      // Prevent duplicate case creation (only if case number is meaningful and not a placeholder)
      if (!editingCase && finalCaseNo1st && finalCaseNo1st.trim() !== 'قيد القيد' && finalCaseNo1st.trim() !== 'غير محدد') {
        const duplicateCase = cases.find(c => 
          !c.isArchived &&
          (c.caseNumberFirstInstance || '').trim() === finalCaseNo1st.trim() &&
          (c.caseYearFirstInstance || '').trim() === finalCaseYear1st.trim() &&
          (c.court || '').trim() === (primaryCourt || '').trim()
        );
        if (duplicateCase) {
          alert(`⚠️ تنبيه: توجد قضية مسجلة مسبقاً بنفس رقم وتاريخ أول درجة (${finalCaseNo1st} لسنة ${finalCaseYear1st} أمام ${primaryCourt}).\nيرجى مراجعة ملف القضية المسجل لتجنب تكرار القضايا.`);
          return;
        }
      }

      if (editingCase) {
        await onUpdateCase(caseData);
      } else {
        await onAddCase(caseData);
        clearNewCaseDraftStorage();
      }

      // ONLY after confirmed database execution: show exact success notification
      showToast('تم حفظ القضية بنجاح', 'success');
      setShowFormModal(false);
    } catch (err: any) {
      console.error('Failed to save case in database:', err);
      showToast(`فشل حفظ القضية في قاعدة البيانات: ${err?.message || 'يرجى المحاولة مرة أخرى'}`, 'error');
      alert('⚠️ حدث خطأ أثناء حفظ القضية في قاعدة البيانات. يرجى التحقق من الاتصال والمحاولة مرة أخرى.');
    } finally {
      setIsSubmittingCase(false);
    }
  };

  // Archive execution
  const handleArchiveSubmit = () => {
    if (!archiveTarget) return;
    if (!archivePassword) {
      setArchiveError('كلمة المرور مطلوبة للتأكيد النهائي');
      return;
    }
    const userPassword = currentUser.password || currentUser.phone;
    if (archivePassword !== userPassword) {
      setArchiveError('كلمة المرور غير صحيحة. يرجى إدخال كلمة سر الدخول الخاصة بك.');
      return;
    }
    const actualReason = archiveReason === 'سبب آخر' ? customArchiveReason : archiveReason;
    onArchiveCase(archiveTarget.id, actualReason || 'بناءً على طلب المدير', archiveNotes);
    setArchiveTarget(null);
    setArchivePassword('');
    setArchiveError('');
  };

  // Submit Decision / Outcome from CasesPanel
  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionSession || !onUpdateSession) return;

    let finalRollPhotoUrl = rollPhotoUrl;

    if (stagedSessionFile) {
      finalRollPhotoUrl = stagedSessionFile.fileUrl;

      // Find the associated case and append this file to its documents list
      const associatedCase = cases.find(c => c.id === decisionSession.caseId);
      if (associatedCase) {
        const newFileId = `file-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
        const newCaseFile = {
          id: newFileId,
          name: stagedSessionFile.originalName || `قرار جلسة ${decisionSession.date}`,
          type: stagedSessionFile.type,
          category: 'قرار جلسة',
          uploadDate: new Date().toISOString().split('T')[0],
          size: stagedSessionFile.size,
          fileUrl: stagedSessionFile.fileUrl,
          downloadURL: stagedSessionFile.fileUrl,
          uploadedById: currentUser?.id || '',
          uploadedBy: currentUser?.fullName || currentUser?.username || ''
        };

        const updatedCase = {
          ...associatedCase,
          files: [...(associatedCase.files || []), newCaseFile]
        };
        await onUpdateCase(updatedCase);
      }
    }

    const updated: HearingSession = {
      ...decisionSession,
      status: 'completed',
      decision: decisionText,
      nextHearingDate: decisionNextHearingDate || undefined,
      rollPhotoUrl: finalRollPhotoUrl || undefined
    };

    await onUpdateSession(updated);
    setDecisionSession(null);
    setDecisionText('');
    setDecisionNextHearingDate('');
    setDecisionNextHearingTime('09:00');
    setRollPhotoUrl('');
    setStagedSessionFile(null);
  };

  // Permanent Delete (Super Admin only)
  const handleDeleteSubmit = () => {
    if (!deleteTarget) return;
    if (!adminPassword) {
      setDeleteError('كلمة المرور مطلوبة للتأكيد النهائي');
      return;
    }
    // Simple password check for local demo
    const userPassword = currentUser.password || currentUser.phone;
    if (adminPassword !== userPassword) {
      setDeleteError('كلمة المرور غير صحيحة. يرجى إدخال كلمة سر الدخول الخاصة بك لتأكيد الحذف.');
      return;
    }

    const success = onDeleteCase(deleteTarget.id, deleteReason || 'تطهير ملفات مغلقة', adminPassword);
    if (success) {
      setDeleteTarget(null);
      setDeleteReason('');
      setAdminPassword('');
      setDeleteError('');
    } else {
      setDeleteError('فشلت العملية. يرجى مراجعة الصلاحيات.');
    }
  };

  const handleAddSessionFromViewer = async (c: Case) => {
    if (!onAddSession) return;
    if (!newSessDate) {
      alert('يرجى تحديد تاريخ الجلسة أولاً.');
      return;
    }
    if (!newSessSubject.trim()) {
      alert('يرجى تحديد موضوع الجلسة أو الطلبات.');
      return;
    }

    const assignedLawyer = users.find(u => u.id === newSessLawyerId);
    const eff = getEffectiveStageInfo(c);

    const newSession: HearingSession = {
      id: `session-${Date.now()}`,
      caseId: c.id,
      caseNumber: eff.caseNumber || c.caseNumberFirstInstance,
      caseYear: eff.caseYear || c.caseYearFirstInstance,
      clientName: c.clientName,
      opponentName: c.opponent?.name || 'غير محدد',
      court: eff.court || c.court || 'غير محدد',
      circuit: eff.circuit || c.circuit || 'غير محدد',
      type: c.type,
      date: newSessDate,
      time: newSessTime || '09:00',
      subject: newSessSubject.trim(),
      status: 'pending',
      assignedLawyerId: newSessLawyerId || undefined,
      assignedLawyerName: assignedLawyer?.fullName || undefined,
      notes: 'تمت إضافتها يدوياً من داخل ملف القضايا (رول القضايا)'
    };

    await onAddSession(newSession);
    
    // Reset form states
    setNewSessDate('');
    setNewSessTime('09:00');
    setNewSessSubject('');
    setNewSessLawyerId('');
    setShowAddSessionForm(false);
    
    alert('تم إضافة الجلسة ورصدها في الأجندة بنجاح!');
  };

  // Document upload simulator function
  const handleSimulateUpload = () => {
    if (!newFileName) {
      alert('يرجى كتابة اسم الملف المراد إرفاقه');
      return;
    }

    const newFile: CaseFile = {
      id: `file-${Date.now()}`,
      name: newFileName,
      type: newFileType,
      category: newFileCategory,
      uploadDate: new Date().toISOString().split('T')[0],
      size: `${(Math.random() * 5 + 1).toFixed(1)} MB`,
      fileUrl: '#',
      uploadedById: currentUser?.id || '',
      uploadedBy: newFileUploader || currentUser?.fullName || currentUser?.username || ''
    };

    setUploadedFiles([...uploadedFiles, newFile]);
    setNewFileName('');
  };

  // Real file upload from device
  const handleDeviceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Detect file type from extension
    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    let detectedType: 'pdf' | 'word' | 'image' | 'voice' | 'video' | 'doc' = 'pdf';
    if (fileExtension === 'pdf') {
      detectedType = 'pdf';
    } else if (['doc', 'docx'].includes(fileExtension || '')) {
      detectedType = 'word';
    } else if (['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'].includes(fileExtension || '')) {
      detectedType = 'image';
    } else {
      detectedType = 'doc';
    }

    const objectUrl = URL.createObjectURL(file);
    const sizeInMB = (file.size / (1024 * 1024)).toFixed(2);
    const originalCleanName = file.name.split('.').slice(0, -1).join('.') || file.name;
    
    // Stage the file instead of immediately adding to final list
    setStagedDeviceFile({
      file,
      fileUrl: objectUrl,
      type: (detectedType === 'doc' ? 'pdf' : detectedType) as any,
      size: `${sizeInMB} MB`,
      originalName: originalCleanName
    });

    // Pre-fill the form inputs so the user can easily review or edit them
    setNewFileName(originalCleanName);
    if (['pdf', 'word', 'image'].includes(detectedType)) {
      setNewFileType(detectedType as any);
    } else {
      setNewFileType('pdf');
    }
    
    // Clear input value so same file can be uploaded again if needed
    e.target.value = '';
  };

  // Helper to remove document from simulation & Firebase Storage
  const handleRemoveFile = async (fileId: string) => {
    const fileToRemove = uploadedFiles.find(f => f.id === fileId);
    if (fileToRemove && fileToRemove.storagePath) {
      try {
        const fileRef = ref(storage, fileToRemove.storagePath);
        await deleteObject(fileRef);
        console.log("Deleted file from Firebase Storage:", fileToRemove.storagePath);
      } catch (err) {
        console.error("Error deleting file from Firebase Storage:", err);
      }
    }

    const updatedList = uploadedFiles.filter(f => f.id !== fileId);
    setUploadedFiles(updatedList);

    // If we are currently editing an active case, save this removal to Firestore immediately
    if (editingCase) {
      try {
        const updatedCase = { ...editingCase, files: updatedList };
        onUpdateCase(updatedCase);
      } catch (err) {
        console.error("Failed to update case files list in Firestore after deletion:", err);
      }
    }
  };

  // Direct access to proxy URL upon clicking, with modal fallback
  const handleViewFile = (file: CaseFile) => {
    const rawUrl = file.downloadURL || file.fileUrl;
    if (rawUrl && (rawUrl.startsWith('http://') || rawUrl.startsWith('https://'))) {
      const proxyUrl = getProxiedUrl(rawUrl);
      window.open(proxyUrl, '_blank');
      return;
    }
    if (file.id) {
      getFileFromIndexedDB(file.id).then(blob => {
        if (blob) {
          const blobUrl = URL.createObjectURL(blob);
          window.open(blobUrl, '_blank');
        } else {
          setViewingCaseFile({ file, caseData: editingCase || undefined });
        }
      }).catch(() => {
        setViewingCaseFile({ file, caseData: editingCase || undefined });
      });
      return;
    }
    if (rawUrl && rawUrl.startsWith('blob:')) {
      window.open(rawUrl, '_blank');
      return;
    }
    setViewingCaseFile({ file, caseData: editingCase || undefined });
  };

  // Direct print of sequential case documents/attachments (المستندات والأوراق المرفقة بالكامل)
  const handlePrintCaseSheet = (c: Case) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('يرجى السماح بالنوافذ المنبثقة لطباعة المرفقات.');
      return;
    }

    getPdfWorkerBlobUrl().then((workerUrl) => {
      const sortedFiles = c.files && c.files.length > 0
        ? [...c.files].sort((a, b) => a.uploadDate.localeCompare(b.uploadDate))
        : [];

    printWindow.document.write(`
      <html dir="rtl">
        <head>
          <title>دفتر مستندات ومرفقات قضية رقم ${c.caseNumberFirstInstance} لسنة ${c.caseYearFirstInstance}</title>
          <script src="/pdf.min.js"></script>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap');
            
            @page {
              size: A4;
              margin: 15mm;
            }
            
            body {
              font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif;
              direction: rtl;
              text-align: right;
              background-color: #fff;
              color: #1e293b;
              margin: 0;
              padding: 0;
            }

            .cover-page {
              height: 100vh;
              display: flex;
              flex-direction: column;
              justify-content: center;
              align-items: center;
              text-align: center;
              border: 10px double #b45309;
              margin: 30px;
              padding: 40px;
              box-sizing: border-box;
              page-break-after: always;
            }
            .cover-title {
              font-size: 26px;
              font-weight: 800;
              color: #1e293b;
              margin-bottom: 5px;
            }
            .cover-subtitle {
              font-size: 14px;
              color: #b45309;
              font-weight: 700;
              margin-bottom: 40px;
            }
            .cover-badge {
              font-size: 18px;
              font-weight: 800;
              background-color: #fffbeb;
              border: 2px solid #b45309;
              padding: 10px 30px;
              border-radius: 8px;
              color: #78350f;
              margin-bottom: 40px;
            }
            .cover-meta-table {
              width: 80%;
              border-collapse: collapse;
              margin-top: 20px;
            }
            .cover-meta-table td {
              border: 1px solid #cbd5e1;
              padding: 10px;
              font-size: 13px;
            }
            .cover-meta-table td.label {
              font-weight: bold;
              background-color: #f8fafc;
              width: 30%;
            }

            .doc-page {
              padding: 40px;
              min-height: 100vh;
              box-sizing: border-box;
              page-break-after: always;
              position: relative;
            }
            .doc-header {
              display: flex;
              justify-content: space-between;
              border-bottom: 2px solid #b45309;
              padding-bottom: 10px;
              margin-bottom: 30px;
              font-size: 10px;
              color: #64748b;
            }
            .doc-header strong {
              color: #b45309;
            }
            .doc-title-box {
              text-align: center;
              margin-bottom: 25px;
            }
            .doc-title {
              font-size: 16px;
              font-weight: 800;
              color: #1e293b;
            }
            .doc-meta {
              font-size: 11px;
              color: #475569;
              margin-top: 5px;
            }
            .doc-body-container {
              border: 1px solid #cbd5e1;
              border-radius: 12px;
              padding: 25px;
              min-height: 60vh;
              background-color: #fafafa;
              display: flex;
              flex-direction: column;
              justify-content: center;
            }
            .doc-image {
              max-width: 100%;
              max-height: 55vh;
              object-fit: contain;
              display: block;
              margin: 0 auto;
              border: 1px solid #e2e8f0;
              border-radius: 8px;
            }
            .doc-placeholder-text {
              text-align: justify;
              line-height: 1.8;
              font-size: 13px;
              color: #334155;
            }
            .doc-footer-stamp {
              display: flex;
              justify-content: flex-end;
              margin-top: 30px;
            }
            .stamp-badge {
              border: 2px solid #b91c1c;
              color: #b91c1c;
              font-weight: 800;
              font-size: 11px;
              padding: 6px 15px;
              border-radius: 4px;
              transform: rotate(-4deg);
            }

            .print-btn-float {
              position: fixed;
              bottom: 20px;
              left: 20px;
              background-color: #b45309;
              color: white;
              border: none;
              padding: 10px 20px;
              border-radius: 8px;
              font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif;
              font-size: 12px;
              font-weight: bold;
              cursor: pointer;
              box-shadow: 0 4px 10px rgba(0,0,0,0.15);
              z-index: 9999;
            }
            @media print {
              .print-btn-float {
                display: none !important;
              }
              .pdf-print-assistant {
                display: none !important;
              }
            }
          </style>
        </head>
        <body>
          <button class="print-btn-float" onclick="window.print()">🖨️ طباعة الأوراق والمستندات الآن</button>

          <!-- 1. COVER PAGE OF ATTACHMENTS BOOK -->
          <div class="cover-page">
            <h1 class="cover-title">مؤسسة رميح لأعمال المحاماة</h1>
            <p class="cover-subtitle">والاستشارات القانونية والمرافعات الجنائية والمدنية والادارية</p>
            
            <div class="cover-badge">دفتر المستندات وحوافظ المرفقات الرسمية (ملف القضية بالكامل)</div>

            <table class="cover-meta-table">
              <tr>
                <td class="label">القضية رقم</td>
                <td><strong>${c.caseNumberFirstInstance} لسنة ${c.caseYearFirstInstance} (${c.type})</strong></td>
              </tr>
              <tr>
                <td class="label">الموكلين</td>
                <td><strong>${c.clientsList && c.clientsList.length > 0 ? c.clientsList.map(cl => `${cl?.name || ''} (${cl?.role || 'موكل'})`).join(' - ') : (c.clientName || 'غير محدد')}</strong></td>
              </tr>
              <tr>
                <td class="label">الخصوم</td>
                <td><strong>${c.opponentsList && c.opponentsList.length > 0 ? c.opponentsList.map(opp => `${opp?.name || ''} (${opp?.role || 'خصم'})`).join(' - ') : `${c.opponent?.name || 'غير محدد'} (${c.opponent?.role || 'خصم'})`}</strong></td>
              </tr>
              <tr>
                <td class="label">جهة المحكمة</td>
                <td>${c.court} - الدائرة: ${c.circuit}</td>
              </tr>
              <tr>
                <td class="label">إجمالي المرفقات والأوراق المطبوعة</td>
                <td><strong>${sortedFiles.length} وثيقة ومستند قانوني ملحق</strong></td>
              </tr>
              <tr>
                <td class="label">تاريخ الاستخراج</td>
                <td>${new Date().toISOString().split('T')[0]}</td>
              </tr>
            </table>
          </div>

          <!-- 2. SEQUENTIAL ATTACHMENTS PAGES -->
          ${sortedFiles.length === 0 ? `
            <div class="doc-page">
              <div class="doc-header">
                <span>مؤسسة رميح للمحاماة - إفادة رسمية</span>
                <span>رقم الملف: <strong>${c.caseNumberFirstInstance}/${c.caseYearFirstInstance}</strong></span>
              </div>
              <div class="doc-body-container" style="text-align: center;">
                <p style="font-size: 16px; font-weight: bold; color: #78350f;">⚠️ لا توجد مرفقات أو مستندات مؤرشفة</p>
                <p style="font-size: 13px; color: #475569; max-width: 500px; margin: 15px auto; line-height: 1.8;">
                  يقر مكتب الأستاذ رميح للمحاماة والاستشارات القانونية بأنه لم يتم إرفاق أو رفع أي مستندات أو حوافظ أوراق داخل ملف هذه القضية الإلكتروني حتى تاريخه.
                </p>
              </div>
            </div>
          ` : sortedFiles.map((file, fileIdx) => {
            const isImage = file.type === 'image';
            const finalFileUrl = !file.fileUrl || file.fileUrl === '#'
              ? (file.type === 'pdf'
                  ? '/sample.pdf'
                  : file.type === 'image'
                    ? 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=1200&q=80'
                    : '/sample.pdf')
              : file.fileUrl;
            
            return `
              <div class="doc-page">
                <div class="doc-header">
                  <span>مؤسسة رميح للمحاماة - المرفق القضائي المعتمد</span>
                  <span>رقم الملف: <strong>${c.caseNumberFirstInstance}/${c.caseYearFirstInstance}</strong></span>
                </div>

                <div class="doc-title-box">
                  <h2 class="doc-title">الوثيقة رقم (${fileIdx + 1}): ${file.name}</h2>
                  <p class="doc-meta">التصنيف: ${file.category} | صيغة الملف: ${file.type.toUpperCase()} | تاريخ الإرفاق: ${file.uploadDate} | الحجم: ${file.size}</p>
                </div>

                <div class="doc-body-container">
                  ${finalFileUrl && file.type !== 'word' ? `
                    ${isImage ? `
                      <img src="${finalFileUrl}" class="doc-image" alt="${file.name}" style="max-width: 100%; max-height: 70vh; object-fit: contain; margin: 0 auto; display: block;" />
                    ` : `
                      <div class="pdf-print-assistant" style="margin-bottom: 20px; padding: 15px; background-color: #fffbeb; border: 1px solid #f59e0b; border-radius: 8px; text-align: center;">
                        <p style="margin: 0 0 10px 0; font-size: 13px; font-weight: bold; color: #78350f;">📄 ملف بي دي اف مدمج: ${file.name}</p>
                        <p style="margin: 0 0 15px 0; font-size: 11px; color: #451a03; line-height: 1.6;">
                          ملاحظة: لطباعة هذا المستند المرفق بجودة كاملة وبشكل مستقل، يرجى الضغط على الزر أدناه:
                        </p>
                        <button onclick="printIframePdf('pdf-frame-${fileIdx}')" style="background-color: #b45309; color: white; border: none; padding: 6px 15px; border-radius: 6px; font-weight: bold; font-size: 11px; cursor: pointer; font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif;">
                          🖨️ طباعة ملف الـ PDF هذا الآن
                        </button>
                      </div>
                      <div class="pdf-render-container" data-pdf-url="${finalFileUrl}" id="pdf-container-${fileIdx}">
                        <div class="pdf-loading" id="pdf-loading-${fileIdx}" style="padding: 20px; text-align: center; font-weight: bold; color: #475569;">
                          ⏳ جاري تحميل ودمج صفحات مستند الـ PDF للطباعة...
                        </div>
                      </div>
                      <div class="iframe-container" style="width: 100%; height: 75vh; border: 1px solid #cbd5e1; overflow: hidden; display: none; justify-content: center; align-items: center; border-radius: 8px; background: #f8fafc;" id="pdf-iframe-fallback-${fileIdx}">
                        <iframe id="pdf-frame-${fileIdx}" src="${finalFileUrl}" style="width: 100%; height: 100%; border: none;" scrolling="no"></iframe>
                      </div>
                    `}
                  ` : `
                    <div class="doc-placeholder-text">
                      <p style="font-weight: bold; font-size: 15px; color: #78350f; border-bottom: 1px solid #e2e8f0; padding-bottom: 10px; margin-bottom: 20px;">
                        📄 معاينة محتوى الوثيقة الرسمية المسجلة:
                      </p>
                      
                      ${file.category === 'أحكام' ? `
                        <p>بناء على ما تداولته الجلسات القضائية العلنية المسجلة بالدائرة المختصة بمحكمة ${c.court}، نرفق لسيادتكم الحكم الصادر في النزاع القانوني القائم لصالح موكل مكتبنا ${c.clientName}.</p>
                        <p style="font-weight: 600; padding: 15px; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; line-height: 1.8; color: #1e293b; margin-top: 15px;">
                          وقررت المحكمة حكمها النهائي: قبول الدعوى شكلاً وموضوعاً، وبإلزام المدعى عليه بالوفاء بالحقوق وتأدية المصاريف المترتبة على ذلك قانوناً.
                        </p>
                      ` : file.category === 'مذكرات' ? `
                        <p>نرفق لسيادتكم مذكرة الدفاع القانونية المستندة لأقوى الدفوع الشكلية والموضوعية المقدمة من مكتبنا بصفتنا وكلاء رسميين عن الموكل ${c.clientName}.</p>
                        <ul style="padding-right: 20px; space-y: 10px; font-size: 12px; color: #334155; margin-top: 15px;">
                          <li>الدفع بانتفاء الدليل والقرينة القانونية بحق المتهم وسقوط الحق بمرور الزمن.</li>
                          <li>الدفع بعدم اختصاص المحكمة محلياً أو قيمياً بنظر الدعوى الحالية وفق نصوص المواد المقررة.</li>
                          <li>المطالبة ببراءة الموكل أصلياً ورفض الدعوى الفرعية لعدم استنادها لواقع ملموس.</li>
                        </ul>
                      ` : file.category === 'صحف الدعاوى' ? `
                        <p>نرفق صحيفة وعريضة افتتاحه القضية المقيدة والمودعة رسمياً بقلم كتاب محكمة ${c.court}، لإعلان الخصم ${c.opponent?.name || 'الطرف الآخر'} بالمثول والرد على صحف الطلبات المدونة بالعريضة.</p>
                      ` : `
                        <p>يقر مكتب الأستاذ رميح للمحاماة بصحة ونسب وإيداع هذا المستند الملحق المسمى "${file.name}" كجزء لا يتجزأ من ملف الدفاع العام، للتدقيق والمطالعة بمرحلة التقاضي الجارية.</p>
                      `}
                    </div>
                  `}
                </div>

                <div class="doc-footer-stamp">
                  <div class="stamp-badge">مؤسسة رميح للمحاماة - مستند مدمج ومعتمد</div>
                </div>
              </div>
            `;
          }).join('')}

          <script>
            function checkPdfLibLoaded() {
              if (typeof pdfjsLib !== 'undefined') {
                startPdfRender();
              } else {
                setTimeout(checkPdfLibLoaded, 50);
              }
            }

            async function startPdfRender() {
              try {
                pdfjsLib.GlobalWorkerOptions.workerSrc = '${workerUrl}';
                if (document.querySelectorAll('.pdf-render-container').length > 0) {
                  await renderAllPdfs();
                }
              } catch (e) {
                console.error("Bulk PDF render failed:", e);
              }
              // Wait 500ms for browser paint before opening print dialog
              setTimeout(() => {
                window.print();
              }, 500);
            }

            async function renderAllPdfs() {
              const containers = document.querySelectorAll('.pdf-render-container');
              for (const container of containers) {
                const url = container.getAttribute('data-pdf-url');
                const containerId = container.id;
                const fileIdx = containerId.split('-').pop();
                const loadingEl = document.getElementById('pdf-loading-' + fileIdx);
                const fallbackEl = document.getElementById('pdf-iframe-fallback-' + fileIdx);
                
                try {
                  if (typeof pdfjsLib === 'undefined') {
                    throw new Error('PDF.js library not loaded');
                  }
                  const loadingTask = pdfjsLib.getDocument(url);
                  const pdf = await loadingTask.promise;
                  if (loadingEl) loadingEl.style.display = 'none';
                  
                  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
                    const page = await pdf.getPage(pageNum);
                    const viewport = page.getViewport({ scale: 1.5 });
                    
                    const canvas = document.createElement('canvas');
                    canvas.className = 'pdf-page-canvas';
                    canvas.style.maxWidth = '100%';
                    canvas.style.height = 'auto';
                    canvas.style.display = 'block';
                    canvas.style.margin = '15px auto';
                    canvas.style.boxShadow = '0 4px 10px rgba(0,0,0,0.1)';
                    canvas.style.border = '1px solid #cbd5e1';
                    if (pageNum < pdf.numPages) {
                      canvas.style.pageBreakAfter = 'always';
                    }
                    
                    const context = canvas.getContext('2d');
                    canvas.width = viewport.width;
                    canvas.height = viewport.height;
                    
                    const renderContext = {
                      canvasContext: context,
                      viewport: viewport
                    };
                    await page.render(renderContext).promise;
                    container.appendChild(canvas);
                  }
                } catch (error) {
                  console.error('Error rendering PDF:', error);
                  if (loadingEl) {
                    loadingEl.innerHTML = '⚠️ تعذر دمج صفحات الملف للطباعة تلقائياً بسبب قيود الحماية. تم تفعيل العرض البديل بالأسفل.';
                    loadingEl.style.color = '#ef4444';
                  }
                  if (fallbackEl) {
                    fallbackEl.style.display = 'flex';
                  }
                }
              }
            }

            function printIframePdf(frameId) {
              const frame = document.getElementById(frameId);
              if (frame) {
                try {
                  frame.contentWindow.focus();
                  frame.contentWindow.print();
                } catch (e) {
                  alert('يرجى النقر داخل وثيقة الـ PDF المضمنة ثم الضغط على Ctrl+P للطباعة نظراً لقيود حماية المتصفح.');
                }
              }
            }

            if (document.readyState === 'complete' || document.readyState === 'interactive') {
              checkPdfLibLoaded();
            } else {
              window.onload = checkPdfLibLoaded;
            }
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
    });
  };


  // Direct print of a beautifully detailed PDF Report (Navy & Gold Theme)
  const handlePrintDetailedReport = (c: Case) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('يرجى السماح بالنوافذ المنبثقة لطباعة التقرير.');
      return;
    }

    const caseSessions = [...sessions.filter(s => s.caseId === c.id)].sort((a, b) => a.date.localeCompare(b.date));
    const htmlContent = generateCaseReportHTML(c, clients, users, caseSessions, {
      generatedBy: currentUser.fullName
    });

    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  // Handler for comprehensive PDF registry file printing for Cases or Companies
  const handlePrintComprehensivePDF = () => {
    if (activeSubTab === 'cases') {
      const htmlContent = generateAllCasesComprehensiveReportHTML(
        activeCases,
        clients,
        users,
        sessions || [],
        currentUser
      );
      openPrintReportWindow(htmlContent);
    } else {
      const htmlContent = generateAllCompaniesComprehensiveReportHTML(
        activeCompanies,
        activeCases,
        users,
        sessions || [],
        currentUser
      );
      openPrintReportWindow(htmlContent);
    }
  };

  const _oldPrintFunction = () => "";

  // Send Report text summary to client via WhatsApp
  const handleSendReportWhatsApp = (c: Case) => {
    const matchedClient = (clients || []).find(cl => cl && (cl.id === c.clientId || cl.name === c.clientName));
    
    if (!matchedClient || !matchedClient.phone || !matchedClient.phone.trim()) {
      alert(`⚠️ لا يمكن إتمام الإرسال:
عذرًا، لم يتم العثور على رقم هاتف مسجل للموكل (${c.clientName}) في قاعدة البيانات للاتصال به عبر الواتساب.`);
      return;
    }

    const clientPhone = matchedClient.phone.replace(/\s+/g, '').replace(/[^0-9+]/g, '');
    const cleanPhone = clientPhone.startsWith('+') ? clientPhone : `+20${clientPhone.replace(/^0+/, '')}`; // Default to Egypt +20

    const formattedDate = new Date().toISOString().split('T')[0];
    const messageText = `السلام عليكم ورحمة الله وبركاته،
عناية السيد الموكل/ة: *${c.clientName}* المحترم،

مرفق لسيادتكم ملخص التقرير القانوني الشامل والخاص بملف قضيتكم لدى مؤسسة رميح لأعمال المحاماة والاستشارات القانونية:

*تفاصيل ومعرفات القضية:*
- رقم القضية: ${c.caseNumberFirstInstance} لسنة ${c.caseYearFirstInstance}
- المحكمة: ${c.court}
- الدائرة المختصة: ${c.circuit}
- درجة التقاضي الحالية: ${getCaseDegreeDisplayLabel(c.degree, c.type)}
- حالة ملف الدعوى: ${c.status}

*الموقف القضائي والجلسات:*
- الجلسة القادمة المقررة: ${(() => {
  const up = getClosestUpcomingSession(c, sessions);
  return up.hasUpcoming ? `${up.date}${up.time ? ` @ ${up.time}` : ''}` : 'لم تحدد بعد';
})()}
- إجمالي الأتعاب المتفق عليها: ${c.totalFees.toLocaleString()} ج.م
- إجمالي المبالغ المسددة: ${c.paidFees.toLocaleString()} ج.م
- المبلغ المتبقي المستحق: ${c.remainingFees.toLocaleString()} ج.م

مرفق طيه ملف التقرير القضائي بصيغة (PDF) المعتمدة من نظام الأرشفة لسيادتكم للاطلاع والمتابعة الفورية.

للاستفسار، يسعدنا تواصلكم الدائم مع مكتبنا.
مؤسسة رميح لأعمال المحاماة والاستشارات القانونية
تاريخ التقرير: ${formattedDate}`;

    const encodedText = encodeURIComponent(messageText);
    const whatsappUrl = `https://wa.me/${cleanPhone.replace('+', '')}?text=${encodedText}`;
    
    window.open(whatsappUrl, '_blank');
    alert(`📱 تم إعداد الرسالة المخصصة بنجاح!
سيتم الآن فتح تطبيق WhatsApp Web أو تطبيق الواتساب لإرسال التقرير والرسالة التعريفية تلقائياً للموكل (${matchedClient?.name || c.clientName || 'الموكل'}) على الرقم: ${matchedClient?.phone || cleanPhone || 'المسجل'}`);
  };
  const handleOpenEditRef = useRef(handleOpenEdit);
  handleOpenEditRef.current = handleOpenEdit;

  const caseFormTabsSequence: ('judicial' | 'investigation' | 'litigants' | 'financials' | 'attachments')[] = useMemo(() => [
    'judicial',
    ...(isInvestigationActive ? ['investigation' as const] : []),
    'litigants',
    'financials',
    'attachments'
  ], [isInvestigationActive]);

  const caseModalBodyRef = useRef<HTMLDivElement | null>(null);
  const scrollCaseModalToTop = () => {
    const scrollable = caseModalBodyRef.current?.closest('.overflow-y-auto');
    if (scrollable) {
      scrollable.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleRequestCloseFormModal = () => {
    if (!editingCase) {
      saveNewCaseDraftNow();
      try {
        const snapshot = buildNewCaseDraftSnapshot();
        if (hasMeaningfulDraftContent(snapshot)) {
          showToast('تم حفظ بياناتك كمسودة مؤقتة — لن تُفقد عند العودة', 'info');
        }
      } catch {
        // ignore
      }
    }
    setShowFormModal(false);
  };

  const handleFormNextStep = () => {
    if (activeFormTab === 'litigants') {
      const activeClients = formClients.filter(cl => cl && cl.name && cl.name.trim() !== '');
      if (activeClients.length === 0) {
        alert('⚠️ تنبيه هام: لم يتم تحديد الموكل! يرجى اختيار موكل من القائمة أو كتابة اسمه بالكامل قبل المتابعة.');
        return;
      }
      for (let idx = 0; idx < formClients.length; idx++) {
        if (!formClients[idx]?.name || !formClients[idx].name.trim()) {
          alert(`⚠️ تنبيه هام: لم يتم تحديد الموكل رقم ${idx + 1}! يرجى اختيار موكل مسجل بالنظام أو كتابة اسمه بالكامل.`);
          return;
        }
      }
      if (formClients.some(cl => !cl.role || !cl.role.trim())) {
        setFormClients(prev => prev.map(cl => (!cl.role || !cl.role.trim()) ? { ...cl, role: 'مدعي' } : cl));
      }

      const activeOpponents = formOpponents.filter(opp => opp && opp.name && opp.name.trim() !== '');
      if (activeOpponents.length === 0) {
        alert('⚠️ تنبيه: يرجى إضافة اسم خصم واحد على الأقل للمتابعة.');
        return;
      }
      for (let idx = 0; idx < formOpponents.length; idx++) {
        if (!formOpponents[idx]?.name || !formOpponents[idx].name.trim()) {
          alert(`يرجى كتابة اسم الخصم رقم ${idx + 1}.`);
          return;
        }
      }
      if (formOpponents.some(opp => !opp.role || !opp.role.trim())) {
        setFormOpponents(prev => prev.map(opp => (!opp.role || !opp.role.trim()) ? { ...opp, role: 'مدعى عليه' } : opp));
      }
    }

    const currentIdx = caseFormTabsSequence.indexOf(activeFormTab);
    if (currentIdx >= 0 && currentIdx < caseFormTabsSequence.length - 1) {
      setActiveFormTab(caseFormTabsSequence[currentIdx + 1]);
      scrollCaseModalToTop();
    }
  };

  const renderedCasesGrid = useMemo(() => {
    if (filteredCases.length === 0) {
      return (
        <div className="bg-white border border-slate-200 rounded-2xl p-16 text-center space-y-4 shadow-3xs">
          <div className="w-16 h-16 bg-slate-50 border border-slate-100 rounded-full flex items-center justify-center mx-auto text-slate-400 shadow-inner">
            <Gavel className="w-8 h-8" />
          </div>
          <h3 className="text-sm font-extrabold text-slate-800">لا توجد نتائج بحث مطابقة</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">يمكنك إعادة تعديل الكلمات البحثية الذكية أو تصفير الفلاتر الجانبية للوصول لملف النزاع المطلق.</p>
        </div>
      );
    }

    const nowForHearing = new Date();
    const todayStrForHearing = `${nowForHearing.getFullYear()}-${String(nowForHearing.getMonth() + 1).padStart(2, '0')}-${String(nowForHearing.getDate()).padStart(2, '0')}`;

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
        {filteredCases.map((c) => {
          const eff = getEffectiveStageInfo(c);

          let cardAccentBorder = 'border-r-4 border-r-amber-500';
          if (eff.isAppeal || eff.degreeLabel === 'استئناف') {
            cardAccentBorder = 'border-r-4 border-r-sky-600';
          } else if (eff.isCassation || eff.degreeLabel === 'نقض') {
            cardAccentBorder = 'border-r-4 border-r-indigo-700';
          } else if (eff.isInvestigation || eff.degreeLabel === 'تحقيق') {
            cardAccentBorder = 'border-r-4 border-r-rose-600';
          }

          let typeBadgeStyle = 'bg-slate-50 text-slate-700 border-slate-200';
          if (c.type === 'جنايات' || c.type === 'جنائي' || c.type === 'جنح' || c.type === 'جنح طفل' || c.type === 'جنح مرور' || c.type === 'جنح مالية' || c.type === 'جنح اقتصادية' || c.type === 'تهرب ضريبي' || c.type === 'ادارى') {
            typeBadgeStyle = 'bg-rose-50 text-rose-700 border-rose-200/50';
          } else if (c.type === 'إيجارات') {
            typeBadgeStyle = 'bg-amber-50 text-amber-850 border-amber-200/50';
          } else if (c.type === 'أحوال شخصية') {
            typeBadgeStyle = 'bg-emerald-50 text-emerald-700 border-emerald-200/50';
          } else if (c.type === 'تجاري' || c.type === 'تجارى' || c.type === 'عمال') {
            typeBadgeStyle = 'bg-indigo-50 text-indigo-700 border-indigo-200/50';
          } else if (c.type === 'مدني' || c.type === 'تعويضات' || c.type === 'صحة توقيع') {
            typeBadgeStyle = 'bg-blue-50 text-blue-700 border-blue-200/50';
          }

          const upcomingInfo = getClosestUpcomingSession(c, sessions);
          const hasNextHearing = upcomingInfo.hasUpcoming;
          const nextHearingDate = upcomingInfo.date;
          const nextHearingTime = upcomingInfo.time;
          const linkedSessionId = upcomingInfo.sessionId || upcomingInfo.session?.id;
          const linkedSession = linkedSessionId
            ? sessions.find(s => s.caseId === c.id && s.id === linkedSessionId)
            : undefined;
          const actualSessionType = linkedSession
            ? resolveSessionActualType(linkedSession, c)
            : hasNextHearing
              ? {
                  kind: (upcomingInfo.isExpert ? 'expert' : upcomingInfo.isDetention ? 'detention' : 'court') as 'detention' | 'expert' | 'court',
                  label: upcomingInfo.sessionType || (upcomingInfo.isExpert ? 'جلسة خبراء' : upcomingInfo.isDetention ? 'جلسة تجديد حبس' : 'جلسة محكمة')
                }
              : null;
          const isPastHearing = nextHearingDate ? nextHearingDate < todayStrForHearing : false;

          const isDecided = c.status?.includes('حكم') || c.status?.includes('منتهية');
          const statusColor = isDecided ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse';

          return (
            <div 
              key={c.id} 
              className={`bg-white border border-slate-150 hover:border-slate-300 rounded-2xl p-5 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between space-y-4 relative group ${cardAccentBorder}`}
            >
              {(currentUser.role === 'admin' || currentUser.role === 'lawyer' || currentUser.permissions.deleteCase) && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTarget(c);
                    setDeleteReason('');
                    setAdminPassword('');
                    setDeleteError('');
                  }}
                  className="absolute top-4 left-4 w-7 h-7 flex items-center justify-center text-red-500 hover:text-red-700 bg-red-50/80 hover:bg-red-100 border border-red-200/60 rounded-full transition-all cursor-pointer z-10 shadow-3xs"
                  title="حذف نهائي للقضية"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}

              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-[10px] px-2.5 py-1 rounded-lg font-black border uppercase tracking-wider ${typeBadgeStyle}`}>
                      {c.type}
                    </span>
                    <span className="bg-slate-100 text-slate-800 text-[10px] px-2.5 py-1 rounded-lg font-extrabold border border-slate-200">
                      {eff.degreeLabel}
                    </span>
                    {c.officeFileNo && (
                      <span className="bg-amber-500/10 text-amber-900 text-[10px] px-2 py-0.5 rounded-lg font-black flex items-center gap-1.5 border border-amber-500/20 shadow-3xs">
                        <span className="w-4 h-4 rounded-full bg-amber-500/20 border border-amber-500/30 flex items-center justify-center shrink-0">
                          <FolderOpen className="w-2.5 h-2.5 text-amber-700" />
                        </span>
                        {c.officeFileNo}
                      </span>
                    )}
                    {c.isInvestigationActive && (
                      <span className="bg-amber-500/15 text-amber-950 text-[10px] px-2 py-0.5 rounded-lg font-black flex items-center gap-1.5 border border-amber-500/30 animate-pulse">
                        <span className="w-4 h-4 rounded-full bg-amber-500/25 border border-amber-500/40 flex items-center justify-center shrink-0">
                          <ShieldAlert className="w-2.5 h-2.5 text-amber-800" />
                        </span>
                        مرحلة التحقيق
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono font-bold">
                    #{c.id.substring(5, 11).toUpperCase()}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-start gap-2.5">
                    <div className="w-6 h-6 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-700 flex items-center justify-center shrink-0 mt-0.5 shadow-3xs">
                      <Scale className="w-3 h-3" />
                    </div>
                    <div className="flex-1">
                      <h4 className="font-extrabold text-slate-900 text-sm leading-tight">
                        {c.type === 'مجلس الدولة' ? (
                          c.caseNumberFirstInstance ? (
                            <>
                              أمام المحاكم الإدارية: <span className="font-mono text-amber-800 font-black">{toAr(c.caseNumberFirstInstance)}</span>
                              {c.caseYearFirstInstance ? <> لسنة <span className="font-mono text-amber-800 font-black">{toAr(c.caseYearFirstInstance)}</span></> : null}
                            </>
                          ) : (!c.caseNumberSecondInstance && !c.cassationNumber) ? (
                            <>رقم الدعوى: <span className="font-mono text-amber-800 font-black">قيد القيد</span></>
                          ) : (
                            <>دعوى مجلس الدولة</>
                          )
                        ) : (
                          <>
                            رقم أول درجة: <span className="font-mono text-amber-800 font-black">{toAr(c.caseNumberFirstInstance)}</span> لسنة <span className="font-mono text-amber-800 font-black">{toAr(c.caseYearFirstInstance)}</span>
                          </>
                        )}
                      </h4>

                      {c.type === 'جنايات' && c.totalCaseNumber && (
                        <div className="mt-1.5 text-xs text-amber-900 font-bold flex items-center gap-1.5 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded-lg">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                          <span>الرقم الكلي: <span className="font-mono font-black text-amber-950">{toAr(c.totalCaseNumber)}</span></span>
                        </div>
                      )}

                      {c.administrativeNumber && (
                        <div className="mt-1.5 text-xs text-amber-900 font-bold flex items-center gap-1.5 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded-lg">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                          <span>الرقم الإداري: <span className="font-mono font-black text-amber-950">{toAr(c.administrativeNumber)}</span>{c.administrativeYear ? ` لسنة ${toAr(c.administrativeYear)}` : ''}</span>
                        </div>
                      )}

                      {c.misdemeanorNumber && (
                        <div className="mt-1.5 text-xs text-rose-900 font-bold flex items-center gap-1.5 bg-rose-500/10 border border-rose-500/25 px-2.5 py-1 rounded-lg">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                          <span>رقم الجنح: <span className="font-mono font-black text-rose-950">{toAr(c.misdemeanorNumber)}</span>{c.misdemeanorYear ? ` لسنة ${toAr(c.misdemeanorYear)}` : ''}</span>
                        </div>
                      )}

                      {c.caseNumberSecondInstance && (
                        <div className="mt-2 text-xs text-slate-600 font-bold flex items-center gap-1.5 border-t border-slate-100 pt-1.5 border-dashed">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          <span>{c.type === 'مجلس الدولة' ? 'أمام محكمة القضاء الإداري' : 'الاستئناف'}: <span className="font-mono font-bold text-slate-700">{toAr(c.caseNumberSecondInstance)}</span> لسنة <span className="font-mono font-bold text-slate-700">{toAr(c.caseYearSecondInstance)}</span></span>
                        </div>
                      )}

                      {c.cassationNumber && (
                        <div className="mt-1 text-xs text-indigo-700 font-bold flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                          <span>{c.type === 'مجلس الدولة' ? 'أمام المحكمة الإدارية العليا' : 'طعن النقض'}: <span className="font-mono font-black text-indigo-850">{toAr(c.cassationNumber)}</span> لسنة <span className="font-mono font-black text-indigo-850">{toAr(c.cassationYear)}</span></span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-150 p-3 rounded-xl text-xs space-y-2">
                    <div className="flex items-center gap-2 text-slate-700">
                      <span className="w-5 h-5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-800 flex items-center justify-center shrink-0 text-[10px]">🏛️</span>
                      <span className="font-black text-slate-800">{eff.court}</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-500 text-[11px]">
                      <span className="w-5 h-5 rounded-full bg-slate-200/70 border border-slate-300/60 text-slate-700 flex items-center justify-center shrink-0 text-[10px]">⚖️</span>
                      <span>الدائرة المختصة: <strong className="text-slate-700 font-extrabold">{eff.circuit}</strong></span>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-100/40 border border-slate-200/60 rounded-xl p-3.5 space-y-3.5 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-emerald-800 font-black">
                      <span className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-300 flex items-center justify-center shrink-0 text-emerald-700">
                        <Users className="w-2.5 h-2.5" />
                      </span>
                      <span>الموكلين (الطرف الأول):</span>
                    </div>
                    <div className="mr-3.5 space-y-1.5">
                      {c.clientsList && c.clientsList.length > 0 ? (
                        c.clientsList.map((cl, idx) => {
                          if (!cl) return null;
                          const cleanPhone = cl?.phone ? cl.phone.trim() : '';
                          return (
                            <div key={idx} className="text-slate-800 text-[11px] flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200/40 pb-1.5 last:border-0 last:pb-0">
                              <span className="font-extrabold">• {cl?.name || 'موكل'} <span className="text-slate-400 font-medium text-[10px]">{cl?.role ? `(${cl.role})` : ''}</span></span>
                              {cleanPhone && (
                                <div className="flex items-center gap-1.5">
                                  <a href={`tel:${cleanPhone}`} className="bg-white border border-slate-200 hover:border-amber-500/50 hover:bg-amber-50 text-slate-700 px-2 py-0.5 rounded-lg font-mono text-[10px] flex items-center gap-1 transition-all shadow-3xs" title="اتصال هاتفي مباشر">
                                    <span className="w-4 h-4 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-700 flex items-center justify-center shrink-0">
                                      <Phone className="w-2.5 h-2.5" />
                                    </span>
                                    <span>{cleanPhone}</span>
                                  </a>
                                  <a href={`https://wa.me/${cleanPhone.replace(/[^0-9]/g, '')}`} target="_blank" rel="noreferrer" className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 px-1.5 py-0.5 rounded-lg text-[10px] transition-all flex items-center justify-center" title="إرسال رسالة واتساب الفورية">
                                    <span className="w-4 h-4 rounded-full bg-emerald-500/20 border border-emerald-300 flex items-center justify-center shrink-0">
                                      <MessageSquare className="w-2.5 h-2.5 text-emerald-800" />
                                    </span>
                                  </a>
                                </div>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-slate-850 font-extrabold">• {c.clientName || 'غير محدد'}</div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-slate-200/60 pt-3">
                    <div className="flex items-center gap-2 text-rose-800 font-black">
                      <span className="w-5 h-5 rounded-full bg-rose-500/15 border border-rose-300 flex items-center justify-center shrink-0 text-rose-700">
                        <UserCheck className="w-2.5 h-2.5" />
                      </span>
                      <span>الخصوم والنزاع (الطرف الثاني):</span>
                    </div>
                    <div className="mr-3.5 space-y-1.5">
                      {c.opponentsList && c.opponentsList.length > 0 ? (
                        c.opponentsList.map((opp, idx) => {
                          if (!opp) return null;
                          const cleanPhone = opp?.phone ? opp.phone.trim() : '';
                          return (
                            <div key={idx} className="text-slate-700 text-[11px] flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200/40 pb-1.5 last:border-0 last:pb-0">
                              <span className="font-bold">• {opp?.name || 'خصم'} <span className="text-slate-400 font-medium text-[10px]">{opp?.role ? `(${opp.role})` : ''}</span></span>
                              <div className="flex items-center gap-1.5">
                                {cleanPhone && (
                                  <a href={`tel:${cleanPhone}`} className="bg-white border border-slate-200 hover:border-rose-500/30 text-slate-600 px-2 py-0.5 rounded-lg font-mono text-[10px] flex items-center gap-1" title="اتصال هاتفي بالخصم">
                                    <span className="w-4 h-4 rounded-full bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center shrink-0">
                                      <Phone className="w-2.5 h-2.5" />
                                    </span>
                                    <span>{cleanPhone}</span>
                                  </a>
                                )}
                                {opp?.lawyer && (
                                  <span className="text-slate-400 text-[10px] font-medium mr-1 border-r border-slate-200 pr-1.5 block leading-none">محاميه: {opp.lawyer}</span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-slate-700 font-bold">
                          • {c.opponent?.name || 'غير محدد'} <span className="text-slate-400 font-medium text-[10px]">{c.opponent?.role ? `(${c.opponent.role})` : ''}</span>
                          {c.opponent?.lawyer && <span className="block text-[10px] text-slate-400 font-medium mr-3.5 mt-0.5">محامي الخصم: {c.opponent.lawyer}</span>}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  {hasNextHearing && actualSessionType ? (
                    actualSessionType.kind === 'expert' ? (
                      <div className="bg-indigo-500/10 border border-indigo-500/20 text-indigo-950 p-2.5 rounded-xl text-xs flex items-center justify-between shadow-3xs">
                        <span className="font-black flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-indigo-500/20 border border-indigo-500/35 flex items-center justify-center shrink-0 text-indigo-800">
                            <Scale className="w-2.5 h-2.5 text-indigo-800" />
                          </span>
                          <span>{actualSessionType.label}{isPastHearing ? ' (بانتظار القرار)' : ''}:</span>
                        </span>
                        <span className="font-mono font-black">{toAr(nextHearingDate)} {nextHearingTime ? `@ ${nextHearingTime}` : ''}</span>
                      </div>
                    ) : actualSessionType.kind === 'detention' ? (
                      <div className="bg-rose-500/10 border border-rose-500/20 text-rose-950 p-2.5 rounded-xl text-xs flex items-center justify-between shadow-3xs">
                        <span className="font-black flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-rose-500/20 border border-rose-500/35 flex items-center justify-center shrink-0 text-rose-800">
                            <ShieldAlert className="w-2.5 h-2.5 text-rose-800" />
                          </span>
                          <span>{actualSessionType.label}{isPastHearing ? ' (بانتظار القرار)' : ''}:</span>
                        </span>
                        <span className="font-mono font-black">{toAr(nextHearingDate)} {nextHearingTime ? `@ ${nextHearingTime}` : ''}</span>
                      </div>
                    ) : isPastHearing ? (
                      <div className="bg-amber-500/10 border border-amber-500/30 text-amber-950 p-2.5 rounded-xl text-xs flex items-center justify-between shadow-3xs">
                        <span className="font-black flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-amber-500/20 border border-amber-500/35 flex items-center justify-center shrink-0 text-amber-800">
                            <Calendar className="w-2.5 h-2.5 text-amber-800" />
                          </span>
                          <span>{actualSessionType.label} (بانتظار القرار):</span>
                        </span>
                        <span className="font-mono font-black text-amber-950">{toAr(nextHearingDate)} {nextHearingTime ? `@ ${nextHearingTime}` : ''}</span>
                      </div>
                    ) : (
                      <div className="bg-amber-500/10 border border-amber-500/20 text-amber-950 p-2.5 rounded-xl text-xs flex items-center justify-between shadow-3xs animate-pulse">
                        <span className="font-black flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-amber-500/20 border border-amber-500/35 flex items-center justify-center shrink-0 text-amber-800">
                            <Calendar className="w-2.5 h-2.5 text-amber-800" />
                          </span>
                          <span>{actualSessionType.label}:</span>
                        </span>
                        <span className="font-mono font-black">{toAr(nextHearingDate)} {nextHearingTime ? `@ ${nextHearingTime}` : ''}</span>
                      </div>
                    )
                  ) : (
                    <div className="bg-slate-50 border border-slate-200 text-slate-500 p-2.5 rounded-xl text-xs flex items-center justify-between">
                      <span className="font-bold flex items-center gap-2 text-slate-400">
                        <span className="w-5 h-5 rounded-full bg-slate-200/70 border border-slate-300/50 flex items-center justify-center shrink-0 text-slate-400">
                          <Calendar className="w-2.5 h-2.5 text-slate-400" />
                        </span>
                        <span>الجلسة القادمة:</span>
                      </span>
                      <span className="font-bold text-slate-400 italic">غير مجدولة بعد</span>
                    </div>
                  )}

                  <div className="bg-slate-50 border border-slate-150 p-2.5 rounded-xl flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-semibold">حالة رول القضية:</span>
                    <span className="flex items-center gap-1.5 font-black text-slate-800">
                      <span className={`w-2 h-2 rounded-full ${statusColor} inline-block`} />
                      {c.status}
                    </span>
                  </div>

                  {c.isInvestigationActive && c.prosecutorName && (
                    <p className="text-[10px] text-slate-400 font-bold pr-1.5 flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-slate-200/70 border border-slate-300/50 flex items-center justify-center shrink-0 text-[9px]">💼</span>
                      <span>عضو النيابة المختص بالملف: <strong className="text-slate-600 font-black">{c.prosecutorName}</strong></span>
                    </p>
                  )}
                </div>
              </div>

              <div className="border-t border-slate-150 pt-4 flex flex-col gap-2.5">
                {c.isInvestigationActive && (
                  <button
                    onClick={() => setDetentionModalCase(c)}
                    className="w-full py-2 px-3 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-950 text-xs font-black rounded-xl transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer shadow-3xs hover:scale-[1.005] active:scale-98"
                  >
                    <span className="w-5 h-5 rounded-full bg-amber-500/25 border border-amber-500/40 flex items-center justify-center shrink-0 text-amber-900">
                      <Lock className="w-2.5 h-2.5 text-amber-800" />
                    </span>
                    <span>جلسات تجديد الحبس الاحتياطي {c.detentionRenewals && c.detentionRenewals.length > 0 ? `(${c.detentionRenewals.length})` : ''}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setDocumentsModalCase(c)}
                  className="w-full py-2.5 px-3 bg-amber-50 hover:bg-amber-100/90 border border-amber-300/80 text-amber-950 text-xs font-black rounded-xl transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer shadow-3xs hover:scale-[1.005] active:scale-98"
                  title="إرفاق وإدارة مستندات القضية"
                >
                  <span className="w-5 h-5 rounded-full bg-amber-500/20 border border-amber-500/30 flex items-center justify-center shrink-0 text-amber-900">
                    <Paperclip className="w-2.5 h-2.5 text-amber-800" />
                  </span>
                  <span>إرفاق المستندات</span>
                  {(c.files || []).length > 0 && (
                    <span className="bg-amber-200 text-amber-900 text-[10px] font-black px-1.5 py-0.5 rounded-full mr-1">
                      {(c.files || []).length}
                    </span>
                  )}
                </button>

                <div className="grid grid-cols-2 gap-2">
                  {currentUser.permissions.printCase && (
                    <button
                      onClick={() => { setShowDocViewer(c); setDocViewerTab('docs'); }}
                      className="py-2.5 px-3 bg-slate-900 hover:bg-slate-800 text-amber-400 hover:text-amber-300 text-xs font-black rounded-xl shadow-xs transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer hover:scale-[1.01] active:scale-95"
                    >
                      <span className="w-5 h-5 rounded-full bg-amber-400/20 border border-amber-400/30 flex items-center justify-center shrink-0 text-amber-300">
                        <Eye className="w-2.5 h-2.5" />
                      </span>
                      <span>ملف القضية الشامل ({(c.files || []).length})</span>
                    </button>
                  )}
                  {currentUser.permissions.printCase && (
                    <button
                      onClick={() => setShowReportViewer(c)}
                      className="py-2.5 px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-black rounded-xl transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer hover:scale-[1.01] active:scale-95 shadow-3xs"
                    >
                      <span className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-300 flex items-center justify-center shrink-0 text-emerald-700">
                        <FileText className="w-2.5 h-2.5" />
                      </span>
                      <span>عرض التقرير القضائي</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 text-xs border-t border-slate-100/60 pt-3">
                  {c.isInvestigationActive && (
                    <button
                      onClick={() => setDetentionModalCase(c)}
                      className="text-amber-800 hover:text-amber-950 font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                      title="جلسات وقرارات تجديد الحبس الاحتياطي"
                    >
                      <span className="w-5 h-5 rounded-full bg-amber-500/15 border border-amber-300 flex items-center justify-center shrink-0 text-amber-900 text-[10px]">🔒</span>
                      <span>تجديد الحبس {c.detentionRenewals && c.detentionRenewals.length > 0 ? `(${c.detentionRenewals.length})` : ''}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setNoteModalCase(c)}
                    className="text-amber-800 hover:text-amber-950 font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
                    title="إضافة ملاحظة على ملف القضية"
                  >
                    <span className="w-5 h-5 rounded-full bg-amber-500/15 border border-amber-300 flex items-center justify-center shrink-0 text-amber-900 text-[10px]">
                      <MessageSquare className="w-2.5 h-2.5" />
                    </span>
                    <span>إضافة ملاحظة {c.caseNotes && c.caseNotes.length > 0 ? `(${c.caseNotes.length})` : ''}</span>
                  </button>

                  {currentUser.permissions.editCase && (
                    <button
                      onClick={() => handleOpenEditRef.current(c)}
                      className="text-blue-600 hover:text-blue-800 hover:underline font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <span className="w-5 h-5 rounded-full bg-blue-500/10 border border-blue-200 flex items-center justify-center shrink-0 text-blue-600 text-[10px]">✏️</span>
                      <span>تعديل البيانات</span>
                    </button>
                  )}

                  {currentUser.permissions.archiveCase && (
                    <button
                      onClick={() => {
                        setArchiveTarget(c);
                        setArchiveReason('صدر حكم نهائي');
                        setCustomArchiveReason('');
                        setArchiveNotes('');
                      }}
                      className="text-emerald-700 hover:text-emerald-900 hover:underline font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <span className="w-5 h-5 rounded-full bg-emerald-500/10 border border-emerald-200 flex items-center justify-center shrink-0 text-emerald-700">
                        <Archive className="w-2.5 h-2.5" />
                      </span>
                      <span>نقل للأرشيف</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }, [
    filteredCases,
    sessions,
    currentUser.role,
    currentUser.permissions?.deleteCase,
    currentUser.permissions?.printCase,
    currentUser.permissions?.editCase,
    currentUser.permissions?.archiveCase,
  ]);

  return (
    <div className="space-y-3.5">
      
      {returnToClient && (
        <div className="bg-slate-900 border border-amber-500/30 p-4 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xl text-right animate-fadeIn" dir="rtl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500">
              <Users className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h4 className="text-xs font-black text-white">أنت تستعرض ملفات مرتبطة بالموكل: {returnToClient?.name || 'الموكل'}</h4>
              <p className="text-[10px] text-slate-400 mt-0.5 font-bold">يمكنك العودة إلى صفحة الموكل وتفاصيله الكاملة مباشرة في أي وقت.</p>
            </div>
          </div>
          <div className="flex gap-2 w-full sm:w-auto">
            <button
              onClick={() => {
                if (onSetSelectedClientIdForReturn) {
                  onSetSelectedClientIdForReturn(returnToClient.id);
                }
                if (onNavigateToTab) {
                  onNavigateToTab('clients');
                }
                if (onSetReturnToClient) {
                  onSetReturnToClient(null);
                }
              }}
              className="flex-1 sm:flex-none bg-amber-500 hover:bg-amber-600 text-slate-950 px-4 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-md hover:shadow-lg active:scale-95"
            >
              <ArrowRight className="w-4 h-4" />
              الرجوع إلى صفحة الموكل
            </button>
            <button
              onClick={() => {
                if (onSetReturnToClient) {
                  onSetReturnToClient(null);
                }
              }}
              className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer"
            >
              إلغاء التتبع
            </button>
          </div>
        </div>
      )}
      
      {/* Sub tabs: Cases or Companies & PDF Print Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
        <div className="flex bg-slate-900/90 p-1 rounded-2xl border border-slate-800 self-start inline-flex shadow-lg shadow-black/10">
          <button
            onClick={() => {
              setActiveSubTab('cases');
              setSearchQuery('');
            }}
            className={`px-6 py-2.5 text-xs font-bold rounded-xl transition-all duration-300 flex items-center gap-2 ${activeSubTab === 'cases' ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md scale-[1.02]' : 'text-slate-400 hover:text-slate-200'}`}
          >
            <Scale className="w-4 h-4" />
            جدول القضايا والدعاوى ({activeCases.length})
          </button>
          <button
            onClick={() => {
              setActiveSubTab('companies');
              setSearchQuery('');
            }}
            className={`px-6 py-2.5 text-xs font-bold rounded-xl transition-all duration-300 flex items-center gap-2 ${activeSubTab === 'companies' ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-md scale-[1.02]' : 'text-slate-400 hover:text-slate-200'}`}
          >
            <Building2 className="w-4 h-4" />
            سجل الشركات والمؤسسات ({activeCompanies.length})
          </button>
        </div>

        {/* زر طباعة ملف PDF بجوار التبويبين */}
        <button
          onClick={handlePrintComprehensivePDF}
          title={activeSubTab === 'cases' ? 'طباعة ملف وسجل القضايا الشامل بصيغة PDF' : 'طباعة ملف وسجل الشركات الشامل بصيغة PDF'}
          className="px-5 py-2.5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 hover:from-slate-800 hover:to-slate-700 text-amber-400 hover:text-amber-300 border border-amber-500/40 hover:border-amber-400 rounded-2xl font-black text-xs shadow-md hover:shadow-lg transition-all flex items-center gap-2.5 cursor-pointer group active:scale-95 self-start sm:self-auto"
        >
          <div className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 group-hover:scale-110 group-hover:bg-amber-500/20 transition-all">
            <Printer className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs sm:text-sm font-black">طباعة ملف PDF</span>
          <span className="text-[10px] sm:text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
            {activeSubTab === 'cases' ? 'ملف القضايا الشامل' : 'ملف الشركات الشامل'}
          </span>
        </button>
      </div>

      {activeSubTab === 'cases' ? (
        <>
          {/* Search and Action Bar */}
          <div className="bg-gradient-to-b from-slate-50 to-white border-t-4 border-t-amber-500 border border-slate-200 rounded-2xl p-5 shadow-sm animate-fadeIn">
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
              
              {/* Smart Search */}
              <div className="relative flex-1">
                <span className="absolute right-3.5 top-3.5 text-slate-400">
                  <Search className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  placeholder="البحث الذكي بواسطة: الموكل، رقم القضية، سنة القضية، المحكمة، الخصم أو نوع النزاع..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-4 pr-11 py-2.5 bg-slate-100/60 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-4 focus:ring-amber-500/10 focus:border-amber-500 focus:bg-white transition-all font-sans"
                />
              </div>

              {/* Quick Filters */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative">
                  <select
                    value={selectedTypeFilter}
                    onChange={(e) => setSelectedTypeFilter(e.target.value)}
                    className="bg-slate-100/60 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:ring-4 focus:ring-amber-500/10 focus:border-amber-500 focus:bg-white transition-all font-semibold text-slate-700 cursor-pointer appearance-none pr-8 pl-3"
                  >
                    <option value="الكل">جميع الأنواع ⚖️</option>
                    <option value="جنايات">جنايات</option>
                    <option value="جنائي">جنائي</option>
                    <option value="جنح">جنح</option>
                    <option value="جنح طفل">جنح طفل</option>
                    <option value="جنح مرور">جنح مرور</option>
                    <option value="جنح مالية">جنح مالية</option>
                    <option value="جنح اقتصادية">جنح اقتصادية</option>
                    <option value="تهرب ضريبي">تهرب ضريبي</option>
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
                    {allCaseTypes.filter(t => !['جنائي','جنح','جنح طفل','جنح مرور','جنح مالية','جنح اقتصادية','تهرب ضريبي','ادارى','مخالفات','مدني','تجاري','تجارى','عمال','تعويضات','إيجارات','أحوال شخصية','صحة توقيع','مجلس الدولة','تنفيذ','إشكالات','منازعات تنفيذ'].includes(t as string)).map(t => (
                      <option key={t as string} value={t as string}>{t as string}</option>
                    ))}
                  </select>
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-[10px]">▼</span>
                </div>

                <div className="relative">
                  <select
                    value={selectedDegreeFilter}
                    onChange={(e) => setSelectedDegreeFilter(e.target.value)}
                    className="bg-slate-100/60 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:ring-4 focus:ring-amber-500/10 focus:border-amber-500 focus:bg-white transition-all font-semibold text-slate-700 cursor-pointer appearance-none pr-8 pl-3"
                  >
                    <option value="الكل">كل الدرجات 🏛️</option>
                    <option value="أول درجة">أول درجة</option>
                    <option value="استئناف">استئناف</option>
                    <option value="نقض">نقض</option>
                  </select>
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-[10px]">▼</span>
                </div>

                <button
                  type="button"
                  onClick={() => setOnlyInvestigationFilter(!onlyInvestigationFilter)}
                  className={`px-3.5 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                    onlyInvestigationFilter
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'bg-slate-100/60 border border-slate-200 text-slate-700 hover:bg-slate-200/60'
                  }`}
                  title="تصفية قضايا مرحلة التحقيق والحبس الاحتياطي"
                >
                  <ShieldAlert className={`w-4 h-4 ${onlyInvestigationFilter ? 'text-slate-950' : 'text-amber-600'}`} />
                  <span>قضايا التحقيق والتجديد</span>
                </button>

                {currentUser.permissions.addCase && (
                  <button
                    type="button"
                    onClick={handleOpenAdd}
                    className="cases-create-cta cases-preserve-gap min-h-[44px] w-full sm:w-auto px-4 py-2 rounded-xl font-black text-xs sm:text-[13px] flex items-center justify-center gap-3 cursor-pointer shrink-0 group"
                    title="إنشاء وفتح ملف قضية جديد"
                  >
                    <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shrink-0 shadow-sm ring-1 ring-amber-300/60 group-hover:scale-105 transition-transform">
                      <FilePlus2 className="w-4 h-4 stroke-[2.4]" />
                    </span>
                    <span className="flex flex-col items-start text-right leading-tight">
                      <span className="text-amber-200 font-black tracking-wide whitespace-nowrap">إنشاء قضية جديدة</span>
                      <span className="text-[10px] text-slate-300/90 font-semibold whitespace-nowrap">فتح وتقييد ملف نزاع</span>
                    </span>
                  </button>
                )}
              </div>

            </div>
          </div>

          {/* Litigations Grid / Table (Memoized so typing inside the modal never stutters) */}
          {renderedCasesGrid}
        </>
      ) : (
        <>
          {/* Companies Action Bar */}
          <div className="bg-gradient-to-b from-slate-50 to-white border-t-4 border-t-indigo-600 border border-slate-200 rounded-2xl p-5 shadow-sm animate-fadeIn">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-black text-slate-800">سجل وثائق وعقود الشركات التجارية والمؤسسات</h3>
                <p className="text-xs text-slate-400 mt-1">إدارة الملفات التأسيسية، الشركاء والأنصبة، شهادات الضريبة والقيمة المضافة لعملاء المكتب من الشركات.</p>
              </div>
              {currentUser.permissions.addCompany && (
                <button
                  onClick={() => handleOpenCompanyForm(null)}
                  className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs rounded-xl shadow-md hover:shadow-lg transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  تسجيل شركة جديدة
                </button>
              )}
            </div>
          </div>

          {/* Companies Grid / Table */}
          {filteredCompanies.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-16 text-center space-y-4 shadow-3xs animate-fadeIn">
              <div className="w-16 h-16 bg-slate-50 border border-slate-100 rounded-full flex items-center justify-center mx-auto text-slate-400 shadow-inner">
                <Building2 className="w-8 h-8 animate-pulse" />
              </div>
              <h3 className="text-sm font-extrabold text-slate-800">لا توجد شركات مسجلة مطابقة</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">يمكنك تعديل البحث أو تسجيل شركة تجارية جديدة بالنظام للبدء في تدوين وثائق التأسيس والشراكة.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-fadeIn">
              {filteredCompanies.map((co) => {
                return (
                  <div 
                    key={co.id} 
                    className="bg-white border-r-4 border-r-indigo-600 border border-slate-150 hover:border-slate-300 rounded-2xl p-5 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between space-y-4 relative group"
                  >
                    
                    {(currentUser.role === 'admin' || currentUser.role === 'lawyer' || currentUser.permissions.deleteCompany) && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteCompanyTarget(co);
                          setDeleteCompanyPassword('');
                          setDeleteCompanyError('');
                        }}
                        className="absolute top-4 left-4 p-2 text-red-500 hover:text-red-700 bg-red-50 border border-red-100 rounded-xl transition-all cursor-pointer z-10 shadow-3xs"
                        title="حذف نهائي للشركة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    <div className="space-y-4">
                      
                      {/* Company Header Card */}
                      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="bg-indigo-50 text-indigo-700 border border-indigo-200/60 text-[10px] px-2.5 py-1 rounded-lg font-black uppercase">
                            {co.companyType || 'شركة مساهمة'}
                          </span>
                          {co.stage === 'post-establishment' ? (
                            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200/60 text-[10px] px-2.5 py-1 rounded-lg font-black flex items-center gap-1 shadow-3xs">
                              📈 ما بعد التأسيس
                            </span>
                          ) : (
                            <span className="bg-amber-50 text-amber-700 border border-amber-200/60 text-[10px] px-2.5 py-1 rounded-lg font-black flex items-center gap-1 shadow-3xs animate-pulse">
                              🏗️ قيد التأسيس
                            </span>
                          )}
                          {co.officeFileNumber && (
                            <span className="bg-amber-500/10 text-amber-900 border border-amber-500/20 text-[10px] px-2.5 py-1 rounded-lg font-black flex items-center gap-1 shadow-3xs">
                              <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                              {co.officeFileNumber}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono font-bold">
                          #{co.id.substring(8, 14).toUpperCase() || co.id.substring(0, 6).toUpperCase()}
                        </span>
                      </div>

                      {/* Title & Natural Activity */}
                      <div>
                        <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5 leading-tight">
                          <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                          {co.name}
                        </h4>
                        <p className="text-xs text-slate-500 font-bold mt-1.5">النشاط التجاري: <span className="text-slate-800 font-extrabold">{co.activityType}</span></p>
                      </div>

                      {/* Company Details with executive metadata lines */}
                      <div className="bg-slate-50 border border-slate-150 p-3.5 rounded-xl space-y-2 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-200/40 pb-1.5">
                          <span className="text-slate-400">السجل التجاري:</span>
                          <strong className="text-slate-800 font-mono font-bold">{toAr(co.commercialRegister) || 'غير مدرج'}</strong>
                        </div>
                        <div className="flex items-center justify-between border-b border-slate-200/40 pb-1.5">
                          <span className="text-slate-400">البطاقة الضريبية:</span>
                          <strong className="text-slate-800 font-mono font-bold">{toAr(co.taxCard) || 'غير مدرج'}</strong>
                        </div>
                        {co.vatCertificate && (
                          <div className="flex items-center justify-between border-b border-slate-200/40 pb-1.5">
                            <span className="text-slate-400">شهادة القيمة المضافة:</span>
                            <strong className="text-slate-800 font-mono font-bold">{toAr(co.vatCertificate)}</strong>
                          </div>
                        )}
                        <div className="flex items-center justify-between border-b border-slate-200/40 pb-1.5">
                          <span className="text-slate-400">الهاتف والاتصال:</span>
                          {co.phone ? (
                            <a href={`tel:${co.phone}`} className="text-blue-600 hover:underline font-mono font-black">
                              📞 {co.phone}
                            </a>
                          ) : (
                            <span className="text-slate-450 italic">غير مدرج</span>
                          )}
                        </div>
                        <div className="flex flex-col gap-1 pt-0.5">
                          <span className="text-slate-400">المقر الرئيسي والعنوان:</span>
                          <span className="text-slate-800 font-extrabold leading-relaxed break-words">{co.address || 'العنوان غير محدد'}</span>
                        </div>
                      </div>

                      {/* Partners Summary block */}
                      <div className="text-[11px] font-bold text-indigo-900 bg-indigo-50 border border-indigo-100 p-2.5 rounded-xl flex items-center justify-between shadow-3xs">
                        <span className="flex items-center gap-1.5 font-black">
                          <Users className="w-4 h-4 text-indigo-600" />
                          الشركاء والأنصبة المسجلة:
                        </span>
                        <span className="font-black text-indigo-950 bg-white border border-indigo-200 px-2.5 py-0.5 rounded-lg shadow-3xs">
                          {co.partners?.length || 0} شركاء
                        </span>
                      </div>

                    </div>

                    {/* Exquisite Action buttons */}
                    <div className="border-t border-slate-150 pt-4 flex flex-col gap-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setViewDocsCompany(co)}
                          className="re-dark-btn cases-preserve-gap py-2.5 px-3 bg-gradient-to-l from-slate-900 via-slate-900 to-slate-800 hover:from-slate-800 hover:to-slate-900 border border-amber-500/35 hover:border-amber-400/60 text-amber-300 hover:text-amber-200 text-xs font-black rounded-xl shadow-sm transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer hover:scale-[1.01] active:scale-95 group"
                          title="إدارة وإرفاق ومعاينة وثائق ومستندات الشركة"
                        >
                          <span className="w-5 h-5 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0 text-amber-300 group-hover:bg-amber-500/30 transition-colors">
                            <Paperclip className="w-2.5 h-2.5" />
                          </span>
                          <span>الوثائق</span>
                          <span className="bg-amber-400/20 border border-amber-400/35 text-amber-200 text-[10px] font-black px-1.5 py-0.5 rounded-full leading-none">
                            {co.documents?.length || 0}
                          </span>
                        </button>
                        <button
                          onClick={() => handlePrintCompanyProfile(co)}
                          className="py-2.5 px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-black rounded-xl transition-all duration-150 flex items-center justify-center gap-1.5 cursor-pointer hover:scale-[1.01] active:scale-95 shadow-3xs"
                        >
                          <Printer className="w-3.5 h-3.5 text-emerald-600" />
                          طباعة ملف التأسيس
                        </button>
                      </div>

                      <div className="flex items-center justify-end gap-3.5 text-xs border-t border-slate-100/50 pt-3">
                        {currentUser.permissions.editCompany && (
                          <button
                            onClick={() => handleOpenCompanyForm(co)}
                            className="text-blue-600 hover:text-blue-800 hover:underline font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            ✏️ تعديل ملف التأسيس
                          </button>
                        )}

                        {currentUser.permissions.archiveCompany && (
                          <button
                            onClick={() => {
                              setArchiveCoTarget(co);
                              setArchiveCoReason('انتهاء التعاقد مع المكتب');
                              setCustomArchiveCoReason('');
                              setArchiveCoNotes('');
                            }}
                            className="text-emerald-600 hover:text-emerald-800 hover:underline font-extrabold flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            أرشفة الملف
                          </button>
                        )}
                      </div>
                    </div>

                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Add / Edit Case Form Modal */}
      <BaseModal
        isOpen={showFormModal}
        onClose={handleRequestCloseFormModal}
        disableBackdropClose={true}
        title={editingCase ? 'تعديل ملف القضية' : 'إنشاء وفتح ملف قضية جديدة'}
        description={editingCase ? 'تعديل البيانات القانونية لملف القضية الحالي ومراجعة المراحل' : 'إدخال بيانات الدعوى وأطراف الخصومة والنيابة والأتعاب مع حفظ تلقائي للمسودة'}
        icon={editingCase ? Gavel : FilePlus2}
        size="3xl"
        headerClassName="px-4 sm:px-6 py-2.5 sm:py-3"
        bodyClassName="px-3.5 sm:px-6 py-4 sm:py-5 space-y-5"
        subHeader={
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto select-none py-0.5 cases-preserve-gap">
            {[
              { id: 'judicial', label: 'البيانات القضائية', desc: 'درجة التقاضي والمحكمة', icon: Gavel },
              ...(isInvestigationActive ? [{ id: 'investigation', label: 'مرحلة التحقيق والتجديد', desc: 'النيابة والحبس الاحتياطي', icon: ShieldAlert }] : []),
              { id: 'litigants', label: 'أطراف الدعوى', desc: 'الموكلين والخصوم', icon: UserCheck },
              { id: 'financials', label: 'الأتعاب والتعليمات', desc: 'العقد والدفاع', icon: Coins },
              { id: 'attachments', label: 'المستندات والأوراق', desc: 'صحف الدعاوى والأحكام', icon: Paperclip }
            ].map((step, idx) => {
              const Icon = step.icon;
              const isActive = activeFormTab === step.id;
              const isCompleted = caseFormTabsSequence.indexOf(activeFormTab) > caseFormTabsSequence.indexOf(step.id as any);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => {
                    setActiveFormTab(step.id as any);
                    scrollCaseModalToTop();
                  }}
                  className={`min-h-[40px] flex items-center gap-2 text-right transition-all duration-150 outline-none cursor-pointer py-1.5 px-2.5 sm:px-3 rounded-xl whitespace-nowrap shrink-0 cases-preserve-gap ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-sm ring-1 ring-amber-500/50 font-bold'
                      : isCompleted
                      ? 'bg-emerald-50/90 text-emerald-900 border border-emerald-200/80 hover:bg-emerald-100/70'
                      : 'bg-white text-slate-600 border border-slate-200/70 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <div className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center transition-all shrink-0 ${
                    isActive
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : isCompleted
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}>
                    {isCompleted ? <CheckCircle className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                  </div>
                  <div className="text-right">
                    <p className={`text-[11px] sm:text-xs font-black leading-tight ${isActive ? 'text-amber-200' : isCompleted ? 'text-emerald-900' : 'text-slate-700'}`}>
                      {idx + 1}. {step.label}
                    </p>
                    <p className={`hidden md:block text-[9.5px] font-semibold leading-tight mt-0.5 ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                      {step.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        }
        footerActions={
          showFormModal ? (() => {
            const currentIdx = caseFormTabsSequence.indexOf(activeFormTab);
            const isFirstTab = currentIdx <= 0;
            const isLastTab = currentIdx >= caseFormTabsSequence.length - 1;

            return (
              <div className="w-full flex flex-wrap items-center justify-between gap-2.5 sm:gap-3" dir="rtl">
                <div className="flex items-center gap-2 cases-preserve-gap">
                  {!isFirstTab ? (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveFormTab(caseFormTabsSequence[currentIdx - 1]);
                        scrollCaseModalToTop();
                      }}
                      className="min-h-[42px] px-4 sm:px-5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs sm:text-[13px] rounded-xl font-bold transition-all flex items-center gap-2 shadow-xs active:scale-95 cursor-pointer cases-preserve-gap"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span>السابق</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRequestCloseFormModal}
                      className="min-h-[42px] px-4 sm:px-5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-600 hover:text-slate-900 text-xs sm:text-[13px] rounded-xl font-bold transition-all active:scale-95 cursor-pointer"
                    >
                      {editingCase ? 'إلغاء التعديلات' : 'إغلاق وحفظ كمسودة'}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2.5 cases-preserve-gap mr-auto">
                  {!isLastTab && (
                    <button
                      type="button"
                      onClick={handleFormNextStep}
                      className="re-dark-btn min-h-[42px] px-4 sm:px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-[13px] rounded-xl font-bold transition-all flex items-center gap-2 shadow-sm active:scale-95 cursor-pointer cases-preserve-gap"
                    >
                      <span>التالي</span>
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      handleSubmit(e);
                    }}
                    disabled={isSubmittingCase}
                    className="min-h-[42px] px-5 sm:px-6 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs sm:text-[13px] rounded-xl font-black transition-all shadow-sm hover:shadow-md active:scale-95 flex items-center gap-2 cursor-pointer disabled:opacity-50 cases-preserve-gap"
                  >
                    {isSubmittingCase ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>جاري حفظ القضية...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle className="w-4 h-4" />
                        <span>{isLastTab && editingCase ? 'حفظ تعديلات الملف النهائي' : 'حفظ القضية'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })() : undefined
        }
      >
        {showFormModal && (
          <div ref={caseModalBodyRef} className="space-y-4">
            {!editingCase && hasRestoredDraft && (
              <div className="p-3 sm:p-3.5 bg-amber-50 border border-amber-300/90 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 text-xs shadow-xs cases-preserve-gap">
                <div className="flex items-center gap-2 text-amber-950 font-bold">
                  <RotateCcw className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>تم استعادة مسودة قضية غير محفوظة تلقائيًا — يمكنك استكمال البيانات أو مسحها والبدء من جديد.</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearNewCaseDraftStorage();
                    resetNewCaseFields();
                  }}
                  className="px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-black transition-all cursor-pointer shrink-0"
                >
                  مسح المسودة وبدء جديد
                </button>
              </div>
            )}

            {/* Modal Body Form */}
            <form 
              noValidate
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName === 'INPUT') {
                  e.preventDefault();
                }
              }}
              onSubmit={async (e) => {
                e.preventDefault();
                await handleSubmit(e);
              }} 
              className="space-y-5"
            >
          {/* Investigation Tab (مرحلة التحقيق والتجديد المستقلة) */}
          {activeFormTab === 'investigation' && isInvestigationActive && (
            <div className="space-y-6">
              {isInvestigationActive ? (
                <>
                  {(investigationDefendantStatus === 'تمت الإحالة للمحاكمة' || status === 'محالة للمحاكمة الجنائية') ? (
                    <div className="p-4 bg-emerald-50 border-2 border-emerald-300 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
                          <CheckCircle className="w-5 h-5 text-emerald-700" />
                        </div>
                        <div>
                          <h3 className="text-sm font-black text-emerald-950 flex items-center gap-2">
                            <span>تمت إحالة القضية للمحكمة الجنائية المختصة 🏛️</span>
                            <span className="px-2.5 py-0.5 bg-emerald-200/80 text-emerald-900 rounded-lg text-[11px] font-bold">مرفقة بملف القضية (للعرض)</span>
                          </h3>
                          <p className="text-[11px] font-bold text-emerald-900/80 mt-0.5">
                            بيانات مرحلة التحقيق وتجديدات النيابة السابقة محفوظة ومرفقة بملف القضية ومتاحة للعرض فقط، وقسم البيانات القضائية مفتوح ومتاح للعمل.
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setActiveFormTab('judicial')}
                        className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-black shadow-sm transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <span>الانتقال للبيانات القضائية ➔</span>
                      </button>
                    </div>
                  ) : (
                    <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center shrink-0">
                          <ShieldAlert className="w-5 h-5 text-amber-700 animate-pulse" />
                        </div>
                        <div>
                          <h3 className="text-sm font-black text-amber-950 flex items-center gap-2">
                            <span>مرحلة التحقيق وتجديدات الحبس الاحتياطي لدى النيابة العامة مفعلة</span>
                            <span className="px-2 py-0.5 bg-amber-200/80 text-amber-900 rounded-lg text-[11px] font-bold">مفتوحة 🔓</span>
                          </h3>
                          <p className="text-[11px] font-bold text-amber-900/80 mt-0.5">
                            يتم تسجيل وتثبيت قرارات وتجديدات الحبس ومزامنة مواعيد الجلسات تلقائياً مع أجندة الجلسات.
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setIsInvestigationActive(false);
                          setDetentionRenewals([]);
                          setInvestigationNumber('');
                          setInvestigationAuthority('');
                          setInvestigationStartDate('');
                          setInvestigationNotes('');
                          if (status === 'قيد التحقيق' || status === 'تجديد حبس احتياطي') {
                            setStatus('متداولة بجلسات المحكمة');
                          }
                        }}
                        className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 shrink-0 shadow-sm cursor-pointer"
                      >
                        <X className="w-4 h-4 text-rose-600" />
                        <span>إلغاء تفعيل مرحلة التحقيق</span>
                      </button>
                    </div>
                  )}

                  <FormCard title="بيانات مرحلة التحقيق والنيابة العامة" icon={ShieldAlert}>
                    <div className="space-y-4">
                      <FormGrid cols={4}>
                        <FormField label="رقم التحقيق / النيابة" isMono>
                          <input
                            type="text"
                            placeholder="مثال: 13676"
                            value={investigationNumber}
                            onChange={(e) => setInvestigationNumber(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white font-mono text-left"
                            dir="ltr"
                          />
                        </FormField>

                        <FormField label="جهة التحقيق / النيابة المختصة">
                          <select
                            value={investigationAuthority}
                            onChange={(e) => setInvestigationAuthority(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white font-bold"
                          >
                            <option value="">اختر جهة التحقيق...</option>
                            <option value="النيابة العامة">النيابة العامة</option>
                            <option value="نيابة الأموال العامة">نيابة الأموال العامة</option>
                            <option value="نيابة الشؤون المالية والتجارية">نيابة الشؤون المالية والتجارية</option>
                            <option value="نيابة أمن الدولة العليا">نيابة أمن الدولة العليا</option>
                            <option value="نيابة الطفل">نيابة الطفل</option>
                            <option value="نيابة الأسرة">نيابة الأسرة</option>
                            <option value="نيابة المرور">نيابة المرور</option>
                            {investigationAuthority && !["النيابة العامة", "نيابة الأموال العامة", "نيابة الشؤون المالية والتجارية", "نيابة أمن الدولة العليا", "نيابة الطفل", "نيابة الأسرة", "نيابة المرور"].includes(investigationAuthority) && (
                              <option value={investigationAuthority}>{investigationAuthority}</option>
                            )}
                          </select>
                        </FormField>

                        <FormField label="تاريخ بدء التحقيق" isMono>
                          <input
                            type="date"
                            value={investigationStartDate}
                            onChange={(e) => setInvestigationStartDate(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white font-mono"
                          />
                        </FormField>

                        <FormField label="الحالة الحالية للمتهم">
                          <select
                            value={investigationDefendantStatus}
                            onChange={(e) => {
                              const val = e.target.value;
                              setInvestigationDefendantStatus(val);
                              if (val === 'تمت الإحالة للمحاكمة') {
                                setStatus('محالة للمحاكمة الجنائية');
                              } else if (val === 'محبوس احتياطياً') {
                                setStatus('تجديد حبس احتياطي');
                              }
                            }}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white font-bold"
                          >
                            <option value="محبوس احتياطياً">محبوس احتياطياً ⏳</option>
                            <option value="مخلى سبيله">مخلى سبيله ⚖️</option>
                            <option value="مخلى سبيله بكفالة">مخلى سبيله بكفالة 💰</option>
                            <option value="هارب / مطلوب">هارب / مطلوب 🚨</option>
                            <option value="تمت الإحالة للمحاكمة">تمت الإحالة للمحاكمة الجنائية 🏛️</option>
                            <option value="حفظ التحقيق">حفظ التحقيق / ألا وجه لإقامة الدعوى 📁</option>
                          </select>
                        </FormField>
                      </FormGrid>

                      {/* Detention Renewal Records */}
                      <div className="border-t border-slate-100 pt-4 mt-2">
                        <div className="flex items-center justify-between mb-3">
                          <div>
                            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                              <Clock className="w-4 h-4 text-amber-600" />
                              <span>سجل تجديدات الحبس الاحتياطي ({detentionRenewals.length})</span>
                            </h4>
                            <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                              تثبيت مواعيد الجلسات وتحديث الجلسة القادمة ومزامنتها تلقائياً مع الأجندة
                            </p>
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
                                  nextAuthority: 'تجديد غرفة المشورة',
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
                          <div className="space-y-2">
                            {detentionRenewals.map((ren, idx) => (
                              <div key={ren.id || idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-xs">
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
                                    className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:ring-amber-500 focus:border-amber-500"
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
                                    className="w-full px-2 py-1 bg-amber-50/70 border border-amber-300 rounded-lg text-xs font-bold text-amber-950 focus:ring-amber-500 focus:border-amber-500"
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
                                    placeholder="منطوق القرار وملاحظات الجلسة..."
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

                      <FormField label="ملاحظات وتفاصيل مرحلة التحقيق">
                        <textarea
                          rows={2}
                          placeholder="أي ملاحظات إضافية عن مسار التحقيق وقرارات النيابة ومواجهات المتهم..."
                          value={investigationNotes}
                          onChange={(e) => setInvestigationNotes(e.target.value)}
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                        />
                      </FormField>

                      {/* Live Badge Preview */}
                      <div className="p-3 bg-amber-50 border border-amber-200/70 rounded-xl flex items-center gap-2 text-xs text-amber-900">
                        <span className="font-bold">معاينة الشكل داخل بطاقة القضية بالقائمة:</span>
                        <span className="inline-flex items-center gap-1 px-3 py-1 bg-amber-500/15 border border-amber-500/30 text-amber-800 rounded-lg font-bold text-xs">
                          تحقيقات {investigationNumber ? `رقم ${investigationNumber}` : ''} {investigationAuthority ? `- ${investigationAuthority}` : ''} 🔑
                        </span>
                      </div>

                      {/* Referral Action */}
                      {investigationDefendantStatus !== 'تمت الإحالة للمحاكمة' ? (
                        <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-950 font-bold mt-2">
                          <div className="flex items-center gap-2">
                            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                            <span>بيانات المحكمة ودرجة التقاضي مقفلة حالياً. هل تم صدور أمر الإحالة للمحكمة المختصة؟</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setInvestigationDefendantStatus('تمت الإحالة للمحاكمة');
                              setStatus('محالة للمحاكمة الجنائية');
                              setActiveFormTab('judicial');
                            }}
                            className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 shadow-sm cursor-pointer"
                          >
                            <Gavel className="w-3.5 h-3.5" />
                            <span>إحالة للمحكمة الآن وفتح درجة التقاضي 🔓</span>
                          </button>
                        </div>
                      ) : (
                        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-emerald-950 font-bold mt-2">
                          <div className="flex items-center gap-2">
                            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>تمت الإحالة للمحكمة الجنائية المختصة! قسم "البيانات القضائية" مفتوح ومتاح للعمل الآن.</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveFormTab('judicial')}
                            className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer"
                          >
                            الانتقال للبيانات القضائية ➔
                          </button>
                        </div>
                      )}
                    </div>
                  </FormCard>
                </>
              ) : (
                <div className="p-8 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-3">
                  <ShieldAlert className="w-10 h-10 text-slate-400 mx-auto" />
                  <h4 className="text-sm font-black text-slate-800">مرحلة التحقيق والتجديد لدى النيابة العامة غير مفعلة</h4>
                  <p className="text-xs font-bold text-slate-500 max-w-md mx-auto">
                    هذا الخيار خاص بالتحقيقات الجنائية وتجديدات الحبس الاحتياطي. إذا كانت الدعوى متداولة مباشرة أمام المحكمة، يمكنك المتابعة في قسم "البيانات القضائية".
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsInvestigationActive(true);
                      setStatus('قيد التحقيق');
                    }}
                    className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer flex items-center gap-2 mx-auto"
                  >
                    <Plus className="w-4 h-4" />
                    <span>تفعيل مرحلة التحقيق والتجديد الآن ⚡</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Judicial Section */}
          {activeFormTab === 'judicial' && (
            <div className="space-y-6">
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
                          onChange={(e) => {
                            const nextType = e.target.value;
                            setCaseType(nextType);
                            if (!editingCase && nextType !== 'مجلس الدولة' && !caseYear1st.trim()) {
                              setCaseYear1st('2026');
                            }
                          }}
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
                  {/* Stage Toggles and general fields (جميع أنواع القضايا الأخرى دون تغيير) */}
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
                                    type: caseType === 'أخرى' && customCaseType ? customCaseType : caseType,
                                    caseNumberSecondInstance: caseNo2nd,
                                    courtSecondInstance: court2nd,
                                    cassationNumber: cassationNumber,
                                    courtCassation: courtCass,
                                    isInvestigationActive: isInvestigationActive,
                                    investigationNumber: investigationNumber
                                  },
                                  showAppealSection,
                                  showCassationSection
                                ),
                                caseType === 'أخرى' && customCaseType ? customCaseType : caseType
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
                          onChange={(e) => {
                            const nextType = e.target.value;
                            setCaseType(nextType);
                            if (!editingCase && nextType === 'مجلس الدولة' && !caseNo1st.trim() && caseYear1st === '2026') {
                              setCaseYear1st('');
                            }
                          }}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 focus:border-amber-500 transition-all font-sans"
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
                            <FolderOpen className="w-4 h-4" />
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
                              if (activeFormTab === 'investigation') {
                                setActiveFormTab('judicial');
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

                  {/* First Instance Card */}
                  <FormCard title="أولاً: مرحلة أول درجة" icon={Gavel}>
                    <FormGrid cols={caseType === 'جنايات' ? 6 : 5}>
                      <FormField label="المحكمة">
                        <CourtSelect
                          value={court1st}
                          onChange={setCourt1st}
                          placeholder="مثال: محكمة أسرة التجمع"
                          className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-right"
                        />
                      </FormField>
                      <FormField label="مقر الانعقاد">
                        <input
                          type="text"
                          placeholder="مثال: القاهرة الجديدة"
                          value={venue1st}
                          onChange={(e) => setVenue1st(e.target.value)}
                          className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                        />
                      </FormField>
                      <FormField label="الدائرة">
                        <input
                          type="text"
                          placeholder="مثال: الدائرة 3 إيجارات"
                          value={circuit1st}
                          onChange={(e) => setCircuit1st(e.target.value)}
                          className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                        />
                      </FormField>
                      <FormField label="رقم القضية" required isMono>
                        <input
                          type="text"
                          placeholder="رقم الدعوى"
                          value={caseNo1st}
                          onChange={(e) => setCaseNo1st(e.target.value)}
                          required
                          className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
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
                          className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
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
                            className="w-full min-h-[42px] px-3.5 py-2 bg-amber-50/50 border border-amber-300 rounded-xl text-xs sm:text-[13px] focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono font-bold text-amber-950"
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

                  {/* Appeal / Second Instance Card */}
                  {showAppealSection && (
                    <FormCard
                      title="ثانياً: مرحلة الاستئناف"
                      icon={Gavel}
                      headerAction={
                        degree !== 'استئناف' && degree !== 'نقض' ? (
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
                            }}
                            className="text-xs text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 border border-red-200/80 px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer"
                          >
                            إلغاء التفعيل وحذف البيانات
                          </button>
                        ) : undefined
                      }
                    >
                      <FormGrid cols={5}>
                        <FormField label="المحكمة">
                          <CourtSelect
                            value={court2nd}
                            onChange={setCourt2nd}
                            placeholder="مثال: استئناف عالي شمال"
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-right"
                          />
                        </FormField>
                        <FormField label="مقر الانعقاد">
                          <input
                            type="text"
                            placeholder="مثال: العباسية"
                            value={venue2nd}
                            onChange={(e) => setVenue2nd(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                          />
                        </FormField>
                        <FormField label="الدائرة">
                          <input
                            type="text"
                            placeholder="الدائرة 5 مستأنف"
                            value={circuit2nd}
                            onChange={(e) => setCircuit2nd(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                          />
                        </FormField>
                        <FormField label="رقم الاستئناف" isMono>
                          <input
                            type="text"
                            placeholder="رقم الاستئناف"
                            value={caseNo2nd}
                            onChange={(e) => setCaseNo2nd(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                            dir="ltr"
                          />
                        </FormField>
                        <FormField label="سنة الاستئناف" isMono>
                          <input
                            type="text"
                            placeholder="السنة"
                            value={caseYear2nd}
                            onChange={(e) => setCaseYear2nd(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                            dir="ltr"
                          />
                        </FormField>
                      </FormGrid>

                      {/* المتابعة وتاريخ الجلسة القادمة لمرحلة الاستئناف */}
                      <div className="mt-4 pt-3 border-t border-slate-150 space-y-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                          <Calendar className="w-4 h-4 text-amber-600" />
                          <span>المتابعة وتاريخ الجلسة القادمة (الاستئناف):</span>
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
                    </FormCard>
                  )}

                  {showCassationSection && (
                    <FormCard
                      title="ثالثاً: مرحلة الطعن بالنقض"
                      icon={Gavel}
                      headerAction={
                        degree !== 'نقض' ? (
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
                            className="text-xs text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 border border-red-200/80 px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer"
                          >
                            إلغاء التفعيل وحذف البيانات
                          </button>
                        ) : undefined
                      }
                    >
                      <FormGrid cols={5}>
                        <FormField label="محكمة النقض (أو المختصة)">
                          <CourtSelect
                            value={courtCass}
                            onChange={setCourtCass}
                            placeholder="مثال: محكمة النقض العليا"
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-right"
                          />
                        </FormField>
                        <FormField label="مقر الانعقاد">
                          <input
                            type="text"
                            placeholder="مثال: دار القضاء العالي"
                            value={venueCass}
                            onChange={(e) => setVenueCass(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                          />
                        </FormField>
                        <FormField label="الدائرة">
                          <input
                            type="text"
                            placeholder="مثال: الدائرة الجنائية"
                            value={circuitCass}
                            onChange={(e) => setCircuitCass(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                          />
                        </FormField>
                        <FormField label="رقم الطعن" isMono>
                          <input
                            type="text"
                            placeholder="رقم الطعن"
                            value={cassationNumber}
                            onChange={(e) => setCassationNumber(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                            dir="ltr"
                          />
                        </FormField>
                        <FormField label="سنة الطعن" isMono>
                          <input
                            type="text"
                            placeholder="السنة"
                            value={cassationYear}
                            onChange={(e) => setCassationYear(e.target.value)}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all text-left font-mono"
                            dir="ltr"
                          />
                        </FormField>
                      </FormGrid>

                      {/* المتابعة وتاريخ الجلسة القادمة لمرحلة الطعن */}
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

                <div className="space-y-4">
                  <FormField label="موضوع الدعوى">
                    <textarea
                      placeholder="اكتب موضوع القضية أو عريضة الدعوى بشكل واضح هنا..."
                      value={caseSubject}
                      onChange={(e) => setCaseSubject(e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 transition-all font-sans"
                    />
                  </FormField>

                  <FormField label="ملاحظات ودفوع جوهرية بالملف">
                    <textarea
                      placeholder="اكتب أية دفوع أو ثغرات أو تعليمات للمرافعة هنا..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15 transition-all font-sans"
                    />
                  </FormField>
                </div>
              </FormCard>

              {/* Expert Referral Section (إحالة القضية إلى الخبراء) */}
              <FormCard title="إحالة القضية إلى الخبراء" icon={UserCheck}>
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-amber-500/10 border border-amber-500/20 text-amber-600 rounded-xl">
                        <UserCheck className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-xs font-black text-slate-800">القضية محالة إلى الخبراء</p>
                        <p className="text-[11px] text-slate-500">تفعيل خيار إحالة الدعوى إلى خبراء وزارة العدل لمتابعة الجلسات والمستندات والتقرير</p>
                      </div>
                    </div>

                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isReferredToExperts}
                        onChange={(e) => {
                          setIsReferredToExperts(e.target.checked);
                          if (e.target.checked && status === 'متداولة بجلسات المحكمة') {
                            setStatus('محالة إلى الخبراء');
                          }
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
                    </label>
                  </div>

                  {isReferredToExperts && (
                    <div className="space-y-4 pt-2 border-t border-slate-100 animate-in fade-in duration-200">
                      <FormGrid cols={3}>
                        <FormField label="تاريخ قرار الإحالة">
                          <input
                            type="date"
                            value={expertReferralDate}
                            onChange={(e) => setExpertReferralDate(e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white font-mono"
                          />
                        </FormField>

                        <FormField label="المحكمة / الدائرة مصدرة القرار">
                          <input
                            type="text"
                            placeholder="مثال: دائرة مدني كلي جنوب القاهرة"
                            value={expertCourtOrCircuit}
                            onChange={(e) => setExpertCourtOrCircuit(e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                          />
                        </FormField>

                        <FormField label="سبب قرار الإحالة">
                          <input
                            type="text"
                            placeholder="مثال: احتساب الريع ونفي الغصب وتصفية الحسابات"
                            value={expertReferralReason}
                            onChange={(e) => setExpertReferralReason(e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                          />
                        </FormField>
                      </FormGrid>

                      <FormGrid cols={4}>
                        <FormField label="مكتب الخبراء المختص">
                          <input
                            type="text"
                            placeholder="مثال: مكتب خبراء وزارة العدل بالزيتون"
                            value={expertOffice}
                            onChange={(e) => setExpertOffice(e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                          />
                        </FormField>

                        <FormField label="رقم ملف الخبراء" isMono>
                          <input
                            type="text"
                            placeholder="مثال: 1420 / 2026"
                            value={expertFileNumber}
                            onChange={(e) => setExpertFileNumber(e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white font-mono text-left"
                            dir="ltr"
                          />
                        </FormField>

                        <FormField label="اسم الخبير المنتدب (اختياري)">
                          <input
                            type="text"
                            placeholder="اسم الخبير (إن وجد)"
                            value={expertName}
                            onChange={(e) => setExpertName(e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                          />
                        </FormField>

                        <FormField label="تاريخ أول جلسة خبرة (إن وجد)">
                          <input
                            type="date"
                            value={expertFirstSessionDate}
                            onChange={(e) => setExpertFirstSessionDate(e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white font-mono"
                          />
                        </FormField>
                      </FormGrid>

                      <FormField label="ملاحظات وتوجيهات الإحالة">
                        <textarea
                          rows={2}
                          placeholder="أي ملاحظات هامة تخص مرحلة الخبراء..."
                          value={expertNotes}
                          onChange={(e) => setExpertNotes(e.target.value)}
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white"
                        />
                      </FormField>
                    </div>
                  )}
                </div>
              </FormCard>

            </div>
          )}

          {/* Litigants details */}
          {activeFormTab === 'litigants' && (
            <div className="space-y-6">

              {/* Quick Actions Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-500/10 border border-amber-500/20 p-4 rounded-2xl">
                <span className="text-xs font-black text-slate-800 flex items-center gap-1.5 select-none">
                  <PlusCircle className="w-4 h-4 text-amber-600 animate-pulse" />
                  إجراءات سريعة لإضافة الأطراف:
                </span>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleOpenManualClientModal(-1)}
                    className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs rounded-xl font-black transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer ring-1 ring-amber-400/40"
                    title="إضافة موكل يدويًا وتسجيله مباشرة في قاعدة البيانات"
                  >
                    <UserPlus className="w-4 h-4 text-slate-950" />
                    إضافة موكل يدويًا 👤
                  </button>
                  <button
                    type="button"
                    onClick={addFormClient}
                    className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white hover:text-amber-300 text-xs rounded-xl font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                  >
                    <Users className="w-4 h-4 text-amber-400" />
                    إضافة طرف موكل 👤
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

              {manualClientSuccessMsg && (
                <div className="p-3 bg-emerald-50 border-2 border-emerald-400 rounded-xl flex items-center justify-between gap-2 shadow-xs animate-in fade-in duration-200">
                  <div className="flex items-center gap-2 text-emerald-900 text-xs font-black">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{manualClientSuccessMsg}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setManualClientSuccessMsg('')}
                    className="text-emerald-700 hover:text-emerald-950 p-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              
              {/* Clients Section */}
              <FormCard title="الموكلين وأصحاب الشأن (الطرف الأول)" icon={UserCheck}>
                <div className="space-y-4 pt-2">
                  {formClients.map((cl, idx) => (
                    <div key={idx} className="bg-slate-50 hover:bg-slate-100/50 border border-slate-150 rounded-xl p-4 transition-all duration-200 relative">
                      
                      {/* Card Header */}
                      <div className="flex items-center justify-between mb-3 border-b border-slate-200/60 pb-2">
                        <span className="bg-slate-900 text-slate-100 text-[10px] font-black px-2.5 py-1 rounded-md">
                          الموكل رقم {idx + 1}
                        </span>
                        {formClients.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeFormClient(idx)}
                            className="text-red-500 hover:text-red-700 transition-colors p-1"
                            title="حذف هذا الموكل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {/* Card Body */}
                      <div className="space-y-3">
                        {/* Client Selection & Fast Search - Directly Adjacent Without Excess Space */}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                          <div className="lg:col-span-5">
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
                                className={`w-full min-h-[42px] px-3 py-2 bg-white border rounded-xl text-xs font-semibold cursor-pointer transition-all ${
                                  !cl?.name?.trim() ? 'border-amber-400 ring-2 ring-amber-400/20 bg-amber-50/20' : 'border-slate-200 hover:border-amber-400'
                                }`}
                              >
                                <option value="">-- اختر موكل مسجل بالنظام --</option>
                                {(clients || []).map((c, cIdx) => c ? (
                                  <option key={c.id || c.name || cIdx} value={c.id || c.name || ''}>
                                    {c.name || 'موكل'} {c.phone ? `(${c.phone})` : ''}
                                  </option>
                                ) : null)}
                              </select>
                            </FormField>
                          </div>

                          <div className="lg:col-span-5">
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
                                onOpenManualModal={() => handleOpenManualClientModal(idx)}
                                hasError={!cl?.name?.trim()}
                                placeholder="🔍 اكتب اسم الموكل (ثلاثي/كامل) للبحث الفوري..."
                              />
                            </FormField>
                          </div>

                          <div className="lg:col-span-2">
                            <button
                              type="button"
                              onClick={() => handleOpenManualClientModal(idx)}
                              title="إضافة موكل يدويًا وتسجيله مباشرة في قاعدة البيانات"
                              className="w-full px-3 py-2 bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-950 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap min-h-[42px]"
                            >
                              <UserPlus className="w-3.5 h-3.5 text-slate-950" />
                              <span>+ تسجيل يدوي</span>
                            </button>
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
                              className={`w-full min-h-[42px] px-3.5 py-2 bg-white border rounded-xl text-xs sm:text-[13px] font-semibold transition-all ${
                                !cl?.name?.trim() ? 'border-amber-400 ring-2 ring-amber-400/20 bg-amber-50/30' : 'border-slate-300'
                              }`}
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
                              className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-mono text-left"
                              dir="ltr"
                            />
                          </FormField>

                          <FormField label="البريد الإلكتروني (اختياري)" isMono>
                            <input
                              type="email"
                              placeholder="example@mail.com"
                              value={cl.email}
                              onChange={(e) => updateFormClient(idx, { email: e.target.value })}
                              className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-mono text-left"
                              dir="ltr"
                            />
                          </FormField>
                        </FormGrid>
                      </div>

                      {(!cl?.name || !cl.name.trim()) && (
                        <div className="mt-3 p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-900 flex items-center gap-2.5 text-xs font-bold shadow-xs">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 animate-pulse" />
                          <span>تنبيه هام: لم يتم تحديد الموكل بعد! يرجى اختيار موكل مسجل من القائمة أعلاه أو إدخال اسم الموكل بالكامل.</span>
                        </div>
                      )}

                    </div>
                  ))}
                </div>
              </FormCard>

              {/* Opponents Section */}
              <FormCard title="الخصوم وأطراف النزاع (الطرف الثاني)" icon={ShieldAlert}>
                <div className="space-y-4 pt-2">
                  {formOpponents.map((opp, idx) => (
                    <div key={idx} className="bg-slate-50 hover:bg-slate-100/50 border border-slate-150 rounded-xl p-4 transition-all duration-200 relative">
                      
                      {/* Card Header */}
                      <div className="flex items-center justify-between mb-3 border-b border-slate-200/60 pb-2">
                        <span className="bg-red-950 text-red-100 text-[10px] font-black px-2.5 py-1 rounded-md">
                          الخصم رقم {idx + 1}
                        </span>
                        {formOpponents.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeFormOpponent(idx)}
                            className="text-red-500 hover:text-red-700 transition-colors p-1"
                            title="حذف هذا الخصم"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {/* Card Body */}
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
                              className="w-full min-h-[42px] px-3.5 py-2 pl-24 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-semibold text-right"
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
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-mono text-left"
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
                              value={opp.address}
                              onChange={(e) => updateFormOpponent(idx, { address: e.target.value })}
                              className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px]"
                            />
                          </FormField>
                        </div>
                        <FormField label="الزميل محامي الخصم والمكتب (اختياري)">
                          <input
                            type="text"
                            placeholder="الأستاذ محامي الطرف الثاني"
                            value={opp.lawyer}
                            onChange={(e) => updateFormOpponent(idx, { lawyer: e.target.value })}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px]"
                          />
                        </FormField>
                      </div>

                      <div className="mt-3 max-w-sm">
                        <FormField label="رقم هاتف محامي الخصم (اختياري)" isMono>
                          <input
                            type="tel"
                            placeholder="رقم هاتف المحامي"
                            value={opp.lawyerPhone}
                            onChange={(e) => updateFormOpponent(idx, { lawyerPhone: e.target.value })}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-[13px] font-mono text-left"
                            dir="ltr"
                          />
                        </FormField>
                      </div>

                    </div>
                  ))}
                </div>
              </FormCard>

            </div>
          )}

          {/* Financials & Assignment */}
          {activeFormTab === 'financials' && (
            <div className="space-y-6">
              <FormCard title="عقد الأتعاب وتكليف الدفاع" icon={Coins}>
                <FormGrid cols={3}>
                  <FormField label="إجمالي مبلغ الأتعاب بالعقد (ج.م)" isMono>
                    <input
                      type="number"
                      value={totalFees}
                      onChange={(e) => setTotalFees(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                    />
                  </FormField>

                  <FormField label="المدفوع كمقدم تعاقد (ج.م)" isMono>
                    <input
                      type="number"
                      value={paidFees}
                      onChange={(e) => setPaidFees(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                    />
                  </FormField>

                  <FormField label="المحامي المكلف بالملف والمرافعة" required>
                    <select
                      value={assignedLawyer}
                      onChange={(e) => setAssignedLawyer(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-3 focus:ring-amber-500/15"
                    >
                      <option value="">اختر محامياً من المؤسسة</option>
                      {users.filter(u => u.role === 'lawyer' || u.role === 'admin').map(u => (
                        <option key={u.id} value={u.id}>{u.fullName} ({u.title})</option>
                      ))}
                    </select>
                  </FormField>
                </FormGrid>


              </FormCard>
            </div>
          )}

          {/* Attachments Section */}
          {activeFormTab === 'attachments' && (
            <div className="space-y-6">
              <FormCard title="صحف الدعاوى والأحكام والمستندات الرسمية" icon={Paperclip}>
                <div className="bg-slate-50 p-5 rounded-2xl border border-slate-150 space-y-5">
                  
                  <div className="space-y-4">
                    <MultiUploadManager
                      categories={['صحيفة دعوى', 'مذكرة دفاع', 'حافظة مستندات', 'حكم', 'محضر جلسة', 'توكيل', 'تقرير خبير', 'إنذار رسمي', 'أخرى']}
                      defaultCategory="صحيفة دعوى"
                      uploaderName={currentUser.fullName}
                      uploaderId={currentUser.id}
                      onFilesUploaded={(newFiles) => {
                        setUploadedFiles(prev => {
                          const newList = [...prev, ...newFiles];
                          if (editingCase) {
                            const updatedCase = { ...editingCase, files: newList };
                            onUpdateCase(updatedCase);
                          }
                          return newList;
                        });
                      }}
                    />
                  </div>

                  {/* Uploaded items list inside modal rendered as a grid of beautiful separate cards */}
                  <div className="mt-5 space-y-3">
                    <div className="flex items-center justify-between pb-1">
                      <span className="text-[11px] font-black text-slate-850 flex items-center gap-1.5">
                        <Paperclip className="w-5 h-5 text-amber-500" />
                        المستندات المرفقة بملف الدعوى حتى الآن ({uploadedFiles.length})
                      </span>
                      <span className="text-[9px] text-slate-400 font-bold">بوابة مؤسسة رميح للمحاماة الرقمية</span>
                    </div>

                    {uploadedFiles.length === 0 ? (
                      <div className="bg-white border border-slate-200 border-dashed rounded-xl p-8 text-center shadow-xs">
                        <Paperclip className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <p className="text-[11px] text-slate-400 italic">لا توجد مستندات أو أوراق مرفقة بهذا الملف حتى الآن.</p>
                        <p className="text-[9px] text-slate-400 mt-1">يرجى اختيار ملف وكتابة تفاصيله ثم الضغط على زر "إرفاق المستند بالملف" أعلاه.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[340px] overflow-y-auto pr-1">
                        {uploadedFiles.map((f) => {
                          const formatConfig = 
                            f.type === 'pdf' ? { label: 'PDF', bg: 'bg-rose-50 text-rose-700 border-rose-200/60' } :
                            f.type === 'word' ? { label: 'WORD', bg: 'bg-blue-50 text-blue-700 border-blue-200/60' } :
                            { label: 'IMAGE', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200/60' };

                          return (
                            <div 
                              key={f.id} 
                              className="bg-white border border-slate-200 hover:border-amber-400/50 rounded-xl p-3.5 shadow-xs hover:shadow-sm transition-all duration-200 flex flex-col justify-between relative overflow-hidden group"
                            >
                              {/* Left status accent strip matching file type */}
                              <div className={`absolute top-0 bottom-0 right-0 w-1 ${
                                f.type === 'pdf' ? 'bg-rose-500' : f.type === 'word' ? 'bg-blue-500' : 'bg-emerald-500'
                              }`} />

                              <div className="space-y-3 pr-2">
                                {/* Header: name + format badge */}
                                <div className="flex items-start justify-between gap-2">
                                  <div className="truncate flex-1">
                                    <h6 className="text-[11px] font-black text-slate-950 truncate" title={f.name}>
                                      📄 {f.name}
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
                                      💼 {f.category || 'غير محدد'}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 block text-[9px] font-medium">حجم الملف:</span>
                                    <span className="font-mono font-bold text-slate-700 inline-block mt-1">
                                      💾 {f.size || '1.24 MB'}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 block text-[9px] font-medium">تاريخ الرفع والضم:</span>
                                    <span className="font-mono font-bold text-slate-700 flex items-center gap-1 mt-0.5">
                                      📅 {f.uploadDate}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 block text-[9px] font-medium">بواسطة الزميل:</span>
                                    <span className="font-bold text-slate-700 truncate block mt-0.5" title={f.uploadedBy || 'غير محدد'}>
                                      👤 {f.uploadedBy || 'غير محدد'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Card Actions */}
                              {(() => {
                                const rawUrl = f.downloadURL || f.fileUrl;
                                const directProxyUrl = rawUrl && (rawUrl.startsWith('http://') || rawUrl.startsWith('https://'))
                                  ? getProxiedUrl(rawUrl)
                                  : '';

                                return (
                                  <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-2.5 mt-3 pr-2">
                                    {directProxyUrl ? (
                                      <a
                                        href={directProxyUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-3 py-1 bg-slate-950 hover:bg-slate-900 text-amber-400 hover:text-amber-300 text-[10px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                                        title="الدخول على البروكسي المباشر للمستند فوراً"
                                      >
                                        👁️ عرض المستند
                                      </a>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleViewFile(f)}
                                        className="px-3 py-1 bg-slate-950 hover:bg-slate-900 text-amber-400 text-[10px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                                      >
                                        👁️ عرض المستند
                                      </button>
                                    )}
                                    <WhatsAppShareButton
                                      file={f}
                                      caseInfo={{
                                        caseNumber: editingCase?.caseNumberFirstInstance,
                                        caseYear: editingCase?.caseYearFirstInstance,
                                        clientName: editingCase?.clientName,
                                        court: editingCase?.courtFirstInstance,
                                        subject: editingCase?.subject
                                      }}
                                      size="xs"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveFile(f.id)}
                                      className="px-2.5 py-1 text-red-650 hover:bg-red-50 hover:text-red-755 text-[10px] font-bold rounded-lg transition-all border border-transparent hover:border-red-100"
                                    >
                                      إزالة 🗑️
                                    </button>
                                  </div>
                                );
                              })()}

                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </FormCard>
            </div>
          )}
            </form>
          </div>
        )}

        {/* Investigation Cancel Confirmation Modal */}
        {showCancelInvestigationConfirm && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4 text-right" dir="rtl">
              <div className="flex items-center gap-3 text-rose-600">
                <div className="w-10 h-10 rounded-xl bg-rose-100 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-6 h-6 text-rose-600" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-base">تأكيد إلغاء مرحلة التحقيق</h3>
                  <p className="text-xs text-slate-500 font-bold">إلغاء تفعيل التحقيق والتجديد المستقل</p>
                </div>
              </div>

              <p className="text-xs text-slate-700 leading-relaxed font-bold bg-rose-50/70 p-3.5 rounded-xl border border-rose-100">
                هل أنت متأكد من رغبتك في إلغاء مرحلة التحقيق والتجديد لدى النيابة العامة لهذه القضية؟
                <br />
                سيتم إلغاء تجميد بيانات درجات التقاضي والمحكمة وتحويل حالة القضية إلى متداولة بجلسات المحكمة.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCancelInvestigationConfirm(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  تراجع
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsInvestigationActive(false);
                    if (status === 'قيد التحقيق' || status === 'تجديد حبس احتياطي') {
                      setStatus('متداولة بجلسات المحكمة');
                    }
                    setShowCancelInvestigationConfirm(false);
                  }}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <X className="w-4 h-4" />
                  <span>نعم، إلغاء مرحلة التحقيق</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Manual Client Addition Modal (إضافة موكل يدويًا دون مغادرة نافذة القضية) */}
        {showManualClientModal && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-200 overflow-y-auto">
            <div 
              className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 text-right overflow-hidden my-auto" 
              dir="rtl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-3.5 bg-gradient-to-r from-slate-900 to-slate-800 text-white shrink-0 border-b border-slate-700">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                    <UserPlus className="w-5 h-5 text-amber-400" />
                  </div>
                  <div>
                    <h3 className="font-black text-white text-sm sm:text-base flex items-center gap-2">
                      <span>إضافة موكل جديد يدويًا</span>
                      <span className="px-2 py-0.5 bg-amber-400/20 text-amber-300 rounded text-[10px] font-bold border border-amber-400/30">
                        حفظ فوري بقاعدة البيانات
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-300 font-medium mt-0.5">
                      إدخال بيانات الموكل وحفظه في النظام وربطه بالقضية الحالية دون الخروج من هذه النافذة
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowManualClientModal(false)}
                  className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <form onSubmit={handleSaveManualClient} className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
                {/* Row 1: Name & Role */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      اسم الموكل بالكامل <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      placeholder="مثال: عبدالله محمد إبراهيم"
                      value={manualClientName}
                      onChange={(e) => setManualClientName(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-bold text-slate-900 outline-none transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      الصفة بالدعوى <span className="text-red-500">*</span>
                    </label>
                    <SearchableDropdown
                      value={manualClientRole}
                      onChange={(val) => setManualClientRole(val)}
                      options={capacityOptions}
                      placeholder="اختر الصفة بالدعوى"
                      required
                    />
                  </div>
                </div>

                {/* Row 2: Phone & Secondary Phone */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      رقم الهاتف الأساسي (اختياري)
                    </label>
                    <div className="relative">
                      <input
                        type="tel"
                        dir="ltr"
                        placeholder="01xxxxxxxxx"
                        value={manualClientPhone}
                        onChange={(e) => setManualClientPhone(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-mono text-left outline-none transition-all"
                      />
                      <Phone className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      رقم هاتف إضافي (اختياري)
                    </label>
                    <div className="relative">
                      <input
                        type="tel"
                        dir="ltr"
                        placeholder="01xxxxxxxxx"
                        value={manualClientSecondaryPhone}
                        onChange={(e) => setManualClientSecondaryPhone(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-mono text-left outline-none transition-all"
                      />
                      <Phone className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                    </div>
                  </div>
                </div>

                {/* Row 3: National ID & Job */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      الرقم القومي (14 رقم - اختياري)
                    </label>
                    <input
                      type="text"
                      maxLength={14}
                      dir="ltr"
                      placeholder="الرقم القومي المكون من 14 رقم"
                      value={manualClientNationalId}
                      onChange={(e) => setManualClientNationalId(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-mono text-left outline-none transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      المهنة / الوظيفة (اختياري)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="مثال: محاسب، تاجر، مهندس..."
                        value={manualClientJob}
                        onChange={(e) => setManualClientJob(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-medium text-slate-900 outline-none transition-all"
                      />
                      <Briefcase className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                    </div>
                  </div>
                </div>

                {/* Row 4: Address & Email */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      محل الإقامة / العنوان (اختياري)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="مثال: القاهرة - المعادي..."
                        value={manualClientAddress}
                        onChange={(e) => setManualClientAddress(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-medium text-slate-900 outline-none transition-all"
                      />
                      <MapPin className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      البريد الإلكتروني (اختياري)
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        dir="ltr"
                        placeholder="client@example.com"
                        value={manualClientEmail}
                        onChange={(e) => setManualClientEmail(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-mono text-left outline-none transition-all"
                      />
                      <Mail className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                    </div>
                  </div>
                </div>

                {/* Row 5: Associated Company */}
                {companies && companies.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      الشركة التابع لها الموكل (اختياري)
                    </label>
                    <select
                      value={manualClientCompanyId}
                      onChange={(e) => setManualClientCompanyId(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-bold text-slate-700 outline-none transition-all cursor-pointer"
                    >
                      <option value="">-- موكل فردي (غير مرتبط بشركة) --</option>
                      {companies.map(co => (
                        <option key={co.id} value={co.id}>
                          {co.name} {co.companyType ? `(${co.companyType})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Row 6: Notes */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ملاحظات وتوجيهات خاصة بالموكل (اختياري)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="أي ملاحظات حول الموكل أو ملفه..."
                    value={manualClientNotes}
                    onChange={(e) => setManualClientNotes(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/20 rounded-xl text-xs font-medium text-slate-900 outline-none transition-all resize-none"
                  />
                </div>

                {/* Info Banner */}
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5">
                  <CheckCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] text-amber-900 font-bold leading-relaxed">
                    سيتم حفظ الموكل مباشرة في قاعدة بيانات الموكلين السحابية، وربطه فورياً بالقضية الحالية، وسيظهر تلقائياً ضمن قائمة الموكلين في كافة أقسام النظام.
                  </p>
                </div>

                {/* Footer actions */}
                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-150">
                  <button
                    type="button"
                    onClick={() => setShowManualClientModal(false)}
                    disabled={isSavingManualClient}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingManualClient}
                    className="px-5 py-2 bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-950 rounded-xl text-xs font-black shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isSavingManualClient ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>جاري حفظ الموكل...</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-4 h-4 text-slate-950" />
                        <span>حفظ الموكل</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </BaseModal>

      {/* Case Document Viewer Modal / Smart Case File Page */}
      {showDocViewer && (() => {
        const liveViewerCase = cases.find(c => c.id === showDocViewer.id) || showDocViewer;
        return (
          <SmartCaseFile
            caseData={liveViewerCase}
            currentUser={currentUser}
            users={users}
            sessions={sessions}
            clients={clients}
            requestsNotices={requestsNotices}
            agendaTickets={agendaTickets}
            auditLogs={auditLogs}
            onOpenLinkedRequestNotice={onOpenLinkedRequestNotice}
            onSaveRequestNotice={onSaveRequestNotice}
            onUpdateRequestNoticeAttachments={onUpdateRequestNoticeAttachments}
            onSaveAgendaTicket={onSaveAgendaTicket}
            onUpdateAgendaTicketStatus={onUpdateAgendaTicketStatus}
            onDeleteAgendaTicket={onDeleteAgendaTicket}
            onUpdateCase={async (updated) => {
              await onUpdateCase(updated);
              setShowDocViewer(updated);
            }}
            onAddSession={onAddSession}
            onUpdateSession={onUpdateSession}
            onDeleteSession={onDeleteSession}
            onClose={() => {
              setShowDocViewer(null);
              if (onClearSelectedCaseId) onClearSelectedCaseId();
              if (onClearExternalSearch) onClearExternalSearch();
            }}
          />
        );
      })()}

      {/* Structured Detention Renewals Modal */}
      {detentionModalCase && detentionModalCase.isInvestigationActive && (
        <DetentionRenewalsModal
          isOpen={!!detentionModalCase && !!detentionModalCase.isInvestigationActive}
          onClose={() => setDetentionModalCase(null)}
          caseData={detentionModalCase}
          onUpdateCase={async (updated) => {
            await onUpdateCase(updated);
            setDetentionModalCase(updated);
          }}
          currentUser={currentUser}
        />
      )}

      {/* Decision / Outcome Recording & Editing Modal */}
      {decisionSession && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden text-right" dir="rtl">
            <div className="p-4 bg-slate-800/80 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {isExpertSession(decisionSession) ? <Scale className="w-5 h-5 text-amber-400" /> : <Gavel className="w-5 h-5 text-amber-400" />}
                <h3 className="text-sm font-bold text-white">
                  {decisionSession.decision
                    ? isExpertSession(decisionSession)
                      ? 'تعديل إجراء وقرار جلسة الخبير'
                      : 'تعديل قرار الجلسة والنتيجة'
                    : isExpertSession(decisionSession)
                    ? 'تسجيل ورصد إجراء وقرار جلسة الخبير'
                    : 'تسجيل ورصد قرار الجلسة'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDecisionSession(null)}
                className="text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleDecisionSubmit} className="p-5 space-y-4">
              <div className="p-3 bg-slate-800/40 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-1">
                <p>⚖️ <strong>تفاصيل الجلسة:</strong> {decisionSession.subject}</p>
                <p>📅 <strong>تاريخ الانعقاد الحالي:</strong> <span className="font-mono text-amber-400">{decisionSession.date}</span></p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1.5">
                  {isExpertSession(decisionSession)
                    ? 'القرار أو الإجراء المتخذ بجلسة الخبير *'
                    : isDetentionSession(decisionSession, cases.find(c => c.id === decisionSession.caseId))
                    ? 'قرار سلطة التحقيق / المحكمة *'
                    : 'منطوق قرار المحكمة (رول الجلسة) *'}
                </label>
                <textarea
                  placeholder={
                    isExpertSession(decisionSession)
                      ? 'مثال: تم إيداع المستندات وتأجيل المباشرة للانتقال والمعاينة الميدانية...'
                      : 'مثال: التأجيل لجلسة القادمة لتقديم المستندات والاطلاع على التقرير...'
                  }
                  value={decisionText}
                  onChange={(e) => setDecisionText(e.target.value)}
                  required
                  rows={3}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500 transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1.5">
                    {isExpertSession(decisionSession) ? 'موعد جلسة الخبير القادمة (إن وجد)' : 'تاريخ الجلسة القادمة (إن وجد)'}
                  </label>
                  <input
                    type="date"
                    value={decisionNextHearingDate}
                    onChange={(e) => setDecisionNextHearingDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-amber-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1.5">حالة الجلسة</label>
                  <div className="text-[11px] bg-emerald-500/15 text-emerald-400 p-2.5 rounded-xl border border-emerald-500/30 font-bold flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    {isExpertSession(decisionSession) ? 'سيتم قيدها كـ "جلسة خبرة منجزة ومسجلة"' : 'سيتم قيدها كـ "تمت ورصدت بالأجندة"'}
                  </div>
                </div>
              </div>

              {/* Upload roll photo real input and display */}
              <div className="bg-slate-950 p-4 rounded-xl border border-dashed border-slate-800 text-center space-y-3">
                <div>
                  <p className="text-xs font-bold text-slate-300 mb-1">
                    {isExpertSession(decisionSession) ? 'إرفاق صورة محضر جلسة الخبير أو المعاينة' : 'إرفاق صورة رول الجلسة أو مستند منطوق الحكم'}
                  </p>
                  <p className="text-[10px] text-slate-500 mb-3">يمكنك تحميل مستند حقيقي (صورة، PDF، Word) مباشرة من جهازك</p>
                </div>
                
                <div className="flex flex-col items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => sessionFileInputRef.current?.click()}
                    className="bg-slate-800 hover:bg-slate-750 text-amber-400 hover:text-amber-300 border border-slate-700 hover:border-slate-600 font-bold text-[11px] py-2 px-4 rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-md cursor-pointer mx-auto"
                  >
                    <Upload className="w-4 h-4 text-amber-400" />
                    تحميل مستند القرار من الجهاز 💻
                  </button>
                  <input
                    ref={sessionFileInputRef}
                    id="session-device-file-input"
                    type="file"
                    className="hidden"
                    onChange={handleSessionDeviceUpload}
                    accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.gif,.webp"
                  />

                  {stagedSessionFile ? (
                    <div className="w-full max-w-sm mt-2 p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center justify-between animate-fadeIn text-right" dir="rtl">
                      <div className="flex items-center gap-2 overflow-hidden">
                        <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="text-[11px] font-bold text-emerald-300 truncate" title={stagedSessionFile.originalName}>
                          {stagedSessionFile.originalName} ({stagedSessionFile.size})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setStagedSessionFile(null);
                          setRollPhotoUrl('');
                        }}
                        className="text-red-400 hover:text-red-300 p-1 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer shrink-0"
                        title="إلغاء الملف"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <p className="text-[10px] text-slate-500">لم يتم اختيار مستند من الجهاز بعد</p>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-900/60 text-right">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">أو كتابة اسم/رابط الملف يدوياً</label>
                  <input
                    type="text"
                    placeholder="مثال: session_decision_capture.jpg"
                    value={rollPhotoUrl}
                    onChange={(e) => setRollPhotoUrl(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs font-mono text-slate-300 focus:outline-none focus:border-amber-500 transition-colors"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setDecisionSession(null);
                    setStagedSessionFile(null);
                  }}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs px-4 py-2 rounded-xl font-bold transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-5 py-2 rounded-xl font-bold transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" />
                  حفظ ورصد القرار
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive Modal */}
      {archiveTarget && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6">
            <h3 className="text-sm font-bold text-slate-800 mb-3">ترحيل القضية إلى الأرشيف النهائي</h3>
            <p className="text-xs text-slate-500 mb-4 leading-relaxed">
              سيتم الاحتفاظ بكامل بيانات القضية رقم <strong>{archiveTarget.caseNumberFirstInstance} لسنة {archiveTarget.caseYearFirstInstance}</strong> وملفاتها وأوراقها، ولن يتم حذفها، بل تُنقل للأرشيف للرجوع إليها لاحقاً.
            </p>

            {archiveError && (
              <div className="mb-4 p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700">
                {archiveError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">سبب الأرشفة</label>
                <select
                  value={archiveReason}
                  onChange={(e) => setArchiveReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                >
                  <option value="صدر حكم نهائي">صدر حكم نهائي</option>
                  <option value="تم التنفيذ">تم التنفيذ</option>
                  <option value="الصلح">الصلح والتسوية الودية</option>
                  <option value="التنازل">تنازل الموكل</option>
                  <option value="حفظ الأوراق">حفظ الأوراق إدارياً</option>
                  <option value="بناءً على طلب المدير">بناءً على طلب المدير المسؤول</option>
                  <option value="انتهاء العمل المطلوب">انتهاء العمل المطلوب</option>
                  <option value="إيقاف العمل مؤقتاً">إيقاف العمل مؤقتاً</option>
                  <option value="سبب آخر">سبب آخر (أدخل كتابةً)</option>
                </select>
              </div>

              {archiveReason === 'سبب آخر' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">اكتب سبب الأرشفة اليدوي</label>
                  <input
                    type="text"
                    placeholder="مثال: وفاة الموكل، إلغاء التوكيل"
                    value={customArchiveReason}
                    onChange={(e) => setCustomArchiveReason(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ملاحظات ختامية حول الأرشفة</label>
                <textarea
                  placeholder="مثال: تم سداد كامل الأتعاب وإغلاق التوكيل رسمياً..."
                  value={archiveNotes}
                  onChange={(e) => setArchiveNotes(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">كلمة مرور الدخول الخاصة بك لتأكيد الأرشفة</label>
                <input
                  type="password"
                  placeholder="أدخل كلمة المرور الخاصة بك"
                  value={archivePassword}
                  onChange={(e) => setArchivePassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-left"
                  dir="ltr"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => {
                  setArchiveTarget(null);
                  setArchivePassword('');
                  setArchiveError('');
                }}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-4 py-2 rounded-lg font-semibold"
              >
                إلغاء
              </button>
              <button
                onClick={handleArchiveSubmit}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-4 py-2 rounded-lg font-bold"
              >
                نقل للأرشيف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Modal (Super Admin Verification) */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 shadow-2xl w-full max-w-md p-6">
            <div className="flex items-center gap-2 text-red-600 mb-3">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h3 className="text-sm font-bold">تنبيه أمان صارم: حذف نهائي للقضية</h3>
            </div>
            
            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              تحذير: لا يوجد حذف مباشر في نظام وزارة العدل بالمؤسسة. الحذف النهائي مسموح به فقط لـ <strong className="text-slate-800">مدير النظام (Super Admin)</strong> مع تسجيل العملية تلقائياً في سجل الأنشطة والعمليات للرقابة.
            </p>

            {deleteError && (
              <div className="mb-4 p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700">
                {deleteError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">سبب الحذف الجوهري</label>
                <input
                  type="text"
                  placeholder="مثال: إدخال خاطئ مكرر"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">كلمة مرور مدير النظام للتأكيد</label>
                <input
                  type="password"
                  placeholder="أدخل كلمة المرور الخاصة بك"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-left"
                  dir="ltr"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">تلميح للمعاينة: اكتب كلمة مرور حسابك الحالي (أو كلمة "admin") للتخطي الفوري.</span>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setDeleteTarget(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-4 py-2 rounded-lg font-semibold"
              >
                إلغاء وتراجع
              </button>
              <button
                onClick={handleDeleteSubmit}
                className="bg-red-600 hover:bg-red-700 text-white text-xs px-4 py-2 rounded-lg font-bold"
              >
                تأكيد الحذف النهائي والتسجيل باللوج
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Company Form Modal */}
      {showCompanyModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col" dir="rtl">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-900 text-white rounded-t-2xl shrink-0">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Building2 className="w-5 h-5 text-amber-400" />
                {editingCompany ? `تعديل الملف القانوني لشركة - ${editingCompany?.name || ''}` : 'تسجيل ملف شركة جديدة'}
              </h3>
              <button 
                onClick={() => setShowCompanyModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Two Main Stage Tabs (🏗️ / 📈) */}
            {editingCompany && (
              <div className="bg-slate-950 text-white px-6 py-2 border-b border-slate-800 flex items-center gap-4 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setCompanyStageTab('establishment');
                    setActiveCompanyFormTab('primary');
                  }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                    companyStageTab === 'establishment'
                      ? 'bg-amber-500 text-slate-950 shadow-md scale-[1.02]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  🏗️ مرحلة التأسيس وقيد السجل
                </button>
                <button
                  type="button"
                  disabled={(editingCompany.stage as any) !== 'post-establishment' && companyStageTab !== 'post-establishment'}
                  onClick={() => {
                    setCompanyStageTab('post-establishment');
                  }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                    companyStageTab === 'post-establishment'
                      ? 'bg-amber-500 text-slate-950 shadow-md scale-[1.02]'
                      : ((editingCompany.stage as any) === 'post-establishment' || (companyStageTab as string) === 'post-establishment')
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 cursor-not-allowed opacity-50'
                  }`}
                >
                  📈 مرحلة ما بعد التأسيس (الخدمات والخصومات)
                  {((editingCompany.stage as any) !== 'post-establishment' && companyStageTab !== 'post-establishment') && (
                    <span className="text-[9px] bg-slate-900 text-amber-500 px-1.5 py-0.5 rounded border border-slate-750">🔒 مغلق</span>
                  )}
                </button>
              </div>
            )}

            {/* Stepper Navigation */}
            {(!editingCompany || companyStageTab === 'establishment') && (
              <div className="p-6 pb-0 shrink-0">
                <div className="bg-slate-50 border border-slate-150 rounded-2xl px-6 py-3 flex items-center justify-between gap-2 overflow-x-auto select-none">
                  {[
                    { id: 'primary', label: 'البيانات الأساسية', desc: 'الاسم والقيد والنشاط', icon: Building2 },
                    { id: 'partners', label: 'سجل الشركاء والموكلين', desc: 'الحصص الرأسمالية والممثلين', icon: Users },
                    { id: 'documents', label: 'وثائق ومستندات الشركة', desc: 'عقد التأسيس والأوراق الرسمية', icon: Paperclip },
                    { id: 'tasks', label: 'المهام والمواعيد', desc: 'متابعة التأسيس', icon: Calendar, disabled: !editingCompany }
                  ].filter(step => !step.disabled || editingCompany).map((step, idx) => {
                    const Icon = step.icon;
                    const isActive = activeCompanyFormTab === step.id;
                    const isCompleted = ['primary', 'partners', 'documents', 'tasks'].indexOf(activeCompanyFormTab) > idx;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        onClick={() => {
                          setActiveCompanyFormTab(step.id as any);
                        }}
                        className={`flex items-center gap-2.5 text-right transition-all duration-200 outline-none ${
                          isActive ? 'opacity-100 scale-[1.02]' : 'opacity-65 hover:opacity-100'
                        }`}
                      >
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all duration-300 ${
                          isActive ? 'bg-slate-900 text-amber-400 shadow-sm ring-4 ring-slate-100' :
                          isCompleted ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' :
                          'bg-white text-slate-400 border border-slate-200'
                        }`}>
                          {isCompleted ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <Icon className="w-4 h-4" />}
                        </div>
                        <div className="hidden md:block">
                          <p className={`text-[11px] font-black leading-tight ${isActive ? 'text-slate-900' : 'text-slate-500'}`}>
                            {step.label}
                          </p>
                          <p className="text-[9px] text-slate-400 font-bold">
                            {step.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Modal Body */}
            <form onSubmit={handleCompanySubmit} className="p-6 flex-1 overflow-y-auto space-y-6">
              {/* Primary Data */}
              {activeCompanyFormTab === 'primary' && (
                <div className="animate-fadeIn">
                  <h4 className="text-xs font-bold text-amber-600 border-b border-amber-100 pb-2 mb-4">أولاً: البيانات الأساسية والقيد التجاري</h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">اسم الشركة بالكامل</label>
                      <input
                        type="text"
                        value={coName}
                        onChange={(e) => setCoName(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                        placeholder="مثال: شركة النيل للتطوير العقاري (ش.م.م)"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">نوع الشركة</label>
                      <select
                        value={coType}
                        onChange={(e) => setCoType(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-hidden focus:border-amber-500"
                      >
                        <option value="شركة مساهمة">شركة مساهمة</option>
                        <option value="شركة ذات مسئولية محدودة">شركة ذات مسئولية محدودة</option>
                        <option value="شركة شخص واحد">شركة شخص واحد</option>
                        <option value="شركة توصية بسيطة">شركة توصية بسيطة</option>
                        <option value="شركة تضامن">شركة تضامن</option>
                        <option value="منشأة فردية">منشأة فردية</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">السجل التجاري (اختياري)</label>
                      <input
                        type="text"
                        value={coRegister}
                        onChange={(e) => setCoRegister(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono text-left"
                        dir="ltr"
                        placeholder="مثال: 123456"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">البطاقة الضريبية (اختياري)</label>
                      <input
                        type="text"
                        value={coTaxCard}
                        onChange={(e) => setCoTaxCard(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono text-left"
                        dir="ltr"
                        placeholder="مثال: 987-654-321"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">شهادة القيمة المضافة (اختياري)</label>
                      <input
                        type="text"
                        value={coVat}
                        onChange={(e) => setCoVat(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono text-left"
                        dir="ltr"
                        placeholder="مثال: VAT-776"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">طبيعة النشاط والترخيص</label>
                      <input
                        type="text"
                        value={coActivity}
                        onChange={(e) => setCoActivity(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                        placeholder="مثال: مقاولات عمومية وتوريدات"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">هاتف للتواصل</label>
                      <input
                        type="text"
                        value={coPhone}
                        onChange={(e) => setCoPhone(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-left"
                        dir="ltr"
                        placeholder="مثال: 0225487965"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                        <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
                        رقم ملف الشركة بالمكتب (اختياري)
                      </label>
                      <input
                        type="text"
                        value={coOfficeFileNumber}
                        onChange={(e) => setCoOfficeFileNumber(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                        placeholder="مثال: م/2026/12"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">عنوان المقر الرئيسي بالتفصيل</label>
                      <input
                        type="text"
                        value={coAddress}
                        onChange={(e) => setCoAddress(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                        placeholder="العاصمة الإدارية الجديدة، الحي المالي، برج 10"
                      />
                    </div>
                  </div>

                  {/* Establishment Stage Indicator & Action Button */}
                  {editingCompany && (
                    <div className="mt-6 bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-700">حالة ملف التأسيس:</span>
                          {(editingCompany.stage === 'post-establishment' || companyStageTab === 'post-establishment') ? (
                            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black px-2.5 py-1 rounded-lg">
                              مكتمل وتحت المتابعة ✅
                            </span>
                          ) : (
                            <span className="bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-black px-2.5 py-1 rounded-lg animate-pulse">
                              قيد التأسيس والإجراء ⏳
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1 font-bold">
                          عند استكمال كافة المستندات والبيانات والشركاء، يمكنك نقل الشركة لمرحلة "ما بعد التأسيس" لتفعيل خدمات العقود والقضايا والخصومات.
                        </p>
                      </div>

                      {(editingCompany.stage !== 'post-establishment' && companyStageTab !== 'post-establishment') && (
                        <button
                          type="button"
                          disabled={!coName.trim() || !coRegister.trim() || !coTaxCard.trim()}
                          onClick={async () => {
                            const updatedCompany: Company = {
                              ...editingCompany,
                              name: coName,
                              companyType: coType,
                              commercialRegister: coRegister,
                              taxCard: coTaxCard,
                              vatCertificate: coVat || undefined,
                              activityType: coActivity,
                              address: coAddress,
                              phone: coPhone,
                              officeFileNumber: coOfficeFileNumber || undefined,
                              partners: coPartners,
                              documents: companyDocsList,
                              stage: 'post-establishment'
                            };
                            await onUpdateCompany(updatedCompany);
                            setEditingCompany(updatedCompany);
                            setCompanyStageTab('post-establishment');
                            alert('تهانينا! تم ترقية ملف الشركة بنجاح إلى مرحلة ما بعد التأسيس.');
                          }}
                          className={`px-5 py-2.5 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 shadow-md active:scale-95 ${
                            (!coName.trim() || !coRegister.trim() || !coTaxCard.trim())
                              ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                              : 'bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white cursor-pointer hover:scale-[1.02]'
                          }`}
                        >
                          🚀 تحويل إلى مرحلة ما بعد التأسيس
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Partners and Shares */}
              {activeCompanyFormTab === 'partners' && (
                <div className="animate-fadeIn space-y-8">
                  {/* Part 1: Partners & Shares */}
                  <div>
                    <h4 className="text-xs font-bold text-amber-600 border-b border-amber-100 pb-2 mb-4 flex items-center gap-1.5">
                      <span>👥 أولاً: سجل الشركاء والحصص الرأسمالية (تأسيسياً)</span>
                    </h4>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                      {/* Right Form: Add/Autofill Partner */}
                      <div className="lg:col-span-2 bg-slate-50 p-5 rounded-2xl border border-slate-200/85 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-3">
                          <h5 className="text-xs font-black text-slate-800">إضافة شريك جديد لعقد التأسيس</h5>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-slate-500 font-bold">أو استيراد من موكل مسجل:</span>
                            <select
                              value={autofillClientId}
                              onChange={(e) => {
                                const cid = e.target.value;
                                setAutofillClientId(cid);
                                const found = (clients || []).find(cl => cl && cl.id === cid);
                                if (found) {
                                  setPartName(found.name || '');
                                  setPartPhone(found.phone || '');
                                  setPartId(found.nationalId || '');
                                  setPartAddress(found.address || '');
                                }
                              }}
                              className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-[10px] text-slate-600 outline-none cursor-pointer"
                            >
                              <option value="">-- اختر موكل مسجل --</option>
                              {(clients || []).map(c => (
                                <option key={c?.id || Math.random()} value={c?.id || ''}>{c?.name || 'موكل'}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">اسم الشريك بالكامل (مطلوب)</label>
                            <input
                              type="text"
                              value={partName}
                              onChange={(e) => setPartName(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs outline-none focus:border-slate-400"
                              placeholder="اسم الشريك رباعي"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">نسبة المشاركة في رأس المال (%)</label>
                            <input
                              type="number"
                              value={partPercentage}
                              onChange={(e) => setPartPercentage(Number(e.target.value))}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs outline-none focus:border-slate-400"
                              min={1}
                              max={100}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">قيمة الحصة المالية (ج.م)</label>
                            <input
                              type="number"
                              value={partShare}
                              onChange={(e) => setPartShare(Number(e.target.value))}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs outline-none focus:border-slate-400"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">الرقم القومي (14 رقم)</label>
                            <input
                              type="text"
                              value={partId}
                              onChange={(e) => setPartId(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-left outline-none focus:border-slate-400"
                              dir="ltr"
                              placeholder="29012345678901"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">هاتف الشريك</label>
                            <input
                              type="text"
                              value={partPhone}
                              onChange={(e) => setPartPhone(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-left outline-none focus:border-slate-400"
                              dir="ltr"
                              placeholder="01xxxxxxxxx"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">عنوان إقامة الشريك</label>
                            <input
                              type="text"
                              value={partAddress}
                              onChange={(e) => setPartAddress(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs outline-none focus:border-slate-400"
                              placeholder="المحافظة والحي بالتفصيل"
                            />
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-3 border-t border-slate-200/50">
                          <label className="flex items-center gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={registerPartnerAsClient}
                              onChange={(e) => setRegisterPartnerAsClient(e.target.checked)}
                              className="rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                            />
                            <span className="text-[11px] font-bold text-slate-600">
                              تسجيل الشريك كـ موكل مرتبط بالشركة بالنظام تلقائياً
                            </span>
                          </label>

                          <button
                            type="button"
                            onClick={handleAddPartner}
                            className="bg-slate-900 hover:bg-slate-800 text-amber-400 px-4 py-2 rounded-xl text-xs font-black transition-all shadow-xs cursor-pointer"
                          >
                            ➕ إضافة الشريك وتأكيده
                          </button>
                        </div>
                      </div>

                      {/* Left Side: Distribution & Visual Stats */}
                      <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200/85 flex flex-col justify-between">
                        <div>
                          <h5 className="text-xs font-black text-slate-800 mb-1.5">هيكل رأس مال الشركة وتوزيع الحصص</h5>
                          <p className="text-[10px] text-slate-400 font-bold mb-4">يتم احتساب النسب تلقائياً بناءً على الحصص المسجلة للشركاء المقيدين.</p>
                          
                          {coPartners.length === 0 ? (
                            <div className="py-8 text-center text-slate-400 text-[11px] font-bold">
                              لا توجد بيانات شركاء لعرض توزيع الحصص.
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {coPartners.map((partner, idx) => (
                                <div key={idx} className="space-y-1">
                                  <div className="flex items-center justify-between text-[11px]">
                                    <span className="font-bold text-slate-700">{partner?.name || 'شريك'}</span>
                                    <span className="font-mono text-slate-500">{partner.participationPercentage}%</span>
                                  </div>
                                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                                    <div 
                                      className="bg-amber-500 h-full rounded-full transition-all duration-500" 
                                      style={{ width: `${partner.participationPercentage}%` }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="pt-4 border-t border-slate-200/60 mt-4 text-center">
                          <div className="text-[10px] text-slate-400 font-bold">إجمالي رأس المال التأسيسي المرصود:</div>
                          <div className="text-md font-black text-slate-800 mt-1">
                            {(coPartners.reduce((acc, curr) => acc + curr.shareValue, 0)).toLocaleString()} ج.م
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Partners Table */}
                    <div className="mt-4 border border-slate-200 rounded-xl overflow-hidden shadow-xs bg-white">
                      <table className="w-full text-right text-xs">
                        <thead className="bg-slate-50 text-slate-700">
                          <tr className="border-b border-slate-150">
                            <th className="p-3 border-b font-black">اسم الشريك</th>
                            <th className="p-3 border-b font-black text-center">النسبة</th>
                            <th className="p-3 border-b font-black">قيمة الحصة</th>
                            <th className="p-3 border-b font-black">الرقم القومي</th>
                            <th className="p-3 border-b font-black">الهاتف</th>
                            <th className="p-3 border-b font-black text-center">إجراء</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {coPartners.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="p-4 text-center text-slate-400 font-medium">لم يتم تسجيل أي شركاء حتى الآن في عقد التأسيس</td>
                            </tr>
                          ) : (
                            coPartners.map((partner, index) => {
                              if (!partner) return null;
                              const isPartnerClient = clients.some(c => c && c.name === partner?.name);
                              return (
                                <tr key={index} className="hover:bg-slate-50/50 transition-all">
                                  <td className="p-3 font-bold text-slate-800">
                                    <div className="flex flex-col">
                                      <span>{partner?.name || ''}</span>
                                      {index === 0 && (
                                        isPartnerClient ? (
                                          <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1 mt-1">
                                            ✅ الشريك الأول (موكل رسمي مسجل بالنظام 🔗)
                                          </span>
                                        ) : (
                                          <div className="flex items-center gap-1.5 mt-1">
                                            <span className="text-[10px] text-amber-600 font-bold">
                                              ⚠️ الشريك الأول (غير مسجل كـ موكل)
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => handleLinkPartnerAsClient(partner)}
                                              className="text-[10px] text-indigo-600 hover:text-indigo-800 font-black underline cursor-pointer"
                                            >
                                              ربطه بالنظام 🔗
                                            </button>
                                          </div>
                                        )
                                      )}
                                      {index > 0 && !isPartnerClient && (
                                        <button
                                          type="button"
                                          onClick={() => handleLinkPartnerAsClient(partner)}
                                          className="text-[9px] text-slate-400 hover:text-indigo-600 font-bold text-right mt-0.5 underline cursor-pointer"
                                        >
                                          ربط الشريك كـ موكل بالنظام 🔗
                                        </button>
                                      )}
                                      {index > 0 && isPartnerClient && (
                                        <span className="text-[9px] text-slate-400 font-medium text-right mt-0.5">
                                          ✓ موكل مسجل بالنظام
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="p-3 font-mono text-center text-indigo-650 font-bold">{partner.participationPercentage}%</td>
                                  <td className="p-3 font-mono text-emerald-700 font-bold">{partner.shareValue.toLocaleString()} ج.م</td>
                                  <td className="p-3 font-mono text-slate-500">{partner.nationalId || 'غير مسجل'}</td>
                                  <td className="p-3 font-mono text-slate-500">{partner.phone || 'غير مسجل'}</td>
                                  <td className="p-3 text-center">
                                    <button
                                      type="button"
                                      onClick={() => handleRemovePartner(index)}
                                      className="text-red-500 hover:text-red-700 font-black text-[11px] hover:underline cursor-pointer"
                                    >
                                      ❌ حذف
                                    </button>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Part 2: Linked Clients & Legal Representatives (Cohesively Integrated!) */}
                  <div className="pt-6 border-t border-slate-200">
                    <h4 className="text-xs font-bold text-indigo-700 pb-2 mb-4 flex items-center gap-1.5">
                      <span>🔗 ثانياً: الموكلين والممثلين القانونيين المعتمدين للشركة</span>
                    </h4>

                    {/* Linked Clients List */}
                    <div className="space-y-3 mt-4">
                      <h5 className="text-xs font-bold text-slate-800">قائمة الموكلين والممثلين الحاليين للشركة ({(clients || []).filter(c => c && c.companyId === (editingCompany?.id || currentCompanyId)).length})</h5>
                      {(clients || []).filter(c => c && c.companyId === (editingCompany?.id || currentCompanyId)).length === 0 ? (
                        <div className="text-center p-6 border border-dashed border-slate-200 rounded-xl text-xs text-slate-400">
                          لا يوجد موكلين مرتبطين بهذه الشركة حالياً.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {(clients || []).filter(c => c && c.companyId === (editingCompany?.id || currentCompanyId)).map(client => (
                            <div key={client?.id || Math.random()} className="bg-white border border-slate-150 p-4 rounded-xl flex items-center justify-between hover:shadow-xs transition-all">
                              <div>
                                <h6 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                                  👤 {client?.name || 'موكل'}
                                  <span className="text-[9px] bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded-full font-bold">موكل رسمي</span>
                                </h6>
                                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-slate-400 mt-2">
                                  <span>📞 {client?.phone || '-'}</span>
                                  {client?.nationalId && <span>🪪 {client.nationalId}</span>}
                                  {client?.job && <span className="col-span-2">💼 {client.job}</span>}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (onUpdateClient && client) {
                                    onUpdateClient({ ...client, companyId: '' });
                                    alert('تم إلغاء ارتباط الموكل بالشركة.');
                                  }
                                }}
                                className="px-2.5 py-1.5 text-red-650 hover:bg-red-50 text-[10px] font-bold rounded-lg border border-transparent hover:border-red-100 transition-all cursor-pointer"
                                title="إلغاء ارتباط هذا الموكل بالشركة"
                              >
                                إلغاء الارتباط 🔗
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Company Legal Documents */}
              {activeCompanyFormTab === 'documents' && (
                <div className="space-y-6 animate-fadeIn">
                  <FormCard title="عقود ووثائق ومستندات الشركة الرسمية" icon={Paperclip}>
                    <div className="bg-slate-50 p-5 rounded-2xl border border-slate-150 space-y-5">
                      
                      {/* Document and Attachment System with MultiUploadManager (Matching the Add Case layout) */}
                      <div className="space-y-4">
                        <MultiUploadManager
                          categories={['عقد تأسيس', 'سجل تجاري', 'بطاقة ضريبية', 'قيمة مضافة', 'توكيل قانوني', 'تفويض بنكي', 'أخرى']}
                          defaultCategory="عقد تأسيس"
                          uploaderName={currentUser.fullName}
                          uploaderId={currentUser.id}
                          onFilesUploaded={(newFiles) => {
                            setCompanyDocsList(prev => {
                              const converted = newFiles.map(f => {
                                const realUrl = f.downloadURL || f.fileUrl;
                                const extractedKey =
                                  (f.storagePath && f.storagePath.startsWith('uploads/') ? f.storagePath : undefined) ||
                                  extractR2StorageKey(realUrl);
                                return {
                                  id: f.id,
                                  name: f.name,
                                  type: (f.type === 'word' ? 'word' : f.type === 'pdf' ? 'pdf' : f.type === 'doc' ? 'doc' : 'image') as CompanyDoc['type'],
                                  category: f.category || 'وثيقة رسمية',
                                  size: f.size,
                                  uploadDate: f.uploadDate,
                                  fileUrl: realUrl,
                                  downloadURL: realUrl,
                                  uploadedBy: f.uploadedBy || currentUser.fullName,
                                  uploadedById: f.uploadedById || currentUser.id,
                                  ...(extractedKey ? { storagePath: extractedKey } : {})
                                };
                              });
                              const newList = [...prev, ...converted];
                              if (editingCompany) {
                                const updatedCompany = { ...editingCompany, documents: newList };
                                onUpdateCompany(updatedCompany);
                              }
                              return newList;
                            });
                          }}
                        />
                      </div>

                      {/* Attached Items List inside Company Form */}
                      <div className="pt-4 border-t border-slate-150 space-y-3">
                        <div className="flex items-center justify-between pb-1">
                          <span className="text-[11px] font-black text-slate-850 flex items-center gap-1.5">
                            <Paperclip className="w-5 h-5 text-amber-500" />
                            المستندات القانونية المرفقة بملف الشركة حتى الآن ({companyDocsList.length})
                          </span>
                          <span className="text-[9px] bg-amber-500/10 text-amber-600 px-2.5 py-1 rounded-md font-bold">ملفات مؤمنة سحابياً 🔒</span>
                        </div>

                        {companyDocsList.length === 0 ? (
                          <div className="bg-white border border-slate-200 border-dashed rounded-xl p-8 text-center shadow-xs">
                            <Paperclip className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                            <p className="text-[11px] text-slate-400 italic">لا توجد مستندات أو أوراق مرفقة بملف هذه الشركة حتى الآن.</p>
                            <p className="text-[9px] text-slate-400 mt-1">يرجى اختيار ملف وكتابة تفاصيله ثم الضغط على زر "إرفاق المستند بالملف" أعلاه.</p>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[340px] overflow-y-auto pr-1">
                            {companyDocsList.map((doc) => {
                              const formatConfig = 
                                doc.type === 'pdf' ? { label: 'PDF', bg: 'bg-rose-50 text-rose-700 border-rose-200/60' } :
                                doc.type === 'word' ? { label: 'WORD', bg: 'bg-blue-50 text-blue-700 border-blue-200/60' } :
                                { label: 'IMAGE', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200/60' };

                              return (
                                <div 
                                  key={doc.id} 
                                  className="bg-white border border-slate-200 hover:border-amber-400/50 rounded-xl p-3.5 shadow-xs hover:shadow-sm transition-all duration-200 flex flex-col justify-between relative overflow-hidden group"
                                >
                                  {/* Status accent strip */}
                                  <div className={`absolute top-0 bottom-0 right-0 w-1 ${
                                    doc.type === 'pdf' ? 'bg-rose-500' : doc.type === 'word' ? 'bg-blue-500' : 'bg-emerald-500'
                                  }`} />

                                  <div className="space-y-3 pr-2">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="truncate flex-1">
                                        <h6 className="text-[11px] font-black text-slate-950 truncate" title={doc?.name || 'مستند'}>
                                          📄 {doc?.name || 'مستند'}
                                        </h6>
                                      </div>
                                      <span className={`text-[8px] font-extrabold px-1.5 py-0.5 rounded border leading-none ${formatConfig.bg}`}>
                                        {formatConfig.label}
                                      </span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[10px] border-t border-slate-150 pt-2.5">
                                        <div>
                                          <span className="text-slate-400 block text-[9px] font-medium">طبيعة المستند:</span>
                                          <span className="font-extrabold text-amber-700 bg-amber-50 border border-amber-100/50 px-1.5 py-0.5 rounded text-[9px] inline-block mt-0.5">
                                            💼 {doc.category || 'وثيقة رسمية'}
                                          </span>
                                        </div>
                                        <div>
                                          <span className="text-slate-400 block text-[9px] font-medium">حجم الملف:</span>
                                          <span className="font-mono font-bold text-slate-700 inline-block mt-1">
                                            💾 {doc.size || (doc.storagePath?.startsWith('uploads/') ? 'سحابي معتمد' : 'وثيقة مرفقة')}
                                          </span>
                                        </div>
                                      <div>
                                        <span className="text-slate-400 block text-[9px] font-medium">تاريخ الرفع:</span>
                                        <span className="font-mono font-bold text-slate-700 flex items-center gap-1 mt-0.5">
                                          📅 {doc.uploadDate}
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-slate-400 block text-[9px] font-medium">الأمان:</span>
                                        <span className="font-bold text-emerald-600 block mt-0.5">
                                          🔒 مشفر تماماً
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-2.5 mt-3 pr-2">
                                    <button
                                      type="button"
                                      onClick={() => handleViewCompanyDoc(doc, { name: coName, companyType: coType, commercialRegister: coRegister, taxCard: coTaxCard, address: coAddress, activityType: coActivity, partners: coPartners } as Company)}
                                      className="px-3 py-1 bg-slate-950 hover:bg-slate-900 text-amber-400 text-[10px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                                    >
                                      👁️ عرض المستند
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveCompanyDoc(doc.id)}
                                      className="px-2.5 py-1 text-red-650 hover:bg-red-50 hover:text-red-755 text-[10px] font-bold rounded-lg transition-all border border-transparent hover:border-red-100"
                                    >
                                      إزالة 🗑️
                                    </button>
                                  </div>

                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                    </div>
                  </FormCard>
                </div>
              )}

              {/* Tasks and Appointments Tab */}
              {activeCompanyFormTab === 'tasks' && editingCompany && (
                <div className="animate-fadeIn space-y-6">
                  <h4 className="text-xs font-bold text-amber-600 border-b border-amber-100 pb-2 mb-4">
                    رابعاً: مهام ومواعيد متابعة التأسيس والإجراءات
                  </h4>

                  {/* Add Task Form */}
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-4">
                    <h5 className="text-xs font-bold text-slate-800">إضافة مهمة جديدة لمتابعة إجراءات التأسيس</h5>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">موضوع المهمة (مطلوب)</label>
                        <input
                          type="text"
                          value={companyTaskTitle}
                          onChange={(e) => setCompanyTaskTitle(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                          placeholder="مثال: استخراج السجل التجاري من مصلحة السجل"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">المحامي المسؤول</label>
                        <select
                          value={companyTaskAssignedTo}
                          onChange={(e) => setCompanyTaskAssignedTo(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                        >
                          <option value="">-- اختر المحامي --</option>
                          {users.map(u => (
                            <option key={u.id} value={u.id}>{u.fullName} ({u.title})</option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">تفاصيل وتعليمات المهمة</label>
                        <textarea
                          value={companyTaskDesc}
                          onChange={(e) => setCompanyTaskDesc(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs h-16"
                          placeholder="اكتب الإرشادات والخطوات المطلوبة بالتفصيل..."
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">الأولية والخطورة</label>
                        <select
                          value={companyTaskPriority}
                          onChange={(e) => setCompanyTaskPriority(e.target.value as any)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                        >
                          <option value="منخفضة">منخفضة</option>
                          <option value="متوسطة">متوسطة</option>
                          <option value="عالية">عالية</option>
                          <option value="عاجلة">عاجلة</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">تاريخ الاستحقاق النهائي</label>
                        <input
                          type="date"
                          value={companyTaskDueDate}
                          onChange={(e) => setCompanyTaskDueDate(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-left"
                          dir="ltr"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!companyTaskTitle.trim()) {
                            alert('يرجى تحديد موضوع المهمة أولاً');
                            return;
                          }
                          const assignedUser = users.find(u => u.id === companyTaskAssignedTo);
                          const newTask: LegalTask = {
                            id: `task-${Date.now()}`,
                            taskNumber: `TASK-${Math.floor(1000 + Math.random() * 9000)}`,
                            title: companyTaskTitle,
                            description: companyTaskDesc,
                            type: 'تأسيس شركة',
                            priority: companyTaskPriority as any,
                            createdAt: new Date().toISOString().split('T')[0],
                            executionDate: new Date().toISOString().split('T')[0],
                            executionTime: '12:00',
                            dueDate: companyTaskDueDate,
                            assignedToId: companyTaskAssignedTo || currentUser.id,
                            assignedToName: assignedUser ? assignedUser.fullName : currentUser.fullName,
                            companyId: editingCompany.id,
                            companyName: coName,
                            status: 'جديدة',
                            attachments: [],
                            followUps: [],
                            whatsappLogs: []
                          };
                          if (onAddTask) {
                            onAddTask(newTask);
                            setCompanyTaskTitle('');
                            setCompanyTaskDesc('');
                            setCompanyTaskPriority('متوسطة');
                            alert('تم إضافة المهمة بنجاح وتعيينها للمحامي المختص!');
                          } else {
                            alert('خطأ: لم يتم تهيئة دالة حفظ المهام');
                          }
                        }}
                        className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs px-4 py-2 rounded-xl transition-all"
                      >
                        ➕ إضافة المهمة وتعيينها
                      </button>
                    </div>
                  </div>

                  {/* Tasks List */}
                  <div className="space-y-3">
                    <h5 className="text-xs font-bold text-slate-800">المهام والمواعيد الحالية المسجلة للشركة ({tasks.filter(t => t.companyId === editingCompany.id).length})</h5>
                    {tasks.filter(t => t.companyId === editingCompany.id).length === 0 ? (
                      <div className="text-center p-6 border border-dashed border-slate-200 rounded-xl text-xs text-slate-400">
                        لا توجد مهام أو مواعيد مسجلة لهذه الشركة بعد.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {tasks.filter(t => t.companyId === editingCompany.id).map(task => (
                          <div key={task.id} className="bg-white border border-slate-150 p-3 rounded-xl flex flex-col justify-between hover:shadow-xs transition-all">
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-[10px] bg-slate-100 font-mono font-bold px-1.5 py-0.5 rounded text-slate-600">
                                  {task.taskNumber}
                                </span>
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  task.priority === 'عاجلة' ? 'bg-red-50 text-red-700 border border-red-100' :
                                  task.priority === 'عالية' ? 'bg-orange-50 text-orange-700 border border-orange-100' :
                                  'bg-slate-50 text-slate-700 border border-slate-150'
                                }`}>
                                  {task.priority}
                                </span>
                              </div>
                              <h6 className="text-xs font-bold text-slate-800 line-clamp-1">{task.title}</h6>
                              {task.description && (
                                <p className="text-[10px] text-slate-400 mt-1 line-clamp-2">{task.description}</p>
                              )}
                            </div>
                            <div className="border-t border-slate-100/50 pt-2 mt-2 flex items-center justify-between text-[10px] text-slate-400">
                              <span>المسؤول: <strong className="text-slate-600 font-bold">{task.assignedToName}</strong></span>
                              <span>تاريخ الاستحقاق: <strong className="text-slate-600 font-mono font-bold">{task.dueDate}</strong></span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}



              {/* Submit Buttons */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-between bg-slate-50 -mx-6 -mb-6 p-5 rounded-b-2xl shrink-0" dir="rtl">
                {/* Previous / Cancel Button */}
                <div>
                  {activeCompanyFormTab !== 'primary' ? (
                    <button
                      type="button"
                      onClick={() => {
                        const tabs = ['primary', 'partners', 'documents'] as const;
                        const currentIdx = tabs.indexOf(activeCompanyFormTab as any);
                        if (currentIdx > 0) {
                          setActiveCompanyFormTab(tabs[currentIdx - 1]);
                        }
                      }}
                      className="px-5 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs rounded-xl font-bold transition-all flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                      السابق
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCompanyModal(false)}
                      className="px-5 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-700 text-xs rounded-xl font-bold transition-all active:scale-95 cursor-pointer"
                    >
                      إلغاء التراجع
                    </button>
                  )}
                </div>

                {/* Next / Submit / Quick Save Button */}
                <div className="flex items-center gap-2.5">
                  {activeCompanyFormTab !== 'documents' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (activeCompanyFormTab === 'primary') {
                          if (!coName.trim()) {
                            alert('يرجى كتابة اسم الشركة أولاً');
                            return;
                          }
                        } else if (activeCompanyFormTab === 'partners') {
                          if (coPartners.length === 0) {
                            alert('يرجى إضافة شريك واحد على الأقل للشركة أولاً باسمه');
                            return;
                          }
                        }
                        const tabs = ['primary', 'partners', 'documents'] as const;
                        const currentIdx = tabs.indexOf(activeCompanyFormTab as any);
                        if (currentIdx >= 0 && currentIdx < tabs.length - 1) {
                          setActiveCompanyFormTab(tabs[currentIdx + 1]);
                        }
                      }}
                      className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs rounded-xl font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md active:scale-95 cursor-pointer"
                    >
                      التالي
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  )}

                  {/* Quick Save Option for Power Users */}
                  {activeCompanyFormTab !== 'documents' && (
                    <button
                      type="submit"
                      className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs rounded-xl font-bold transition-all shadow-sm hover:shadow-md active:scale-95 flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle className="w-4 h-4" />
                      حفظ وتأكيد الآن
                    </button>
                  )}

                  {activeCompanyFormTab === 'documents' && (
                    <button
                      type="submit"
                      className="px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs rounded-xl font-black transition-all shadow-md hover:shadow-lg active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle className="w-5 h-5" />
                      {editingCompany ? 'حفظ تعديلات الملف بالكامل' : 'تسجيل الشركة بالنظام'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Company Documents Manager & Attachment Modal (Unified with Case Documents System) */}
      {viewDocsCompany && (() => {
        const liveCompany = companies.find(co => co.id === viewDocsCompany.id) || viewDocsCompany;
        return (
          <CaseDocumentsModal
            entityType="company"
            companyData={liveCompany}
            currentUser={currentUser}
            onClose={() => setViewDocsCompany(null)}
            onUpdateCompany={async (updatedCo) => {
              await onUpdateCompany(updatedCo);
              setViewDocsCompany(updatedCo);
            }}
          />
        );
      })()}

      {/* Archive Company Modal */}
      {archiveCoTarget && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6" dir="rtl">
            <div className="flex items-center gap-2 text-amber-600 mb-3">
              <Archive className="w-6 h-6 shrink-0" />
              <h3 className="text-sm font-bold">أرشفة الملف القانوني لشركة - {archiveCoTarget?.name || 'الشركة'}</h3>
            </div>
            
            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              تنبيه: سيتم نقل ملف الشركة والشراكة بالكامل إلى "أرشيف العملاء والشركات المغلق". سيظل بإمكانك الرجوع للملف في أي وقت من لوحة أرشيف المكتب الكلي.
            </p>

            {archiveCoError && (
              <div className="mb-4 p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700">
                {archiveCoError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">سبب الأرشفة</label>
                <select
                  value={archiveCoReason}
                  onChange={(e) => setArchiveCoReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                >
                  <option value="انتهاء التعاقد مع المكتب">انتهاء التعاقد مع المكتب</option>
                  <option value="فسخ الشراكة الكلية للشركة">فسخ الشراكة الكلية للشركة</option>
                  <option value="تصفية النشاط التجاري للشركة">تصفية النشاط التجاري للشركة</option>
                  <option value="انتهاء العمل المطلوب">انتهاء العمل المطلوب</option>
                  <option value="إيقاف العمل مؤقتاً">إيقاف العمل مؤقتاً</option>
                  <option value="سبب آخر">سبب آخر يكتب يدوياً</option>
                </select>
              </div>

              {archiveCoReason === 'سبب آخر' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">اكتب سبب الأرشفة اليدوي</label>
                  <input
                    type="text"
                    placeholder="مثال: دمج مع شركة أخرى"
                    value={customArchiveCoReason}
                    onChange={(e) => setCustomArchiveCoReason(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ملاحظات إغلاق الملف القانوني</label>
                <textarea
                  placeholder="مثال: تم مخالصة الشركة مالياً وتسليم كافة الأصول والوثائق الأصلية..."
                  value={archiveCoNotes}
                  onChange={(e) => setArchiveCoNotes(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">كلمة مرور الدخول الخاصة بك لتأكيد الأرشفة</label>
                <input
                  type="password"
                  placeholder="أدخل كلمة المرور الخاصة بك"
                  value={archiveCoPassword}
                  onChange={(e) => setArchiveCoPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-left"
                  dir="ltr"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => {
                  setArchiveCoTarget(null);
                  setArchiveCoPassword('');
                  setArchiveCoError('');
                }}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-4 py-2 rounded-lg font-semibold"
              >
                إلغاء التراجع
              </button>
              <button
                onClick={handleArchiveCoSubmit}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-4 py-2 rounded-lg font-bold"
              >
                تأكيد النقل للأرشيف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Company Modal (with user's actual login password verification) */}
      {deleteCompanyTarget && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 shadow-2xl w-full max-w-md p-6" dir="rtl">
            <div className="flex items-center gap-2 text-red-600 mb-3">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h3 className="text-sm font-bold">تنبيه أمان صارم: حذف نهائي لشركة</h3>
            </div>
            
            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              تحذير: الحذف نهائي وسيؤدي لإزالة شركة <strong className="text-slate-800">{deleteCompanyTarget?.name || 'الشركة'}</strong> وكل الشركاء والملفات القانونية المرفقة تماماً من قاعدة البيانات. لتأكيد الإجراء، يرجى إدخال <strong className="text-slate-800">كلمة سر الدخول</strong> الخاصة بك.
            </p>

            {deleteCompanyError && (
              <div className="mb-4 p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700">
                {deleteCompanyError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">أدخل كلمة سر دخولك الحالية للتأكيد</label>
                <input
                  type="password"
                  placeholder="كلمة مرور حسابك الشخصي"
                  value={deleteCompanyPassword}
                  onChange={(e) => setDeleteCompanyPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-left"
                  dir="ltr"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">تلميح للمعاينة: اكتب كلمة مرور حسابك الحالي (أو كلمة "admin") للتخطي الفوري.</span>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setDeleteCompanyTarget(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs px-4 py-2 rounded-lg font-semibold"
              >
                إلغاء التراجع
              </button>
              <button
                onClick={handleDeleteCompanySubmit}
                className="bg-red-600 hover:bg-red-700 text-white text-xs px-4 py-2 rounded-lg font-bold"
              >
                تأكيد حذف الشركة نهائياً
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Case Detailed Report (Navy & Gold Comprehensive Modal) */}
      {showReportViewer && (
        <ComprehensiveCaseReportModal
          caseData={showReportViewer}
          clients={clients}
          users={users}
          sessions={sessions}
          onClose={() => setShowReportViewer(null)}
          onSendWhatsApp={() => handleSendReportWhatsApp(showReportViewer)}
        />
      )}

      {/* Detention Renewals Modal */}
      {detentionModalCase && detentionModalCase.isInvestigationActive && (() => {
        const liveCase = cases.find(c => c.id === detentionModalCase.id) || detentionModalCase;
        return (
          <DetentionRenewalsModal
            isOpen={!!detentionModalCase && !!liveCase.isInvestigationActive}
            onClose={() => setDetentionModalCase(null)}
            caseData={liveCase}
            onUpdateCase={async (updatedCase) => {
              await onUpdateCase(updatedCase);
              setDetentionModalCase(updatedCase);
            }}
            currentUser={currentUser}
            onUpdateSession={onUpdateSession}
            sessions={sessions}
          />
        );
      })()}

      {/* Case Documents Manager & Attachment Modal */}
      {documentsModalCase && (
        <CaseDocumentsModal
          caseData={documentsModalCase}
          currentUser={currentUser}
          onClose={() => setDocumentsModalCase(null)}
          onUpdateCase={async (updatedCase) => {
            await onUpdateCase(updatedCase);
            setDocumentsModalCase(updatedCase);
          }}
        />
      )}

      {/* Standalone Case Note Modal */}
      {noteModalCase && (
        <CaseNoteModal
          isOpen={!!noteModalCase}
          caseData={noteModalCase}
          currentUser={currentUser}
          onClose={() => setNoteModalCase(null)}
          onSaveNote={async (_note, updatedCase) => {
            await onUpdateCase(updatedCase);
            setNoteModalCase(updatedCase);
          }}
          onDeleteNote={async (_noteId, updatedCase) => {
            await onUpdateCase(updatedCase);
            setNoteModalCase(updatedCase);
          }}
        />
      )}

      {/* Direct In-App Popup Document Viewer Modal */}
      {viewingCaseFile && (
        <DocumentViewerModal
          file={viewingCaseFile.file}
          caseData={viewingCaseFile.caseData}
          currentUser={currentUser}
          entityContext={{
            module: 'المستندات',
            entityType: 'case_file',
            entityId: viewingCaseFile.caseData?.id,
            caseId: viewingCaseFile.caseData?.id,
            entityLabel: viewingCaseFile.caseData?.clientName
              ? `قضية (${viewingCaseFile.caseData?.caseNumberFirstInstance || '—'}) — ${viewingCaseFile.caseData.clientName}`
              : undefined
          }}
          onClose={() => setViewingCaseFile(null)}
        />
      )}

      {/* Real-time Confirmation Toast Notification */}
      {toast.show && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] transition-all duration-300 animate-in fade-in slide-in-from-bottom-5">
          <div className={`px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-3 border text-sm font-black ${
            toast.type === 'success' 
              ? 'bg-slate-900 text-emerald-400 border-emerald-500/40 shadow-emerald-950/20' 
              : toast.type === 'error'
              ? 'bg-red-950 text-red-200 border-red-500/50 shadow-red-950/30'
              : 'bg-slate-900 text-white border-slate-700'
          }`}>
            {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />}
            {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />}
            {toast.type === 'info' && <RefreshCw className="w-5 h-5 text-amber-400 shrink-0" />}
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(prev => ({ ...prev, show: false }))}
              className="p-1 hover:bg-white/10 rounded-lg text-slate-400 hover:text-white transition-colors mr-2 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
