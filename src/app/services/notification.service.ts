import { Injectable } from '@angular/core';
import { toast } from '@spartan-ng/brain/sonner';

@Injectable({ providedIn: 'root' })

export class NotificationService {
    showSuccess(message: string, action: string = 'Close', duration: number = 5000): void {
        toast.success(message, { duration, action: { label: action, onClick: () => { } } });
    }

    showError(message: string, action: string = 'Close', duration: number = 5000): void {
        toast.error(message, { duration, action: { label: action, onClick: () => { } } });
    }

    showWarning(message: string, action: string = 'Close', duration: number = 5000): void {
        toast.warning(message, { duration, action: { label: action, onClick: () => undefined } });
    }

    showInfo(message: string, action: string = 'Close', duration: number = 5000): void {
        toast.info(message, { duration, action: { label: action, onClick: () => { } } });
    }
}
