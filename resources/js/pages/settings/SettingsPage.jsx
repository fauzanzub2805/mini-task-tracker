import { useId, useState } from 'react';
import { LOCALES, useI18n } from '../../lib/i18n.js';
import { settingsApi } from '../../lib/settingsApi.js';

const DEFAULTS = { locale: 'en', email_notifications: true, whatsapp_notifications: false, whatsapp_number: null };
const NUMBER_PATTERN = /^[1-9][0-9]{7,14}$/;
const cleanNumber = value => value.replace(/[\s\-+()]/g, '');

function Toggle({ checked, disabled, onChange, labelledBy, describedBy }) {
    return <button
        type="button"
        role="switch"
        className="settings-switch"
        aria-checked={checked}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => onChange(!checked)}
    ><span aria-hidden="true" /></button>;
}

const EMPTY_PASSWORDS = { current_password: '', password: '', password_confirmation: '' };

/** Validasi ringan sisi klien; server tetap jadi penentu akhir. */
export function validatePasswords(values, t) {
    const errors = {};
    if (!values.current_password) errors.current_password = t('settings.password.currentRequired');
    if (values.password.length < 8) errors.password = t('settings.password.tooShort');
    else if (values.password === values.current_password) errors.password = t('settings.password.sameAsCurrent');
    if (!errors.password && values.password !== values.password_confirmation) errors.password_confirmation = t('settings.password.mismatch');
    return errors;
}

