import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch } from '../lib/api';

export type AppRole =
  | 'ADMINISTRADOR'
  | 'GERENTE'
  | 'COMERCIAL'
  | 'DESIGNER'
  | 'PRODUCAO'
  | 'FINANCEIRO'
  | 'ARMAZEM';

export interface StaffProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: AppRole;
  isActive: boolean;
}

export interface CompanyInfo {
  id: number;
  name: string;
  shortName: string;
  nuit: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  city: string;
  currency: string;
  logoUrl: string;
  paymentTermsDefault: string;
  defaultDesignFee: number;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: StaffProfile | null;
  company: CompanyInfo | null;
  unreadNotifications: number;
  needsAdminSetup: boolean;
  loading: boolean;
  authSubmitting: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
  hasRole: (roles: AppRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [company, setCompany] = useState<CompanyInfo | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const checkSetupStatus = useCallback(async () => {
    try {
      const status = await apiFetch<{ needsAdminSetup: boolean }>('/api/auth/status');
      setNeedsAdminSetup(Boolean(status.needsAdminSetup));
    } catch {
      // Silenciado se o servidor ainda estiver a responder ou sem acesso
    }
  }, []);

  const loadAuthenticatedContext = useCallback(async () => {
    const [meRes, compRes] = await Promise.all([
      apiFetch<{ profile: StaffProfile; unreadNotifications: number }>('/api/me'),
      apiFetch<CompanyInfo | null>('/api/company'),
    ]);
    setProfile(meRes.profile);
    setUnreadNotifications(meRes.unreadNotifications);
    setCompany(compRes);
    setNeedsAdminSetup(false);
  }, []);

  useEffect(() => {
    let active = true;
    checkSetupStatus();

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      setFirebaseUser(user);

      if (!user) {
        setProfile(null);
        setCompany(null);
        setUnreadNotifications(0);
        await checkSetupStatus();
        if (active) {
          setLoading(false);
          setAuthSubmitting(false);
        }
        return;
      }

      try {
        await user.getIdToken();
        await loadAuthenticatedContext();
        if (active) {
          setAuthError(null);
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível validar o acesso com esta Conta Google.';
        if (active) {
          setAuthError(msg);
          setProfile(null);
          setCompany(null);
          setUnreadNotifications(0);
        }
        await firebaseSignOut(auth).catch(() => {});
        await checkSetupStatus();
      } finally {
        if (active) {
          setLoading(false);
          setAuthSubmitting(false);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [checkSetupStatus, loadAuthenticatedContext]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      setAuthSubmitting(false);
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError(
          'O navegador bloqueou a janela de início de sessão Google. Permita pop-ups para continuar.'
        );
        return;
      }
      setAuthError(
        err instanceof Error ? err.message : 'Falha ao iniciar sessão com a Conta Google.'
      );
    }
  };

  const signOut = async () => {
    setAuthError(null);
    await firebaseSignOut(auth);
    setProfile(null);
    setCompany(null);
    setUnreadNotifications(0);
    await checkSetupStatus();
  };

  const refreshProfile = async () => {
    if (auth.currentUser) {
      await loadAuthenticatedContext();
    }
  };

  const clearAuthError = () => setAuthError(null);

  const hasRole = (roles: AppRole[]) => {
    if (!profile) return false;
    if (profile.role === 'ADMINISTRADOR') return true;
    return roles.includes(profile.role);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        company,
        unreadNotifications,
        needsAdminSetup,
        loading,
        authSubmitting,
        authError,
        signInWithGoogle,
        signOut,
        refreshProfile,
        clearAuthError,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
