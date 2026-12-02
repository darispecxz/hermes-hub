import axios, { AxiosInstance } from 'axios';
import { createHmac, randomUUID } from 'node:crypto';

export interface CashClosure { idCaja: number; numCaja: number; fecha: string; agencia: string; agenciaAbr?: string; cajero: string; login: string; moneda: string; diferencia: number; tipo: 'faltante' | 'sobrante' | 'sin_diferencia'; conciliado: boolean; sinCerrar?: boolean; estadoFalla?: string | null; glosa?: string | null; }
export interface CashClosuresReport { fecha: string; holgura: number; cierres: CashClosure[]; }
export interface ProfitRow { agencia: string; moneda: string; utilidad_fifo: number; bob_compras: number; bob_ventas: number; saldo_me: number; }
export interface DailyProfitReport { fecha: string; resumen: { utilidad_total: number; bob_compras: number; bob_ventas: number; operaciones: number; monedas_perdida: Array<{ agencia: string; moneda: string; utilidad_fifo: number }> }; rows: ProfitRow[]; }
export interface RankingItem { cajero: string; nombre: string; utilidad: number; n_ops: number; agencias: string; sin_movimiento?: boolean; }
export interface CashierRankingReport { fecha: string; resumen: DailyProfitReport['resumen']; ranking: RankingItem[]; }
export interface RedistributionItem { moneda: string; agencia_origen: string; agencia_destino: string; saldo_me: number; motivo: 'sin_ventas' | 'rotacion_lenta'; ganancia_potencial: number; }
export interface RedistributionReport { ini: string; fin: string; oportunidades: RedistributionItem[]; ganancia_total: number; rotacion_umbral: number; }

const base64Url = (value: string) => Buffer.from(value).toString('base64url');
export class GambarteReportClient {
  private readonly client: AxiosInstance;
  constructor(private readonly baseUrl: string, private readonly serviceKey: string, private readonly jwtSecret: string, private readonly issuer = 'hermes-hub') { this.client = axios.create({ baseURL: baseUrl, timeout: Number(process.env.GAMBARTE_REPORT_TIMEOUT_MS ?? 120_000) }); }
  async cashClosures(date: string, holgura: number, correlationId: string): Promise<CashClosuresReport> { return this.get('/integrations/hermes/reports/cash-closures', { fecha: date, holgura }, correlationId); }
  async dailyProfit(date: string, correlationId: string): Promise<DailyProfitReport> { return this.get('/integrations/hermes/reports/daily-profit', { fecha: date }, correlationId); }
  async cashierRanking(date: string, correlationId: string): Promise<CashierRankingReport> { return this.get('/integrations/hermes/reports/cashier-ranking', { fecha: date }, correlationId); }
  async redistribution(ini: string, fin: string, correlationId: string): Promise<RedistributionReport> { return this.get('/integrations/hermes/reports/redistribution', { ini, fin }, correlationId); }
  private async get<T>(url: string, params: Record<string, string | number>, correlationId: string): Promise<T> {
    if (!this.baseUrl || !this.serviceKey || !this.jwtSecret) throw new Error('Gambarte report service credentials are not configured');
    const now = Math.floor(Date.now() / 1000); const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64Url(JSON.stringify({ iss: this.issuer, sub: 'hermes-hub-reports', scope: ['reports:read'], iat: now, exp: now + 60, jti: randomUUID() }));
    const token = `${header}.${payload}.${createHmac('sha256', this.jwtSecret).update(`${header}.${payload}`).digest('base64url')}`;
    const response = await this.client.get<{ success: boolean; data: T; message?: string }>(url, { params, headers: { Authorization: `Bearer ${token}`, 'X-Hermes-Service-Key': this.serviceKey, 'X-Correlation-Id': correlationId } });
    if (!response.data.success) throw new Error(response.data.message ?? 'Gambarte report request failed');
    return response.data.data;
  }
}
