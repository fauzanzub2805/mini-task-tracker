import { useEffect, useState } from 'react';
import { useI18n } from '../../lib/i18n.js';
import { BrandPanel, LanguageSwitch } from '../login/LoginApp.jsx';
import { NAME_MAX, submitRegistration, validateRegistration } from './registerApi.js';

const KNOWN_ROLES = ['admin', 'manager', 'staff'];

function Field({ name, type = 'password', label, autoComplete, value, error, onChange, readOnly = false, maxLength }) {
    return <div className="signin-field">
        <label htmlFor={name}>{label}</label>
        <div className="signin-input-wrap"><input id={name} name={name} type={type} autoComplete={autoComplete} required readOnly={readOnly} maxLength={maxLength} value={value} onChange={e => onChange(name, e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${name}-error` : undefined} /></div>
        {error && <p className="signin-field-error" id={`${name}-error`}>{error}</p>}
    </div>;
}

/**
 * Halaman registrasi dari tautan undangan (/register?token=...). Server
 * sudah memeriksa token: bila tidak berlaku, hanya pesan yang ditampilkan.
 * Email dan peran berasal dari undangan dan tidak bisa diubah di sini.
 */
export function RegisterApp({ valid = false, token = '', email = '', role = null, csrfToken = '', redirect = url => window.location.assign(url) }) {
    const { t } = useI18n();
    const [values, setValues] = useState({ name: '', password: '', password_confirmation: '' });
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [usable, setUsable] = useState(Boolean(valid && token));
    const title = t(usable ? 'register.title' : 'register.invalidTitle');

    useEffect(() => {
        if (typeof document === 'undefined') return;
        document.title = [title, ...document.title.split(' · ').slice(1)].join(' · ');
    }, [title]);

    function change(name, value) {
        setValues(current => ({ ...current, [name]: value }));
        setErrors(current => ({ ...current, [name]: undefined }));
    }

    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        const found = validateRegistration(values);
        setErrors(found);
        setMessage('');
        if (Object.keys(found).length) return;
        setBusy(true);
        const outcome = await submitRegistration({ token, ...values }, csrfToken);
        if (outcome.ok) {
            // Server sudah membuat sesi; tombol tetap nonaktif sampai halaman berpindah.
            redirect('/dashboard');
            return;
        }
        setBusy(false);
        if (outcome.invalidLink) {
            setUsable(false);
            return;
        }
        setErrors(outcome.fields);
        setMessage(outcome.message);
    }

    const roleLabel = KNOWN_ROLES.includes(role) ? t(`common.role.${role}`) : (role ?? '');

    return <div className="signin-page" data-testid="register-page">
        <main className="signin-card">
            <BrandPanel />
            <section className="signin-content" aria-labelledby="register-title">
                <LanguageSwitch />
                <h1 id="register-title">{title}</h1>
                {usable ? <>
                    <p className="signin-lead">{t('register.lead', { role: roleLabel })}</p>
                    {message && <p className="signin-alert" role="alert">{message}</p>}
                    <form className="signin-form" noValidate onSubmit={submit} aria-busy={busy}>
                        <Field name="email" type="email" label={t('login.emailLabel')} autoComplete="username" value={email} onChange={() => {}} readOnly />
                        <Field name="name" type="text" label={t('register.name')} autoComplete="name" maxLength={NAME_MAX} value={values.name} error={errors.name} onChange={change} />
                        <Field name="password" label={t('register.password')} autoComplete="new-password" value={values.password} error={errors.password} onChange={change} />
                        <Field name="password_confirmation" label={t('register.confirm')} autoComplete="new-password" value={values.password_confirmation} error={errors.password_confirmation} onChange={change} />
                        <button className="signin-button" type="submit" disabled={busy}>{busy ? t('login.processing') : t('register.submit')}</button>
                    </form>
                    <p className="signin-support">{t('register.haveAccount')} <a href="/login">{t('register.signIn')}</a></p>
                </> : <>
                    <p className="signin-lead" role="alert">{t('register.invalidLead')}</p>
                    <a className="signin-button" href="/login">{t('password.backToSignIn')}</a>
                </>}
            </section>
        </main>
    </div>;
}
