import axios from 'axios';
import { createHmac, randomUUID } from 'node:crypto';

const TYPES: Record<string, string> = {
  CHANGE_INVOICE: 'change-invoice',
  REMITTANCE_RECEIPT: 'remittance-receipt',
  REMITTANCE_INVOICE: 'remittance-invoice',
  REMITTANCE_PAYMENT_RECEIPT: 'remittance-payment-receipt',
  NATIONAL_TRANSFER_RECEIPT: 'national-transfer-receipt',
  NATIONAL_TRANSFER_PAYMENT_RECEIPT: 'national-transfer-payment-receipt',
};
const base64Url = (value: string) => Buffer.from(value).toString('base64url');
export class GambarteDocumentClient {
  constructor(private readonly baseUrl: string, private readonly serviceKey: string, private readonly jwtSecret: string, private readonly issuer = 'hermes-hub') {}
  async getPdf(documentType: string, documentId: string, correlationId: string): Promise<string> {
    const path = TYPES[documentType];
    if (!path) throw new Error(`Unsupported Gambarte document type: ${documentType}`);
    if (!this.baseUrl || !this.serviceKey || !this.jwtSecret) throw new Error('Gambarte service credentials are not configured');
    const now = Math.floor(Date.now() / 1000); const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64Url(JSON.stringify({ iss: this.issuer, sub: 'hermes-hub-worker', scope: ['documents:read'], iat: now, exp: now + 60, jti: randomUUID() }));
    const token = `${header}.${payload}.${createHmac('sha256', this.jwtSecret).update(`${header}.${payload}`).digest('base64url')}`;
    const response = await axios.get<ArrayBuffer>(`${this.baseUrl}/integrations/hermes/documents/${path}/${encodeURIComponent(documentId)}`, { responseType: 'arraybuffer', timeout: 20_000, headers: { Authorization: `Bearer ${token}`, 'X-Hermes-Service-Key': this.serviceKey, 'X-Correlation-Id': correlationId } });
    const contentType = String(response.headers['content-type'] ?? '');
    if (!contentType.includes('application/pdf')) throw new Error('Gambarte did not return a PDF');
    return Buffer.from(response.data).toString('base64');
  }
}
