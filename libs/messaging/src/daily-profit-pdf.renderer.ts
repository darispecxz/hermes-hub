import PDFDocument from 'pdfkit';
import { DailyProfitReport } from '../../integrations/src/gambarte-report.client';
import { resolve } from 'node:path';

const money = (value: number) => new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
export async function renderDailyProfitPdf(report: DailyProfitReport): Promise<string> {
  const doc = new PDFDocument({ size: 'A4', margin: 38 }); const chunks: Buffer[] = [];
  doc.registerFont('Gambarte', resolve(process.cwd(), 'assets/DejaVuSans.ttf'));
  doc.registerFont('GambarteBold', resolve(process.cwd(), 'assets/DejaVuSans-Bold.ttf'));
  doc.on('data', (chunk: Buffer) => chunks.push(chunk)); const done = new Promise<void>((resolve) => doc.on('end', resolve));
  const header = () => { doc.font('GambarteBold').fillColor('#f57c00').fontSize(25).text('GAMBARTE'); doc.fillColor('#102a43').fontSize(17).text('Utilidad Cambiaria - Por Agencia', { align: 'right' }); doc.font('Gambarte').fontSize(10).fillColor('#52606d').text(`Periodo: ${report.fecha}`, { align: 'right' }); doc.moveDown(); };
  header(); doc.fillColor('#102a43').fontSize(13).text(`Utilidad FIFO: Bs ${money(report.resumen.utilidad_total)}`); doc.fontSize(10).text(`Compras: Bs ${money(report.resumen.bob_compras)}   Ventas: Bs ${money(report.resumen.bob_ventas)}   Operaciones: ${report.resumen.operaciones}`); doc.moveDown();
  const row = (values: string[], y: number, bold = false) => { const widths = [175, 45, 90, 90, 90]; let x = 38; doc.font(bold ? 'GambarteBold' : 'Gambarte').fontSize(8); values.forEach((value, i) => { const width = widths[i] ?? 90; doc.text(value, x, y, { width, ellipsis: true }); x += width; }); };
  let y = doc.y; row(['AGENCIA', 'MON.', 'COMPRAS Bs', 'VENTAS Bs', 'UTILIDAD Bs'], y, true); y += 18; doc.moveTo(38, y - 4).lineTo(557, y - 4).stroke('#d9e2ec');
  for (const item of report.rows) { if (y > 760) { doc.addPage(); header(); y = doc.y; row(['AGENCIA', 'MON.', 'COMPRAS Bs', 'VENTAS Bs', 'UTILIDAD Bs'], y, true); y += 18; } row([item.agencia, item.moneda, money(item.bob_compras), money(item.bob_ventas), money(item.utilidad_fifo)], y); y += 17; }
  doc.fillColor('#52606d').fontSize(8).text('Generado por HermesHub · GAMBARTE BOLIVIA', 38, 800, { align: 'center', width: 520 }); doc.end(); await done; return Buffer.concat(chunks).toString('base64');
}
