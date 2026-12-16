import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { auth } from '../services/firebase';
import { User } from '../types';

export interface PasswordVerificationResult {
  verified: boolean;
  error?: string;
  method?: string;
}

/**
 * Verifies the current user's password genuinely via Firebase Authentication
 * (when a Firebase password credential is active) and server-side live Firestore lookup.
 * Never logs, caches, or exposes passwords.
 */
export async function verifyCurrentUserPassword(
  currentUser: User | null | undefined,
  enteredPassword: string
): Promise<PasswordVerificationResult> {
  const password = String(enteredPassword || '');
  if (!currentUser || !currentUser.id) {
    return {
      verified: false,
      error: 'لا يوجد مستخدم مسجل حالياً للتحقق من هويته.',
    };
  }
  if (!password.trim()) {
    return {
      verified: false,
      error: 'يرجى إدخال كلمة المرور للمتابعة.',
    };
  }

  let firebaseIdToken = '';
  const fbUser = auth?.currentUser;
  const hasPasswordProvider = !!fbUser?.providerData?.some((p) => p.providerId === 'password');

  if (fbUser && hasPasswordProvider && fbUser.email) {
    try {
      const credential = EmailAuthProvider.credential(fbUser.email, password.trim());
      const reauthRes = await reauthenticateWithCredential(fbUser, credential);
      firebaseIdToken = await reauthRes.user.getIdToken(true);
    } catch (err: any) {
      const code = String(err?.code || '');
      if (
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials'
      ) {
        return {
          verified: false,
          error: 'كلمة المرور غير صحيحة وفق مصادقة Firebase Authentication.',
        };
      }
      if (code === 'auth/too-many-requests') {
        return {
          verified: false,
          error: 'تم حظر المحاولات مؤقتاً لكثرة المحاولات الخاطئة. يرجى المحاولة بعد قليل.',
        };
      }
      // Fall through to server-side verification if provider state mismatched
    }
  }

  try {
    const response = await fetch('/api/auth/verify-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        userId: currentUser.id,
        enteredPassword: password,
        firebaseIdToken: firebaseIdToken || undefined,
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.verified) {
      return {
        verified: false,
        error: payload?.error || 'كلمة المرور غير صحيحة أو فشل التحقق الآمن من الهوية.',
      };
    }

    return {
      verified: true,
      method: payload?.method || 'firebase_verified',
    };
  } catch {
    return {
      verified: false,
      error: 'تعذر الاتصال بخادم التحقق الآمن. يرجى التحقق من الاتصال بالشبكة والمحاولة مرة أخرى.',
    };
  }
}
