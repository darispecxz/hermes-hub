import type { RemittanceQuoteResult } from '../../integrations/src/gambarte-quote.client';

/**
 * Formatea la cotización replicando el comprobante físico de Gambarte.
 * Port directo de QuoteFormatter.BuildComprobante del bot .NET, mapeado a la
 * respuesta de cgrapi.
 */

const LABEL_WIDTH = 13;
const RULE = '-'.repeat(26);

const pad = (label: string): string => label.padEnd(LABEL_WIDTH);

/**
 * Formato es-BO: punto para miles, coma para decimales (1.234,56).
 * Implementado a mano a propósito: `Intl` depende del ICU con el que se compiló
 * Node y en un build `small-icu` devolvería el formato en-US sin avisar.
 */
export function n2(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const fixed = Math.abs(safe).toFixed(2);
  const [intPart = '0', decPart = '00'] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${safe < 0 ? '-' : ''}${grouped},${decPart}`;
}

/**
 * Bolivia es UTC-4 **todo el año**: no tiene horario de verano desde que lo
 * abolió, así que un desplazamiento fijo es exacto y no depende de la zona
 * horaria del contenedor (que no la tiene configurada) ni de `Intl`, cuyo
 * soporte de zonas depende del ICU con el que se compiló Node.
 *
 * Sin esto el comprobante imprimía la hora en UTC: a las 02:32 de Bolivia
 * decía 06:32, cuatro horas adelantado, en un papel que el cliente guarda.
 */
const BOLIVIA_UTC_OFFSET_HOURS = -4;

/** Fecha y hora de pared, en la zona del país. */
function wallClock(date: Date, offsetHours: number): { fecha: string; hora: string } {
  const shifted = new Date(date.getTime() + offsetHours * 3_600_000);
  const iso = shifted.toISOString();
  return { fecha: iso.slice(0, 10), hora: iso.slice(11, 16) };
}

/**
 * Reformatea el `valido_hasta` de cgrapi (`YYYY-MM-DD HH:MM:SS`) a `HH:MM`.
 *
 * Se parte la cadena en vez de construir un `Date`: ese texto no lleva zona, y
 * `new Date()` lo interpretaría en la del proceso (UTC en el contenedor),
 * corriendo la hora. cgrapi ya la emite en hora de Bolivia.
 */
export function horaDe(validoHasta: string | undefined): string | undefined {
  if (!validoHasta) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(validoHasta);
  if (!match) return undefined;
  return `${match[4]}:${match[5]}`;
}

/**
 * Igual que `n2` pero sin decimales, para cifras redondas como los límites del
 * canal: "De 50 a 5.000 Bs" se lee mejor que "De 50,00 a 5.000,00 Bs", y los
 * centavos ahí no dicen nada.
 */
export function n0(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const entero = Math.round(Math.abs(safe)).toString();
  const agrupado = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${safe < 0 ? '-' : ''}${agrupado}`;
}

export const money = (value: number, currency: string): string => `${n2(value)} ${currency}`;

export interface ComprobanteMeta {
  agencyLabel: string;
  destinationLabel: string;
  targetCurrency: string;
  /** Momento en que se emite; se parte en fecha y hora como el comprobante físico. */
  issuedAt?: Date;
  /**
   * true = la comisión va dentro del monto que paga el cliente, así que el
   * beneficiario recibe el neto. Cambia las etiquetas, no los números.
   */
  comisionIncluida?: boolean;
  /** `valido_hasta` tal como lo devuelve cgrapi; ya viene en hora de Bolivia. */
  validoHasta?: string;
  /** Horas de validez, las que informe cgrapi. No se asume ningún valor. */
  validezHoras?: number;
}

