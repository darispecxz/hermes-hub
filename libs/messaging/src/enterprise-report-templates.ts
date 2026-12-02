import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CashClosure, CashClosuresReport, CashierRankingReport, DailyProfitReport, RedistributionReport } from '../../integrations/src/gambarte-report.client';

interface Config {
  cashClosureSummary: { title: string; footer: string };
  cashClosureException: { title: string; review: string };
  dailyProfit: { title: string; footer: string };
  cashierRanking: { title: string; footer: string };
  redistribution: { title: string; note: string; footer: string };
}
const configPath = () => process.env.ENTERPRISE_REPORT_TEMPLATES_PATH ?? resolve(process.cwd(), 'config/enterprise-report-templates.json');
const config = (): Config => JSON.parse(readFileSync(configPath(), 'utf8')) as Config;
const amount = (value: number) => new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const replace = (value: string, vars: Record<string, string | number>) => value.replace(/{{([a-z_]+)}}/g, (_, key: string) => String(vars[key] ?? ''));
const person = (closure: CashClosure) => closure.cajero?.trim() || closure.login;

export interface RenderedReport { summary: string; exceptions: string[]; }
export function renderCashClosures(report: CashClosuresReport): RenderedReport {
  const templates = config(); const summaryLines = [replace(templates.cashClosureSummary.title, { fecha: report.fecha }), ''];
  const byAgency = new Map<string, Map<string, CashClosure[]>>();
  for (const row of report.cierres) { const agency = byAgency.get(row.agencia) ?? new Map<string, CashClosure[]>(); const cashier = agency.get(`${person(row)}|${row.login}`) ?? []; cashier.push(row); agency.set(`${person(row)}|${row.login}`, cashier); byAgency.set(row.agencia, agency); }
  const exceptions: string[] = []; let ok = 0; let withDifference = 0;
  for (const [agency, cashiers] of byAgency) {
    summaryLines.push(`*${agency}*`);
    for (const [, closures] of cashiers) {
      const first = closures[0]!;
      const unclosed = closures.some((item) => (item as CashClosure & { sinCerrar?: boolean }).sinCerrar);
      if (unclosed) { summaryLines.push(`└─ 🟡 ${person(first)} — SIN CERRAR`); continue; }
      const differences = closures.filter((item) => !item.conciliado);
      if (!differences.length) { ok += closures.length; summaryLines.push(`└─ ✅ ${person(first)}`); continue; }
      withDifference += closures.length; summaryLines.push(`└─ ⚠️ ${person(first)} — detalle enviado`);
      exceptions.push(renderCashClosureException(report.fecha, agency, differences));
    }
    summaryLines.push('');
  }
  summaryLines.push(replace(templates.cashClosureSummary.footer, { cajas_conciliadas: ok, cajas_con_diferencia: withDifference }));
  return { summary: summaryLines.join('\n').replace(/\n{3,}/g, '\n\n'), exceptions };
}
function renderCashClosureException(date: string, agency: string, differences: CashClosure[]): string {
  const template = config().cashClosureException; const first = differences[0]!;
  const details = differences.map((item) => `• ${item.moneda}: ${item.tipo === 'faltante' ? 'Faltante' : 'Sobrante'} de ${amount(Math.abs(item.diferencia))}`).join('\n');
  const bobDifference = differences.filter((item) => item.moneda === 'BOB').reduce((total, item) => total + item.diferencia, 0);
  const net = differences.some((item) => item.moneda !== 'BOB') ? 'No aplicable: existen diferencias en distintas monedas.' : `Bs ${amount(bobDifference)}`;
  return [template.title, '', `Fecha de cierre: ${date}`, `Agencia: ${agency}`, `Caja(s): ${differences.map((item) => item.numCaja).join(', ')}`, `Cajero: ${person(first)} (${first.login})`, '', details, '', `Diferencia neta: *${net}*`, `Estado: ${first.estadoFalla ?? 'PENDIENTE'}`, first.glosa ? `Glosa: ${first.glosa}` : '', '', template.review].filter(Boolean).join('\n');
}
export function renderDailyProfit(report: DailyProfitReport): string {
  const template = config().dailyProfit; const lines = [template.title, `Fecha: ${report.fecha}`, '', `Utilidad total FIFO: *Bs ${amount(report.resumen.utilidad_total)}*`, `Operaciones: ${report.resumen.operaciones}`, `Compras: Bs ${amount(report.resumen.bob_compras)} | Ventas: Bs ${amount(report.resumen.bob_ventas)}`, ''];
  for (const row of report.rows.slice(0, 30)) lines.push(`• ${row.agencia} — ${row.moneda}: Bs ${amount(row.utilidad_fifo)}`);
  if (report.resumen.monedas_perdida.length) lines.push('', '⚠️ Resultados negativos:', ...report.resumen.monedas_perdida.map((item) => `• ${item.agencia} — ${item.moneda}: Bs ${amount(item.utilidad_fifo)}`));
  lines.push('', template.footer); return lines.join('\n');
}
export function renderCashierRanking(report: CashierRankingReport): string {
  const template = config().cashierRanking; const medals = ['🥇', '🥈', '🥉']; const lines = [template.title, `Fecha: ${report.fecha}`, ''];
  if (!report.ranking.length) lines.push('No se registraron operaciones cambiarias para el período.');
  report.ranking.slice(0, 3).forEach((item, index) => lines.push(`${medals[index]} ${item.nombre || item.cajero} — *Bs ${amount(item.utilidad)}*\n   Operaciones: ${item.n_ops} | Agencia(s): ${item.agencias || 'Sin movimiento'}`));
  lines.push('', template.footer); return lines.join('\n');
}
export function renderRedistribution(report: RedistributionReport): string {
  const template = config().redistribution; const lines = [template.title, `Período analizado: ${report.ini} al ${report.fin}`, '', `Ganancia potencial estimada: *Bs ${amount(report.ganancia_total)}*`, `Oportunidades identificadas: ${report.oportunidades.length}`, ''];
  if (!report.oportunidades.length) lines.push('No se identificaron oportunidades de redistribución.');
  for (const item of report.oportunidades.slice(0, 10)) lines.push(`• ${item.moneda}: ${item.agencia_origen} → ${item.agencia_destino}\n  Disponible: ${amount(item.saldo_me)} ${item.moneda} | Motivo: ${item.motivo === 'sin_ventas' ? 'sin ventas' : 'rotación lenta'}\n  Ganancia potencial: Bs ${amount(item.ganancia_potencial)}`);
  lines.push('', template.note, '', template.footer); return lines.join('\n');
}
