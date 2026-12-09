/**
 * Domeinspecifieke API-service (Facade boven `ApiService`).
 *
 * Biedt getypeerde `async/await`-methodes voor alle REST-resources van het systeem
 * (datacenters, zalen, serverruimtes, bedrijven, gebruikers, badgeowners, profiel en scanners),
 * zodat pagina-componenten geen ruwe URL-paden of query-string opbouw hoeven te kennen.
 */
import { Injectable, inject } from '@angular/core';
import {
  AccessLog,
  AccessLogFilters,
  AccessLogsPage,
  AuditLogFilters,
  AuditLogsPage,
  AuthUser,
  BadgeOwner,
  BadgeStatus,
  BadgeType,
  Company,
  Datacenter,
  Hall,
  ScannerAnalytics,
  ScannerVerifyResult,
  ServerRoom,
  ServerRoomBadgeAccess,
  UserRecord,
  UserRole,
} from '../models';
import { ApiService } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class DatacenterApiService {
  private readonly api = inject(ApiService);

  // Datacenters
  async getDatacenters(): Promise<Datacenter[]> {
    const res = await this.api.get<{ datacenters: Datacenter[] }>('/datacenters');
    return res.datacenters;
  }

  async createDatacenter(payload: {
    name: string;
    code: string;
    city: string;
    country: string;
    address: string;
  }): Promise<Datacenter> {
    const res = await this.api.post<{ datacenter: Datacenter }>('/datacenters', payload);
    return res.datacenter;
  }

  async updateDatacenter(
    id: number,
    payload: Partial<{ name: string; code: string; city: string; country: string; address: string }>
  ): Promise<Datacenter> {
    const res = await this.api.put<{ datacenter: Datacenter }>(`/datacenters/${id}`, payload);
    return res.datacenter;
  }

  async deleteDatacenter(id: number): Promise<void> {
    await this.api.delete(`/datacenters/${id}`);
  }

  // Zalen (Halls)
  async getHalls(datacenterId?: number): Promise<Hall[]> {
    const query = datacenterId ? `?datacenter_id=${datacenterId}` : '';
    const res = await this.api.get<{ halls: Hall[] }>(`/halls${query}`);
    return res.halls;
  }

  async createHall(payload: {
    datacenter_id: number;
    name: string;
    code: string;
    floor?: string | null;
  }): Promise<Hall> {
    const res = await this.api.post<{ hall: Hall }>('/halls', payload);
    return res.hall;
  }

  async updateHall(
    id: number,
    payload: Partial<{ datacenter_id: number; name: string; code: string; floor: string | null }>
  ): Promise<Hall> {
    const res = await this.api.put<{ hall: Hall }>(`/halls/${id}`, payload);
    return res.hall;
  }

  async deleteHall(id: number): Promise<void> {
    await this.api.delete(`/halls/${id}`);
  }

  // Serverruimtes
  async getServerRooms(filters?: {
    company_id?: number;
    hall_id?: number;
    datacenter_id?: number;
  }): Promise<ServerRoom[]> {
    const params = new URLSearchParams();
    if (filters?.company_id) params.set('company_id', String(filters.company_id));
    if (filters?.hall_id) params.set('hall_id', String(filters.hall_id));
    if (filters?.datacenter_id) params.set('datacenter_id', String(filters.datacenter_id));
    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await this.api.get<{ server_rooms: ServerRoom[] }>(`/server-rooms${query}`);
    return res.server_rooms;
  }

  async createServerRoom(payload: {
    hall_id: number;
    company_id?: number | null;
    name: string;
    code: string;
    description?: string | null;
  }): Promise<ServerRoom> {
    const res = await this.api.post<{ server_room: ServerRoom }>('/server-rooms', payload);
    return res.server_room;
  }

  async updateServerRoom(
    id: number,
    payload: Partial<{
      hall_id: number;
      company_id: number | null;
      name: string;
      code: string;
      description: string | null;
    }>
  ): Promise<ServerRoom> {
    const res = await this.api.put<{ server_room: ServerRoom }>(`/server-rooms/${id}`, payload);
    return res.server_room;
  }

  async deleteServerRoom(id: number): Promise<void> {
    await this.api.delete(`/server-rooms/${id}`);
  }

  async getServerRoomBadges(
    id: number
  ): Promise<{ server_room: ServerRoom; badges: ServerRoomBadgeAccess[] }> {
    return this.api.get<{ server_room: ServerRoom; badges: ServerRoomBadgeAccess[] }>(
      `/server-rooms/${id}/badges`
    );
  }

  // Companies
  async getCompanies(): Promise<Company[]> {
    const res = await this.api.get<{ companies: Company[] }>('/companies');
    return res.companies;
  }

  async createCompany(payload: {
    name: string;
    contact_email: string;
    phone?: string | null;
    address?: string | null;
  }): Promise<Company> {
    const res = await this.api.post<{ company: Company }>('/companies', payload);
    return res.company;
  }

  async updateCompany(
    id: number,
    payload: Partial<{ name: string; contact_email: string; phone: string | null; address: string | null }>
  ): Promise<Company> {
    const res = await this.api.put<{ company: Company }>(`/companies/${id}`, payload);
    return res.company;
  }

  async deleteCompany(id: number): Promise<void> {
    await this.api.delete(`/companies/${id}`);
  }

  // Users
  async getUsers(filters?: { role?: UserRole; company_id?: number }): Promise<UserRecord[]> {
    const params = new URLSearchParams();
    if (filters?.role) params.set('role', filters.role);
    if (filters?.company_id) params.set('company_id', String(filters.company_id));
    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await this.api.get<{ users: UserRecord[] }>(`/users${query}`);
    return res.users;
  }

  async createUser(payload: {
    email: string;
    password: string;
    role: UserRole;
    first_name: string;
    last_name: string;
    phone?: string | null;
    company_id?: number | null;
    is_active?: boolean;
  }): Promise<UserRecord> {
    const res = await this.api.post<{ user: UserRecord }>('/users', payload);
    return res.user;
  }

  async updateUser(
    id: number,
    payload: Partial<{
      email: string;
      password: string;
      role: UserRole;
      first_name: string;
      last_name: string;
      phone: string | null;
      company_id: number | null;
      is_active: boolean;
    }>
  ): Promise<UserRecord> {
    const res = await this.api.put<{ user: UserRecord }>(`/users/${id}`, payload);
    return res.user;
  }

  async deleteUser(id: number): Promise<void> {
    await this.api.delete(`/users/${id}`);
  }

  // Badgeowners
  async getBadgeOwners(filters?: {
    company_id?: number;
    search?: string;
    status?: string;
  }): Promise<BadgeOwner[]> {
    const params = new URLSearchParams();
    if (filters?.company_id) params.set('company_id', String(filters.company_id));
    if (filters?.search?.trim()) params.set('search', filters.search.trim());
    if (filters?.status?.trim()) params.set('status', filters.status.trim());
    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await this.api.get<{ badgeowners: BadgeOwner[] }>(`/badgeowners${query}`);
    return res.badgeowners;
  }

  async createBadgeOwner(payload: {
    email: string;
    password: string;
    first_name: string;
    last_name: string;
    phone?: string | null;
    company_id?: number;
    badge_code?: string;
    badge_type: BadgeType;
    status?: BadgeStatus;
    valid_from?: string;
    valid_until?: string | null;
    server_room_ids?: number[];
  }): Promise<BadgeOwner> {
    const res = await this.api.post<{ badgeowner: BadgeOwner }>('/badgeowners', payload);
    return res.badgeowner;
  }

  async updateBadgeOwner(
    id: number,
    payload: Partial<{
      email: string;
      password: string;
      first_name: string;
      last_name: string;
      phone: string | null;
      company_id: number;
      is_active: boolean;
      badge_code: string;
      badge_type: BadgeType;
      status: BadgeStatus;
      valid_from: string;
      valid_until: string | null;
      server_room_ids: number[];
    }>
  ): Promise<BadgeOwner> {
    const res = await this.api.put<{ badgeowner: BadgeOwner }>(`/badgeowners/${id}`, payload);
    return res.badgeowner;
  }

  async updateBadgeOwnerRooms(id: number, serverRoomIds: number[]): Promise<BadgeOwner> {
    const res = await this.api.put<{ badgeowner: BadgeOwner }>(
      `/badgeowners/${id}/server-rooms`,
      { server_room_ids: serverRoomIds }
    );
    return res.badgeowner;
  }

  async deleteBadgeOwner(id: number): Promise<void> {
    await this.api.delete(`/badgeowners/${id}`);
  }

  // Eigen profiel
  async getProfile(): Promise<AuthUser | BadgeOwner> {
    const res = await this.api.get<{ profile: AuthUser | BadgeOwner }>('/profile');
    return res.profile;
  }

  async updateProfile(payload: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string | null;
    current_password?: string;
    new_password?: string;
  }): Promise<AuthUser | BadgeOwner> {
    const res = await this.api.put<{ profile: AuthUser | BadgeOwner }>('/profile', payload);
    return res.profile;
  }

  // Entry point scanner
  async verifyScanner(payload: {
    badge_code: string;
    server_room_id?: number;
    server_room_code?: string;
  }): Promise<ScannerVerifyResult> {
    return this.api.post<ScannerVerifyResult>('/scanners/verify', payload);
  }

  async getAccessLogs(limit = 50): Promise<AccessLog[]> {
    const res = await this.api.get<AccessLogsPage>(`/scanners/logs?limit=${limit}`);
    return res.logs;
  }

  async getAccessLogsPage(filters: AccessLogFilters = {}): Promise<AccessLogsPage> {
    const query = this.buildAccessLogQuery(filters);
    return this.api.get<AccessLogsPage>(`/scanners/logs${query}`);
  }

  async exportAccessLogsCsv(
    filters: AccessLogFilters = {}
  ): Promise<{ content: string; filename: string | null }> {
    const query = this.buildAccessLogQuery({
      ...filters,
      limit: undefined,
      offset: undefined,
    });
    return this.api.downloadText(`/scanners/logs/export${query}`);
  }

  async getScannerAnalytics(): Promise<ScannerAnalytics> {
    return this.api.get<ScannerAnalytics>('/scanners/analytics');
  }

  // Admin Audit Trail (strikt read-only; alleen GET en CSV-export voor SUPERADMIN & SECURITY)
  async getAuditLogsPage(filters: AuditLogFilters = {}): Promise<AuditLogsPage> {
    const query = this.buildAuditLogQuery(filters);
    return this.api.get<AuditLogsPage>(`/audit-logs${query}`);
  }

  /** Downloadt de CSV-export met alle actieve filters, maar zonder `limit`/`offset`-paginatie. */
  async exportAuditLogsCsv(
    filters: AuditLogFilters = {}
  ): Promise<{ content: string; filename: string | null }> {
    const query = this.buildAuditLogQuery({
      ...filters,
      limit: undefined,
      offset: undefined,
    });
    return this.api.downloadText(`/audit-logs/export${query}`);
  }

  /** Zet optionele auditfilters om in een veilige URL-querystring via `URLSearchParams`. */
  private buildAuditLogQuery(filters: AuditLogFilters): string {
    const params = new URLSearchParams();
    if (filters.limit !== undefined) params.set('limit', String(filters.limit));
    if (filters.offset !== undefined) params.set('offset', String(filters.offset));
    if (filters.action) params.set('action', filters.action);
    if (filters.entity_type) params.set('entity_type', filters.entity_type);
    if (filters.actor_role) params.set('actor_role', filters.actor_role);
    if (filters.search?.trim()) params.set('search', filters.search.trim());
    if (filters.from?.trim()) params.set('from', filters.from.trim());
    if (filters.to?.trim()) params.set('to', filters.to.trim());
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }

  private buildAccessLogQuery(filters: AccessLogFilters): string {
    const params = new URLSearchParams();
    if (filters.limit !== undefined) params.set('limit', String(filters.limit));
    if (filters.offset !== undefined) params.set('offset', String(filters.offset));
    if (filters.granted === 'true' || filters.granted === 'false') {
      params.set('granted', filters.granted);
    }
    if (filters.badge_code?.trim()) params.set('badge_code', filters.badge_code.trim());
    if (filters.server_room_id) params.set('server_room_id', String(filters.server_room_id));
    if (filters.search?.trim()) params.set('search', filters.search.trim());
    if (filters.from?.trim()) params.set('from', filters.from.trim());
    if (filters.to?.trim()) params.set('to', filters.to.trim());
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }
}
