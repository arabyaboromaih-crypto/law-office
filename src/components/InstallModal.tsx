import React, { useState, useEffect } from 'react';
import { X, Smartphone, Laptop, Share2, PlusSquare, Compass, CheckCircle, Info, Download, Copy, Check, ExternalLink } from 'lucide-react';

interface InstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDirectInstall?: () => void;
  hasDirectPrompt: boolean;
}

const SHARED_INSTALL_BASE_URL = 'https://ais-pre-spo6j6y5flwnozqnzo3t3y-446782502231.europe-west2.run.app';

export function getDirectPhoneInstallUrl(): string {
  if (typeof window === 'undefined') return `${SHARED_INSTALL_BASE_URL}/?triggerInstall=true`;
  const host = window.location.hostname;
  if (host.includes('ais-dev-') || host.includes('ais-pre-')) {
    return `${SHARED_INSTALL_BASE_URL}/?triggerInstall=true`;
  }
  return `${window.location.origin}/?triggerInstall=true`;
}

export default function InstallModal({ isOpen, onClose, onDirectInstall, hasDirectPrompt }: InstallModalProps) {
  const [activeTab, setActiveTab] = useState<'ios' | 'android' | 'desktop'>(() => {
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent.toLowerCase();
      if (/iphone|ipad|ipod/.test(ua)) return 'ios';
      if (/android/.test(ua)) return 'android';
    }
    return 'desktop';
  });
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (isOpen && typeof navigator !== 'undefined') {
      const ua = navigator.userAgent.toLowerCase();
      if (/iphone|ipad|ipod/.test(ua)) setActiveTab('ios');
      else if (/android/.test(ua)) setActiveTab('android');
      else setActiveTab('desktop');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  // Detect if app is running inside an iframe
  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const directInstallUrl = getDirectPhoneInstallUrl();
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `رابط التثبيت المباشر لتطبيق مؤسسة رميح للمحاماة والاستشارات القانونية على الهاتف:\n${directInstallUrl}`
  )}`;

  const handleCopyInstallLink = async () => {
    try {
      await navigator.clipboard.writeText(directInstallUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Fallback hidden textarea copy
      const el = document.createElement('textarea');
      el.value = directInstallUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn" dir="rtl">
      <div className="bg-slate-900 border border-slate-800/80 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden relative animate-scaleIn max-h-[92vh] flex flex-col">
        {/* Decorative Top Accent */}
        <div className="h-1.5 w-full bg-gradient-to-l from-amber-500 via-yellow-400 to-amber-600 shrink-0" />

        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 left-4 p-1.5 bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/50 text-slate-400 hover:text-white rounded-xl transition-all cursor-pointer z-10"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Content */}
        <div className="p-6 md:p-7 overflow-y-auto">
          <div className="flex items-center gap-3.5 mb-5">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0 overflow-hidden p-1">
              <img src="/icon-192.png" alt="شعار مؤسسة رميح" className="w-full h-full object-contain rounded-xl" referrerPolicy="no-referrer" />
            </div>
            <div>
              <h3 className="text-base font-black text-white">تثبيت تطبيق مؤسسة رميح للمحاماة</h3>
              <p className="text-xs text-slate-400 mt-1">تثبيت سريع ومباشر على الهاتف أو الكمبيوتر كتطبيق مستقل</p>
            </div>
          </div>

          {/* Direct Phone Install Link Box */}
          <div className="mb-5 bg-slate-950/80 border border-amber-500/25 rounded-2xl p-3.5 space-y-2.5 text-right">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-amber-400 flex items-center gap-1.5">
                <Smartphone className="w-4 h-4" />
                رابط التثبيت المباشر على الهاتف
              </span>
              <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                متوافق مع أندرويد وآيفون
              </span>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-[11px] font-mono text-slate-200 break-all select-all text-left" dir="ltr">
              {directInstallUrl}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyInstallLink}
                className="flex-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs py-2 px-3 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'تم نسخ الرابط بنجاح!' : 'نسخ رابط التثبيت'}</span>
              </button>
              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs py-2 px-3 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-4 h-4" />
                <span>إرسال عبر واتساب</span>
              </a>
            </div>
          </div>

          {/* Iframe detection notice OR Direct Install Option */}
          {isInIframe ? (
            <div className="mb-5 bg-amber-500/10 border border-amber-500/30 p-4 rounded-2xl flex flex-col gap-3 text-right">
              <div className="flex gap-2.5 items-start">
                <Info className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs text-amber-300 font-bold leading-relaxed">
                    افتح رابط التثبيت في متصفح خارجي لتثبيت التطبيق مباشرة على جهازك.
                  </p>
                  <p className="text-[10px] text-slate-300 leading-relaxed mt-1">
                    انقر على الزر أدناه لفتح رابط التثبيت المباشر في متصفح مستقل:
                  </p>
                </div>
              </div>
              <a
                href={directInstallUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onClose()}
                className="w-full bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs py-3 px-4 rounded-xl transition-all duration-150 hover:shadow-lg hover:shadow-amber-500/25 active:scale-95 cursor-pointer flex items-center justify-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                <span>فتح رابط التثبيت المباشر الآن</span>
              </a>
            </div>
          ) : (
            hasDirectPrompt && onDirectInstall && (
              <div className="mb-5 bg-amber-500/10 border border-amber-500/20 p-4 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-4">
                <div className="flex gap-2.5 items-start">
                  <Info className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-200/90 leading-relaxed font-bold">
                    جهازك يدعم التثبيت المباشر بنقرة واحدة! اضغط على تثبيت الآن لحفظ البرنامج على جهازك فوراً.
                  </p>
                </div>
                <button
                  onClick={onDirectInstall}
                  className="w-full md:w-auto shrink-0 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs py-2.5 px-5 rounded-xl transition-all hover:shadow-lg hover:shadow-amber-500/15 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  تثبيت الآن مباشرة
                </button>
              </div>
            )
          )}

          {/* Device Tabs */}
          <div className="flex border-b border-slate-800 mb-5 p-1 bg-slate-950/60 rounded-xl">
            <button
              onClick={() => setActiveTab('desktop')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                activeTab === 'desktop'
                  ? 'bg-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Laptop className="w-4 h-4" />
              الكمبيوتر واللابتوب
            </button>
            <button
              onClick={() => setActiveTab('ios')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                activeTab === 'ios'
                  ? 'bg-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              آيفون وآيباد (iOS)
            </button>
            <button
              onClick={() => setActiveTab('android')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                activeTab === 'android'
                  ? 'bg-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              أندرويد (Android)
            </button>
          </div>

          {/* Instructions panels */}
          <div className="space-y-4">
            {activeTab === 'desktop' && (
              <div className="space-y-3.5">
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">١</span>
                  <p className="text-xs text-slate-300 leading-relaxed font-semibold">
                    انظر إلى شريط العنوان بأعلى المتصفح (بجانب زر المفضلة Star ⭐ أو في الزاوية اليمنى).
                  </p>
                </div>
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">٢</span>
                  <p className="text-xs text-slate-300 leading-relaxed font-semibold">
                    ستجد أيقونة على شكل شاشة صغيرة وبها سهم للأسفل <strong className="text-amber-400">"تثبيت التطبيق" (Install)</strong>، اضغط عليها.
                  </p>
                </div>
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">٣</span>
                  <p className="text-xs text-slate-300 leading-relaxed font-semibold">
                    أو اضغط على زر الخيارات بمتصفحك (الثلاث نقاط الرأسية <span className="font-bold">⋮</span>) ثم اختر <strong className="text-amber-400">تثبيت مؤسسة رميح للمحاماة (Install App)</strong> من القائمة.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'ios' && (
              <div className="space-y-3.5">
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">١</span>
                  <div className="space-y-1">
                    <p className="text-xs text-slate-300 leading-relaxed font-semibold flex items-center gap-1.5">
                      افتح التطبيق عبر متصفح <span className="text-amber-400 font-bold">Safari</span> الافتراضي، ثم اضغط على زر <span className="text-amber-400 font-bold">مشاركة (Share)</span>
                      <Share2 className="w-3.5 h-3.5 text-amber-500" />
                    </p>
                  </div>
                </div>
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">٢</span>
                  <p className="text-xs text-slate-300 leading-relaxed font-semibold flex items-center gap-1.5 flex-wrap">
                    اسحب القائمة لأسفل واختر <strong className="text-amber-400">"إضافة إلى الشاشة الرئيسية" (Add to Home Screen)</strong>
                    <PlusSquare className="w-4 h-4 text-amber-500" />
                  </p>
                </div>
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">٣</span>
                  <p className="text-xs text-slate-300 leading-relaxed font-semibold">
                    اضغط على <strong className="text-amber-400">"إضافة" (Add)</strong> في الزاوية العلوية اليمنى لتأكيد التثبيت بنجاح.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'android' && (
              <div className="space-y-3.5">
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">١</span>
                  <p className="text-xs text-slate-300 leading-relaxed font-semibold flex items-center gap-1.5">
                    افتح متصفح <span className="text-amber-400 font-bold">Chrome</span> واضغط على زر الخيارات (الثلاث نقاط الرأسية <span className="font-bold">⋮</span>).
                  </p>
                </div>
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">٢</span>
                  <p className="text-xs text-slate-300 leading-relaxed font-semibold">
                    اختر <strong className="text-amber-400">"تثبيت التطبيق" (Install app)</strong> أو إضافة إلى الشاشة الرئيسية من القائمة.
                  </p>
                </div>
                <div className="flex gap-3 items-start p-3 bg-slate-950/40 rounded-xl border border-slate-800/40">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xs font-black shrink-0 font-mono">٣</span>
                  <p className="text-xs text-slate-300 leading-relaxed font-semibold flex items-center gap-1">
                    أكد عملية التثبيت بالضغط على <strong className="text-amber-400">تثبيت (Install)</strong> لتجده متاحاً على شاشتك الرئيسية كأي تطبيق رسمي.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-5 bg-slate-950/60 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-amber-500" />
            يدعم التشغيل بدون إنترنت (Offline mode)
          </span>
          <span className="flex items-center gap-1 text-emerald-400 font-bold">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
            متوافق مع الهواتف والكمبيوتر
          </span>
        </div>
      </div>
    </div>
  );
}
