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

/**
 * Ganti password lewat email: tautan sekali pakai dikirim ke email akun,
 * lalu user membuat password baru di halaman /reset-password.
 */
function PasswordSection({ canEdit, email }) {
    const { t } = useI18n();
    const id = useId();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [status, setStatus] = useState('');

    async function sendLink() {
        setBusy(true);
        setError('');
        setStatus('');
        try {
            await settingsApi.sendPasswordLink();
            setStatus(t('settings.password.linkSent', { email: email || t('settings.password.yourEmail') }));
        } catch (failure) {
            setError(failure.message || t('settings.password.failed'));
        } finally {
            setBusy(false);
        }
    }

    return <section className="settings-section" aria-labelledby={`${id}-password-title`}>
        <h2 id={`${id}-password-title`}>{t('settings.password.title')}</h2>
        <div className="settings-row">
            <div className="settings-copy">
                <p id={`${id}-password-hint`}>{t('settings.password.hint')}</p>
                {email && <p className="settings-password-email">{t('settings.password.sendTo')} <strong>{email}</strong></p>}
            </div>
            <button type="button" className="settings-password-send" aria-describedby={`${id}-password-hint`} disabled={!canEdit || busy} onClick={sendLink}>
                {busy ? t('settings.password.sending') : t('settings.password.submit')}
            </button>
        </div>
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
            <PasswordSection canEdit={canEdit} email={user?.email} />
        </div>
    </section>;
}
