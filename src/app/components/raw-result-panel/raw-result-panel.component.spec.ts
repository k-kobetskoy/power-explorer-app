import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { ThemeService } from 'src/app/services/theme.service';
import { RawResultPanelComponent } from './raw-result-panel.component';

describe('RawResultPanelComponent', () => {
  let fixture: ComponentFixture<RawResultPanelComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RawResultPanelComponent],
      providers: [{ provide: ThemeService, useValue: { resolvedTheme$: of('dark') } }],
    });
    fixture = TestBed.createComponent(RawResultPanelComponent);
    fixture.componentInstance.dataSource = new BehaviorSubject({ a: 1 });
    fixture.detectChanges();
  });

  it('destroys the CodeMirror view when the component is destroyed', () => {
    const view = fixture.componentInstance.editorView;
    spyOn(view, 'destroy').and.callThrough();
    fixture.destroy();
    expect(view.destroy).toHaveBeenCalled();
  });
});
