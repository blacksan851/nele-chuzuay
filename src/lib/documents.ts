import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { CompanyInfo } from '../contexts/AuthContext';
import { formatDatePT, formatMZN, formatNumber } from './format';

const BLUE_PRIMARY: [number, number, number] = [29, 78, 216]; // #1D4ED8
const SLATE_DARK: [number, number, number] = [15, 23, 42];
const SLATE_MUTED: [number, number, number] = [100, 116, 139];
const DEFAULT_LOGO_URL = '/assets/aistudio/image_6d01074a.png';

interface LoadedLogo {
  dataUrl: string;
  aspect: number;
}

const logoCache = new Map<string, LoadedLogo>();

async function loadLogoImage(logoUrl?: string | null): Promise<LoadedLogo | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  const src = logoUrl || DEFAULT_LOGO_URL;
  const cached = logoCache.get(src);
  if (cached) return cached;

  const tryLoad = (url: string): Promise<LoadedLogo | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || 300;
          canvas.height = img.naturalHeight || 200;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const entry: LoadedLogo = {
            dataUrl: canvas.toDataURL('image/png'),
            aspect: canvas.width / Math.max(1, canvas.height),
          };
          resolve(entry);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });

  let loaded = await tryLoad(src);
  if (!loaded && src !== DEFAULT_LOGO_URL) {
    loaded = await tryLoad(DEFAULT_LOGO_URL);
  }
  if (loaded) {
    logoCache.set(src, loaded);
  }
  return loaded;
}

