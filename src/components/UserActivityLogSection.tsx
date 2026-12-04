/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  Briefcase,
  Calendar,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Filter,
  Lock,
  Monitor,
  RotateCcw,
  Search,
  Shield,
  Tag,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AuditActionType, AuditFieldDiff, AuditLog, User } from '../types';
import {
  ACTION_TYPE_META,
  getActionBadgeClass,
  getActionTypeLabelAr,
  getAuditCairoParts,
  getRoleLabelAr,
  sanitizeFieldDiff,
} from '../utils/activityLogger';

interface UserActivityLogSectionProps {
  users: User[];
  auditLogs: AuditLog[];
  currentUser: User;
}

type ActionFilterGroup =
  | 'all'
  | 'auth'
  | 'add'
  | 'edit'
  | 'delete'
  | 'view'
  | 'archive'
  | 'finance'
  | 'admin';

const ACTION_FILTER_OPTIONS: Array<{ value: ActionFilterGroup; label: string }> = [
  { value: 'all', label: 'جميع أنواع العمليات' },
  { value: 'auth', label: 'تسجيل الدخول والخروج والأمان' },
  { value: 'add', label: 'الإضافة والإنشاء' },
  { value: 'edit', label: 'التعديل والتحديث' },
  { value: 'delete', label: 'الحذف' },
  { value: 'view', label: 'العرض والمعاينة والطباعة' },
  { value: 'archive', label: 'الأرشفة والاستعادة' },
  { value: 'finance', label: 'العمليات المالية والعقارات' },
  { value: 'admin', label: 'الصلاحيات والإعدادات والنسخ الاحتياطي' },
];

const PAGE_BATCH_SIZE = 40;

function inferLogModule(log: AuditLog): string {
  if (log.module && log.module.trim()) return log.module.trim();

  const text = `${log.details || ''} ${log.entityLabel || ''} ${log.actionLabel || ''}`;
  const type = log.actionType;

  if (type === 'login' || type === 'logout' || type === 'failed_login' || type === 'unauthorized_access') {
    return 'الدخول والأمان';
  }
  if (type === 'permissions') return 'المستخدمين والصلاحيات';
  if (type === 'settings' || type === 'export') return 'إعدادات النظام';
  if (
    type === 'collection' ||
    type === 'payout' ||
    type === 'expense' ||
    /(عقار|وحدة|مستأجر|مالك|إيجار|تحصيل|سند صرف|سلفة|عمولة|دفع مسبق)/.test(text)
  ) {
    return 'العقارات والتحصيل';
  }
  if (/(طلب|إعلان|إنذار|تذكرة|الأجندة)/.test(text)) return 'الطلبات والإعلانات والإنذارات';
  if (/(جلسة|قرار|خبير|تحقيق|معارضة|استئناف)/.test(text)) return 'الجلسات والقرارات';
  if (/(مهمة|تاسك)/.test(text)) return 'المهام والتكليفات';
  if (/(قضية|دعوى|مستندات القضية)/.test(text)) return 'القضايا';
  if (/(موكل|شركة|توكيل)/.test(text)) return 'الموكلين والشركات';
  if (/(أتعاب|سند قبض|رسوم)/.test(text)) return 'الأتعاب والمالية';
  if (/(مستخدم|كلمة المرور|كلمة السر|صلاحيات)/.test(text)) return 'المستخدمين والصلاحيات';
  if (/(أرشيف)/.test(text)) return 'الأرشيف العام';
  return 'أنشطة النظام';
}

function getFilterGroupForActionType(actionType: AuditActionType | string): ActionFilterGroup {
  const meta = ACTION_TYPE_META[actionType as AuditActionType];
  if (meta && meta.filterGroup) {
    return meta.filterGroup as ActionFilterGroup;
  }
  return 'all';
}

