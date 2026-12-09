import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ApiService, TOKEN_STORAGE_KEY } from './api.service';

describe('ApiService', () => {
  let service: ApiService;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApiService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('stuurt Authorization Bearer header mee wanneer een token in localStorage staat', async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'valid-jwt-token');
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const res = await service.get<{ ok: boolean }>('/health');
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/health',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer valid-jwt-token',
        }),
      })
    );
  });

  it('roept unauthorizedHandler aan bij 401 wanneer een token werd meegestuurd', async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'expired-jwt');
    const onUnauthorized = vi.fn();
    service.setUnauthorizedHandler(onUnauthorized);

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'Sessie is verlopen. Log opnieuw in.' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    );

    await expect(service.get('/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledWith('Sessie is verlopen. Log opnieuw in.');
  });

  it('roept unauthorizedHandler NIET aan bij 401 op skipAuth requests (zoals login)', async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'some-token');
    const onUnauthorized = vi.fn();
    service.setUnauthorizedHandler(onUnauthorized);

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'Ongeldige inloggegevens.' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    );

    await expect(
      service.request('/auth/login', {
        method: 'POST',
        body: { email: 'a@b.c', password: 'wrong' },
        skipAuth: true,
      })
    ).rejects.toMatchObject({ status: 401 });

    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('downloadt CSV via downloadText inclusief bestandsnaam uit Content-Disposition', async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'sec-jwt');
    fetchMock.mockResolvedValue(
      new Response('Log ID,Resultaat\r\n1,VERLEEND', {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="toegangslogs-2026-12-09.csv"',
        },
      })
    );

    const res = await service.downloadText('/scanners/logs/export?granted=true');
    expect(res.filename).toBe('toegangslogs-2026-12-09.csv');
    expect(res.content).toContain('VERLEEND');
  });
});
