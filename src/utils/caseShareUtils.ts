import { Case, HearingSession } from '../types';
import { isExplicitDetentionSessionRecord } from './hearingSync';
import { getEffectiveStageInfo } from './stageUtils';

/**
 * دالة مساعدة لنسخ النصوص إلى الحافظة بتوافقية تامة مع مختلف الأجهزة (هواتف وكمبيوتر ومتصفحات وبيئات iFrame)
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // تجربة البديل في حال تعثر الـ API المباشر
    }
  }
  try {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    textArea.setAttribute('readonly', '');
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const successful = document.execCommand('copy');
    document.body.removeChild(textArea);
    return successful;
  } catch (err) {
    console.error('Failed to copy to clipboard', err);
    return false;
  }
}

const GENERIC_CIRCUIT_LABELS = new Set([
  '',
  'غير محدد',
  'الدائرة المختصة',
  'دائرة الاستئناف',
  'دائرة النقض',
  'غرفة المشورة / النيابة',
  'الدائرة الجنائية / المدنية'
]);

const GENERIC_COURT_LABELS = new Set(['', 'غير محدد']);

/**
 * استخراج رقم الدائرة القضائية من النص أو الحقل المسجل فعلياً
 */
function extractCircuitNumber(value?: string): string {
  if (!value) return '';
  const match = value.match(/[0-9\u0660-\u0669]+/);
  return match ? match[0] : '';
}

/**
 * دالة بناء نص منسق واحترافي لبيانات القضية لمشاركته أو نسخه
 * يتضمن: رقم القضية، المحكمة، الدائرة، رقم الدائرة، الأطراف وصفاتهم، موضوع القضية، وآخر جلستين
 */