function PasswordField({ id, name, label, autoComplete, value, error, disabled, onChange }) {
    return <div className="settings-field">
        <label htmlFor={`${id}-${name}`}>{label}</label>
        <input
            id={`${id}-${name}`}
            name={name}
            type="password"
            autoComplete={autoComplete}
            value={value}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-${name}-error` : undefined}
            onChange={event => onChange(name, event.target.value)}
        />
        {error && <p className="settings-field-error" id={`${id}-${name}-error`}>{error}</p>}
    </div>;
}

/** Ganti password: wajib password lama, password baru min. 8 karakter + konfirmasi. */
function PasswordSection({ canEdit }) {
    const { t } = useI18n();
    const id = useId();
    const [values, setValues] = useState(EMPTY_PASSWORDS);
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [status, setStatus] = useState('');

    function change(name, value) {
        setValues(current => ({ ...current, [name]: value }));
        setErrors(current => ({ ...current, [name]: undefined }));
        setStatus('');
    }

    async function submit(event) {
        event.preventDefault();
        setError('');
        setStatus('');
        const found = validatePasswords(values, t);
        setErrors(found);
        if (Object.keys(found).length) return;
        setBusy(true);
        try {
            await settingsApi.changePassword(values);
            setValues(EMPTY_PASSWORDS);
            setStatus(t('settings.password.updated'));
        } catch (failure) {
            setErrors(failure.fields ?? {});
            setError(failure.message || t('settings.password.failed'));
        } finally {
            setBusy(false);
        }
    }

    const disabled = !canEdit || busy;
    return <section className="settings-section" aria-labelledby={`${id}-password-title`}>
        <h2 id={`${id}-password-title`}>{t('settings.password.title')}</h2>
        <p className="settings-section-hint">{t('settings.password.hint')}</p>
        <form className="settings-password" onSubmit={submit} noValidate aria-busy={busy}>
            <PasswordField id={id} name="current_password" label={t('settings.password.current')} autoComplete="current-password" value={values.current_password} error={errors.current_password} disabled={disabled} onChange={change} />
            <PasswordField id={id} name="password" label={t('settings.password.new')} autoComplete="new-password" value={values.password} error={errors.password} disabled={disabled} onChange={change} />
            <PasswordField id={id} name="password_confirmation" label={t('settings.password.confirm')} autoComplete="new-password" value={values.password_confirmation} error={errors.password_confirmation} disabled={disabled} onChange={change} />
            <div className="settings-password-actions">
                <button type="submit" disabled={disabled}>{busy ? t('common.saving') : t('settings.password.submit')}</button>
                <a href="/forgot-password">{t('settings.password.forgot')}</a>
            </div>
        </form>
        {(error || status) && <p className={error ? 'settings-error' : 'settings-status'} role={error ? 'alert' : 'status'}>{error || status}</p>}
    </section>;
}

/**
 * Halaman Settings: bahasa antarmuka, saluran notifikasi pribadi, dan ganti password.
 * Setiap perubahan langsung disimpan; bila gagal, nilai dikembalikan.
 */
export function SettingsPage({ user = null, onSettingsChange }) {
    const { t, locale, setLocale } = useI18n();
    const id = useId();
    const canEdit = Boolean(user?.id);
    const [settings, setSettings] = useState(() => ({ ...DEFAULTS, ...(user?.settings ?? {}), locale }));
    const [number, setNumber] = useState(settings.whatsapp_number ?? '');
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState('');
    const [status, setStatus] = useState('');

    async function save(field, changes, optimistic = changes) {
        const previous = settings;
        setBusy(field);
        setError('');
        setStatus('');
        setSettings(current => ({ ...current, ...optimistic }));
        try {
            const saved = { ...previous, ...(await settingsApi.update(changes)) };
            setSettings(saved);
            onSettingsChange?.(saved);
            return saved;
        } catch (failure) {
            setSettings(previous);
            setError(failure.message || t('settings.saveFailed'));
            return null;
        } finally {
            setBusy(null);
        }
    }

    async function changeLocale(next) {
        if (next === settings.locale) return;
        // Bahasa baru diterapkan setelah tersimpan agar pesan galat tetap di bahasa lama.
        const saved = await save('locale', { locale: next });
        if (saved) setLocale(saved.locale);
    }

    function toggleWhatsapp(next) {
        if (next && !settings.whatsapp_number) {
            setError(t('settings.whatsappNeedsNumber'));
            return;
        }
        save('whatsapp_notifications', { whatsapp_notifications: next });
    }

    async function saveNumber(event) {
        event.preventDefault();
        const value = cleanNumber(number);
        if (value && !NUMBER_PATTERN.test(value)) {
            setError(t('settings.invalidNumber'));
            return;
        }
        const saved = await save('whatsapp_number', { whatsapp_number: value || null });
        if (saved) {
            setNumber(saved.whatsapp_number ?? '');
            setStatus(t('settings.numberSaved'));
        }
    }

    const numberDirty = cleanNumber(number) !== (settings.whatsapp_number ?? '');

    return <section className="settings-page" aria-labelledby={`${id}-title`}>
        <h1 id={`${id}-title`}>{t('settings.title')}</h1>
        <p className="settings-lead">{t('settings.lead')}</p>
        {!canEdit && <p className="settings-preview" role="note">{t('settings.previewNote')}</p>}

        <div className="settings-card">
            <section className="settings-section" aria-labelledby={`${id}-language`}>
                <h2 id={`${id}-language`}>{t('settings.language')}</h2>
                <div className="settings-row">
                    <div className="settings-copy"><p id={`${id}-language-hint`}>{t('settings.languageHint')}</p></div>
                    <div className="settings-segmented" role="radiogroup" aria-labelledby={`${id}-language`} aria-describedby={`${id}-language-hint`}>
                        {LOCALES.map(code => <button
                            key={code}
                            type="button"
                            role="radio"
                            lang={code}
                            aria-checked={settings.locale === code}
                            disabled={!canEdit || busy === 'locale'}
                            onClick={() => changeLocale(code)}
                        >{t(`settings.languageOption.${code}`)}</button>)}
                    </div>
                </div>
            </section>

            <section className="settings-section" aria-labelledby={`${id}-notifications`}>
                <h2 id={`${id}-notifications`}>{t('settings.notifications')}</h2>
                <div className="settings-row">
                    <div className="settings-copy">
                        <h3 id={`${id}-email`}>{t('settings.email')}</h3>
                        <p id={`${id}-email-hint`}>{t('settings.emailHint')}</p>
                    </div>
                    <Toggle
                        checked={settings.email_notifications}
                        disabled={!canEdit || busy === 'email_notifications'}
                        labelledBy={`${id}-email`}
                        describedBy={`${id}-email-hint`}
                        onChange={next => save('email_notifications', { email_notifications: next })}
                    />
                </div>
                <hr />
                <div className="settings-row">
                    <div className="settings-copy">
                        <h3 id={`${id}-whatsapp`}>{t('settings.whatsapp')}</h3>
                        <p id={`${id}-whatsapp-hint`}>{t('settings.whatsappHint')}</p>
                    </div>
                    <Toggle
                        checked={settings.whatsapp_notifications}
                        disabled={!canEdit || busy === 'whatsapp_notifications'}
                        labelledBy={`${id}-whatsapp`}
                        describedBy={`${id}-whatsapp-hint`}
                        onChange={toggleWhatsapp}
                    />
                </div>
                <form className="settings-number" onSubmit={saveNumber} noValidate>
                    <input
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        aria-label={t('settings.whatsappNumber')}
                        placeholder="628123456789"
                        maxLength={20}
                        value={number}
                        disabled={!canEdit}
                        onChange={event => { setNumber(event.target.value); setStatus(''); }}
                    />
                    <button type="submit" disabled={!canEdit || !numberDirty || busy === 'whatsapp_number'}>
                        {busy === 'whatsapp_number' ? t('common.saving') : t('common.save')}
                    </button>
                </form>
            </section>

            {(error || status) && <p className={error ? 'settings-error' : 'settings-status'} role={error ? 'alert' : 'status'}>{error || status}</p>}
        </div>

        <div className="settings-card">
            <PasswordSection canEdit={canEdit} />
        </div>
    </section>;
}
