import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, getActiveToken, setMemoryToken } from '../lib/api';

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

export interface SetupAdminInput {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
}

interface AuthContextValue {
  profile: StaffProfile | null;
  company: CompanyInfo | null;
  unreadNotifications: number;
  needsAdminSetup: boolean;
  loading: boolean;
  authSubmitting: boolean;
  authError: string | null;
  loginWithCredentials: (identifier: string, password: string) => Promise<void>;
  setupAdmin: (input: SetupAdminInput) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
  hasRole: (roles: AppRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [company, setCompany] = useState<CompanyInfo | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadAuthenticatedContext = useCallback(async () => {
    const [meRes, compRes] = await Promise.all([
      apiFetch<{ profile: StaffProfile; unreadNotifications: number }>('/api/me'),
      apiFetch<CompanyInfo | null>('/api/company'),
    ]);
    setProfile(meRes.profile);
    setUnreadNotifications(meRes.unreadNotifications);
    setCompany(compRes);
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const status = await apiFetch<{ needsAdminSetup: boolean }>('/api/auth/status');
        if (active) {
          setNeedsAdminSetup(Boolean(status.needsAdminSetup));
        }
      } catch (err: unknown) {
        if (active && err instanceof Error && err.message) {
          setAuthError(err.message);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  const loginWithCredentials = async (identifier: string, password: string) => {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; profile: StaffProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      if (!res || !res.token || !res.profile) {
        throw new Error('Resposta inválida do servidor ao autenticar.');
      }
      setMemoryToken(res.token);
      setProfile(res.profile);
      setNeedsAdminSetup(false);
      await loadAuthenticatedContext();
    } catch (err: unknown) {
      setMemoryToken(null);
      setProfile(null);
      const msg = err instanceof Error ? err.message : 'Não foi possível iniciar sessão.';
      setAuthError(msg);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const setupAdmin = async (input: SetupAdminInput) => {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; profile: StaffProfile }>(
        '/api/auth/setup-admin',
        {
          method: 'POST',
          body: JSON.stringify(input),
        }
      );
      if (!res || !res.token || !res.profile) {
        throw new Error('Resposta inválida do servidor ao criar Administrador.');
      }
      setMemoryToken(res.token);
      setProfile(res.profile);
      setNeedsAdminSetup(false);
      await loadAuthenticatedContext();
    } catch (err: unknown) {
      setMemoryToken(null);
      setProfile(null);
      const msg = err instanceof Error ? err.message : 'Não foi possível criar o Administrador.';
      setAuthError(msg);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const signOut = async () => {
    setMemoryToken(null);
    setProfile(null);
    setCompany(null);
    setUnreadNotifications(0);
    setAuthError(null);
    try {
      const status = await apiFetch<{ needsAdminSetup: boolean }>('/api/auth/status');
      setNeedsAdminSetup(Boolean(status.needsAdminSetup));
    } catch {
      setNeedsAdminSetup(false);
    }
  };

  const refreshProfile = async () => {
    if (getActiveToken()) {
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
        profile,
        company,
        unreadNotifications,
        needsAdminSetup,
        loading,
        authSubmitting,
        authError,
        loginWithCredentials,
        setupAdmin,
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
