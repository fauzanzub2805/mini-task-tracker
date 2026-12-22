import { useEffect, useState } from 'react';
import { useI18n } from '../../lib/i18n.js';
import { BrandPanel, LanguageSwitch } from '../login/LoginApp.jsx';
import { submitPasswordForm, validatePasswordForm } from './passwordApi.js';

function Field({ name, type = 'password', label, autoComplete, value, error, onChange, readOnly = false }) {
    return <div className="signin-field">
        <label htmlFor={name}>{label}</label>
        <div className="signin-input-wrap"><input id={name} name={name} type={type} autoComplete={autoComplete} required readOnly={readOnly} value={value} onChange={e => onChange(name, e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${name}-error` : undefined} /></div>
        {error && <p className="signin-field-error" id={`${name}-error`}>{error}</p>}
    </div>;
}

/**
 * Halaman lupa password (mode "forgot") dan atur ulang password (mode "reset").
 * Tampilan memakai kerangka halaman login. Respons "link terkirim" sengaja
 * sama untuk email terdaftar maupun tidak.
 */
export function PasswordApp({ mode = 'forgot', token = '', email: initialEmail = '', csrfToken = '' }) {
    const { t } = useI18n();
    const reset = mode === 'reset';
    const [values, setValues] = useState({ email: initialEmail, password: '', password_confirmation: '' });
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState(null);

    useEffect(() => {
        if (typeof document === 'undefined') return;
        document.title = [t(reset ? 'password.resetTitle' : 'password.forgotTitle'), ...document.title.split(' · ').slice(1)].join(' · ');
    }, [t, reset]);

    function change(name, value) {
        setValues(current => ({ ...current, [name]: value }));
        setErrors(current => ({ ...current, [name]: undefined }));
    }

    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        const found = validatePasswordForm(mode, values);
        setErrors(found);
        setResult(null);
        if (Object.keys(found).length) return;
        setBusy(true);
        const outcome = await submitPasswordForm(mode, { ...values, token }, csrfToken);
        setBusy(false);
        setErrors(outcome.fields);
        setResult(outcome);
        if (outcome.ok) setValues(current => ({ ...current, password: '', password_confirmation: '' }));
    }

    const done = result?.ok;
    return <div className="signin-page" data-testid="password-page">
        <main className="signin-card">
            <BrandPanel />
            <section className="signin-content" aria-labelledby="password-title">
                <LanguageSwitch />
                <h1 id="password-title">{t(reset ? 'password.resetTitle' : 'password.forgotTitle')}</h1>
                <p className="signin-lead">{t(reset ? 'password.resetLead' : 'password.forgotLead')}</p>
                {result && <p className={result.ok ? 'signin-status' : 'signin-alert'} role={result.ok ? 'status' : 'alert'}>{result.message}</p>}
                {done && reset
                    ? <a className="signin-button" href="/login">{t('password.goToSignIn')}</a>
                    : !result?.invalidLink && <form className="signin-form" noValidate onSubmit={submit} aria-busy={busy}>
                        <Field name="email" type="email" label={t('login.emailLabel')} autoComplete="username" value={values.email} error={errors.email} onChange={change} readOnly={reset && Boolean(initialEmail)} />
                        {reset && <>
                            <Field name="password" label={t('password.newLabel')} autoComplete="new-password" value={values.password} error={errors.password} onChange={change} />
                            <Field name="password_confirmation" label={t('password.confirmLabel')} autoComplete="new-password" value={values.password_confirmation} error={errors.password_confirmation} onChange={change} />
                        </>}
                        <button className="signin-button" type="submit" disabled={busy}>{busy ? t('login.processing') : t(reset ? 'password.resetSubmit' : 'password.sendLink')}</button>
                    </form>}
                {result?.invalidLink && <a className="signin-button" href="/forgot-password">{t('password.requestNewLink')}</a>}
                {!(done && reset) && <p className="signin-support"><a href="/login">{t('password.backToSignIn')}</a></p>}
            </section>
        </main>
    </div>;
}
