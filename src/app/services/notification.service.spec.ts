import { ComponentFixture, TestBed } from '@angular/core/testing';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmToaster } from '@spartan-ng/helm/sonner';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  let service: NotificationService;
  let toaster: ComponentFixture<HlmToaster>;

  beforeEach(() => {
    service = TestBed.inject(NotificationService);
    toaster = TestBed.createComponent(HlmToaster);
  });

  // The toast store is a module-level singleton shared by all specs.
  afterEach(() => toast.dismiss());

  for (const [method, type] of [['showSuccess', 'success'], ['showError', 'error'], ['showWarning', 'warning'], ['showInfo', 'info']] as const) {
    it(`${method} shows a ${type} toast with a Close button in hlm-toaster`, async () => {
      service[method]('Something happened');
      toaster.detectChanges();
      await toaster.whenStable();

      const shown: HTMLElement = toaster.nativeElement.querySelector('[data-sonner-toast]');
      expect(shown?.getAttribute('data-type')).toBe(type);
      expect(shown?.textContent).toContain('Something happened');
      expect(shown?.querySelector('button')?.textContent?.trim()).toBe('Close');
    });
  }
});
