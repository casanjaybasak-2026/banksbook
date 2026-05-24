import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { HttpError } from './error';

export interface AuthClaims {
  sub: string;            // user id
  email: string;
  companies: string[];    // company ids the user can access
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthClaims;
    companyId?: string;
  }
}

export function signToken(claims: AuthClaims): string {
  const secret = process.env.JWT_SECRET || 'dev-only-secret';
  return jwt.sign(claims, secret, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' } as jwt.SignOptions);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) throw new HttpError(401, 'Missing bearer token');
  const token = header.slice(7);
  try {
    const secret = process.env.JWT_SECRET || 'dev-only-secret';
    const claims = jwt.verify(token, secret) as AuthClaims;
    req.auth = claims;
    // Company context can come from header or query.
    const cid = (req.headers['x-company-id'] as string) || (req.query.companyId as string);
    if (cid) {
      if (!claims.companies.includes(cid)) throw new HttpError(403, 'Forbidden for this company');
      req.companyId = cid;
    } else if (claims.companies.length === 1) {
      req.companyId = claims.companies[0];
    }
    next();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(401, 'Invalid token');
  }
}

export function requireCompany(req: Request, _res: Response, next: NextFunction): void {
  if (!req.companyId) throw new HttpError(400, 'X-Company-Id header is required');
  next();
}
