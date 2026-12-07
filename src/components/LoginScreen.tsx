import React, { useState } from 'react';
import { ShieldCheck, Lock, LogIn } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const LoginScreen: React.FC = () => {
  const { signInWithGoogle, loading, authError } = useAuth();
  const [logoError, setLogoError] = useState(false);
  const [heroError, setHeroError] = useState(false);

  return (
    <div className="min-h-screen bg-white flex flex-col lg:flex-row">
      <div className="flex-1 flex flex-col justify-between p-8 sm:p-12 lg:p-16 max-w-2xl mx-auto w-full">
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

        <div className="my-12">
          <p className="text-xs font-medium text-blue-700 mb-3">
            Sistema Interno de Gestão Empresarial
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight">
            Centralize vendas, produção gráfica, stock e finanças num único painel.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-600 leading-relaxed max-w-lg">
            Plataforma exclusiva da NELLP CHUZUAY – GRÁFICA &amp; PUBLICIDADE para orçamentos,
            controlo de encomendas, reservas de materiais, caixa diário e relatórios em Metical (MZN).
          </p>

          {authError && (
            <div className="mt-6 p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {authError}
            </div>
          )}

          <div className="mt-8">
            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={loading}
              className="inline-flex items-center justify-center gap-3 px-6 py-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium text-sm transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              <LogIn className="w-4 h-4" />
              {loading ? 'A autenticar...' : 'Entrar com Conta Google Corporativa'}
            </button>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-600">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <span>Acesso restrito a colaboradores autorizados e convidados pelo Administrador.</span>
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
