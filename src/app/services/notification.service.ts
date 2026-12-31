import { Injectable } from '@angular/core';
import { toast } from '@spartan-ng/brain/sonner';

@Injectable({ providedIn: 'root' })

export class NotificationService {
    showSuccess(message: string, action: string = 'Close', duration: number = 5000): void {
        toast.success(message, { duration, action: { label: action, onClick: () => { } } });
    }

    /** A toast with an `id` takes the place of the one with the same id. */
    showError(message: string, action: string = 'Close', duration: number = 5000, onAction: () => void = () => { }, id?: string): void {
        toast.error(message, { id, duration, action: { label: action, onClick: onAction } });
    }

    showWarning(message: string, action: string = 'Close', duration: number = 5000): void {
        toast.warning(message, { duration, action: { label: action, onClick: () => undefined } });
    }

    showInfo(message: string, action: string = 'Close', duration: number = 5000): void {
        toast.info(message, { duration, action: { label: action, onClick: () => { } } });
    }
}
