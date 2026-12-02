/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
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
  Info,
  X
} from 'lucide-react';

export type RequestsSectionTab = 'requests' | 'announcements' | 'warnings';

interface TabRecordBase {
  id: string;
  referenceNumber: string;
  date: string;
  category: string;
  titleOrParty: string;
  authority: string;
  secondaryInfo: string;
  status: string;
  notes?: string;
}

interface TabFilterState {
  searchQuery: string;
  statusFilter: string;
  categoryFilter: string;
  dateFilter: string;
}

interface TabConfig {
  id: RequestsSectionTab;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  searchPlaceholder: string;
  emptyTitle: string;
  emptySubtitle: string;
  categories: string[];
  statuses: string[];
  columns: {
    ref: string;
    date: string;
    category: string;
    subjectOrParty: string;
    authority: string;
    secondary: string;
    status: string;
    notes: string;
  };
}

const INITIAL_FILTER_STATE: TabFilterState = {
  searchQuery: '',
  statusFilter: 'الكل',
  categoryFilter: 'الكل',
  dateFilter: ''
};

const TAB_CONFIGS: Record<RequestsSectionTab, TabConfig> = {
  requests: {
    id: 'requests',
    label: 'الطلبات',
    shortLabel: 'الطلبات',
    description: 'سجل الطلبات القضائية والإدارية المقدمة للجهات والمحاكم المختصة',
    icon: FileText,
    searchPlaceholder: 'ابحث في الطلبات (رقم الطلب، الموضوع، الجهة، المستفيد)...',
    emptyTitle: 'لا توجد طلبات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'سيتم عرض كافة الطلبات القضائية والإدارية في هذا الجدول عند بدء الإدخال في المرحلة القادمة.',
    categories: [
      'طلب تنفيذ',
      'طلب شهادة',
      'طلب تصوير ملف',
      'طلب استعجال',
      'طلب إداري عام'
    ],
    statuses: [
      'قيد الإعداد',
      'تم التقديم',
      'قيد المراجعة',
      'تم التنفيذ',
      'مرفوض'
    ],
    columns: {
      ref: 'رقم الطلب',
      date: 'تاريخ الطلب',
      category: 'نوع الطلب',
      subjectOrParty: 'موضوع الطلب',
      authority: 'الجهة المقدّم إليها',
      secondary: 'مقدم الطلب / صاحب الشأن',
      status: 'الحالة',
      notes: 'ملاحظات'
    }
  },
  announcements: {
    id: 'announcements',
    label: 'الإعلانات',
    shortLabel: 'الإعلانات',
    description: 'متابعة الإعلانات القضائية وإعلانات صحف الدعاوى والأحكام عبر قلم المحضرين',
    icon: Megaphone,
    searchPlaceholder: 'ابحث في الإعلانات (رقم الإعلان، المُعلَن إليه، قلم المحضرين)...',
    emptyTitle: 'لا توجد إعلانات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'سيتم عرض سجل الإعلانات القضائية ومواعيد استلامها في هذا الجدول عند تفعيل الإضافة.',
    categories: [
      'إعلان صحيفة دعوى',
      'إعلان حكم',
      'إعلان أمر أداء',
      'إعلان بالحضور',
      'إعلان تنفيذي'
    ],
    statuses: [
      'قيد التحرير',
      'تم التسليم للمحضرين',
      'تم الإعلان',
      'إعادة إعلان',
      'تعذر الإعلان'
    ],
    columns: {
      ref: 'رقم الإعلان',
      date: 'تاريخ الإعلان',
      category: 'نوع الإعلان',
      subjectOrParty: 'المُعلَن إليه',
      authority: 'المحكمة / قلم المحضرين',
      secondary: 'تاريخ الجلسة / الاستلام',
      status: 'حالة الإعلان',
      notes: 'ملاحظات'
    }
  },
  warnings: {
    id: 'warnings',
    label: 'الإنذارات',
    shortLabel: 'الإنذارات',
    description: 'سجل الإنذارات الرسمية على يد محضر ومهل التنفيذ القانونية المقررة',
    icon: AlertTriangle,
    searchPlaceholder: 'ابحث في الإنذارات (رقم الإنذار، المُنذَر إليه، قلم المحضرين)...',
    emptyTitle: 'لا توجد إنذارات مسجلة في هذا التبويب حالياً',
    emptySubtitle: 'سيتم عرض سجل الإنذارات الرسمية والمهل القانونية المرتبطة بها في هذا الجدول عند تفعيل الإضافة.',
    categories: [
      'إنذار على يد محضر',
      'إنذار بالوفاء',
      'إنذار فسخ عقد',
      'إنذار إخلاء',
      'إنذار قانوني عام'
    ],
    statuses: [
      'قيد الصياغة',
      'مسلّم لقلم المحضرين',
      'تم الإنذار',
      'منتهي المهلة',
      'ملغى'
    ],
    columns: {
      ref: 'رقم الإنذار',
      date: 'تاريخ الإنذار',
      category: 'نوع الإنذار',
      subjectOrParty: 'المُنذَر إليه',
      authority: 'قلم المحضرين / الجهة',
      secondary: 'المهلة القانونية',
      status: 'حالة الإنذار',
      notes: 'ملاحظات'
    }
  }
};

