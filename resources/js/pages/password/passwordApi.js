import { translate } from '../../lib/i18n.js';

export const FORGOT_ENDPOINT = '/auth/forgot-password';
export const RESET_ENDPOINT = '/auth/reset-password';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validasi sisi klien untuk form lupa/reset password. */
export function validatePasswordForm(mode, { email, password = '', password_confirmation = '' }) {
    const errors = {};
    const trimmed = (email ?? '').trim();
    if (!trimmed) errors.email = translate('login.errors.emailRequired');
    else if (!EMAIL_PATTERN.test(trimmed)) errors.email = translate('login.errors.emailInvalid');
    if (mode === 'reset') {
        if (password.length < 8) errors.password = translate('password.errors.tooShort');
        else if (password !== password_confirmation) errors.password_confirmation = translate('password.errors.mismatch');
    }
    return errors;
}

/** Kirim form; mengembalikan { ok, message, fields }. Tidak melempar galat. */
export async function submitPasswordForm(mode, values, csrfToken) {
    const body = mode === 'reset'
        ? { token: values.token, email: values.email.trim(), password: values.password, password_confirmation: values.password_confirmation }
        : { email: values.email.trim() };
    let response;
    try {
        response = await fetch(mode === 'reset' ? RESET_ENDPOINT : FORGOT_ENDPOINT, {
            method: 'POST', credentials: 'same-origin',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-TOKEN': csrfToken },
            body: JSON.stringify(body),
        });
    } catch {
        return { ok: false, message: translate('login.errors.network'), fields: {} };
    }
    if (response.ok) {
        return { ok: true, message: translate(mode === 'reset' ? 'password.resetDone' : 'password.linkSent'), fields: {} };
    }
    const data = await response.json().catch(() => null);
    if (response.status === 419) return { ok: false, message: translate('login.errors.csrf'), fields: {} };
    if (response.status === 429) return { ok: false, message: translate('password.errors.throttled'), fields: {} };
    if (response.status === 422) {
        const fields = {};
        if (data?.errors?.token) return { ok: false, message: translate('password.errors.invalidLink'), fields, invalidLink: true };
        if (data?.errors?.email) fields.email = translate('login.errors.emailInvalid');
        if (data?.errors?.password) fields.password = translate(/confirmation/i.test(data.errors.password.join(' ')) ? 'password.errors.mismatch' : 'password.errors.tooShort');
        return { ok: false, message: translate('login.errors.checkInput'), fields };
    }
    return { ok: false, message: translate('login.errors.server'), fields: {} };
}