interface NormalizedLogItem {
  raw: AuditLog;
  ownerKey: string;
  matchedUser?: User;
  actorName: string;
  actorUsername: string;
  actorRoleLabel: string;
  resolvedModule: string;
  actionLabel: string;
  badgeClass: string;
  filterGroup: ActionFilterGroup;
  cairoYMD: string;
  cairoDateDisplay: string;
  cairoTimeWithSeconds: string;
  epochMs: number;
  safeChanges: AuditFieldDiff[];
  searchBlob: string;
}

interface DirectoryAccountEntry {
  key: string;
  user?: User;
  fullName: string;
  username: string;
  roleLabel: string;
  status?: User['status'];
  avatarUrl?: string;
  count: number;
  lastDateDisplay: string;
  lastTimeDisplay: string;
  lastEpochMs: number;
  isHistorical: boolean;
}

export default function UserActivityLogSection({
  users,
  auditLogs,
}: UserActivityLogSectionProps) {
  const [selectedUserKey, setSelectedUserKey] = useState<string>('ALL');
  const [directorySearch, setDirectorySearch] = useState<string>('');
  const [logSearch, setLogSearch] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<ActionFilterGroup>('all');
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_BATCH_SIZE);
  const [expandedDiffIds, setExpandedDiffIds] = useState<Record<string, boolean>>({});

  const todayCairoYMD = useMemo(() => getAuditCairoParts().cairoDateYMD, []);

  // Index users for fast and accurate attribution (preserving legacy logs without userId)
  const userMaps = useMemo(() => {
    const byId = new Map<string, User>();
    const byUsername = new Map<string, User>();
    const byFullName = new Map<string, User>();

    for (const u of users) {
      byId.set(u.id, u);
      if (u.username && u.username.trim()) {
        byUsername.set(u.username.trim().toLowerCase(), u);
      }
      if (u.fullName && u.fullName.trim()) {
        byFullName.set(u.fullName.trim(), u);
      }
    }
    return { byId, byUsername, byFullName };
  }, [users]);

  // Normalize, enrich, and strictly sort logs newest-to-oldest
  const normalizedLogs = useMemo<NormalizedLogItem[]>(() => {
    const items = (auditLogs || []).map((log) => {
      const rawLogUserId = typeof log.userId === 'string' ? log.userId.trim() : '';
      const hasRealLogUserId = Boolean(rawLogUserId) && rawLogUserId !== 'system';
      const directUser = hasRealLogUserId ? userMaps.byId.get(rawLogUserId) : undefined;
      const unameUser =
        !hasRealLogUserId && log.username
          ? userMaps.byUsername.get(log.username.trim().toLowerCase())
          : undefined;
      const nameUser =
        !hasRealLogUserId && !unameUser && log.fullName
          ? userMaps.byFullName.get(log.fullName.trim())
          : undefined;
      const matchedUser = directUser || unameUser || nameUser;

      const ownerKey = matchedUser
        ? matchedUser.id
        : `legacy:${(hasRealLogUserId
            ? rawLogUserId
            : log.username || log.fullName || 'system'
          )
            .trim()
            .toLowerCase()}`;

      const parts = getAuditCairoParts(log.timestamp);
      const cairoYMD = (log.cairoDate && /^\d{4}-\d{2}-\d{2}$/.test(log.cairoDate)
        ? log.cairoDate
        : parts.cairoDateYMD);
      const cairoDateDisplay = parts.dateDisplayAr || cairoYMD;
      const cairoTimeWithSeconds =
        log.cairoTime && log.cairoTime.trim() ? log.cairoTime.trim() : parts.timeWithSecondsAr;

      const isGenericPlaceholderName =
        log.fullName === 'مستخدم النظام' || log.fullName === 'المستخدم الحالي';
      const actorName = (!isGenericPlaceholderName && log.fullName
        ? log.fullName
        : matchedUser?.fullName || log.username || 'مستخدم سابق').trim();
      const actorUsername = (log.username || matchedUser?.username || '').trim();
      const actorRoleLabel =
        (log.userTitle && log.userTitle.trim()) ||
        (log.userRole ? getRoleLabelAr(log.userRole) : '') ||
        matchedUser?.title ||
        getRoleLabelAr(matchedUser?.role);

      const resolvedModule = inferLogModule(log);
      const actionLabel = getActionTypeLabelAr(log.actionType, log.actionLabel);
      const badgeClass = getActionBadgeClass(log.actionType);
      const filterGroup = getFilterGroupForActionType(log.actionType);

      const safeChanges = Array.isArray(log.changes)
        ? log.changes.map(sanitizeFieldDiff)
        : [];

      const changesSearchText = safeChanges
        .map((c) => `${c.label} ${c.before} ${c.after}`)
        .join(' ');

      const searchBlob = [
        actorName,
        actorUsername,
        actorRoleLabel,
        actionLabel,
        log.actionType,
        resolvedModule,
        log.entityLabel || '',
        log.entityId || '',
        log.details || '',
        log.deviceInfo || '',
        cairoYMD,
        cairoDateDisplay,
        cairoTimeWithSeconds,
        changesSearchText,
      ]
        .join(' ')
        .toLowerCase();

      return {
        raw: log,
        ownerKey,
        matchedUser,
        actorName,
        actorUsername,
        actorRoleLabel,
        resolvedModule,
        actionLabel,
        badgeClass,
        filterGroup,
        cairoYMD,
        cairoDateDisplay,
        cairoTimeWithSeconds,
        epochMs: parts.epochMs,
        safeChanges,
        searchBlob,
      };
    });

    items.sort((a, b) => {
      if (b.epochMs !== a.epochMs) return b.epochMs - a.epochMs;
      return String(b.raw.id || '').localeCompare(String(a.raw.id || ''));
    });

    return items;
  }, [auditLogs, userMaps]);

  // Build registered users directory + any historical accounts from past logs
  const { registeredEntries, historicalEntries, allEntriesByKey } = useMemo(() => {
    const statsByOwner = new Map<
      string,
      {
        count: number;
        lastDateDisplay: string;
        lastTimeDisplay: string;
        lastEpochMs: number;
        sampleActorName: string;
        sampleUsername: string;
        sampleRoleLabel: string;
      }
    >();

    for (const item of normalizedLogs) {
      const existing = statsByOwner.get(item.ownerKey);
      if (!existing) {
        statsByOwner.set(item.ownerKey, {
          count: 1,
          lastDateDisplay: item.cairoDateDisplay,
          lastTimeDisplay: item.cairoTimeWithSeconds,
          lastEpochMs: item.epochMs,
          sampleActorName: item.actorName,
          sampleUsername: item.actorUsername,
          sampleRoleLabel: item.actorRoleLabel,
        });
      } else {
        existing.count += 1;
      }
    }

    const reg: DirectoryAccountEntry[] = users.map((u) => {
      const st = statsByOwner.get(u.id);
      return {
        key: u.id,
        user: u,
        fullName: u.fullName,
        username: u.username || u.phone || '',
        roleLabel: u.title || getRoleLabelAr(u.role),
        status: u.status,
        avatarUrl: u.avatarUrl,
        count: st?.count || 0,
        lastDateDisplay: st?.lastDateDisplay || '',
        lastTimeDisplay: st?.lastTimeDisplay || '',
        lastEpochMs: st?.lastEpochMs || 0,
        isHistorical: false,
      };
    });

    const hist: DirectoryAccountEntry[] = [];
    for (const [key, st] of statsByOwner.entries()) {
      if (!key.startsWith('legacy:')) continue;
      hist.push({
        key,
        fullName: st.sampleActorName || 'حساب سابق',
        username: st.sampleUsername || '',
        roleLabel: st.sampleRoleLabel || 'حساب سابق / نظام',
        count: st.count,
        lastDateDisplay: st.lastDateDisplay,
        lastTimeDisplay: st.lastTimeDisplay,
        lastEpochMs: st.lastEpochMs,
        isHistorical: true,
      });
    }

    hist.sort((a, b) => b.lastEpochMs - a.lastEpochMs);

    const map = new Map<string, DirectoryAccountEntry>();
    for (const e of [...reg, ...hist]) {
      map.set(e.key, e);
    }

    return {
      registeredEntries: reg,
      historicalEntries: hist,
      allEntriesByKey: map,
    };
  }, [users, normalizedLogs]);

  const filteredDirectoryUsers = useMemo(() => {
    const q = directorySearch.trim().toLowerCase();
    if (!q) return registeredEntries;
    return registeredEntries.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.roleLabel.toLowerCase().includes(q)
    );
  }, [registeredEntries, directorySearch]);

  const availableModules = useMemo(() => {
    const set = new Set<string>();
    for (const item of normalizedLogs) {
      if (item.resolvedModule) set.add(item.resolvedModule);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [normalizedLogs]);

  // Scoped logs by selected user before applying search/type/date filters
  const userScopedLogs = useMemo(() => {
    if (selectedUserKey === 'ALL') return normalizedLogs;
    return normalizedLogs.filter((item) => item.ownerKey === selectedUserKey);
  }, [normalizedLogs, selectedUserKey]);

  // Filtered logs matching all active criteria
  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();

    return userScopedLogs.filter((item) => {
      if (actionFilter !== 'all' && item.filterGroup !== actionFilter) {
        return false;
      }
      if (moduleFilter !== 'all' && item.resolvedModule !== moduleFilter) {
        return false;
      }
      if (dateFrom && item.cairoYMD < dateFrom) {
        return false;
      }
      if (dateTo && item.cairoYMD > dateTo) {
        return false;
      }
      if (q && !item.searchBlob.includes(q)) {
        return false;
      }
      return true;
    });
  }, [userScopedLogs, actionFilter, moduleFilter, dateFrom, dateTo, logSearch]);

  const kpiStats = useMemo(() => {
    let todayCount = 0;
    let detailedEditsCount = 0;
    let sensitiveCount = 0;

    for (const item of userScopedLogs) {
      if (item.cairoYMD === todayCairoYMD) todayCount += 1;
      if (item.raw.actionType === 'edit' || item.safeChanges.length > 0) {
        detailedEditsCount += 1;
      }
      if (
        item.raw.actionType === 'delete' ||
        item.raw.actionType === 'permissions' ||
        item.raw.actionType === 'settings' ||
        item.raw.actionType === 'failed_login' ||
        item.raw.actionType === 'unauthorized_access'
      ) {
        sensitiveCount += 1;
      }
    }

    return {
      total: userScopedLogs.length,
      todayCount,
      detailedEditsCount,
      sensitiveCount,
    };
  }, [userScopedLogs, todayCairoYMD]);

  const selectedEntry = selectedUserKey !== 'ALL' ? allEntriesByKey.get(selectedUserKey) : undefined;

  const hasActiveFilters =
    Boolean(logSearch.trim()) ||
    actionFilter !== 'all' ||
    moduleFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const handleSelectUser = (key: string) => {
    setSelectedUserKey(key);
    setVisibleCount(PAGE_BATCH_SIZE);
  };

  const handleResetFilters = () => {
    setLogSearch('');
    setActionFilter('all');
    setModuleFilter('all');
    setDateFrom('');
    setDateTo('');
    setVisibleCount(PAGE_BATCH_SIZE);
  };

  const toggleDiffExpand = (logId: string) => {
    setExpandedDiffIds((prev) => ({
      ...prev,
      [logId]: !prev[logId],
    }));
  };

  const displayedLogs = filteredLogs.slice(0, visibleCount);
  const remainingLogsCount = Math.max(0, filteredLogs.length - displayedLogs.length);

  return (
    <div className="space-y-4">
      {/* Header & Read-Only Security Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                سجل نشاط المستخدمين
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500">
                سجل مستقل ومتكامل لجميع العمليات القضائية والإدارية والمالية لكل مستخدم بتوقيت القاهرة (تاريخ وساعة ودقيقة وثانية)
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-1.5 rounded-xl text-[11px] font-bold self-start md:self-auto shrink-0">
          <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>سجل تدقيق محمي غير قابل للتعديل أو الحذف</span>
        </div>
      </div>

      {/* Summary KPIs for Active Scope (All or Selected User) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-3xs flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] text-slate-500 font-semibold">
              {selectedEntry ? 'عمليات المستخدم المحدد' : 'إجمالي العمليات المسجلة'}
            </p>
            <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
              {kpiStats.total.toLocaleString('ar-EG')}
            </p>
          </div>
          <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-3xs flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] text-slate-500 font-semibold">أنشطة اليوم</p>
            <p className="text-lg font-bold text-amber-700 mt-0.5 tabular-nums">
              {kpiStats.todayCount.toLocaleString('ar-EG')}
            </p>
          </div>
          <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-3xs flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] text-slate-500 font-semibold">تعديلات موثقة بالتفاصيل</p>
            <p className="text-lg font-bold text-blue-700 mt-0.5 tabular-nums">
              {kpiStats.detailedEditsCount.toLocaleString('ar-EG')}
            </p>
          </div>
          <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Filter className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-3xs flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] text-slate-500 font-semibold">الحذف والصلاحيات والأمان</p>
            <p className="text-lg font-bold text-rose-700 mt-0.5 tabular-nums">
              {kpiStats.sensitiveCount.toLocaleString('ar-EG')}
            </p>
          </div>
          <div className="w-9 h-9 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Mobile / Tablet Quick User Picker */}
      <div className="lg:hidden bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs space-y-2.5">
        <label className="block text-xs font-bold text-slate-700">
          اختيار سجل المستخدم ({registeredEntries.length} مستخدم مسجل)
        </label>
        <select
          value={selectedUserKey}
          onChange={(e) => handleSelectUser(e.target.value)}
          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
        >
          <option value="ALL">
            جميع المستخدمين ({normalizedLogs.length.toLocaleString('ar-EG')} عملية)
          </option>
          {registeredEntries.map((u) => (
            <option key={u.key} value={u.key}>
              {u.fullName} — {u.roleLabel} ({u.count.toLocaleString('ar-EG')} عملية)
            </option>
          ))}
          {historicalEntries.length > 0 && (
            <optgroup label="حسابات سابقة / نظام">
              {historicalEntries.map((h) => (
                <option key={h.key} value={h.key}>
                  {h.fullName} ({h.count.toLocaleString('ar-EG')} عملية)
                </option>
              ))}
            </optgroup>
          )}
        </select>

        {/* Quick horizontal scroll chips on mobile */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => handleSelectUser('ALL')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 border transition-colors ${
              selectedUserKey === 'ALL'
                ? 'bg-slate-900 text-amber-400 border-slate-900'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            الكل ({normalizedLogs.length})
          </button>
          {registeredEntries.map((u) => (
            <button
              key={u.key}
              type="button"
              onClick={() => handleSelectUser(u.key)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 border transition-colors flex items-center gap-1.5 ${
                selectedUserKey === u.key
                  ? 'bg-amber-500 text-slate-950 border-amber-500'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              <span>{u.fullName}</span>
              <span className="px-1.5 py-0.5 rounded bg-white/80 text-slate-800 text-[10px] tabular-nums">
                {u.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Split View: Users Directory (Desktop) + Activity Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Desktop Users Directory Sidebar */}
        <aside className="hidden lg:flex lg:col-span-4 flex-col bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden sticky top-4">
          <div className="p-3.5 border-b border-slate-100 bg-slate-50/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-amber-600" />
                قائمة المستخدمين ({registeredEntries.length})
              </h3>
              {selectedUserKey !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => handleSelectUser('ALL')}
                  className="text-[11px] text-amber-700 hover:underline font-bold"
                >
                  عرض الكل
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                placeholder="بحث عن مستخدم أو مسمى وظيفي..."
                value={directorySearch}
                onChange={(e) => setDirectorySearch(e.target.value)}
                className="w-full pr-8 pl-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-amber-500"
              />
            </div>
          </div>

          <div className="p-2.5 space-y-1.5 max-h-[680px] overflow-y-auto">
            {/* All Users Option */}
            <button
              type="button"
              onClick={() => handleSelectUser('ALL')}
              className={`w-full text-right p-3 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                selectedUserKey === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-slate-50/70 hover:bg-slate-100 text-slate-800 border-slate-200/70'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    selectedUserKey === 'ALL'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">جميع المستخدمين</p>
                  <p
                    className={`text-[10px] truncate ${
                      selectedUserKey === 'ALL' ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    عرض شامل لكافة أنشطة المكتب
                  </p>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums shrink-0 ${
                  selectedUserKey === 'ALL'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-white text-slate-700 border border-slate-200'
                }`}
              >
                {normalizedLogs.length.toLocaleString('ar-EG')}
              </span>
            </button>

            {/* Registered Users */}
            {filteredDirectoryUsers.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                لا يوجد مستخدمون مطابقون للبحث.
              </p>
            ) : (
              filteredDirectoryUsers.map((entry) => {
                const isSelected = selectedUserKey === entry.key;
                const statusColor =
                  entry.status === 'active'
                    ? 'bg-emerald-500'
                    : entry.status === 'suspended'
                    ? 'bg-rose-500'
                    : 'bg-slate-400';

                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => handleSelectUser(entry.key)}
                    className={`w-full text-right p-2.5 rounded-xl border transition-all flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-400/50 shadow-3xs'
                        : 'bg-white hover:bg-slate-50 border-slate-200/80'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        {entry.avatarUrl ? (
                          <img
                            src={entry.avatarUrl}
                            alt={entry.fullName}
                            className="w-9 h-9 rounded-full object-cover border border-amber-300"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-50 to-amber-200 text-amber-950 flex items-center justify-center font-bold text-[11px] border border-amber-300">
                            {entry.fullName
                              .split(' ')
                              .slice(0, 2)
                              .map((n) => n[0])
                              .join('')}
                          </div>
                        )}
                        <span
                          className={`w-2.5 h-2.5 rounded-full border-2 border-white absolute -bottom-0.5 -left-0.5 ${statusColor}`}
                        />
                      </div>

                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {entry.fullName}
                        </p>
                        <p className="text-[10px] text-amber-800 font-semibold flex items-center gap-1 truncate">
                          <Briefcase className="w-2.5 h-2.5 shrink-0" />
                          <span>{entry.roleLabel}</span>
                        </p>
                        {entry.count > 0 ? (
                          <p className="text-[10px] text-slate-400 truncate">
                            آخر نشاط: {entry.lastDateDisplay} — {entry.lastTimeDisplay}
                          </p>
                        ) : (
                          <p className="text-[10px] text-slate-400 italic">
                            لا توجد أنشطة مسجلة بعد
                          </p>
                        )}
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums shrink-0 ${
                        isSelected
                          ? 'bg-amber-500 text-slate-950'
                          : entry.count > 0
                          ? 'bg-slate-100 text-slate-700'
                          : 'bg-slate-50 text-slate-400'
                      }`}
                    >
                      {entry.count.toLocaleString('ar-EG')}
                    </span>
                  </button>
                );
              })
            )}

            {/* Historical / Removed Accounts Present in Past Logs */}
            {historicalEntries.length > 0 && (
              <div className="pt-2 mt-2 border-t border-slate-100 space-y-1.5">
                <p className="px-1 text-[10px] font-bold text-slate-400">
                  سجلات حسابات سابقة / تلقائية ({historicalEntries.length})
                </p>
                {historicalEntries.map((h) => {
                  const isSelected = selectedUserKey === h.key;
                  return (
                    <button
                      key={h.key}
                      type="button"
                      onClick={() => handleSelectUser(h.key)}
                      className={`w-full text-right p-2 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-amber-50 border-amber-400'
                          : 'bg-slate-50/60 hover:bg-slate-100 border-slate-200/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-slate-700 truncate">
                          {h.fullName}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">{h.roleLabel}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-600 tabular-nums shrink-0">
                        {h.count.toLocaleString('ar-EG')}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Main Activity Feed & Filters */}
        <section className="lg:col-span-8 space-y-3.5">
          {/* Active Selected User Banner */}
          {selectedEntry && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-amber-500 text-slate-950 font-bold text-xs flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                      سجل نشاط: {selectedEntry.fullName}
                    </h4>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 text-[10px] font-bold text-amber-900">
                      {selectedEntry.roleLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {selectedEntry.username ? `اسم المستخدم: ${selectedEntry.username} • ` : ''}
                    إجمالي الأنشطة المسجلة لهذا المستخدم: {selectedEntry.count.toLocaleString('ar-EG')} عملية
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleSelectUser('ALL')}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-amber-300 text-slate-800 text-[11px] font-bold flex items-center gap-1 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                عرض جميع المستخدمين
              </button>
            </div>
          )}

          {/* Search & Multi-Filters Toolbar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 shadow-xs space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                placeholder="ابحث باسم المستخدم، نوع العملية، القسم، رقم القضية أو العميل أو الطلب، أو تفاصيل التعديل..."
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setVisibleCount(PAGE_BATCH_SIZE);
                }}
                className="w-full pr-9 pl-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 placeholder:text-slate-400"
              />
              {logSearch && (
                <button
                  type="button"
                  onClick={() => setLogSearch('')}
                  className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-700"
                  title="مسح البحث"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  نوع العملية
                </label>
                <select
                  value={actionFilter}
                  onChange={(e) => {
                    setActionFilter(e.target.value as ActionFilterGroup);
                    setVisibleCount(PAGE_BATCH_SIZE);
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                >
                  {ACTION_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  القسم / الوحدة
                </label>
                <select
                  value={moduleFilter}
                  onChange={(e) => {
                    setModuleFilter(e.target.value);
                    setVisibleCount(PAGE_BATCH_SIZE);
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                >
                  <option value="all">جميع الأقسام</option>
                  {availableModules.map((mod) => (
                    <option key={mod} value={mod}>
                      {mod}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  من تاريخ
                </label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setVisibleCount(PAGE_BATCH_SIZE);
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  إلى تاريخ
                </label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setVisibleCount(PAGE_BATCH_SIZE);
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                />
              </div>
            </div>

            {/* Filter summary & quick actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
              <span className="text-slate-600 font-semibold">
                المعروض:{' '}
                <strong className="text-slate-900 tabular-nums">
                  {filteredLogs.length.toLocaleString('ar-EG')}
                </strong>{' '}
                من أصل{' '}
                <strong className="text-slate-900 tabular-nums">
                  {userScopedLogs.length.toLocaleString('ar-EG')}
                </strong>{' '}
                عملية (مرتبة من الأحدث إلى الأقدم)
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom(todayCairoYMD);
                    setDateTo(todayCairoYMD);
                    setVisibleCount(PAGE_BATCH_SIZE);
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                    dateFrom === todayCairoYMD && dateTo === todayCairoYMD
                      ? 'bg-amber-500 text-slate-950 border-amber-500'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  عمليات اليوم فقط
                </button>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    مسح الفلاتر
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Activity Timeline List */}
          <div className="space-y-3">
            {displayedLogs.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
                <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-600">
                  لا توجد أنشطة مسجلة مطابقة لمعايير البحث والتصفية الحالية.
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    إعادة ضبط الفلاتر
                  </button>
                )}
              </div>
            ) : (
              displayedLogs.map((item) => {
                const { raw } = item;
                const isExpanded = !!expandedDiffIds[raw.id];
                const visibleDiffs =
                  isExpanded || item.safeChanges.length <= 4
                    ? item.safeChanges
                    : item.safeChanges.slice(0, 4);
                const hiddenDiffCount = Math.max(0, item.safeChanges.length - visibleDiffs.length);

                return (
                  <article
                    key={raw.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 shadow-3xs hover:border-slate-300 transition-all space-y-3"
                  >
                    {/* Card Top Metadata: Type + Module + Entity + Exact Date & HH:mm:ss */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${item.badgeClass}`}
                        >
                          {item.actionLabel}
                        </span>

                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                          {item.resolvedModule}
                        </span>

                        {raw.entityLabel && (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-200 flex items-center gap-1 max-w-full">
                            <Tag className="w-2.5 h-2.5 shrink-0 text-amber-700" />
                            <span className="truncate">{raw.entityLabel}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 font-semibold shrink-0 bg-slate-50 border border-slate-200/80 px-2.5 py-1 rounded-lg">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          <span>{item.cairoDateDisplay}</span>
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="flex items-center gap-1 text-slate-800 font-bold tabular-nums">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span dir="ltr">{item.cairoTimeWithSeconds}</span>
                        </span>
                      </div>
                    </div>

                    {/* Actor Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-slate-900 text-amber-400 text-[10px] font-bold flex items-center justify-center shrink-0">
                          {item.actorName
                            .split(' ')
                            .slice(0, 2)
                            .map((n) => n[0])
                            .join('')}
                        </div>
                        <span className="text-xs font-bold text-slate-900">
                          {item.actorName}
                        </span>
                        {item.actorUsername && (
                          <span className="text-[11px] text-slate-400 font-mono" dir="ltr">
                            @{item.actorUsername}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                          {item.actorRoleLabel}
                        </span>
                      </div>

                      {selectedUserKey === 'ALL' && (
                        <button
                          type="button"
                          onClick={() => handleSelectUser(item.ownerKey)}
                          className="text-[11px] font-bold text-amber-700 hover:text-amber-800 hover:underline shrink-0"
                        >
                          عرض سجل هذا المستخدم
                        </button>
                      )}
                    </div>

                    {/* Clear Action Description */}
                    <p className="text-xs sm:text-[13px] text-slate-700 font-medium leading-relaxed bg-slate-50/70 border border-slate-100 rounded-xl px-3 py-2">
                      {raw.details}
                    </p>

                    {/* Detailed Edit Diffs (Before -> After) */}
                    {item.safeChanges.length > 0 && (
                      <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-700">
                            تفاصيل التعديلات ({item.safeChanges.length.toLocaleString('ar-EG')} حقل)
                          </span>
                          {item.safeChanges.length > 4 && (
                            <button
                              type="button"
                              onClick={() => toggleDiffExpand(raw.id)}
                              className="text-[11px] font-bold text-amber-700 hover:underline flex items-center gap-0.5"
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="w-3.5 h-3.5" />
                                  عرض أقل
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3.5 h-3.5" />
                                  عرض كل الحقول (+{hiddenDiffCount})
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          {visibleDiffs.map((diff, idx) => (
                            <div
                              key={`${raw.id}-diff-${idx}`}
                              className="bg-white border border-slate-200/80 rounded-lg px-2.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]"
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

                    {/* Card Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 pt-1">
                      <span className="flex items-center gap-1">
                        <Monitor className="w-3 h-3 shrink-0" />
                        <span>{raw.deviceInfo || 'متصفح الويب'}</span>
                      </span>
                      <span className="flex items-center gap-1 text-slate-400">
                        <Lock className="w-2.5 h-2.5" />
                        <span>سجل نشاط موثق</span>
                      </span>
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Load More Pagination */}
          {remainingLogsCount > 0 && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_BATCH_SIZE)}
                className="px-5 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 shadow-3xs transition-colors"
              >
                عرض المزيد ({Math.min(PAGE_BATCH_SIZE, remainingLogsCount).toLocaleString('ar-EG')} من أصل{' '}
                {remainingLogsCount.toLocaleString('ar-EG')} عملية متبقية)
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
