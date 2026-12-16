import { Case, HearingSession, LitigationDegree } from '../types';

export interface EffectiveStageInfo {
  degreeLabel: LitigationDegree | string; // 'أول درجة' | 'استئناف' | 'نقض' | 'تحقيق' | string
  caseNumber: string;
  caseYear: string;
  court: string;
  circuit: string;
  isAppeal: boolean;
  isCassation: boolean;
  isInvestigation: boolean;
  isFirstInstance: boolean;
  stageNameAr: string; // e.g. "محكمة الاستئناف" or "طعن النقض" or "محكمة أول درجة"
  badgeText: string;
  badgeStyle: string;
}

export function computeCaseDegree(
  c: Partial<Case>,
  showAppealSection?: boolean,
  showCassationSection?: boolean
): LitigationDegree {
  // 1. Cassation (النقض): if cassation section is active or cassation data is recorded
  if (
    showCassationSection ||
    !!c.cassationNumber ||
    !!c.courtCassation
  ) {
    return 'نقض';
  }
  // 2. Appeal (الاستئناف): if appeal section is active or appeal data is recorded
  if (
    showAppealSection ||
    !!c.caseNumberSecondInstance ||
    !!c.courtSecondInstance
  ) {
    return 'استئناف';
  }
  // 3. Investigation (تحقيق): if investigation active
  if (
    !!c.isInvestigationActive
  ) {
    return 'تحقيق';
  }
  // 4. Default: First Instance (أول درجة)
  return 'أول درجة';
}

export const isExpertSession = (s?: HearingSession) => {
  if (!s) return false;
  if (s.stateCouncilTrack || s.sessionType === 'جلسة هيئة مفوضي الدولة' || s.sessionType === 'جلسة المحكمة') return false;
  if (s.sessionType === 'جلسة محكمة' || s.sessionType === 'جلسة عادية') return false;
  if (s.sessionType === 'جلسة خبراء') return true;
  if (s.sessionType === 'جلسة تجديد حبس') return false;
  if (s.isExpertSession === false) return false;
  if (s.isExpertSession === true) return true;
  if (s.id && (s.id.includes('session-court-') || s.id.startsWith('session-court-manual-') || s.id.startsWith('session-detention-') || s.id.startsWith('session-sc-'))) return false;
  if (s.id && s.id.includes('session-expert')) return true;
  return !!(s.court && s.court.includes('خبراء')) || !!(s.subject && (s.subject.includes('خبرة') || s.subject.includes('خبير')));
};

/**
 * Calculates the latest active registered litigation stage for a case (and session).
 * Respects all registered degrees without deleting or altering previous historical data.
 */
