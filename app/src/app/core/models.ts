export type UserRole = 'SUPERADMIN' | 'NOC_ADMIN' | 'SECURITY' | 'CLIENT' | 'BADGEOWNER';

export type BadgeType = 'PERMANENT' | 'TEMPORARY';
export type BadgeStatus = 'ACTIVE' | 'INACTIVE' | 'REVOKED';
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
  created_at?: string;
  updated_at?: string;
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
