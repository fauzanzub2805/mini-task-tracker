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

    /**
     * Ganti password. Galat 422 dikembalikan per field (sudah diterjemahkan)
     * lewat `error.fields` agar bisa ditampilkan di bawah input terkait.
     */
    async changePassword({ current_password, password, password_confirmation }) {
        const response = await fetch('/settings/password', {
            method: 'PUT', credentials: 'same-origin', headers: headers(),
            body: JSON.stringify({ current_password, password, password_confirmation }),
        });
        const data = await response.json().catch(() => null);
        if (response.ok) return data;

        let message = translate('settings.password.failed');
        const fields = {};
        if (response.status === 401 || response.status === 419) message = translate('settings.sessionExpired');
        else if (response.status === 429) message = translate('settings.password.throttled');
        else if (response.status === 422) {
            if (data?.errors?.current_password) fields.current_password = translate('settings.password.currentWrong');
            if (data?.errors?.password) {
                const text = data.errors.password.join(' ');
                fields.password = translate(/different/i.test(text) ? 'settings.password.sameAsCurrent'
                    : /confirmation/i.test(text) ? 'settings.password.mismatch' : 'settings.password.tooShort');
            }
            message = translate('settings.password.checkInput');
        }
        const error = new ApiError(message, response.status, data);
        error.fields = fields;
        throw error;
    },
};
