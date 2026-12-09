/**
 * Centrale TypeScript-domeinmodellen en API-contracten voor de hele frontend.
 *
 * Alle interfaces sluiten 1-op-1 aan op de JSON-responses van de Express API
 * (snake_case veldnamen), waardoor TypeScript tijdens de build typefouten direct opvangt.
 */

export type UserRole = 'SUPERADMIN' | 'NOC_ADMIN' | 'SECURITY' | 'CLIENT' | 'BADGEOWNER';

export type BadgeType = 'PERMANENT' | 'TEMPORARY';
export type BadgeStatus = 'ACTIVE' | 'INACTIVE' | 'REVOKED';
/** Berekende status inclusief tijdafhankelijke toestanden (`EXPIRED` en `PENDING`). */
export type EffectiveBadgeStatus = 'ACTIVE' | 'INACTIVE' | 'REVOKED' | 'EXPIRED' | 'PENDING';

export interface AuthUser {
  id: number;
  email: string;
  role: UserRole;
  first_name: string;
  last_name: string;
  phone: string | null;
  company_id: number | null;
  company_name: string | null;
}

export interface UserRecord extends AuthUser {
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Company {
  id: number;
  name: string;
  contact_email: string;
  phone: string | null;
  address: string | null;
  client_count?: number;
  badgeowner_count?: number;
  server_room_count?: number;
  created_at: string;
  updated_at: string;
}

export interface Datacenter {
  id: number;
  name: string;
  code: string;
  city: string;
  country: string;
  address: string;
  hall_count?: number;
  server_room_count?: number;
  created_at: string;
  updated_at: string;
}

export interface Hall {
  id: number;
  datacenter_id: number;
  name: string;
  code: string;
  floor: string | null;
  datacenter_name?: string;
  datacenter_code?: string;
  datacenter_city?: string;
  server_room_count?: number;
  created_at: string;
  updated_at: string;
}

export interface ServerRoom {
  id: number;
  hall_id: number;
  company_id: number | null;
  name: string;
  code: string;
  description: string | null;
  hall_name?: string;
  hall_code?: string;
  hall_floor?: string | null;
  datacenter_id?: number;
  datacenter_name?: string;
  datacenter_code?: string;
  datacenter_city?: string;
  company_name?: string | null;
  assigned_badge_count?: number;
  active_badge_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ServerRoomBadgeAccess {
  badge_id: number;
  user_id: number;
  badge_code: string;
  badge_type: BadgeType;
  status: BadgeStatus;
  effective_status: EffectiveBadgeStatus;
  is_expired: boolean;
  is_not_yet_valid: boolean;
  valid_from: string;
  valid_until: string | null;
  granted_at: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  is_active: boolean;
  company_name: string | null;
}

export interface BadgeInfo {
  id: number;
  badge_code: string;
  badge_type: BadgeType;
  status: BadgeStatus;
  effective_status: EffectiveBadgeStatus;
  is_expired: boolean;
  is_not_yet_valid: boolean;
  valid_from: string;
  valid_until: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

export interface BadgeOwner {
  id: number;
  email: string;
  role: 'BADGEOWNER';
  first_name: string;
  last_name: string;
  phone: string | null;
  company_id: number;
  company_name: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  badge: BadgeInfo | null;
  server_rooms: ServerRoom[];
}

export interface ScannerVerifyResult {
  granted: boolean;
  code: string;
  reason: string;
  checked_at: string;
  badge?: {
    id: number;
    badge_code: string;
    badge_type: BadgeType;
    status: BadgeStatus;
    effective_status: EffectiveBadgeStatus;
    valid_from: string;
    valid_until: string | null;
  };
  badgeowner?: {
    id: number;
    first_name: string;
    last_name: string;
    email: string;
    company_id: number;
    company_name: string | null;
    is_active: boolean;
  };
  server_room?: {
    id: number;
    code: string;
    name: string;
    company_id: number | null;
    company_name: string | null;
    hall_code: string;
    hall_name: string;
    datacenter_code: string;
    datacenter_name: string;
  };
}

export interface AccessLog {
  id: number;
  badge_code: string;
  badge_id: number | null;
  server_room_id: number | null;
  granted: boolean;
  reason: string;
  scanned_at: string;
  server_room_code: string | null;
  server_room_name: string | null;
  hall_code: string | null;
  hall_name: string | null;
  datacenter_code: string | null;
  datacenter_name: string | null;
  owner_first_name: string | null;
  owner_last_name: string | null;
  company_name: string | null;
}

export interface AccessLogsPage {
  logs: AccessLog[];
  total: number;
  limit: number;
  offset: number;
}

export interface AccessLogFilters {
  limit?: number;
  offset?: number;
  granted?: 'true' | 'false' | '';
  badge_code?: string;
  server_room_id?: number | null;
  search?: string;
  from?: string;
  to?: string;
}

export interface DailyScanStat {
  date: string;
  label: string;
  granted: number;
  denied: number;
  total: number;
}

export interface DenialReasonStat {
  reason: string;
  count: number;
}

export interface SuspiciousAlert {
  badge_code: string;
  denied_count: number;
  last_attempt_at: string | null;
  last_reason: string;
  last_room_code: string | null;
  badge_id: number | null;
  badgeowner_id: number | null;
  owner_name: string | null;
  company_name: string | null;
  badge_status: BadgeStatus | null;
  effective_status: EffectiveBadgeStatus | null;
  can_revoke: boolean;
}

export interface ExpiringBadge {
  badgeowner_id: number;
  first_name: string;
  last_name: string;
  email: string;
  company_name: string | null;
  badge_id: number;
  badge_code: string;
  valid_until: string;
  hours_remaining: number;
  days_remaining: number;
}

export interface DatacenterOccupancy {
  id: number;
  code: string;
  name: string;
  city: string;
  total_rooms: number;
  assigned_rooms: number;
  free_rooms: number;
  occupancy_rate: number;
  active_badges: number;
}

export interface ScannerAnalytics {
  generated_at: string;
  totals: {
    total_scans: number;
    granted_scans: number;
    denied_scans: number;
    grant_rate: number;
  };
  daily_activity: DailyScanStat[];
  top_denial_reasons: DenialReasonStat[];
  suspicious_alerts: SuspiciousAlert[];
  expiring_badges: ExpiringBadge[];
  datacenter_occupancy: DatacenterOccupancy[];
}

// Admin Audit Trail modellen (sluiten aan op `/api/audit-logs` en `/api/audit-logs/export`)
export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'REVOKE_BADGE'
  | 'EXTEND_BADGE'
  | 'ASSIGN_ROOMS'
  | 'UPDATE_PROFILE';

export type AuditEntityType =
  | 'BADGEOWNER'
  | 'USER'
  | 'COMPANY'
  | 'DATACENTER'
  | 'HALL'
  | 'SERVER_ROOM'
  | 'PROFILE';

export interface AuditLog {
  id: number;
  actor_id: number | null;
  actor_email: string;
  actor_role: UserRole | 'SYSTEM';
  actor_name: string | null;
  action: AuditAction;
  entity_type: AuditEntityType;
  entity_id: number | null;
  entity_label: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLogsPage {
  logs: AuditLog[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuditLogFilters {
  limit?: number;
  offset?: number;
  action?: AuditAction | '';
  entity_type?: AuditEntityType | '';
  actor_role?: UserRole | 'SYSTEM' | '';
  search?: string;
  from?: string;
  to?: string;
}