export function buildCaseShareText(localCase: Case, caseSessions: HearingSession[] = []): string {
  const sections: string[] = [];
  const effStage = getEffectiveStageInfo(localCase);

  // 1. رقم القضية
  const headerLines: string[] = [];
  let caseNum = '';
  if (localCase.caseNumberFirstInstance) {
    caseNum = localCase.caseYearFirstInstance
      ? `${localCase.caseNumberFirstInstance} لسنة ${localCase.caseYearFirstInstance}`
      : localCase.caseNumberFirstInstance;
  } else if (localCase.caseNumberSecondInstance) {
    caseNum = localCase.caseYearSecondInstance
      ? `${localCase.caseNumberSecondInstance} لسنة ${localCase.caseYearSecondInstance}`
      : localCase.caseNumberSecondInstance;
  } else if (localCase.cassationNumber) {
    caseNum = localCase.cassationYear
      ? `${localCase.cassationNumber} لسنة ${localCase.cassationYear}`
      : localCase.cassationNumber;
  } else if (localCase.isInvestigationActive && localCase.investigationNumber) {
    caseNum = localCase.investigationYear
      ? `${localCase.investigationNumber} لسنة ${localCase.investigationYear}`
      : localCase.investigationNumber;
  }

  if (caseNum && caseNum.trim()) {
    headerLines.push(`رقم القضية: ${caseNum.trim()}`);
  }

  // 2. المحكمة والدائرة ورقم الدائرة
  const courtCandidates = [
    localCase.court,
    effStage.isCassation ? localCase.courtCassation : undefined,
    effStage.isAppeal ? localCase.courtSecondInstance : undefined,
    localCase.courtFirstInstance,
    localCase.courtSecondInstance,
    localCase.courtCassation,
    effStage.court
  ];
  const courtName = (
    courtCandidates.find(v => typeof v === 'string' && !GENERIC_COURT_LABELS.has(v.trim())) || ''
  ).trim();
  if (courtName) {
    headerLines.push(`المحكمة: ${courtName}`);
  }

  const stageCircuit = effStage.isCassation
    ? localCase.circuitCassation
    : effStage.isAppeal
    ? localCase.circuitSecondInstance
    : effStage.isInvestigation
    ? undefined
    : localCase.circuitFirstInstance;

  const circuitCandidates: string[] = [
    stageCircuit,
    localCase.circuit,
    localCase.nextHearingCircuit,
    localCase.circuitCassation,
    localCase.circuitSecondInstance,
    localCase.circuitFirstInstance,
  ]
    .map(v => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);

  const sortedSessionsDesc = [...(caseSessions || [])]
    .filter(s => s && typeof s.circuit === 'string' && s.circuit.trim() !== '')
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  for (const sess of sortedSessionsDesc) {
    const sc = (sess.circuit || '').trim();
    if (sc) circuitCandidates.push(sc);
  }

  const circuitText =
    circuitCandidates.find(c => !GENERIC_CIRCUIT_LABELS.has(c)) ||
    circuitCandidates.find(c => c !== 'غير محدد') ||
    '';

  const explicitCircuitNumber = String(
    (localCase as any).circuitNumber || (localCase as any).circuitNo || ''
  ).trim();
  const circuitNumber =
    explicitCircuitNumber ||
    extractCircuitNumber(circuitText) ||
    circuitCandidates.map(extractCircuitNumber).find(Boolean) ||
    '';

  if (circuitText) {
    headerLines.push(`الدائرة: ${circuitText}`);
  }
  if (circuitNumber) {
    headerLines.push(`رقم الدائرة: ${circuitNumber}`);
  }

  // 3. الأطراف وصفاتهم
  const rawParties: { name: string; role?: string }[] = [];
  if (localCase.clientsList && localCase.clientsList.length > 0) {
    for (const cl of localCase.clientsList) {
      if (cl && cl.name && cl.name.trim()) {
        rawParties.push({
          name: cl.name.trim(),
          role: cl.role && cl.role.trim() ? cl.role.trim() : undefined
        });
      }
    }
  } else if (localCase.clientName && localCase.clientName.trim()) {
    rawParties.push({
      name: localCase.clientName.trim(),
      role: (localCase as any).clientRole && (localCase as any).clientRole.trim() 
        ? (localCase as any).clientRole.trim() 
        : undefined
    });
  }

  if (localCase.opponentsList && localCase.opponentsList.length > 0) {
    for (const opp of localCase.opponentsList) {
      if (opp && opp.name && opp.name.trim()) {
        rawParties.push({
          name: opp.name.trim(),
          role: opp.role && opp.role.trim() ? opp.role.trim() : undefined
        });
      }
    }
  } else if (localCase.opponent && localCase.opponent.name && localCase.opponent.name.trim()) {
    rawParties.push({
      name: localCase.opponent.name.trim(),
      role: localCase.opponent.role && localCase.opponent.role.trim() 
        ? localCase.opponent.role.trim() 
        : undefined
    });
  }

  const uniqueParties: { name: string; role?: string }[] = [];
  const seen = new Set<string>();
  for (const p of rawParties) {
    const key = `${p.name}:::${p.role || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueParties.push(p);
    }
  }

  const partyLines: string[] = [];
  if (uniqueParties.length > 0) {
    partyLines.push('الأطراف:');
    for (const p of uniqueParties) {
      if (p.role) {
        partyLines.push(`- ${p.name} — الصفة: ${p.role}`);
      } else {
        partyLines.push(`- ${p.name}`);
      }
    }
  }

  // تجميع الكتلة العلوية: رقم القضية، المحكمة، الأطراف
  const topBlockLines = [...headerLines];
  if (partyLines.length > 0) {
    topBlockLines.push(...partyLines);
  }
  if (topBlockLines.length > 0) {
    sections.push(topBlockLines.join('\n'));
  }

  // 4. موضوع القضية
  const subjectStr = (localCase.subject || (localCase as any).caseSubject || '').trim();
  if (subjectStr) {
    sections.push(`موضوع القضية: ${subjectStr}`);
  }

  // 5. آخر جلستين
  interface SessionItemForShare {
    date?: string;
    decision?: string;
    whatHappened?: string;
    decisionOrAction?: string;
    sessionType?: string;
  }

  const validSessions: SessionItemForShare[] = (caseSessions || [])
    .filter(s => localCase.isInvestigationActive || !isExplicitDetentionSessionRecord(s))
    .map(s => {
      let sType = '';
      if ((s as any).sessionType && typeof (s as any).sessionType === 'string') {
        sType = (!localCase.isInvestigationActive && (s as any).sessionType === 'جلسة تجديد حبس') ? 'جلسة محكمة' : (s as any).sessionType;
      } else if (localCase.isInvestigationActive && s.isDetentionRenewal) {
        sType = 'تجديد حبس احتياطي';
      } else if (s.isExpertSession) {
        sType = 'جلسة خبراء';
      }
      return {
        date: s.date,
        decision: s.decision,
        whatHappened: s.whatHappened,
        decisionOrAction: (s as any).decisionOrAction,
        sessionType: sType || undefined
      };
    })
    .filter(s => s && (s.date || s.decision || s.whatHappened || s.decisionOrAction));

  if (localCase.isInvestigationActive && localCase.detentionRenewals && localCase.detentionRenewals.length > 0) {
    for (const ren of localCase.detentionRenewals) {
      const renDate = ren.renewalDate || ren.date;
      if (renDate && !validSessions.some(s => s.date === renDate)) {
        validSessions.push({
          date: renDate,
          decision: ren.decision,
          sessionType: 'تجديد حبس احتياطي'
        });
      }
    }
  }

  validSessions.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  if (validSessions.length > 0) {
    const lastTwo = validSessions.slice(-2);
    const arabicNums = ['١', '٢'];
    const sessionBlocks: string[] = [];

    lastTwo.forEach((sess, idx) => {
      const num = arabicNums[idx] || (idx + 1);
      const sLines: string[] = [];
      if (sess.date && sess.date.trim()) {
        sLines.push(`${num}- تاريخ الجلسة: ${sess.date.trim()}`);
      }

      if (sess.sessionType && sess.sessionType.trim()) {
        sLines.push(`نوع الجلسة: ${sess.sessionType.trim()}`);
      }

      const decision = sess.decision?.trim() || sess.decisionOrAction?.trim() || sess.whatHappened?.trim();
      if (decision) {
        sLines.push(`القرار: ${decision}`);
      }

      if (sLines.length > 0) {
        sessionBlocks.push(sLines.join('\n'));
      }
    });

    if (sessionBlocks.length > 0) {
      sections.push(`آخر جلستين:\n${sessionBlocks.join('\n\n')}`);
    }
  }

  return sections.join('\n\n');
}
