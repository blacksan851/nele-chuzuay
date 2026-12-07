# NELLIP CHUZURY – Sistema de Gestão Empresarial

Sistema interno exclusivo de gestão empresarial desenvolvido para a **NELLIP CHUZURY – GRÁFICA & PUBLICIDADE** (Maputo, Moçambique · Moeda: MZN · Fuso horário: `Africa/Maputo`).

## Arquitectura

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Recharts, React Hook Form + Zod, jsPDF + AutoTable, XLSX.
- **Backend**: Express + TypeScript (`server.ts`), Drizzle ORM + `pg` Pool (Cloud SQL PostgreSQL), Firebase Admin Auth.
- **Autenticação**: Google Sign-In corporativo com controlo de acesso por funções (`ADMINISTRADOR`, `GERENTE`, `COMERCIAL`, `DESIGNER`, `PRODUCAO`, `FINANCEIRO`, `ARMAZEM`). Apenas o primeiro utilizador ou colaboradores convidados pelo Administrador podem aceder ao sistema.

## Módulos Implementados

1. **Dashboard Executivo**: Vendas do dia/mês, total recebido, por receber, despesas, lucro estimado, encomendas por fase, alertas de stock e 4 gráficos financeiros/operacionais com filtro por período.
2. **Vendas & Orçamentos**: Orçamentos multi-itens, descontos, conversão transaccional em encomenda, venda directa, catálogo de serviços com fichas técnicas de materiais (BOM), PDF e partilha via WhatsApp.
3. **Clientes**: Cadastro completo com NUIT, contactos, histórico de compras, orçamentos, encomendas, pagamentos e controlo de dívidas.
4. **Encomendas**: Acompanhamento das 13 fases produtivas, histórico de alterações, anexo de ficheiros privados (artes, produção, comprovativos), recibos/facturas PDF e cancelamento com libertação automática de reservas de stock.
5. **Produção Gráfica**: Ordens de produção por área, verificação obrigatória de stock e reserva atómica de materiais, registo de consumo real sem dupla dedução e rentabilidade por encomenda.
6. **Stock & Inventário**: Categorias de gráfica, unidades de medida, stock actual/reservado/disponível, movimentos auditáveis, ajustes e alertas de stock mínimo.
7. **Compras & Fornecedores**: Registo de fornecedores, compras com entrada automática no stock após confirmação de recepção e pagamentos a fornecedores.
8. **Financeiro & Caixa**: Abertura e fecho de caixa diário, recebimentos parciais/totais, despesas por categoria, contas a receber/pagar e resultado operacional.
9. **Relatórios**: 11 relatórios operacionais e financeiros exportáveis para PDF e Excel (`.xlsx`).
10. **Equipa & Auditoria**: Convite de funcionários, gestão de perfis, identidade institucional da empresa e log completo de auditoria.

## Variáveis de Ambiente

Definidas pelo runtime da plataforma (nunca versionar credenciais reais no repositório):
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`
- `APP_URL`, `GEMINI_API_KEY`
