import axios, { AxiosInstance } from 'axios';
import { createHmac, randomUUID } from 'node:crypto';

/**
 * Cliente de servicio para obtener cotizaciones de remesa desde la API CGR (cgrapi).
 * Mismo patrón de auth que GambarteReportClient: X-Hermes-Service-Key + JWT HS256 corto,
 * con scope `remesa-cotizacion:write`. Reutiliza las mismas credenciales de servicio
 * (GAMBARTE_HERMES_SERVICE_KEY / GAMBARTE_HERMES_JWT_SECRET).
 *
 * La agencia y el usuario que atribuye la cotización los fija cgrapi por configuración;
 * el bot NO los envía.
 */
export interface RemittanceQuoteRequest {
  idMoneda: number;
  monto: number;
  idDestino?: number;
  tipoComision?: number;
  incluirComision?: number;
  idOperacion?: number;
}

/**
 * Desglose en BOB que devuelve `comisionHabitualBOB` en cgrapi.
 * Ojo: `comision_gambarte` y `gastos_corresponsal` son excluyentes — cgrapi pone
 * uno de los dos en 0 según si la operación supera `limite_importe_exterior`.
 */
export interface RemittanceCommissionBreakdown {
  comision_total: number;
  gastos_corresponsal: number;
  comision_gambarte: number;
  itf: number | null;
  iva: number;
  it: number;
  total_operacion: number;
}

export interface RemittanceCommission {
  bob: RemittanceCommissionBreakdown;
  moneda_x: RemittanceCommissionBreakdown;
  porcentaje: Record<string, number | null>;
  /** Monto que efectivamente se entrega (neto si la comisión va incluida). */
  monto_enviado_bob: number;
  monto_enviado_x: number;
  is_preferencial: boolean;
  equivalente_usd: number;
  /** Equivalencia en moneda destino ya calculada por cgrapi. */
  total_clp: number;
  tipo_cambio_clp: number;
}

export interface RemittanceQuoteResult {
  /** Datos de la cotización persistida. */
  cotizacion: { codigo: string; valido_hasta: string; horas: number };
  /** Desglose de comisión calculado por cgrapi (porcentaje + bob + ...). */
  comision: RemittanceCommission;
  /** Tasa de Chile usada para la equivalencia CLP. */
  chile: { success: boolean; valor: number; source: string };
  /** Eco de los parámetros aplicados (incluye la agencia fija). */
  entrada: {
    id_agencia: number;
    id_moneda: number;
    id_destino: number;
    monto: number;
    tipo_comision: number;
    incluir_comision: number;
  };
}

const base64Url = (value: string) => Buffer.from(value).toString('base64url');

/** Moneda en la que el cliente expresa un equivalente. El envío siempre es en BOB. */
export type EquivalentCurrency = 'USD' | 'CLP';

export interface EquivalentAmountRequest {
  moneda: EquivalentCurrency;
  monto: number;
  idDestino?: number;
  tipoComision?: number;
  incluirComision?: number;
  idOperacion?: number;
}

export interface EquivalentAmountResult {
  monto_bob: number;
  moneda_origen: EquivalentCurrency;
  monto_origen: number;
  equivalente_usd: number;
  tipo_cambio_bob_usd: number;
  tipo_cambio_clp_usd: number | null;
}

export class GambarteQuoteClient {
  private readonly client: AxiosInstance;

  constructor(
    private readonly baseUrl: string,
    private readonly serviceKey: string,
    private readonly jwtSecret: string,
    private readonly issuer = 'hermes-hub',
  ) {
    this.client = axios.create({
      baseURL: baseUrl,
      timeout: Number(process.env.GAMBARTE_QUOTE_TIMEOUT_MS ?? 20_000),
    });
  }

  /** POST /integrations/hermes/remesa/cotizacion — calcula y persiste una cotización. */
  async createQuote(request: RemittanceQuoteRequest, correlationId: string): Promise<RemittanceQuoteResult> {
    if (!this.baseUrl || !this.serviceKey || !this.jwtSecret) {
      throw new Error('Gambarte quote service credentials are not configured');
    }

    const body = {
      id_moneda: request.idMoneda,
      monto: request.monto,
      id_destino: request.idDestino ?? 1,
      tipo_comision: request.tipoComision ?? 0,
      incluir_comision: request.incluirComision ?? 0,
      ...(request.idOperacion !== undefined ? { id_operacion: request.idOperacion } : {}),
    };

    const response = await this.client.post<{ success: boolean; data: RemittanceQuoteResult; message?: string }>(
      '/integrations/hermes/remesa/cotizacion',
      body,
      {
        headers: {
          Authorization: `Bearer ${this.mintToken()}`,
          'X-Hermes-Service-Key': this.serviceKey,
          'X-Correlation-Id': correlationId,
        },
      },
    );

    if (!response.data.success) {
      throw new Error(response.data.message ?? 'Gambarte quote request failed');
    }
    return response.data.data;
  }

  /**
   * POST /integrations/hermes/remesa/equivalencia — traduce "el equivalente a
   * 500 USD" o "a 100.000 CLP" al monto en bolivianos.
   *
   * No persiste nada, así que el canal puede validar sus propios límites antes
   * de emitir una cotización de verdad.
   */
  async resolveEquivalent(
    request: EquivalentAmountRequest,
    correlationId: string,
  ): Promise<EquivalentAmountResult> {
    if (!this.baseUrl || !this.serviceKey || !this.jwtSecret) {
      throw new Error('Gambarte quote service credentials are not configured');
    }

    const response = await this.client.post<{
      success: boolean;
      data: EquivalentAmountResult;
      message?: string;
    }>(
      '/integrations/hermes/remesa/equivalencia',
      {
        moneda: request.moneda,
        monto: request.monto,
        id_destino: request.idDestino ?? 1,
        tipo_comision: request.tipoComision ?? 0,
        incluir_comision: request.incluirComision ?? 1,
        ...(request.idOperacion !== undefined ? { id_operacion: request.idOperacion } : {}),
      },
      {
        headers: {
          Authorization: `Bearer ${this.mintToken()}`,
          'X-Hermes-Service-Key': this.serviceKey,
          'X-Correlation-Id': correlationId,
        },
      },
    );

    if (!response.data.success) {
      throw new Error(response.data.message ?? 'Gambarte equivalence request failed');
    }
    return response.data.data;
  }

  private mintToken(): string {
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64Url(
      JSON.stringify({
        iss: this.issuer,
        sub: 'hermes-hub-remesa',
        scope: ['remesa-cotizacion:write'],
        iat: now,
        exp: now + 60,
        jti: randomUUID(),
      }),
    );
    const signature = createHmac('sha256', this.jwtSecret).update(`${header}.${payload}`).digest('base64url');
    return `${header}.${payload}.${signature}`;
  }
}