function drawCorporateHeader(
  doc: jsPDF,
  company: CompanyInfo | null,
  docTitle: string,
  docCode: string,
  logo: LoadedLogo | null
) {
  doc.setFillColor(...BLUE_PRIMARY);
  doc.rect(0, 0, 210, 4, 'F');

  let textX = 14;
  if (logo) {
    const logoH = 16;
    const logoW = Math.min(28, logoH * logo.aspect);
    doc.addImage(logo.dataUrl, 'PNG', 14, 9, logoW, logoH);
    textX = 14 + logoW + 4;
  }

  const maxCompanyWidth = Math.max(60, 132 - textX);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(logo ? 13 : 16);
  doc.setTextColor(...BLUE_PRIMARY);
  doc.text(company?.name || 'NELLP CHUZUAY – GRÁFICA & PUBLICIDADE', textX, 16, {
    maxWidth: maxCompanyWidth,
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_MUTED);
  const details = [
    company?.address || 'Maputo, Moçambique',
    company?.nuit ? `NUIT: ${company.nuit}` : null,
    company?.phone ? `Tel: ${company.phone}` : null,
    company?.email ? `Email: ${company.email}` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');
  doc.text(details, textX, 23, { maxWidth: maxCompanyWidth });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(...SLATE_DARK);
  doc.text(docTitle, 196, 17, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...BLUE_PRIMARY);
  doc.text(docCode, 196, 23, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.line(14, 30, 196, 30);
}

function drawFooter(doc: jsPDF, company: CompanyInfo | null) {
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, 280, 196, 280);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(
      `${company?.shortName || 'NELLP CHUZUAY'} · Documento processado internamente · Moeda: MZN`,
      14,
      286
    );
    doc.text(`Página ${i} de ${pageCount}`, 196, 286, { align: 'right' });
  }
}

export interface PrintableCustomer {
  name: string;
  company?: string | null;
  phone?: string | null;
  nuit?: string | null;
  address?: string | null;
  email?: string | null;
}

export interface PrintableLineItem {
  description: string;
  dimensions?: string | null;
  quantity: number;
  unitPrice: number;
  discount: number;
  totalPrice: number;
}

export async function generateQuotationPDF(params: {
  company: CompanyInfo | null;
  code: string;
  issueDate: string;
  validUntil: string;
  deliveryDeadline?: string | null;
  paymentTerms?: string | null;
  pricingTier?: string | null;
  includeDesign?: boolean;
  designFee?: number;
  notes?: string | null;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  customer: PrintableCustomer | null;
  items: PrintableLineItem[];
}) {
  const doc = new jsPDF();
  const logo = await loadLogoImage(params.company?.logoUrl);
  drawCorporateHeader(doc, params.company, 'ORÇAMENTO', params.code, logo);

  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_DARK);
  doc.setFont('helvetica', 'bold');
  doc.text('CLIENTE:', 14, 38);
  doc.setFont('helvetica', 'normal');
  doc.text(params.customer?.name || 'Cliente', 14, 43);
  if (params.customer?.company) doc.text(params.customer.company, 14, 48);
  if (params.customer?.nuit) doc.text(`NUIT: ${params.customer.nuit}`, 14, 53);
  if (params.customer?.phone) doc.text(`Tel: ${params.customer.phone}`, 14, 58);

  doc.setFont('helvetica', 'bold');
  doc.text('DETALHES DO ORÇAMENTO:', 130, 38);
  doc.setFont('helvetica', 'normal');
  doc.text(`Data de Emissão: ${formatDatePT(params.issueDate)}`, 130, 43);
  doc.text(`Validade: ${formatDatePT(params.validUntil)}`, 130, 48);
  doc.text(
    `Tabela: ${params.pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}`,
    130,
    53
  );
  if (params.deliveryDeadline) {
    doc.text(`Prazo de Entrega: ${formatDatePT(params.deliveryDeadline)}`, 130, 58);
  }

  autoTable(doc, {
    startY: 67,
    head: [['Descrição do Serviço', 'Dimensões', 'Qtd', 'Preço Unit.', 'Desconto', 'Total']],
    body: params.items.map((item) => [
      item.description,
      item.dimensions || '—',
      formatNumber(item.quantity),
      formatMZN(item.unitPrice),
      formatMZN(item.discount),
      formatMZN(item.totalPrice),
    ]),
    headStyles: { fillColor: BLUE_PRIMARY, textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: SLATE_DARK },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
  const appliedDesign = params.includeDesign && (params.designFee || 0) > 0 ? params.designFee || 0 : 0;
  let cursorY = finalY + 10;

  doc.setFontSize(9.5);
  doc.text(`Subtotal Serviços: ${formatMZN(params.subtotal)}`, 196, cursorY, { align: 'right' });
  cursorY += 6;

  if (appliedDesign > 0) {
    doc.text(`Taxa de Design: ${formatMZN(appliedDesign)}`, 196, cursorY, { align: 'right' });
    cursorY += 6;
  }

  doc.text(`Desconto Global: ${formatMZN(params.discountAmount)}`, 196, cursorY, {
    align: 'right',
  });
  cursorY += 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...BLUE_PRIMARY);
  doc.text(`TOTAL GERAL: ${formatMZN(params.totalAmount)}`, 196, cursorY, { align: 'right' });

  cursorY += 10;
  doc.setTextColor(...SLATE_DARK);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Condições de Pagamento:', 14, cursorY);
  doc.setFont('helvetica', 'normal');
  doc.text(params.paymentTerms || '50% na adjudicação, 50% na entrega', 14, cursorY + 5);

  if (params.notes) {
    doc.setFont('helvetica', 'bold');
    doc.text('Observações:', 14, cursorY + 13);
    doc.setFont('helvetica', 'normal');
    doc.text(params.notes, 14, cursorY + 18, { maxWidth: 180 });
  }

  drawFooter(doc, params.company);
  doc.save(`${params.code}_Orcamento_NellpChuzuay.pdf`);
}

export interface PrintableInvoicePayment {
  receiptNumber: string;
  paymentDate: string;
  method: string;
  paymentType: string;
  amount: number;
  reference?: string | null;
}

export async function generateInvoicePDF(params: {
  company: CompanyInfo | null;
  code: string;
  entryDate: string;
  deliveryDeadline?: string | null;
  status: string;
  paymentTerms?: string | null;
  pricingTier?: string | null;
  includeDesign?: boolean;
  designFee?: number;
  notes?: string | null;
  responsibleName?: string | null;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  customer: (PrintableCustomer & { code?: string | null }) | null;
  items: PrintableLineItem[];
  payments?: PrintableInvoicePayment[];
}) {
  const doc = new jsPDF();
  const logo = await loadLogoImage(params.company?.logoUrl);
  const due = Math.max(0, params.totalAmount - params.paidAmount);
  const paymentStateLabel =
    due <= 0.01 ? 'LIQUIDADA' : params.paidAmount > 0 ? 'PARCIALMENTE PAGA' : 'PENDENTE';

  // Barra superior azul corporativa
  doc.setFillColor(...BLUE_PRIMARY);
  doc.rect(0, 0, 210, 4, 'F');

  // Cabeçalho da Empresa (Esquerda) com Logotipo da Marca
  let headerTextX = 14;
  if (logo) {
    const logoH = 16;
    const logoW = Math.min(28, logoH * logo.aspect);
    doc.addImage(logo.dataUrl, 'PNG', 14, 9, logoW, logoH);
    headerTextX = 14 + logoW + 4;
  }
  const maxCompanyWidth = Math.max(60, 134 - headerTextX);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(logo ? 12.5 : 15);
  doc.setTextColor(...BLUE_PRIMARY);
  doc.text(params.company?.name || 'NELLP CHUZUAY – GRÁFICA & PUBLICIDADE', headerTextX, 15, {
    maxWidth: maxCompanyWidth,
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...SLATE_MUTED);
  const addrLine = [params.company?.address || 'Maputo, Moçambique', params.company?.city]
    .filter(Boolean)
    .join(' · ');
  const contactLine = [
    params.company?.nuit ? `NUIT: ${params.company.nuit}` : null,
    params.company?.phone ? `Tel: ${params.company.phone}` : null,
    params.company?.whatsapp ? `WhatsApp: ${params.company.whatsapp}` : null,
    params.company?.email ? `Email: ${params.company.email}` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');
  doc.text(addrLine, headerTextX, 21.5, { maxWidth: maxCompanyWidth });
  if (contactLine) {
    doc.text(contactLine, headerTextX, 26, { maxWidth: maxCompanyWidth });
  }

  // Caixa de Identificação da Factura (Direita)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(138, 10, 58, 22, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...SLATE_DARK);
  doc.text('FACTURA COMERCIAL', 193, 16, { align: 'right' });

  doc.setFontSize(10);
  doc.setTextColor(...BLUE_PRIMARY);
  doc.text(params.code, 193, 22, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(due <= 0.01 ? 22 : 180, due <= 0.01 ? 163 : 83, due <= 0.01 ? 74 : 9);
  doc.text(`PAGAMENTO: ${paymentStateLabel}`, 193, 28, { align: 'right' });

  // Caixas Estruturadas: Dados do Cliente & Dados da Operação
  const boxTopY = 36;
  const boxHeight = 32;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, boxTopY, 98, boxHeight, 2, 2, 'S');
  doc.roundedRect(116, boxTopY, 80, boxHeight, 2, 2, 'S');

  // Coluna Esquerda: Facturado A
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('FACTURADO A', 18, boxTopY + 5.5);

  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_DARK);
  const custTitle = [
    params.customer?.name || 'Cliente',
    params.customer?.code ? `(${params.customer.code})` : null,
  ]
    .filter(Boolean)
    .join(' ');
  doc.text(custTitle, 18, boxTopY + 11, { maxWidth: 90 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  let custY = boxTopY + 16;
  if (params.customer?.company) {
    doc.text(params.customer.company, 18, custY, { maxWidth: 90 });
    custY += 4.3;
  }
  const custLine2 = [
    params.customer?.nuit ? `NUIT: ${params.customer.nuit}` : null,
    params.customer?.phone ? `Tel: ${params.customer.phone}` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');
  if (custLine2) {
    doc.text(custLine2, 18, custY, { maxWidth: 90 });
    custY += 4.3;
  }
  const custLine3 = [params.customer?.email, params.customer?.address].filter(Boolean).join(' · ');
  if (custLine3) {
    doc.text(custLine3, 18, custY, { maxWidth: 90 });
  }

  // Coluna Direita: Detalhes do Documento
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('DETALHES DA OPERAÇÃO', 120, boxTopY + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...SLATE_DARK);
  doc.text(`Data de Emissão: ${formatDatePT(params.entryDate)}`, 120, boxTopY + 11);
  doc.text(
    `Entrega Prevista: ${params.deliveryDeadline ? formatDatePT(params.deliveryDeadline) : 'Imediata / A combinar'}`,
    120,
    boxTopY + 15.5
  );
  doc.text(
    `Tabela Aplicada: ${params.pricingTier === 'REVENDEDOR' ? 'Revendedor' : 'Cliente Final'}`,
    120,
    boxTopY + 20
  );
  doc.text(`Estado do Pedido: ${params.status}`, 120, boxTopY + 24.5);
  if (params.responsibleName) {
    doc.text(`Atendido por: ${params.responsibleName}`, 120, boxTopY + 29);
  }

  // Tabela Numerada de Itens / Serviços
  autoTable(doc, {
    startY: boxTopY + boxHeight + 6,
    head: [['#', 'Descrição do Serviço / Produto', 'Dimensões', 'Qtd / m²', 'Preço Unit.', 'Desconto', 'Total']],
    body: params.items.map((item, idx) => [
      String(idx + 1),
      item.description,
      item.dimensions || '—',
      formatNumber(item.quantity),
      formatMZN(item.unitPrice),
      formatMZN(item.discount),
      formatMZN(item.totalPrice),
    ]),
    headStyles: { fillColor: BLUE_PRIMARY, textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.3, textColor: SLATE_DARK },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      2: { cellWidth: 26 },
      3: { halign: 'right', cellWidth: 18 },
      4: { halign: 'right', cellWidth: 25 },
      5: { halign: 'right', cellWidth: 22 },
      6: { halign: 'right', fontStyle: 'bold', cellWidth: 27 },
    },
  });

  const tableEndY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
  const appliedDesign = params.includeDesign && (params.designFee || 0) > 0 ? params.designFee || 0 : 0;

  let summaryStartY = tableEndY + 8;
  if (summaryStartY > 215) {
    doc.addPage();
    summaryStartY = 20;
  }

  // Caixa Resumo Financeiro (Direita)
  const totalsBoxX = 122;
  const totalsBoxW = 74;
  let totalsH = 38;
  if (appliedDesign > 0) totalsH += 5.5;
  if (params.discountAmount > 0) totalsH += 5.5;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(totalsBoxX, summaryStartY, totalsBoxW, totalsH, 2, 2, 'FD');

  let ty = summaryStartY + 6.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_DARK);
  doc.text('Subtotal Serviços:', totalsBoxX + 4, ty);
  doc.text(formatMZN(params.subtotal), totalsBoxX + totalsBoxW - 4, ty, { align: 'right' });
  ty += 5.5;

  if (appliedDesign > 0) {
    doc.text('Taxa de Design:', totalsBoxX + 4, ty);
    doc.text(formatMZN(appliedDesign), totalsBoxX + totalsBoxW - 4, ty, { align: 'right' });
    ty += 5.5;
  }

  if (params.discountAmount > 0) {
    doc.text('Desconto Global:', totalsBoxX + 4, ty);
    doc.text(`-${formatMZN(params.discountAmount)}`, totalsBoxX + totalsBoxW - 4, ty, {
      align: 'right',
    });
    ty += 5.5;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(totalsBoxX + 4, ty - 1.5, totalsBoxX + totalsBoxW - 4, ty - 1.5);
  ty += 3.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...BLUE_PRIMARY);
  doc.text('TOTAL FACTURA:', totalsBoxX + 4, ty);
  doc.text(formatMZN(params.totalAmount), totalsBoxX + totalsBoxW - 4, ty, { align: 'right' });
  ty += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_DARK);
  doc.text('Valor Pago:', totalsBoxX + 4, ty);
  doc.text(formatMZN(params.paidAmount), totalsBoxX + totalsBoxW - 4, ty, { align: 'right' });
  ty += 5.5;

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(due <= 0.01 ? 22 : 185, due <= 0.01 ? 163 : 28, due <= 0.01 ? 74 : 28);
  doc.text('Saldo em Dívida:', totalsBoxX + 4, ty);
  doc.text(formatMZN(due), totalsBoxX + totalsBoxW - 4, ty, { align: 'right' });

  // Coluna Esquerda: Condições, Observações & Histórico de Pagamentos
  let leftY = summaryStartY + 5;
  doc.setTextColor(...SLATE_DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Condições de Pagamento:', 14, leftY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(params.paymentTerms || 'Liquidação total na entrega / emissão', 14, leftY + 4.5, {
    maxWidth: 102,
  });
  leftY += 12;

  if (params.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('Observações:', 14, leftY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(params.notes, 14, leftY + 4.5, { maxWidth: 102 });
    leftY += 12;
  }

  if (params.payments && params.payments.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('Pagamentos Associados:', 14, leftY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    leftY += 4.5;
    params.payments.slice(0, 5).forEach((p) => {
      doc.text(
        `${p.receiptNumber} · ${formatDatePT(p.paymentDate)} · ${p.method} · ${formatMZN(p.amount)}`,
        14,
        leftY,
        { maxWidth: 102 }
      );
      leftY += 4.2;
    });
  }

  // Assinaturas
  const sigY = Math.max(summaryStartY + totalsH + 18, leftY + 14);
  if (sigY < 266) {
    doc.setDrawColor(148, 163, 184);
    doc.line(14, sigY, 82, sigY);
    doc.line(128, sigY, 196, sigY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_MUTED);
    doc.text('Emitido por / Carimbo Autorizado', 14, sigY + 4.5);
    doc.text('Recebido por / Assinatura do Cliente', 196, sigY + 4.5, { align: 'right' });
  }

  drawFooter(doc, params.company);
  doc.save(`${params.code}_Factura_NellpChuzuay.pdf`);
}

export async function generateReceiptPDF(params: {
  company: CompanyInfo | null;
  receiptNumber: string;
  paymentDate: string;
  amount: number;
  method: string;
  paymentType: string;
  orderCode?: string;
  reference?: string | null;
  notes?: string | null;
  customerName: string;
  isProof?: boolean;
}) {
  const doc = new jsPDF();
  const logo = await loadLogoImage(params.company?.logoUrl);
  const title = params.isProof ? 'COMPROVATIVO DE PAGAMENTO' : 'RECIBO DE PAGAMENTO';
  drawCorporateHeader(doc, params.company, title, params.receiptNumber, logo);

  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 38, 182, 66, 2, 2, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, 38, 182, 66, 2, 2, 'S');

  doc.setFontSize(10);
  doc.setTextColor(...SLATE_DARK);
  doc.setFont('helvetica', 'bold');
  doc.text('Recebemos de:', 20, 48);
  doc.setFont('helvetica', 'normal');
  doc.text(params.customerName || 'Cliente', 60, 48);

  doc.setFont('helvetica', 'bold');
  doc.text('Importância:', 20, 58);
  doc.setFontSize(13);
  doc.setTextColor(...BLUE_PRIMARY);
  doc.text(formatMZN(params.amount), 60, 58);

  doc.setFontSize(10);
  doc.setTextColor(...SLATE_DARK);
  doc.setFont('helvetica', 'bold');
  doc.text('Data de Pagamento:', 20, 68);
  doc.setFont('helvetica', 'normal');
  doc.text(formatDatePT(params.paymentDate), 60, 68);

  doc.setFont('helvetica', 'bold');
  doc.text('Método / Modalidade:', 20, 77);
  doc.setFont('helvetica', 'normal');
  doc.text(`${params.method} (${params.paymentType})`, 60, 77);

  doc.setFont('helvetica', 'bold');
  doc.text('Referente a:', 20, 86);
  doc.setFont('helvetica', 'normal');
  doc.text(
    [params.orderCode ? `Encomenda ${params.orderCode}` : null, params.reference]
      .filter(Boolean)
      .join(' · ') || 'Serviços Gráficos e Publicitários',
    60,
    86
  );

  if (params.notes) {
    doc.setFont('helvetica', 'bold');
    doc.text('Observações:', 20, 95);
    doc.setFont('helvetica', 'normal');
    doc.text(params.notes, 60, 95);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Assinatura Autorizada / Carimbo:', 14, 128);
  doc.line(14, 142, 90, 142);

  drawFooter(doc, params.company);
  doc.save(`${params.receiptNumber}_${params.isProof ? 'Comprovativo' : 'Recibo'}.pdf`);
}

export async function exportReportPDF(params: {
  company: CompanyInfo | null;
  title: string;
  columns: string[];
  rows: (string | number)[][];
  fileName: string;
}) {
  const doc = new jsPDF({ orientation: params.columns.length > 6 ? 'landscape' : 'portrait' });
  const logo = await loadLogoImage(params.company?.logoUrl);
  doc.setFillColor(...BLUE_PRIMARY);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 4, 'F');
  let headerX = 14;
  if (logo) {
    const logoH = 14;
    const logoW = Math.min(24, logoH * logo.aspect);
    doc.addImage(logo.dataUrl, 'PNG', 14, 8, logoW, logoH);
    headerX = 14 + logoW + 4;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(...BLUE_PRIMARY);
  doc.text(params.company?.name || 'NELLP CHUZUAY – GRÁFICA & PUBLICIDADE', headerX, 15);

  doc.setFontSize(11.5);
  doc.setTextColor(...SLATE_DARK);
  doc.text(params.title, headerX, 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_MUTED);
  doc.text(`Gerado em: ${formatDatePT(new Date())}`, headerX, 28);

  autoTable(doc, {
    startY: 36,
    head: [params.columns],
    body: params.rows,
    headStyles: { fillColor: BLUE_PRIMARY, textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: SLATE_DARK },
  });

  doc.save(`${params.fileName}.pdf`);
}

export function exportReportExcel(params: {
  sheetName: string;
  rows: Record<string, unknown>[];
  fileName: string;
}) {
  const ws = XLSX.utils.json_to_sheet(params.rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, params.sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${params.fileName}.xlsx`);
}