export function getEffectiveStageInfo(c: Case | undefined, session?: HearingSession): EffectiveStageInfo {
  if (!c) {
    if (session && isExpertSession(session)) {
      return {
        degreeLabel: 'خبراء',
        caseNumber: session.caseNumber || '',
        caseYear: session.caseYear || '',
        court: session.court || 'مكتب خبراء وزارة العدل',
        circuit: session.circuit || 'جلسة خبراء',
        isAppeal: false,
        isCassation: false,
        isInvestigation: false,
        isFirstInstance: false,
        stageNameAr: 'مكتب خبراء وزارة العدل',
        badgeText: 'جلسة خبراء',
        badgeStyle: 'bg-indigo-100 text-indigo-900 border-indigo-300'
      };
    }
    return {
      degreeLabel: 'عام',
      caseNumber: session?.caseNumber || '',
      caseYear: session?.caseYear || '',
      court: session?.court || 'غير محدد',
      circuit: session?.circuit || 'غير محدد',
      isAppeal: false,
      isCassation: false,
      isInvestigation: false,
      isFirstInstance: false,
      stageNameAr: session?.court || 'غير محدد',
      badgeText: 'جلسة عامة',
      badgeStyle: 'bg-slate-100 text-slate-800 border-slate-200'
    };
  }

  // 0. Check Expert Session (جلسة خبراء)
  if (session && isExpertSession(session)) {
    const isGenericExpertVenue = (val?: string) => {
      const t = (val || '').trim();
      return !t || t === 'مكتب الخبراء' || t === 'جلسة خبراء' || t === 'جلسة خبراء أولى' || t === 'مقر المباشرة غير محدد' || t === 'غير محدد';
    };
    const referralOffice = (c.expertReferral?.expertOffice || '').trim();
    const rawCircuit = (session.circuit || '').trim();
    const rawCourt = (session.court || '').trim();
    const resolvedCircuit =
      (!isGenericExpertVenue(rawCircuit) ? rawCircuit : '') ||
      referralOffice ||
      (c.expertReferral?.courtOrCircuit || '').trim() ||
      'مقر المباشرة غير محدد';
    const resolvedCourt =
      (!isGenericExpertVenue(rawCourt) ? rawCourt : '') ||
      referralOffice ||
      'مكتب خبراء وزارة العدل';

    return {
      degreeLabel: 'خبراء',
      caseNumber: c.caseNumberFirstInstance || session.caseNumber || '',
      caseYear: c.caseYearFirstInstance || session.caseYear || '',
      court: resolvedCourt,
      circuit: resolvedCircuit,
      isAppeal: false,
      isCassation: false,
      isInvestigation: false,
      isFirstInstance: false,
      stageNameAr: referralOffice || 'مكتب خبراء وزارة العدل',
      badgeText: 'جلسة خبراء',
      badgeStyle: 'bg-indigo-100 text-indigo-900 border-indigo-300'
    };
  }

  const sessionCourt = (session?.court || '').trim();
  const hasExplicitSessionCourt = !!sessionCourt && sessionCourt !== 'غير محدد';
  const sessionCircuit = (session?.circuit || '').trim();
  const hasExplicitSessionCircuit = !!sessionCircuit && sessionCircuit !== 'غير محدد';

  // 1. Check Cassation (النقض): If cassationNumber exists OR degree is 'نقض' OR courtCassation exists OR session court mentions 'نقض'
  const isCassationSession = !!(session && session.court && session.court.includes('نقض'));
  const hasCassation = !!(c.cassationNumber || c.degree === 'نقض' || c.courtCassation || isCassationSession);

  if (hasCassation) {
    const caseNumber = c.cassationNumber || (isCassationSession ? session?.caseNumber : '') || c.caseNumberFirstInstance || '';
    const caseYear = c.cassationYear || (isCassationSession ? session?.caseYear : '') || c.caseYearFirstInstance || '';
    const court = (hasExplicitSessionCourt ? sessionCourt : '') || c.courtCassation || (c.court && c.court.includes('نقض') ? c.court : 'محكمة النقض');
    const circuit = (hasExplicitSessionCircuit ? sessionCircuit : '') || c.circuitCassation || c.circuit || 'الدائرة الجنائية / المدنية';

    return {
      degreeLabel: 'نقض',
      caseNumber,
      caseYear,
      court,
      circuit,
      isAppeal: false,
      isCassation: true,
      isInvestigation: false,
      isFirstInstance: false,
      stageNameAr: 'محكمة النقض',
      badgeText: 'طعن النقض',
      badgeStyle: 'bg-indigo-100 text-indigo-900 border-indigo-300'
    };
  }

  // 2. Check Appeal (الاستئناف): If caseNumberSecondInstance exists OR degree is 'استئناف' OR courtSecondInstance exists OR session court/subject mentions 'استئناف'
  const isAppealSession = !!(session && (
    (session.court && (session.court.includes('استئناف') || session.court.includes('مستأنف'))) ||
    (session.subject && session.subject.includes('استئناف'))
  ));
  const hasAppeal = !!(c.caseNumberSecondInstance || c.degree === 'استئناف' || c.courtSecondInstance || isAppealSession);

  if (hasAppeal) {
    const caseNumber = c.caseNumberSecondInstance || (isAppealSession ? session?.caseNumber : '') || c.caseNumberFirstInstance || '';
    const caseYear = c.caseYearSecondInstance || (isAppealSession ? session?.caseYear : '') || c.caseYearFirstInstance || '';
    const court = (hasExplicitSessionCourt ? sessionCourt : '') || c.courtSecondInstance || (c.court && (c.court.includes('استئناف') || c.court.includes('مستأنف')) ? c.court : 'محكمة الاستئناف');
    const circuit = (hasExplicitSessionCircuit ? sessionCircuit : '') || c.circuitSecondInstance || c.circuit || 'دائرة الاستئناف';

    return {
      degreeLabel: 'استئناف',
      caseNumber,
      caseYear,
      court,
      circuit,
      isAppeal: true,
      isCassation: false,
      isInvestigation: false,
      isFirstInstance: false,
      stageNameAr: 'محكمة الاستئناف',
      badgeText: 'مرحلة الاستئناف',
      badgeStyle: 'bg-purple-100 text-purple-900 border-purple-300'
    };
  }

  // 3. Check Investigation / Detention Renewal (التحقيق والتجديد - مشروط حصرياً بتفعيل مرحلة التحقيق وعدم كون الجلسة محكمة صراحة)
  const isInvestigation = !!c.isInvestigationActive;
  const isExplicitCourtSession = !!(session && (
    session.stateCouncilTrack ||
    session.sessionType === 'جلسة هيئة مفوضي الدولة' ||
    session.sessionType === 'جلسة المحكمة' ||
    session.sessionType === 'جلسة محكمة' ||
    session.isDetentionRenewal === false ||
    (session.id && (session.id.startsWith('session-court-') || session.id.startsWith('session-court-manual-') || session.id.startsWith('session-sc-')) && session.sessionType !== 'جلسة تجديد حبس')
  ));

  if (isInvestigation && !isExplicitCourtSession) {
    const caseNumber = c.investigationNumber || session?.caseNumber || c.caseNumberFirstInstance || '';
    const caseYear = c.investigationYear || session?.caseYear || c.caseYearFirstInstance || '';
    const court = (hasExplicitSessionCourt ? sessionCourt : '') || session?.detentionAuthority || c.investigationAuthority || c.court || 'النيابة العامة';
    const circuit = (hasExplicitSessionCircuit ? sessionCircuit : '') || c.circuit || 'غرفة المشورة / النيابة';

    return {
      degreeLabel: 'تحقيق',
      caseNumber,
      caseYear,
      court,
      circuit,
      isAppeal: false,
      isCassation: false,
      isInvestigation: true,
      isFirstInstance: false,
      stageNameAr: 'جهة التحقيق والنيابة العامة',
      badgeText: 'تجديد حبس / تحقيق',
      badgeStyle: 'bg-rose-100 text-rose-900 border-rose-300'
    };
  }

  // 4. Default: First Instance (أول درجة)
  return {
    degreeLabel: c.degree || 'أول درجة',
    caseNumber: c.caseNumberFirstInstance || session?.caseNumber || '',
    caseYear: c.caseYearFirstInstance || session?.caseYear || '',
    court: (hasExplicitSessionCourt ? sessionCourt : '') || c.courtFirstInstance || c.court || 'غير محدد',
    circuit: (hasExplicitSessionCircuit ? sessionCircuit : '') || c.circuitFirstInstance || c.circuit || 'غير محدد',
    isAppeal: false,
    isCassation: false,
    isInvestigation: false,
    isFirstInstance: true,
    stageNameAr: 'محكمة أول درجة',
    badgeText: 'أول درجة',
    badgeStyle: 'bg-amber-100 text-amber-900 border-amber-300'
  };
}