const TAB_ORDER: RequestsSectionTab[] = ['requests', 'announcements', 'warnings'];

export default function RequestsNoticesPanel() {
  const [activeTab, setActiveTab] = useState<RequestsSectionTab>('requests');

  // Independent filter & search state for each tab
  const [filtersByTab, setFiltersByTab] = useState<Record<RequestsSectionTab, TabFilterState>>({
    requests: { ...INITIAL_FILTER_STATE },
    announcements: { ...INITIAL_FILTER_STATE },
    warnings: { ...INITIAL_FILTER_STATE }
  });

  // Independent record collections per tab (populated cleanly in later phases)
  const [recordsByTab] = useState<Record<RequestsSectionTab, TabRecordBase[]>>({
    requests: [],
    announcements: [],
    warnings: []
  });

  // Feedback notice when clicking "إضافة جديد" in Phase 1
  const [phaseNoticeTab, setPhaseNoticeTab] = useState<RequestsSectionTab | null>(null);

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
    currentFilters.categoryFilter !== 'الكل' ||
    currentFilters.dateFilter !== '';

  const filteredRecords = useMemo(() => {
    const q = currentFilters.searchQuery.trim().toLowerCase();
    return currentRawRecords.filter((rec) => {
      const matchesSearch =
        !q ||
        rec.referenceNumber.toLowerCase().includes(q) ||
        rec.titleOrParty.toLowerCase().includes(q) ||
        rec.authority.toLowerCase().includes(q) ||
        rec.secondaryInfo.toLowerCase().includes(q) ||
        rec.category.toLowerCase().includes(q) ||
        (rec.notes || '').toLowerCase().includes(q);

      const matchesStatus =
        currentFilters.statusFilter === 'الكل' || rec.status === currentFilters.statusFilter;

      const matchesCategory =
        currentFilters.categoryFilter === 'الكل' || rec.category === currentFilters.categoryFilter;

      const matchesDate =
        !currentFilters.dateFilter || rec.date === currentFilters.dateFilter;

      return matchesSearch && matchesStatus && matchesCategory && matchesDate;
    });
  }, [currentRawRecords, currentFilters]);

  const handleTabSwitch = (tabId: RequestsSectionTab) => {
    setActiveTab(tabId);
    setPhaseNoticeTab(null);
  };

  const handleAddNewClick = () => {
    setPhaseNoticeTab(activeTab);
  };

  const CurrentTabIcon = currentConfig.icon;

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
              onClick={handleAddNewClick}
              className="min-h-[42px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs sm:text-sm px-4 py-2 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>إضافة جديد</span>
            </button>
          </div>

          {/* Phase-1 Notice when clicking Add New (no add modal in this phase) */}
          {phaseNoticeTab === activeTab && (
            <div
              role="status"
              className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-3 text-xs text-slate-700"
            >
              <div className="flex items-center gap-2">
                <Info className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-semibold">
                  زر «إضافة جديد» في تبويب «{currentConfig.label}» جاهز، وسيتم ربط نموذج الإضافة والبيانات في المرحلة القادمة.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPhaseNoticeTab(null)}
                aria-label="إغلاق التنبيه"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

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

            {/* Category / Type Filter */}
            <div className="lg:col-span-3 relative">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={currentFilters.categoryFilter}
                onChange={(e) => updateCurrentTabFilter({ categoryFilter: e.target.value })}
                aria-label={`تصفية حسب نوع ${currentConfig.label}`}
                className="w-full min-h-[42px] pr-8 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <option value="الكل">كل الأنواع</option>
                {currentConfig.categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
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
            <table className="w-full min-w-[780px] text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-700 text-xs font-bold border-b border-slate-200">
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.columns.ref}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.columns.date}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.columns.category}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.columns.subjectOrParty}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.columns.authority}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.columns.secondary}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.columns.status}</th>
                  <th className="py-3 px-4 whitespace-nowrap">{currentConfig.columns.notes}</th>
                </tr>
              </thead>
              <tbody className="text-xs text-slate-700 divide-y divide-slate-100">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 px-4 text-center">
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
                              onClick={handleAddNewClick}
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
                    <tr key={record.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {record.referenceNumber}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {record.date}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">
                        {record.category}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900">
                        {record.titleOrParty}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {record.authority}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {record.secondaryInfo}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">
                        {record.status}
                      </td>
                      <td className="py-3 px-4 text-slate-500">
                        {record.notes || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
