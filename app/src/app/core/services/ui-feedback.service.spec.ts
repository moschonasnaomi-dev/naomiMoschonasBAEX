import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UiFeedbackService } from './ui-feedback.service';

describe('UiFeedbackService', () => {
  let service: UiFeedbackService;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
    service = TestBed.inject(UiFeedbackService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('toont toasts en laat ze automatisch verdwijnen na de opgegeven duur', () => {
    service.success('Opgeslagen!', 2000);
    expect(service.toasts().length).toBe(1);
    expect(service.toasts()[0].type).toBe('success');

    vi.advanceTimersByTime(2000);
    expect(service.toasts().length).toBe(0);
  });

  it('laat een toast ook handmatig sluiten', () => {
    const id = service.error('Foutmelding', 5000);
    expect(service.toasts().length).toBe(1);

    service.dismissToast(id);
    expect(service.toasts().length).toBe(0);
  });

  it('opent de bevestigingsmodal en geeft true of false terug via de Promise', async () => {
    const promiseAccept = service.confirm({
      title: 'Verwijderen',
      message: 'Weet je het zeker?',
      confirmText: 'Ja',
    });

    expect(service.confirmDialog()?.title).toBe('Verwijderen');
    service.resolveConfirm(true);
    expect(await promiseAccept).toBe(true);
    expect(service.confirmDialog()).toBeNull();

    const promiseCancel = service.confirm({
      title: 'Intrekken',
      message: 'Badge intrekken?',
    });
    service.resolveConfirm(false);
    expect(await promiseCancel).toBe(false);
  });
});
