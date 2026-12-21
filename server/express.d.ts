declare global {
  namespace Express {
    interface Request {
      auth?: {
        username: string;
        displayName: string;
        expiresAt: number;
      };
      requestStartedAt?: number;
    }
  }
}

export {};
