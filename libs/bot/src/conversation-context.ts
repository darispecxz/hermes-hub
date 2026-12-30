/**
 * Datos parciales capturados durante el flujo. Se serializa como JSON en
 * ConversationState.data. No es el registro definitivo: al confirmar, los datos
 * se copian a RemittanceLead para que un agente los procese.
 */
export interface ConversationContext {
  // Cotización vigente (código devuelto por cgrapi)
  quoteCode?: string;
  quoteValidUntil?: string;
  /** Horas de validez según cgrapi. Se guarda para repetirlo en el resumen. */
  quoteValidHours?: number;
  /**
   * Moneda en la que el cliente eligió expresar el monto. El envío siempre sale
   * en bolivianos; esto sólo dice cómo lo dijo él.
   */
  amountCurrency?: 'BOB' | 'USD' | 'CLP';
  amountBob?: number;
  totalOperacionBob?: number;
  equivalenciaClp?: number;

  // Remitente
  senderFirstNames?: string;
  senderLastNames?: string;

  // Beneficiario. En esta fase sólo el nombre: ni banco ni cuenta/RUT.
  beneficiaryName?: string;
}

export const emptyContext = (): ConversationContext => ({});

/** Deserializa el JSON persistido sin romper el flujo si el contenido es inválido. */
export function parseContext(raw: unknown): ConversationContext {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as ConversationContext;
  }
  return emptyContext();
}
