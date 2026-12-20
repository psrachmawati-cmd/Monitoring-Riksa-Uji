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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

  const maxAttempts = 3;
  let response: Response | null = null;
  let rawText = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = await fetch(path, {
        ...options,
        headers,
        credentials: 'same-origin',
      });
    } catch {
      if (attempt < maxAttempts) {
        await sleep(500 * attempt);
        continue;
      }
      throw new ApiClientError(0, 'NETWORK_ERROR', 'Gagal terhubung ke server. Periksa koneksi jaringan Anda.');
    }

    rawText = await response.text();
    const isTransientStatus = response.status === 502 || response.status === 503 || response.status === 504;
    const looksHtml = rawText.trimStart().startsWith('<');
    if (attempt < maxAttempts && (isTransientStatus || (looksHtml && response.status >= 500))) {
      await sleep(600 * attempt);
      continue;
    }
    break;
  }

  if (!response) {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Gagal terhubung ke server. Periksa koneksi jaringan Anda.');
  }

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = rawText ? (JSON.parse(rawText) as ApiEnvelope<T>) : null;
  } catch {
    const trimmed = rawText.trimStart();
    const contentType = response.headers.get('content-type') || 'unknown';
    const preview = trimmed.replace(/\s+/g, ' ').slice(0, 80);
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new ApiClientError(
        response.status,
        'SERVER_STARTING',
        `Server sedang memulai ulang atau sibuk (HTTP ${response.status}). Silakan coba lagi beberapa detik lagi.`
      );
    }
    if (response.status === 404 || response.status === 405) {
      throw new ApiClientError(
        response.status,
        'BACKEND_NOT_RUNNING',
        `Endpoint ${path} tidak tersedia (HTTP ${response.status}, ${contentType}). Aplikasi ini memerlukan server Node.js backend (npm run build && npm start), bukan hosting statis saja.`
      );
    }
    if (trimmed.startsWith('<')) {
      throw new ApiClientError(
        response.status,
        'HTML_RESPONSE',
        `Server mengembalikan halaman HTML bukan JSON pada ${path} (HTTP ${response.status}). Pastikan server Node.js backend berjalan (npm run build && npm start).`
      );
    }
    throw new ApiClientError(
      response.status,
      'PARSE_ERROR',
      `Respons API bukan JSON pada ${path} (HTTP ${response.status}, ${contentType}${preview ? `: ${preview}` : ''}).`
    );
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

  if (!payload) {
    throw new ApiClientError(
      response.status,
      'EMPTY_RESPONSE',
      `Respons server kosong (HTTP ${response.status}).`
    );
  }

  return payload;
}
