import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch, setMemoryToken } from '../lib/api';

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
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasRole: (roles: AppRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [company, setCompany] = useState<CompanyInfo | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadSessionProfile = useCallback(async (user: User) => {
    try {
      setAuthError(null);
      const token = await user.getIdToken(true);
      setMemoryToken(token);
      const [meRes, compRes] = await Promise.all([
        apiFetch<{ profile: StaffProfile; unreadNotifications: number }>('/api/me'),
        apiFetch<CompanyInfo | null>('/api/company'),
      ]);
      setProfile(meRes.profile);
      setUnreadNotifications(meRes.unreadNotifications);
      setCompany(compRes);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha na autenticação.';
      setAuthError(msg);
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await loadSessionProfile(user);
      } else {
        setMemoryToken(null);
        setProfile(null);
        setUnreadNotifications(0);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [loadSessionProfile]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    setLoading(true);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      await loadSessionProfile(result.user);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Não foi possível iniciar sessão.';
      setAuthError(msg);
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
    setMemoryToken(null);
    setProfile(null);
    setAuthError(null);
  };

  const refreshProfile = async () => {
    if (auth.currentUser) {
      await loadSessionProfile(auth.currentUser);
    }
  };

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
        loading,
        authError,
        signInWithGoogle,
        signOut,
        refreshProfile,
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
