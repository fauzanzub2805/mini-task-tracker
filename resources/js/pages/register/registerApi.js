import { translate } from '../../lib/i18n.js';

export const REGISTER_ENDPOINT = '/auth/register';
export const NAME_MAX = 100;
export const PASSWORD_MIN = 8;

/** Validasi sisi klien untuk form registrasi undangan. */
export function validateRegistration({ name = '', password = '', password_confirmation = '' }) {
    const errors = {};
    const trimmed = name.trim();
    if (!trimmed) errors.name = translate('register.errors.nameRequired');
    else if (trimmed.length > NAME_MAX) errors.name = translate('register.errors.nameTooLong');
    if (password.length < PASSWORD_MIN) errors.password = translate('password.errors.tooShort');
    else if (password !== password_confirmation) errors.password_confirmation = translate('password.errors.mismatch');
    return errors;
}

/**
 * Tukarkan token undangan menjadi akun. Mengembalikan
 * { ok, message, fields, invalidLink }. Tidak melempar galat.
 * Email dan peran ditentukan server dari undangan, bukan dari form.
 */
export async function submitRegistration({ token, name, password }, csrfToken) {
    let response;
    try {
        response = await fetch(REGISTER_ENDPOINT, {
            method: 'POST', credentials: 'same-origin',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-TOKEN': csrfToken },
            body: JSON.stringify({ token, name: name.trim(), password }),
        });
    } catch {
        return { ok: false, message: translate('login.errors.network'), fields: {} };
    }
    if (response.ok) return { ok: true, message: '', fields: {} };

    const data = await response.json().catch(() => null);
    if (response.status === 419) return { ok: false, message: translate('login.errors.csrf'), fields: {} };
    if (response.status === 429) return { ok: false, message: translate('register.errors.throttled'), fields: {} };
    if (response.status === 422) {
        if (data?.errors?.token) return { ok: false, message: '', fields: {}, invalidLink: true };
        const fields = {};
        if (data?.errors?.name) fields.name = translate(name.trim() ? 'register.errors.nameTooLong' : 'register.errors.nameRequired');
        if (data?.errors?.password) fields.password = translate('password.errors.tooShort');
        return { ok: false, message: translate('login.errors.checkInput'), fields };
    }
    return { ok: false, message: translate('login.errors.server'), fields: {} };
}
