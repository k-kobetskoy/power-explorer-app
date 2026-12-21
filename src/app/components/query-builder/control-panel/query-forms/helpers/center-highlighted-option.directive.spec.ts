import { Component, CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CenterHighlightedOptionDirective } from './center-highlighted-option.directive';

// The tag name is the selector of the directive. The real list is 1 px high until the overlay has placed it.
@Component({
  imports: [CenterHighlightedOptionDirective],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <hlm-select-content appCenterHighlightedOption [style.height.px]="height()"
      style="display: block; position: relative; overflow-y: auto; width: 200px">
      @for (index of indexes; track index) {
        <hlm-select-item style="display: block; height: 40px" [attr.data-highlighted]="index === highlighted ? '' : null">{{ index }}</hlm-select-item>
      }
    </hlm-select-content>`
})
class HostComponent {
  readonly indexes = Array.from({ length: 30 }, (_, index) => index);
  readonly height = signal(1);
  highlighted = 15;
}

describe('CenterHighlightedOptionDirective (PER-205)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let list: HTMLElement;

  const afterResize = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve))));

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    list = fixture.nativeElement.querySelector('hlm-select-content');
  });

  afterEach(() => fixture.nativeElement.remove());

  it('puts the highlighted option in the middle of the list once the list has its size', async () => {
    list.scrollTop = 600;
    await afterResize();
    expect(list.scrollTop).toBe(600);

    fixture.componentInstance.height.set(200);
    fixture.detectChanges();
    await afterResize();

    const option = list.querySelector<HTMLElement>('hlm-select-item[data-highlighted]');
    const listBox = list.getBoundingClientRect();
    const optionBox = option!.getBoundingClientRect();
    expect(optionBox.top).toBeGreaterThanOrEqual(listBox.top);
    expect(optionBox.bottom).toBeLessThanOrEqual(listBox.bottom);
    expect(list.scrollTop).toBe(15 * 40 - (200 - 40) / 2);
  });

  it('does nothing when no option is highlighted', async () => {
    fixture.componentInstance.highlighted = -1;
    fixture.componentInstance.height.set(200);
    fixture.detectChanges();
    await afterResize();

    expect(list.scrollTop).toBe(0);
  });

  it('acts once: the list is left alone when it changes size again', async () => {
    fixture.componentInstance.height.set(200);
    fixture.detectChanges();
    await afterResize();
    list.scrollTop = 100;

    fixture.componentInstance.height.set(150);
    fixture.detectChanges();
    await afterResize();

    expect(list.scrollTop).toBe(100);
  });
});
