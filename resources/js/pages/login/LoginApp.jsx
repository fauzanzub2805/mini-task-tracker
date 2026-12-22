import { useEffect, useState } from 'react';
import { useLogin } from './useLogin.js';
import { LOCALES, useI18n } from '../../lib/i18n.js';

/** Skenario preview → kunci label i18n (diterjemahkan saat render). */
export const PREVIEW_STATES = {
    signin: 'login.preview.signin', loading: 'login.preview.loading', 'wrong-password': 'login.preview.wrongPassword',
    'account-not-found': 'login.preview.accountNotFound', otp: 'login.preview.otp',
    'otp-loading': 'login.preview.otpLoading', 'wrong-token': 'login.preview.wrongToken', success: 'login.preview.success',
};
/** Nama bahasa ditulis dalam bahasanya sendiri (endonim), tidak diterjemahkan. */
const LANGUAGE_NAMES = { en: 'English', id: 'Bahasa Indonesia' };

function Icon({ kind }) {
    return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {kind === 'email' ? <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m3 6 9 6 9-6" /></> : <><rect x="4" y="10" width="16" height="12" rx="3" /><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v4" /></>}
    </svg>;
}
export function BrandPanel() {
    const { t } = useI18n();
    return <aside className="signin-brand" aria-label="Rekayasa Task Tracker">
        <div className="signin-logo"><svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#444ce7" /><path d="M10 9v15m6-10v10m6-13v13" stroke="white" strokeWidth="3" strokeLinecap="round" /></svg><div><strong>Rekayasa</strong><span>Task Tracker</span></div></div>
        <p>{t('login.tagline')}</p>
        <img className="signin-illustration" src="/images/login-illustration.png" alt="" />
    </aside>;
}
function LoadingPanel() {
    const { t } = useI18n();
    return <div className="signin-loading" role="status" aria-label={t('login.processing')} aria-live="polite"><svg className="signin-spinner" viewBox="0 0 100 100" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <rect key={i} x="45" y="2" width="10" height="23" rx="5" fill="#e74d53" opacity={(12 - i) / 12} transform={`rotate(${i * 30} 50 50)`} />)}</svg><span className="sr-only">{t('login.processing')}</span></div>;
}
function Notice({ title, message, warning = false, onReload }) {
    const { t } = useI18n();
    return <div className={`signin-notice ${warning ? 'is-warning' : ''}`} role="alert" data-testid="login-alert"><span aria-hidden="true">ⓘ</span><div><strong>{title}</strong><p>{message}</p>{onReload && <button type="button" onClick={onReload}>{t('login.reloadPage')}</button>}</div></div>;
}
function Support() {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    return <footer className="signin-support">{t('login.supportPrompt')} <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{t('login.supportAdmin')}</button>{open && <p role="status">{t('login.supportHelp')}</p>}</footer>;
}
export function LanguageSwitch() {
    const { t, locale, setLocale } = useI18n();
    return <div className="signin-lang" role="group" aria-label={t('login.languageSwitch')}>
        {LOCALES.map(code => <button key={code} type="button" lang={code} title={LANGUAGE_NAMES[code]} aria-label={LANGUAGE_NAMES[code]} aria-pressed={locale === code} onClick={() => setLocale(code)}>{code.toUpperCase()}</button>)}
    </div>;
}
function CredentialsForm({ login, preview = false }) {
    const { t } = useI18n();
    return <form className="signin-form" noValidate onSubmit={preview ? e => e.preventDefault() : login.submit} aria-busy={login.loading}>
        <div className="signin-field"><label htmlFor="email">{t('login.emailLabel')}</label><div className="signin-input-wrap"><input id="email" name="email" type="email" autoComplete="username" required placeholder={t('login.emailPlaceholder')} value={login.email} onChange={e => { login.setEmail(e.target.value); login.clearFieldError('email'); }} aria-invalid={!!login.errors.email} aria-describedby={login.errors.email ? 'email-error' : undefined} /><span className="signin-input-icon"><Icon kind="email" /></span></div>{login.errors.email && <p className="signin-field-error" id="email-error">{login.errors.email}</p>}</div>
        <div className="signin-field"><label htmlFor="password">{t('login.passwordLabel')}</label><div className="signin-input-wrap"><input id="password" name="password" type={login.showPassword ? 'text' : 'password'} autoComplete="current-password" required placeholder={t('login.passwordPlaceholder')} value={login.password} onChange={e => { login.setPassword(e.target.value); login.clearFieldError('password'); }} aria-invalid={!!login.errors.password} aria-describedby={login.errors.password ? 'password-error' : undefined} /><button className="signin-input-icon" type="button" onClick={login.togglePassword} aria-label={login.showPassword ? t('login.hidePassword') : t('login.showPassword')} aria-pressed={login.showPassword} aria-controls="password"><Icon kind="lock" /></button></div>{login.errors.password && <p className="signin-field-error" id="password-error">{login.errors.password}</p>}<a className="signin-forgot" href="/forgot-password">{t('login.forgotPassword')}</a></div>
        <button className="signin-button" type="submit" disabled={preview || !login.canSubmit} data-testid="login-submit">{login.retryAfter > 0 ? t('login.wait', { count: login.retryAfter }) : t('login.signIn')}</button>
        <button className="signin-google" type="button" disabled title={t('login.googleUnavailable')} aria-describedby="google-unavailable"><span className="google-mark" aria-hidden="true">G</span>{t('login.googleSignIn')}</button>
        <span id="google-unavailable" className="sr-only">{t('login.googleUnavailable')}.</span>
    </form>;
}
function OtpPreview() {
    const { t } = useI18n();
    return <section className="signin-otp" aria-label={t('login.otpAria')}><p>{t('login.otpPrompt')}</p><div className="signin-otp-fields">{[1, 2, 3, 4].map(n => <input key={n} aria-label={t('login.otpDigit', { n })} inputMode="numeric" maxLength={1} disabled />)}</div><button className="signin-button" disabled>{t('login.verify')}</button><button className="signin-button signin-resend" disabled>{t('login.resendOtp')}</button></section>;
}
function SuccessPanel({ user, onLogout, loggingOut, preview }) {
    const { t } = useI18n();
    return <section className="signin-success" data-testid="login-success"><span className="signin-success-icon" aria-hidden="true">✓</span><h2>{t('login.successTitle')}</h2><p role="status">{t('login.welcome')} <strong>{user.name}</strong>.</p><dl><dt>{t('login.email')}</dt><dd>{user.email}</dd><dt>{t('login.role')}</dt><dd>{user.roles?.join(', ') || '-'}</dd></dl><p className="signin-success-note">{preview ? t('login.previewNote') : t('login.redirecting')}</p>{!preview && <div className="signin-success-actions"><a href="/dashboard" className="signin-button">{t('login.openDashboard')}</a><button className="signin-button signin-button-secondary" onClick={onLogout} disabled={loggingOut}>{loggingOut ? t('login.signingOut') : t('login.signOut')}</button></div>}</section>;
}

