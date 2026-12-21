declare global {
  namespace Express {
    interface Request {
      auth?: {
        username: string;
        displayName: string;
        eadafUserId: string;
        roleCodes: string[];
        authSource: 'eadaf' | 'dev';
        expiresAt: number;
      };
      requestStartedAt?: number;
    }
  }
}

export {};
