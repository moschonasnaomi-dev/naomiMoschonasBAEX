/**
 * Laagste HTTP-client van de frontend, volledig gebouwd op native `fetch()` + `async/await`
 * (zonder Angular HttpClient / RxJS).
 *
 * Verantwoordelijkheden:
 * - Voegt automatisch `Authorization: Bearer <jwt>` toe vanuit `localStorage`.
 * - Vertaalt netwerkfouten en niet-2xx responses naar een getypeerde `ApiError` met statuscode.
 * - Detecteert een `401 Unauthorized` op een geauthenticeerd request en triggert de
 *   geregistreerde `unauthorizedHandler` (automatische uitlog + sessiemelding in `AuthService`).
 */
import { Injectable } from '@angular/core';

/** Gestructureerde foutklasse zodat componenten zowel de melding als HTTP-status kunnen uitlezen. */
export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export const TOKEN_STORAGE_KEY = 'dc_badge_jwt';

@Injectable({
  providedIn: 'root',
})
export class ApiService {
  readonly baseUrl = 'http://localhost:3000/api';
  private unauthorizedHandler: ((reason: string) => void) | null = null;

  /**
   * Registreert een callback voor verlopen/ongeldige JWT-sessies (HTTP 401).
   * Via een callback i.p.v. directe injectie voorkomen we een circulaire afhankelijkheid
   * tussen `ApiService` en `AuthService`.
   */
  setUnauthorizedHandler(handler: (reason: string) => void): void {
    this.unauthorizedHandler = handler;
  }

  /** Centrale generieke request-methode voor alle JSON-endpoints. */
  async request<T>(
    endpoint: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      headers?: Record<string, string>;
      skipAuth?: boolean;
    } = {}
  ): Promise<T> {
    const { method = 'GET', body, headers = {}, skipAuth = false } = options;
    const requestHeaders: Record<string, string> = {
      Accept: 'application/json',
      ...headers,
    };

    let hadAuthToken = false;
    if (!skipAuth) {
      const token = localStorage.getItem(TOKEN_STORAGE_KEY);
      if (token) {
        requestHeaders['Authorization'] = `Bearer ${token}`;
        hadAuthToken = true;
      }
    }

    if (body !== undefined) {
      requestHeaders['Content-Type'] = 'application/json';
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${endpoint}`, {
        method,
        headers: requestHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(
        'Kan geen verbinding maken met de backend API (draait de server op http://localhost:3000?).',
        0
      );
    }

    let data: unknown = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json();
    }

    if (!response.ok) {
      const errorMessage =
        typeof data === 'object' && data !== null && 'error' in data
          ? String((data as { error: unknown }).error)
          : `Verzoek mislukt (HTTP ${response.status}).`;

      // Alleen automatisch uitloggen als dit request daadwerkelijk een JWT meestuurde
      // (voorkomt onterechte redirect bij een foute login-poging met skipAuth: true)
      if (response.status === 401 && hadAuthToken) {
        this.unauthorizedHandler?.(errorMessage);
      }

      throw new ApiError(errorMessage, response.status, data);
    }

    return data as T;
  }

  get<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET' });
  }

  post<T>(endpoint: string, body: unknown, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'POST', body, headers });
  }

  put<T>(endpoint: string, body: unknown): Promise<T> {
    return this.request<T>(endpoint, { method: 'PUT', body });
  }

  delete<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }

  /**
   * Downloadt een tekstbestand (zoals `text/csv` bij `/scanners/logs/export`) inclusief
   * automatische JWT-header en extractie van de bestandsnaam uit `Content-Disposition`.
   */
  async downloadText(endpoint: string): Promise<{ content: string; filename: string | null }> {
    const requestHeaders: Record<string, string> = {};
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    const hadAuthToken = Boolean(token);
    if (token) {
      requestHeaders['Authorization'] = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${endpoint}`, {
        method: 'GET',
        headers: requestHeaders,
      });
    } catch {
      throw new ApiError(
        'Kan geen verbinding maken met de backend API (draait de server op http://localhost:3000?).',
        0
      );
    }

    if (!response.ok) {
      let errorMessage = `Export mislukt (HTTP ${response.status}).`;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await response.json()) as { error?: unknown };
        if (data?.error) {
          errorMessage = String(data.error);
        }
      }
      // Alleen automatisch uitloggen als dit request daadwerkelijk een JWT meestuurde
      // (voorkomt onterechte redirect bij een foute login-poging met skipAuth: true)
      if (response.status === 401 && hadAuthToken) {
        this.unauthorizedHandler?.(errorMessage);
      }
      throw new ApiError(errorMessage, response.status);
    }

    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : null;
    const content = await response.text();
    return { content, filename };
  }
}
