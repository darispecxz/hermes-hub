import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Protects machine-to-machine endpoints. This is deliberately separate from
 * the POS user JWT: a cashier credential must never authenticate to Hermes.
 */
@Injectable()
export class CgrServiceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const key = String(process.env.POS_TO_HERMES_SERVICE_KEY ?? '');
    const secret = String(process.env.POS_TO_HERMES_JWT_SECRET ?? '');
    const header = String(request.headers.authorization ?? '');

    if (!key || !secret || request.headers['x-cgr-service-key'] !== key || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('Credenciales de servicio CGR inválidas.');
    }

    const claims = this.verify(header.slice(7), secret);
    const scopes = Array.isArray(claims.scope) ? claims.scope : String(claims.scope ?? '').split(/\s+/);
    const now = Math.floor(Date.now() / 1000);
    const exp = Number(claims.exp);
    const iat = Number(claims.iat);
    if (claims.iss !== 'cgrapi' || claims.aud !== 'hermes-hub' || !scopes.includes('document-deliveries:write') || !Number.isFinite(exp) || !Number.isFinite(iat) || exp < now || iat > now + 60) {
      throw new UnauthorizedException('Token de servicio CGR inválido o expirado.');
    }
    request.cgrServiceClaims = claims;
    return true;
  }

  private verify(token: string, secret: string): Record<string, unknown> {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) throw new UnauthorizedException('Token de servicio malformado.');
    const expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest('base64url');
    const actual = Buffer.from(parts[2]);
    const signature = Buffer.from(expected);
    if (actual.length !== signature.length || !timingSafeEqual(actual, signature)) throw new UnauthorizedException('Firma de servicio inválida.');
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      if (header.alg !== 'HS256' || header.typ !== 'JWT') throw new Error('header');
      return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new UnauthorizedException('Token de servicio malformado.');
    }
  }
}
