import React, { useState } from 'react';
import { ShieldCheck, Lock, UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const LoginScreen: React.FC = () => {
  const { needsAdminSetup, authSubmitting, authError, signInWithGoogle, clearAuthError } =
    useAuth();

  const [logoError, setLogoError] = useState(false);
  const [heroError, setHeroError] = useState(false);

  const handleGoogleLogin = async () => {
    clearAuthError();
    await signInWithGoogle();
  };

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

        <div className="my-10">
          <p className="text-xs font-medium text-blue-700 mb-2">
            {needsAdminSetup
              ? 'Configuração Inicial — Primeiro Acesso'
              : 'Sistema Interno de Gestão Empresarial'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-tight">
            {needsAdminSetup
              ? 'Registar o Administrador Único com Google'
              : 'Aceda ao painel operacional da Nellp Chuzuay'}
          </h1>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-lg">
            {needsAdminSetup
              ? 'A primeira Conta Google a iniciar sessão será registada como o único Administrador do sistema. Depois de entrar, poderá cadastrar as Contas Google dos restantes colaboradores.'
              : 'Entre com a sua Conta Google autorizada. Apenas o Administrador único e os colaboradores cadastrados por ele têm acesso ao sistema.'}
          </p>

          {needsAdminSetup && (
            <div className="mt-5 p-4 rounded-xl border border-blue-200 bg-blue-50/70 flex items-start gap-3 max-w-md">
              <UserCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p className="text-xs text-blue-900 leading-relaxed">
                O sistema ainda não possui Administrador. Utilize a Conta Google principal da
                empresa para assumir a administração única.
              </p>
            </div>
          )}

          {authError && (
            <div className="mt-5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs sm:text-sm text-red-800 max-w-md">
              {authError}
            </div>
          )}

          <div className="mt-7 max-w-md">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={authSubmitting}
              className="w-full inline-flex items-center justify-center gap-3 px-6 py-3.5 rounded-lg bg-white border border-slate-300 hover:border-blue-700 hover:bg-slate-50 text-slate-900 font-medium text-sm shadow-xs transition-colors disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              {authSubmitting
                ? 'A autenticar com a Google...'
                : needsAdminSetup
                  ? 'Entrar com Google como Administrador Único'
                  : 'Entrar com Conta Google'}
            </button>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-600">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <span>
                Autenticação exclusiva por Conta Google autorizada pelo Administrador único da
                empresa.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <span>Auditoria completa de operações, reservas atómicas de stock e caixa diário.</span>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          NELLP CHUZUAY – GRÁFICA &amp; PUBLICIDADE · Uso Interno Exclusivo · Fuso Horário
          Africa/Maputo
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
                Impressão digital, recorte de vinil, acrílico, LED, brindes e gestão comercial
                integrada.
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