export function buildComprobante(quote: RemittanceQuoteResult, meta: ComprobanteMeta): string {
  const { bob, equivalente_usd, total_clp, monto_enviado_bob } = quote.comision;
  const issuedAt = meta.issuedAt ?? new Date();
  const { fecha, hora } = wallClock(issuedAt, BOLIVIA_UTC_OFFSET_HOURS);

  const lines: string[] = [];

  lines.push('🌎 *GIRO INTERNACIONAL BOLIVIA*');
  lines.push('');
  lines.push(`🏢 Agencia: *${meta.agencyLabel}*`);
  lines.push(`📅 Fecha: ${fecha}`);
  lines.push(`🕒 Hora: ${hora}`);
  lines.push('');

  // El sufijo "[BOB]" sale de cada línea y aparece una sola vez en el título:
  // eso solo ya ahorra ~6 caracteres por línea en pantallas angostas.
  lines.push('*📋 DATOS DE LA OPERACIÓN*');
  lines.push('```');
  lines.push(`Destino: ${meta.destinationLabel}`);
  lines.push(RULE);
  // Con la comisión incluida, `monto_enviado_bob` es el neto que se envía (lo
  // que paga el cliente está en `total_operacion`); llamarlo "Recibido" como en
  // el comprobante físico sería engañoso.
  lines.push(`${pad(meta.comisionIncluida ? 'Monto envío' : 'Recibido')}: ${n2(monto_enviado_bob)}`);
  lines.push(`${pad('Corresponsal')}: ${n2(bob.gastos_corresponsal)}`);

  // cgrapi pone en 0 el que no aplica; el comprobante omite la línea vacía.
  if (bob.comision_gambarte > 0) {
    lines.push(`${pad('Com. Gambarte')}: ${n2(bob.comision_gambarte)}`);
  }
  if (bob.it > 0) {
    lines.push(`${pad('Imp. transacc.')}: ${n2(bob.it)}`);
  }

  lines.push(`${pad('IVA')}: ${n2(bob.iva)}`);
  lines.push(RULE);
  lines.push(`${pad('TOTAL  BOB ')}: ${n2(bob.total_operacion)}`);
  lines.push(`${pad('Equiv. USD*')}: ${n2(equivalente_usd)}`);
  lines.push(`${pad(`Equiv. ${meta.targetCurrency}*`)}: ${n2(total_clp)}`);
  lines.push('```');
  lines.push('');
  lines.push('_(*) Montos referenciales_');
  lines.push('');
  lines.push(
    `➡️ *Total a pagar:* ${n2(bob.total_operacion)} BOB` +
      (meta.comisionIncluida ? ' _(comisión incluida)_' : ''),
  );
  lines.push(`✅ *Beneficiario recibe:* ${n2(total_clp)} ${meta.targetCurrency}`);

  // El tipo de cambio queda fijado sólo durante la ventana que informa cgrapi.
  // Callarlo deja al cliente creyendo que el precio aguanta indefinidamente.
  const vence = validezLinea(meta.validezHoras, meta.validoHasta);
  if (vence) {
    lines.push('');
    lines.push(vence);
  }

  return lines.join('\n').trimEnd();
}

/**
 * Línea de validez, con las horas que informe cgrapi.
 *
 * Se dan las dos formas: la duración se entiende de un vistazo, y la hora de
 * vencimiento sigue siendo correcta cuando la persona relee el mensaje más
 * tarde, momento en que "válida por 4 horas" ya sería mentira.
 */
export function validezLinea(horas?: number, validoHasta?: string): string | undefined {
  const hora = horaDe(validoHasta);
  if (horas === undefined && !hora) return undefined;

  const duracion =
    horas === undefined ? undefined : `*${horas} ${horas === 1 ? 'hora' : 'horas'}*`;

  if (duracion && hora) return `⏳ Válida por ${duracion}, hasta las ${hora}.`;
  if (duracion) return `⏳ Válida por ${duracion}.`;
  return `⏳ Válida hasta las ${hora}.`;
}

export interface SummaryInput {
  senderFirstNames: string;
  senderLastNames: string;
  beneficiaryName: string;
  quoteCode?: string;
  totalOperacionBob?: number;
  equivalenciaClp?: number;
  targetCurrency: string;
  validoHasta?: string;
  validezHoras?: number;
}

/** Resumen previo a la confirmación. Port de SendSummaryAsync. */
export function buildSummary(input: SummaryInput): string {
  const SUMMARY_LABEL_WIDTH = 14;
  const padSummary = (label: string) => label.padEnd(SUMMARY_LABEL_WIDTH);
  const lines: string[] = [];

  // Sin encabezado: lo pone el `title` del mensaje, porque Evolution lo
  // antepone siempre y repetirlo aquí lo mostraría dos veces.
  lines.push(`👤 *Remitente:* ${input.senderFirstNames} ${input.senderLastNames}`);
  lines.push(`👥 *Beneficiario:* ${input.beneficiaryName}`);

  if (input.totalOperacionBob !== undefined) {
    lines.push('');
    lines.push('*💰 DETALLE DE COBRO*');
    lines.push('```');
    lines.push(`${padSummary('TOTAL A PAGAR')}: ${n2(input.totalOperacionBob)} BOB`);
    lines.push('```');
    if (input.equivalenciaClp !== undefined) {
      lines.push('');
      lines.push(`✅ El beneficiario recibe: *${n2(input.equivalenciaClp)} ${input.targetCurrency}*`);
    }
  }

  if (input.quoteCode) {
    lines.push('');
    const vence = validezLinea(input.validezHoras, input.validoHasta);
    lines.push(`_Cotización: ${input.quoteCode}_${vence ? `\n${vence}` : ''}`);
  }

  return lines.join('\n').trimEnd();
}
