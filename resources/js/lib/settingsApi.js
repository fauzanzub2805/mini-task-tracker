import { ApiError, csrfToken } from './messagingApi.js';
import { translate } from './i18n.js';

const headers = () => ({ Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-TOKEN': csrfToken() });

export const settingsApi = {
    async update(changes) {
        const response = await fetch('/settings/preferences', {
            method: 'PATCH', credentials: 'same-origin', headers: headers(),
            body: JSON.stringify(changes),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
            const message = response.status === 401 || response.status === 419
                ? translate('settings.sessionExpired')
                : response.status === 422 && data?.errors?.whatsapp_number
                    ? translate(changes.whatsapp_number === undefined ? 'settings.whatsappNeedsNumber' : 'settings.invalidNumber')
                    : translate('settings.saveFailed');
            throw new ApiError(message, response.status, data);
        }
        return data?.data;
    },

    /** Kirim tautan ganti password ke email user yang sedang login. */
    async sendPasswordLink() {
        const response = await fetch('/settings/password/email', {
            method: 'POST', credentials: 'same-origin', headers: headers(),
        });
        const data = await response.json().catch(() => null);
        if (response.ok) return data;
        const message = response.status === 401 || response.status === 419
            ? translate('settings.sessionExpired')
            : response.status === 429
                ? translate('settings.password.throttled')
                : response.status === 503
                    ? translate('settings.password.mailFailed')
                    : translate('settings.password.failed');
        throw new ApiError(message, response.status, data);
    },
};
