/**
 * Overzichtsdashboard & Security Analytics (`/dashboard`, uitsluitend `SUPERADMIN`).
 *
 * Laadt parallel (`Promise.all`) alle kernstatistieken + `GET /api/scanners/analytics` en berekent
 * via Angular `computed()` signals:
 * - KPI-tellers (actieve/geblokkeerde badges, bezettingsgraad)
 * - Pure SVG donut-chart (`stroke-dashoffset` berekening zonder externe chart-library)
 * - 7-daagse staafgrafiek en top weigeringsredenen
 * - Actiegerichte security alerts (1-klik Noodstop/Intrekken) en verloop-radar (1-klik +30 dagen)
 */
import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AccessLog,
  BadgeOwner,
  Company,
  Datacenter,
  ExpiringBadge,
  ScannerAnalytics,
  ServerRoom,
  SuspiciousAlert,
} from '../../core/models';
import { ApiError } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DatacenterApiService } from '../../core/services/datacenter-api.service';
import { UiFeedbackService } from '../../core/services/ui-feedback.service';

@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, RouterLink],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(DatacenterApiService);
  private readonly ui = inject(UiFeedbackService);
  readonly auth = inject(AuthService);

  // Omtrek van de SVG-cirkel (straal r = 46) voor het berekenen van `stroke-dashoffset` in de donut-chart
  readonly donutCircumference = 2 * Math.PI * 46;

  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly busyActionId = signal<string | null>(null);

  readonly datacenters = signal<Datacenter[]>([]);
  readonly serverRooms = signal<ServerRoom[]>([]);
  readonly companies = signal<Company[]>([]);
  readonly badgeowners = signal<BadgeOwner[]>([]);
  readonly logs = signal<AccessLog[]>([]);
  readonly analytics = signal<ScannerAnalytics | null>(null);

  readonly activeBadgeCount = computed(
    () => this.badgeowners().filter((b) => b.badge?.effective_status === 'ACTIVE').length
  );

  readonly blockedBadgeCount = computed(
    () =>
      this.badgeowners().filter((b) => b.badge && b.badge.effective_status !== 'ACTIVE').length
  );

  readonly assignedRoomCount = computed(
    () => this.serverRooms().filter((r) => r.company_id !== null).length
  );

  readonly overallOccupancyRate = computed(() => {
    const total = this.serverRooms().length;
    if (total === 0) return 0;
    return Math.round((this.assignedRoomCount() / total) * 100);
  });

  readonly suspiciousAlerts = computed(() => this.analytics()?.suspicious_alerts ?? []);
  readonly expiringBadges = computed(() => this.analytics()?.expiring_badges ?? []);
  readonly alertCount = computed(() => this.suspiciousAlerts().length);
  readonly expiringCount = computed(() => this.expiringBadges().length);

  readonly maxDailyValue = computed(() => {
    const days = this.analytics()?.daily_activity ?? [];
    const peak = days.reduce((max, d) => Math.max(max, d.granted, d.denied), 0);
    return Math.max(peak, 1);
  });

  readonly maxDenialReasonCount = computed(() => {
    const reasons = this.analytics()?.top_denial_reasons ?? [];
    const peak = reasons.reduce((max, r) => Math.max(max, r.count), 0);
    return Math.max(peak, 1);
  });

  // Berekent hoeveel van de SVG-cirkel ongevuld blijft op basis van het percentage verleende scans
  readonly grantedDashOffset = computed(() => {
    const totals = this.analytics()?.totals;
    if (!totals || totals.total_scans === 0) {
      return this.donutCircumference;
    }
    const ratio = totals.granted_scans / totals.total_scans;
    return this.donutCircumference * (1 - ratio);
  });

  barHeightPercent(value: number): number {
    if (value <= 0) return 0;
    return Math.max(10, Math.round((value / this.maxDailyValue()) * 100));
  }

  reasonWidthPercent(count: number): number {
    return Math.max(8, Math.round((count / this.maxDenialReasonCount()) * 100));
  }

  async ngOnInit(): Promise<void> {
    await this.loadDashboard();
  }

  /** Haalt alle dashboarddata parallel op zodat de pagina in één keer vlot laadt. */
  async loadDashboard(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const [datacenters, serverRooms, companies, badgeowners, logs, analytics] = await Promise.all([
        this.api.getDatacenters(),
        this.api.getServerRooms(),
        this.api.getCompanies(),
        this.api.getBadgeOwners(),
        this.api.getAccessLogs(15),
        this.api.getScannerAnalytics(),
      ]);

      this.datacenters.set(datacenters);
      this.serverRooms.set(serverRooms);
      this.companies.set(companies);
      this.badgeowners.set(badgeowners);
      this.logs.set(logs);
      this.analytics.set(analytics);
    } catch (err) {
      this.errorMessage.set(
        err instanceof ApiError ? err.message : 'Kon dashboardgegevens niet laden.'
      );
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * 1-klik Noodstop bij een verdachte security alert (>= 3 weigeringen in 24u):
   * vraagt eerst expliciete bevestiging via de eigen modal en zet de badge op `REVOKED`.
   */
  async quickRevokeBadge(alert: SuspiciousAlert): Promise<void> {
    if (!alert.badgeowner_id) return;
    const confirmed = await this.ui.confirm({
      title: 'Noodstop — Badge intrekken',
      message: `Weet je zeker dat je badge ${alert.badge_code} (${alert.owner_name ?? 'onbekend'}) direct wilt intrekken (REVOKED)? De toegang wordt per direct geblokkeerd.`,
      confirmText: 'Direct intrekken',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }

    this.busyActionId.set(`revoke-${alert.badgeowner_id}`);
    this.errorMessage.set(null);

    try {
      await this.api.updateBadgeOwner(alert.badgeowner_id, { status: 'REVOKED' });
      this.ui.warning(`Badge ${alert.badge_code} is per direct ingetrokken (REVOKED).`);
      await this.loadDashboard();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Kon badge niet intrekken.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    } finally {
      this.busyActionId.set(null);
    }
  }

  /**
   * 1-klik verlenging vanuit de verloop-radar: telt 30 dagen op bij de huidige einddatum
   * (of vanaf nu als de badge al bijna/net verlopen was) en herlaadt direct het dashboard.
   */
  async quickExtendBadge(item: ExpiringBadge): Promise<void> {
    this.busyActionId.set(`extend-${item.badgeowner_id}`);
    this.errorMessage.set(null);

    try {
      const baseMs = Math.max(Date.now(), Date.parse(item.valid_until));
      const nextValidUntil = new Date(baseMs + 30 * 24 * 60 * 60 * 1000).toISOString();

      await this.api.updateBadgeOwner(item.badgeowner_id, {
        badge_type: 'TEMPORARY',
        valid_until: nextValidUntil,
      });
      this.ui.success(
        `Tijdelijke badge ${item.badge_code} (${item.first_name} ${item.last_name}) is met 30 dagen verlengd.`
      );
      await this.loadDashboard();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Kon badge niet verlengen.';
      this.errorMessage.set(msg);
      this.ui.error(msg);
    } finally {
      this.busyActionId.set(null);
    }
  }
}
