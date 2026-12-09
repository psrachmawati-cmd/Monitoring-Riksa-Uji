import { ApiEnvelope } from '../../shared/types';

let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function registerUnauthorizedHandler(cb: () => void) {
  onUnauthorizedCallback = cb;
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  details: string[];

  constructor(status: number, code: string, message: string, details: string[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<ApiEnvelope<T>> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Gagal terhubung ke server. Periksa koneksi jaringan Anda.');
  }

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiClientError(response.status, 'PARSE_ERROR', 'Respons server tidak dapat dibaca.');
  }

  if (!response.ok) {
    const firstErr = payload?.errors?.[0];
    if (response.status === 401 && path !== '/api/auth/login' && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
    throw new ApiClientError(
      response.status,
      firstErr?.code || 'HTTP_ERROR',
      firstErr?.message || `Permintaan gagal dengan kode ${response.status}`,
      firstErr?.details || []
    );
  }

  return payload;
}
