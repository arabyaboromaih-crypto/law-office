import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ShieldAlert, Lock, Eye, EyeOff, Trash2, X, Loader2, AlertCircle } from 'lucide-react';
import { HearingSession, User } from '../types';
import { verifyCurrentUserPassword } from '../utils/sessionAuth';
import { useBackHandler } from '../utils/navigationManager';
import { formatSessionTimeDisplay } from '../utils/hearingSync';

interface DeleteSessionPasswordModalProps {
  isOpen: boolean;
  session: HearingSession | null;
  currentUser?: User | null;
  sessionSummaryLabel?: string;
  onClose: () => void;
  onConfirmDelete: () => Promise<void> | void;
}

export const DeleteSessionPasswordModal: React.FC<DeleteSessionPasswordModalProps> = ({
  isOpen,
  session,
  currentUser,
  sessionSummaryLabel,
  onClose,
  onConfirmDelete,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useBackHandler(isOpen, () => {
    if (!isVerifying) onClose();
  });

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setShowPassword(false);
      setErrorMsg('');
      setIsVerifying(false);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen, session?.id]);

  if (!isOpen) return null;

  const displayLabel =
    sessionSummaryLabel ||
    (session
      ? `${session.sessionType || 'جلسة'} - ${session.date || ''}${session.time ? ` (${formatSessionTimeDisplay(session.time)})` : ''}${session.clientName ? ` • ${session.clientName}` : ''}`
      : 'الجلسة المحددة');

  const handleVerifyAndDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifying) return;
    setErrorMsg('');

    if (!password.trim()) {
      setErrorMsg('يرجى إدخال كلمة مرور المستخدم الحالي لتأكيد الحذف النهائي.');
      return;
    }

    setIsVerifying(true);
    try {
      const check = await verifyCurrentUserPassword(currentUser, password);
      if (!check.verified) {
        setErrorMsg(check.error || 'كلمة المرور غير صحيحة.');
        setIsVerifying(false);
        return;
      }

      await onConfirmDelete();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'حدث خطأ أثناء حذف الجلسة من قاعدة البيانات السحابية. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsVerifying(false);
    }
  };

  return createPortal(
    <div
      className="modal-backdrop fixed inset-0 bg-slate-950/80 backdrop-blur-xs z-[140] flex items-center justify-center p-3 sm:p-4 animate-fadeIn"
      dir="rtl"
    >
      <div className="re-dark-panel bg-[#0A1628] border-2 border-rose-500/60 rounded-2xl sm:rounded-3xl shadow-[0_24px_60px_rgba(0,0,0,0.85)] w-full max-w-md overflow-hidden text-slate-100 animate-scaleUp">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-rose-500/30 bg-gradient-to-l from-rose-950/70 via-[#0F1F38] to-[#0A1628] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/50 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-white truncate">
                تأكيد الحذف النهائي للجلسة
              </h3>
              <p className="text-[11px] text-rose-300 font-bold truncate">
                مطلوب التحقق من كلمة المرور عبر النظام السحابي
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !isVerifying && onClose()}
            disabled={isVerifying}
            className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-all cursor-pointer disabled:opacity-50 shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleVerifyAndDelete} className="p-4 sm:p-5 space-y-4">
          <div className="bg-rose-950/35 border border-rose-500/35 rounded-2xl p-3.5 space-y-1.5">
            <p className="text-xs sm:text-sm font-black text-rose-200 leading-relaxed">
              سيتم حذف هذه الجلسة نهائياً من قاعدة البيانات السحابية وإزالة ارتباطها من الأجندة وملف القضية على جميع الأجهزة (دون المساس ببيانات القضية أو مستنداتها).
            </p>
            <div className="text-[11px] sm:text-xs font-bold text-amber-300 bg-slate-900/70 border border-slate-700/80 rounded-xl px-3 py-2 break-words">
              {displayLabel}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-700/80 rounded-2xl p-3 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-400 font-bold">المستخدم الحالي:</span>
            <span className="font-black text-white truncate">
              {currentUser?.fullName || currentUser?.username || 'غير محدد'}
            </span>
          </div>

          <div>
            <label className="block text-xs sm:text-sm font-black text-amber-300 mb-1.5 flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>أدخل كلمة المرور للتأكيد والحذف النهائي</span>
            </label>
            <div className="relative flex items-center">
              <input
                ref={inputRef}
                id="delete-session-password"
                name="delete-session-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                autoComplete="current-password"
                placeholder="أدخل كلمة مرور حسابك..."
                disabled={isVerifying}
                className="w-full px-3.5 py-2.5 pl-10 bg-[#0D1B30] border-2 border-slate-600 focus:border-rose-400 rounded-xl text-sm font-bold text-white placeholder:text-slate-400 outline-none transition-all disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                tabIndex={-1}
                className="absolute left-2.5 p-1.5 text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
                title={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="bg-rose-500/15 border border-rose-400/50 text-rose-200 rounded-xl px-3 py-2.5 text-xs font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={isVerifying || !password.trim()}
              className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-900/50 disabled:text-rose-300/60 text-white font-black text-xs sm:text-sm py-2.5 sm:py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg border border-rose-400/50 transition-all cursor-pointer disabled:cursor-not-allowed"
            >
              {isVerifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ التحقق والحذف...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>تأكيد الحذف النهائي</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isVerifying}
              className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-200 font-extrabold text-xs sm:text-sm py-2.5 sm:py-3 px-4 rounded-xl border border-slate-600 transition-all cursor-pointer disabled:opacity-50"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
