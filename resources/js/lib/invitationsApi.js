// Klien API halaman Invitation (khusus admin). Memakai session cookie dan
// token CSRF dari <meta name="csrf-token">; galat dinormalisasi ke ApiError
// dengan pesan yang sudah diterjemahkan.

import { ApiError, csrfToken } from './messagingApi.js';
import { translate } from './i18n.js';

const headers = () => ({ Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-TOKEN': csrfToken() });

async function request(url, options, fallbackKey) {
    let response;
    try {
        response = await fetch(url, { credentials: 'same-origin', headers: headers(), ...options });
    } catch {
        throw new ApiError(translate('invitations.error.network'));
    }
    const data = await response.json().catch(() => null);
    if (response.ok) return data;

    let message = translate(fallbackKey);
    if (response.status === 401 || response.status === 419) message = translate('invitations.error.sessionExpired');
    else if (response.status === 403) message = translate('invitations.error.forbidden');
    throw new ApiError(message, response.status, data);
}

export const invitationsApi = {
    /** Daftar undangan: { rows, counts, ttlMinutes, page, lastPage, total }. */
    async list({ status = '', q = '', page = 1 } = {}) {
        const params = new URLSearchParams();
        if (status) params.set('status', status);
        if (q) params.set('q', q);
        if (page > 1) params.set('page', String(page));
        const query = params.toString();
        const data = await request(`/invitations${query ? `?${query}` : ''}`, { method: 'GET' }, 'invitations.error.loadFailed');
        return {
            rows: data?.data ?? [],
            counts: data?.counts ?? {},
            ttlMinutes: data?.ttl_minutes ?? null,
            page: data?.meta?.current_page ?? 1,
            lastPage: data?.meta?.last_page ?? 1,
            total: data?.meta?.total ?? (data?.data?.length ?? 0),
        };
    },

    /**
     * Kirim (atau kirim ulang) undangan. Galat 422 pada email dikembalikan
     * lewat `error.fields.email` agar tampil di bawah input.
     */
    async create({ email, role }) {
        try {
            const data = await request('/invitations', { method: 'POST', body: JSON.stringify({ email, role }) }, 'invitations.error.sendFailed');
            return { invitation: data?.data, mailSent: data?.meta?.mail_sent !== false };
        } catch (error) {
            if (error.status === 422) {
                const text = (error.data?.errors?.email ?? []).join(' ');
                if (text) {
                    const key = /terdaftar|taken|registered/i.test(text) ? 'invitations.error.emailRegistered'
                        : /diterima|accepted/i.test(text) ? 'invitations.error.alreadyAccepted'
                            : 'invitations.error.emailInvalid';
                    error.fields = { email: translate(key) };
                    error.message = translate(key);
                }
            }
            throw error;
        }
    },

    async revoke(id) {
        try {
            const data = await request(`/invitations/${id}`, { method: 'DELETE' }, 'invitations.error.revokeFailed');
            return data?.data;
        } catch (error) {
            if (error.status === 422) error.message = translate('invitations.error.cannotRevoke');
            throw error;
        }
    },
};
