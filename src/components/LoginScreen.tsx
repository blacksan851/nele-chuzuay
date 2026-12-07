import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  LogIn,
  Eye,
  EyeOff,
  UserCheck,
  Mail,
  Phone,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const LoginScreen: React.FC = () => {
  const {
    needsAdminSetup,
    authSubmitting,
    authError,
    loginWithCredentials,
    setupAdmin,
    clearAuthError,
  } = useAuth();

  const [logoError, setLogoError] = useState(false);
  const [heroError, setHeroError] = useState(false);
  const [mode, setMode] = useState<'login' | 'setup'>(needsAdminSetup ? 'setup' : 'login');

  useEffect(() => {
    setMode(needsAdminSetup ? 'setup' : 'login');
  }, [needsAdminSetup]);

  // Campos de Login
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  // Campos de Registo Único de Administrador
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPass, setAdminPass] = useState('');
  const [adminPassConfirm, setAdminPassConfirm] = useState('');
  const [showSetupPass, setShowSetupPass] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!identifier.trim() || !password) {
      setLocalError('Informe o seu email ou telefone e a palavra-passe.');
      return;
    }
    await loginWithCredentials(identifier.trim(), password);
  };

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    if (adminName.trim().length < 2) {
      setLocalError('Informe o nome completo do Administrador.');
      return;
    }
    if (!adminEmail.trim().includes('@')) {
      setLocalError('Informe um endereço de email válido.');
      return;
    }
    if (adminPass.length < 6) {
      setLocalError('A palavra-passe deve ter pelo menos 6 caracteres.');
      return;
    }
    if (adminPass !== adminPassConfirm) {
      setLocalError('As palavras-passe não coincidem.');
      return;
    }

    await setupAdmin({
      fullName: adminName.trim(),
      email: adminEmail.trim(),
      phone: adminPhone.trim(),
      password: adminPass,
    });
  };

  const displayedError = localError || authError;

  return (
    <div className="min-h-screen bg-white flex flex-col lg:flex-row">
      <div className="flex-1 flex flex-col justify-between p-8 sm:p-12 lg:p-14 max-w-2xl mx-auto w-full">
        <div className="flex items-center gap-3">
          {!logoError ? (
            <img
              src="/assets/aistudio/image_6d01074a.png"
              alt="Logotipo Nellp Chuzuay"
              referrerPolicy="no-referrer"
              onError={() => setLogoError(true)}
              className="w-16 h-12 rounded-lg object-contain border border-slate-200 bg-white p-1"
            />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-blue-700 text-white flex items-center justify-center font-display font-bold text-lg">
              NC
            </div>
          )}
          <div>
            <p className="font-display font-bold text-slate-900 tracking-tight text-lg leading-tight">
              NELLP CHUZUAY
            </p>
            <p className="text-xs text-slate-500">Gráfica &amp; Publicidade · Maputo</p>
          </div>
        </div>

        <div className="my-8">
          <p className="text-xs font-medium text-blue-700 mb-2">
            {mode === 'setup'
              ? 'Configuração Inicial da Empresa'
              : 'Sistema Interno de Gestão Empresarial'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-tight">
            {mode === 'setup'
              ? 'Registar o Administrador Único'
              : 'Aceda ao painel operacional da Nellp Chuzuay'}
          </h1>
          <p className="mt-2.5 text-sm text-slate-600 leading-relaxed max-w-lg">
            {mode === 'setup'
              ? 'Este registo cria o único Administrador do sistema. Depois de entrar, poderá cadastrar os restantes colaboradores (designers, comerciais, produção, finanças e armazém) com as respectivas senhas.'
              : 'Entre com o email ou número de telefone e a palavra-passe definidos pelo Administrador.'}
          </p>

          {displayedError && (
            <div className="mt-5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs sm:text-sm text-red-800">
              {displayedError}
            </div>
          )}

          {mode === 'setup' ? (
            <form onSubmit={handleSetupAdmin} className="mt-6 space-y-3.5 max-w-md">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome Completo do Administrador *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="Ex.: Alberto Mateus"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email de Acesso *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="admin@nellpchuzuay.co.mz"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Telefone / Número
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={adminPhone}
                      onChange={(e) => setAdminPhone(e.target.value)}
                      placeholder="+258 84 000 0000"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Palavra-passe *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showSetupPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={adminPass}
                      onChange={(e) => setAdminPass(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full pl-9 pr-9 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSetupPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showSetupPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Confirmar Palavra-passe *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showSetupPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={adminPassConfirm}
                      onChange={(e) => setAdminPassConfirm(e.target.value)}
                      placeholder="Repita a senha"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium text-sm transition-colors disabled:opacity-60 cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                {authSubmitting ? 'A criar Administrador...' : 'Criar Administrador Único e Entrar'}
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    clearAuthError();
                    setMode('login');
                  }}
                  className="text-xs text-slate-500 hover:text-blue-700 underline cursor-pointer"
                >
                  Já tem conta? Ir para Login
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="mt-6 space-y-4 max-w-md">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email ou Número de Telefone *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="email@empresa.co.mz ou 84 000 0000"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Palavra-passe *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showLoginPass ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Introduza a sua palavra-passe"
                    className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium text-sm transition-colors disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                <LogIn className="w-4 h-4" />
                {authSubmitting ? 'A autenticar...' : 'Entrar no Sistema'}
              </button>

              {needsAdminSetup && (
                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError(null);
                      clearAuthError();
                      setMode('setup');
                    }}
                    className="text-xs text-blue-700 hover:underline font-medium cursor-pointer"
                  >
                    Primeiro acesso da empresa? Registar Administrador Único
                  </button>
                </div>
              )}
            </form>
          )}

          <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-600">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <span>
                Acesso directo por email ou telefone e senha, gerido pelo Administrador único da empresa.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <span>Auditoria completa de operações, reservas atómicas de stock e caixa diário.</span>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          NELLP CHUZUAY – GRÁFICA &amp; PUBLICIDADE · Uso Interno Exclusivo · Fuso Horário Africa/Maputo
        </p>
      </div>

      <div className="hidden lg:block lg:w-1/2 relative bg-slate-100 border-l border-slate-200">
        {!heroError ? (
          <img
            src="/src/assets/images/grafica_login_hero_1796480868597.jpg"
            alt="Estúdio de Produção Gráfica Nellp Chuzuay"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-blue-950 flex items-center justify-center p-12 text-white">
            <div className="max-w-md">
              <h2 className="font-display text-2xl font-bold">Produção Gráfica de Alta Precisão</h2>
              <p className="mt-2 text-blue-200 text-sm">
                Impressão digital, recorte de vinil, acrílico, LED, brindes e gestão comercial integrada.
              </p>
            </div>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent flex items-end p-12">
          <div className="text-white max-w-md">
            <p className="text-xs font-medium text-blue-200 mb-1">
              Operações Integradas · Moçambique (MZN)
            </p>
            <p className="font-display text-xl font-semibold">
              Controlo rigoroso desde o orçamento até à entrega final.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
