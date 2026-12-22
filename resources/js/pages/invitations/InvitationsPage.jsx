import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { getIntlLocale, useI18n } from '../../lib/i18n.js';
import { invitationsApi } from '../../lib/invitationsApi.js';
import '../../../css/invitations.css';

export const INVITE_ROLES = ['staff', 'manager', 'admin'];
const FILTERS = ['all', 'pending', 'accepted', 'expired', 'revoked'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Undangan kedaluwarsa dalam hitungan menit, jadi daftar disegarkan berkala.
const REFRESH_MS = 15000;
const SEARCH_DELAY_MS = 300;

/** Validasi ringan sisi klien; server tetap jadi penentu akhir. */
export function validateInviteEmail(value, t) {
    const email = value.trim();
    if (!email) return t('invitations.error.emailRequired');
    if (!EMAIL_PATTERN.test(email) || email.length > 255) return t('invitations.error.emailInvalid');
    return '';
}

// Tanggal ringkas ("Dec 22, 2026, 10:05 AM") agar tabel tidak melebar.
function formatDateTime(value) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(getIntlLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
}

function stateDetail(row, t) {
    if (row.state === 'pending') return t('invitations.expiresAt', { time: formatDateTime(row.expires_at) });
    if (row.state === 'expired') return t('invitations.expiredAt', { time: formatDateTime(row.expires_at) });
    if (row.state === 'accepted' && row.accepted_at) return t('invitations.acceptedAt', { time: formatDateTime(row.accepted_at) });
    return '';
}

/**
 * Halaman Invitation (khusus admin): mengundang peserta baru lewat email
 * dengan peran global, lalu memantau, mengirim ulang, atau mencabut undangan.
 * Akun baru hanya lahir saat penerima menukarkan tautan di emailnya.
 */
export function InvitationsPage({ user = null }) {
    const { t } = useI18n();
    const id = useId();
    const canInvite = Boolean(user?.can?.invite);
    const emailRef = useRef(null);
    const sequence = useRef(0);

    const [email, setEmail] = useState('');
    const [role, setRole] = useState(INVITE_ROLES[0]);
    const [emailError, setEmailError] = useState('');
    const [sending, setSending] = useState(false);

    const [filter, setFilter] = useState('all');
    const [query, setQuery] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [list, setList] = useState(null);
    const [loading, setLoading] = useState(canInvite);
    const [loadError, setLoadError] = useState('');
    const [rowBusy, setRowBusy] = useState(null);
    const [notice, setNotice] = useState(null);

    const load = useCallback(async ({ silent = false } = {}) => {
        const current = ++sequence.current;
        if (!silent) setLoading(true);
        try {
            const result = await invitationsApi.list({ status: filter === 'all' ? '' : filter, q: search, page });
            if (current !== sequence.current) return;
            setList(result);
            setLoadError('');
            // Baris terakhir di halaman ini hilang (mis. dicabut): mundur ke halaman terakhir.
            if (page > result.lastPage) setPage(result.lastPage);
        } catch (failure) {
            if (current !== sequence.current) return;
            // Penyegaran latar tidak menimpa daftar yang sudah tampil.
            if (!silent) setLoadError(failure.message || t('invitations.error.loadFailed'));
        } finally {
            if (current === sequence.current) setLoading(false);
        }
    }, [filter, search, page, t]);

    useEffect(() => {
        if (canInvite) load();
    }, [canInvite, load]);

    useEffect(() => {
        if (!canInvite) return undefined;
        const timer = setInterval(() => {
            if (document.visibilityState !== 'hidden') load({ silent: true });
        }, REFRESH_MS);
        return () => clearInterval(timer);
    }, [canInvite, load]);

    useEffect(() => {
        const next = query.trim();
        if (next === search) return undefined;
        const timer = setTimeout(() => { setSearch(next); setPage(1); }, SEARCH_DELAY_MS);
        return () => clearTimeout(timer);
    }, [query, search]);

    if (!canInvite) {
        return <section className="invitations-page" aria-labelledby={`${id}-title`}>
            <h1 id={`${id}-title`}>{t('invitations.title')}</h1>
            <p className="invitations-lead" role="alert">{t('invitations.error.forbidden')}</p>
        </section>;
    }

    async function send(address, roleName, resend = false) {
        const result = await invitationsApi.create({ email: address, role: roleName });
        const sentTo = result.invitation?.email ?? address;
        setNotice(result.mailSent
            ? { kind: 'status', text: t(resend ? 'invitations.resent' : 'invitations.sent', { email: sentTo }) }
            : { kind: 'alert', text: t('invitations.mailFailed', { email: sentTo }) });
        await load({ silent: true });
    }

    async function submit(event) {
        event.preventDefault();
        if (sending) return;
        const found = validateInviteEmail(email, t);
        setEmailError(found);
        setNotice(null);
        if (found) {
            emailRef.current?.focus();
            return;
        }
        setSending(true);
        try {
            await send(email.trim(), role);
            setEmail('');
        } catch (failure) {
            if (failure.fields?.email) setEmailError(failure.fields.email);
            else setNotice({ kind: 'alert', text: failure.message || t('invitations.error.sendFailed') });
        } finally {
            setSending(false);
            emailRef.current?.focus();
        }
    }

    async function resend(row) {
        setRowBusy(row.id);
        setNotice(null);
        try {
            await send(row.email, row.role?.name ?? INVITE_ROLES[0], true);
        } catch (failure) {
            setNotice({ kind: 'alert', text: failure.message || t('invitations.error.sendFailed') });
        } finally {
            setRowBusy(null);
        }
    }

    async function revoke(row) {
        if (!window.confirm(t('invitations.confirmRevoke', { email: row.email }))) return;
        setRowBusy(row.id);
        setNotice(null);
        try {
            await invitationsApi.revoke(row.id);
            setNotice({ kind: 'status', text: t('invitations.revoked', { email: row.email }) });
        } catch (failure) {
            setNotice({ kind: 'alert', text: failure.message || t('invitations.error.revokeFailed') });
        } finally {
            setRowBusy(null);
            await load({ silent: true });
        }
    }

    function chooseFilter(next) {
        setFilter(next);
        setPage(1);
    }

    const rows = list?.rows ?? [];
    const counts = list?.counts ?? {};
    const filtered = filter !== 'all' || search !== '';
    const roleLabel = name => (INVITE_ROLES.includes(name) ? t(`common.role.${name}`) : name);

    return <section className="invitations-page" aria-labelledby={`${id}-title`}>
        <h1 id={`${id}-title`}>{t('invitations.title')}</h1>
        <p className="invitations-lead">{t('invitations.lead')}</p>

        <div className="invitations-card">
            <h2 id={`${id}-form-title`}>{t('invitations.form.title')}</h2>
            <form className="invitations-form" onSubmit={submit} noValidate aria-labelledby={`${id}-form-title`} aria-busy={sending}>
                <div className="invitations-field">
                    <label htmlFor={`${id}-email`}>{t('invitations.form.email')}</label>
                    <input
                        ref={emailRef}
                        id={`${id}-email`}
                        name="email"
                        type="email"
                        autoComplete="off"
                        inputMode="email"
                        maxLength={255}
                        placeholder={t('invitations.form.emailPlaceholder')}
                        value={email}
                        disabled={sending}
                        aria-invalid={Boolean(emailError)}
                        aria-describedby={emailError ? `${id}-email-error` : undefined}
                        onChange={event => { setEmail(event.target.value); setEmailError(''); }}
                    />
                    {emailError && <p className="invitations-field-error" id={`${id}-email-error`}>{emailError}</p>}
                </div>
                <div className="invitations-field">
                    <label htmlFor={`${id}-role`}>{t('invitations.form.role')}</label>
                    <select id={`${id}-role`} name="role" value={role} disabled={sending} aria-describedby={`${id}-role-hint`} onChange={event => setRole(event.target.value)}>
                        {INVITE_ROLES.map(name => <option key={name} value={name}>{t(`common.role.${name}`)}</option>)}
                    </select>
                </div>
                <button className="invitations-submit" type="submit" disabled={sending}>{sending ? t('invitations.form.sending') : t('invitations.form.submit')}</button>
            </form>
            <p className="invitations-hint" id={`${id}-role-hint`}>
                <strong>{t(`common.role.${role}`)}:</strong> {t(`invitations.roleHint.${role}`)}
                {list?.ttlMinutes ? ` ${t('invitations.form.hint', { minutes: list.ttlMinutes })}` : ''}
            </p>
        </div>

        <div className="invitations-card">
            <h2 id={`${id}-list-title`}>{t('invitations.list.title')}</h2>
            {notice && <p className={notice.kind === 'alert' ? 'invitations-alert' : 'invitations-status'} role={notice.kind}>{notice.text}</p>}

            <div className="invitations-toolbar">
                <div className="invitations-filters" role="group" aria-label={t('invitations.filter.label')}>
                    {FILTERS.map(name => <button key={name} type="button" aria-pressed={filter === name} onClick={() => chooseFilter(name)}>
                        {t(name === 'all' ? 'invitations.filter.all' : `invitations.state.${name}`)}
                        {counts[name] !== undefined && <span>{counts[name]}</span>}
                    </button>)}
                </div>
                <input
                    className="invitations-search"
                    type="search"
                    aria-label={t('invitations.search')}
                    placeholder={t('invitations.search')}
                    maxLength={255}
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                />
            </div>

            {loadError && <p className="invitations-alert" role="alert">{loadError} <button type="button" onClick={() => load()}>{t('invitations.retry')}</button></p>}
            {loading && !list && <p className="invitations-empty" role="status">{t('invitations.loading')}</p>}
            {list && rows.length === 0 && !loadError && <p className="invitations-empty">{t(filtered ? 'invitations.emptyFiltered' : 'invitations.empty')}</p>}

            {rows.length > 0 && <div className="invitations-table-scroll" tabIndex={0} role="region" aria-labelledby={`${id}-list-title`}>
                <table className="invitations-table">
                    <thead><tr>
                        <th scope="col">{t('invitations.col.email')}</th>
                        <th scope="col">{t('invitations.col.role')}</th>
                        <th scope="col">{t('invitations.col.status')}</th>
                        <th scope="col">{t('invitations.col.invitedBy')}</th>
                        <th scope="col">{t('invitations.col.invited')}</th>
                        <th scope="col"><span className="sr-only">{t('invitations.col.actions')}</span></th>
                    </tr></thead>
                    <tbody>{rows.map(row => {
                        const detail = stateDetail(row, t);
                        const busy = rowBusy === row.id;
                        return <tr key={row.id}>
                            <th scope="row" className="invitations-email">{row.email}</th>
                            <td>{roleLabel(row.role?.name ?? '')}</td>
                            <td>
                                <span className={`invitations-badge is-${row.state}`}>{t(`invitations.state.${row.state}`)}</span>
                                {detail && <small className="invitations-detail">{detail}</small>}
                            </td>
                            <td>{row.invited_by?.name ?? t('invitations.system')}</td>
                            <td>{formatDateTime(row.created_at)}</td>
                            <td className="invitations-actions">
                                {row.state !== 'accepted' && <button type="button" disabled={busy} aria-label={t('invitations.resendFor', { email: row.email })} onClick={() => resend(row)}>{t('invitations.resend')}</button>}
                                {row.state === 'pending' && <button type="button" className="is-danger" disabled={busy} aria-label={t('invitations.revokeFor', { email: row.email })} onClick={() => revoke(row)}>{t('invitations.revoke')}</button>}
                            </td>
                        </tr>;
                    })}</tbody>
                </table>
            </div>}

            {list && list.lastPage > 1 && <nav className="invitations-pagination" aria-label={t('invitations.pagination')}>
                <button type="button" disabled={list.page <= 1} onClick={() => setPage(list.page - 1)}>{t('invitations.prev')}</button>
                <span>{t('invitations.pageOf', { page: list.page, last: list.lastPage })}</span>
                <button type="button" disabled={list.page >= list.lastPage} onClick={() => setPage(list.page + 1)}>{t('invitations.next')}</button>
            </nav>}
        </div>
    </section>;
}