/** Preview tidak pernah memanggil submit/logout atau mengubah sesi server. */
export function LoginApp({ csrfToken = '', oldEmail = '', user = null, previewState = null }) {
    const { t } = useI18n();
    const login = useLogin({ csrfToken, oldEmail, user });
    const preview = Object.hasOwn(PREVIEW_STATES, previewState ?? '');
    useEffect(() => {
        if (!preview && login.user) window.location.assign('/dashboard');
    }, [preview, login.user]);
    useEffect(() => {
        // Ganti bagian pertama judul tab ("Masuk · App") sesuai bahasa aktif.
        if (typeof document === 'undefined') return;
        document.title = [t('login.pageTitle'), ...document.title.split(' · ').slice(1)].join(' · ');
    }, [t]);
    const busy = preview ? ['loading', 'otp-loading'].includes(previewState) : login.loading;
    const otp = preview && ['otp', 'wrong-token'].includes(previewState);
    const success = preview ? previewState === 'success' : !!login.user;
    let notice = null;
    if (preview) {
        const notices = {
            'wrong-password': { title: t('login.notice.wrongPasswordTitle'), message: t('login.notice.wrongPasswordMessage') },
            'account-not-found': { title: t('login.notice.accountNotFoundTitle'), message: t('login.notice.accountNotFoundMessage') },
            otp: { title: t('login.notice.otpTitle'), message: t('login.notice.otpMessage'), warning: true },
            'wrong-token': { title: t('login.notice.wrongTokenTitle'), message: t('login.notice.wrongTokenMessage') },
        };
        notice = notices[previewState];
    } else if (login.message) {
        // Backend sengaja tidak membedakan email tidak terdaftar vs password salah.
        notice = { title: login.errorKind === 'csrf' ? t('login.sessionExpired') : t('login.signInFailed'), message: login.message, warning: ['csrf', 'throttle'].includes(login.errorKind), onReload: login.errorKind === 'csrf' ? login.reloadPage : undefined };
    }
    return <div className="signin-page" data-testid="login-page">
        {preview && <nav className="signin-preview" aria-label={t('login.previewNav')}><strong>{t('login.previewBanner')}</strong><div>{Object.entries(PREVIEW_STATES).map(([key, label]) => <a key={key} href={`?preview=${key}`} aria-current={key === previewState ? 'page' : undefined}>{t(label)}</a>)}<a href="/login">{t('login.previewBack')}</a></div></nav>}
        <main className="signin-card">
            {notice && <Notice {...notice} />}
            <BrandPanel />
            <section className="signin-content" aria-labelledby="login-title"><LanguageSwitch /><h1 id="login-title">{t('login.title')}</h1><div className="signin-body">{busy ? <LoadingPanel /> : success ? <SuccessPanel user={preview ? { name: 'Preview User', email: 'preview@example.com', roles: ['staff'] } : login.user} onLogout={login.logout} loggingOut={login.loggingOut} preview={preview} /> : otp ? <OtpPreview /> : <CredentialsForm login={login} preview={preview} />}</div><Support /></section>
        </main>
    </div>;
}
