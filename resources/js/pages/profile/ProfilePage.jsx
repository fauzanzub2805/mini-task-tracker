import { initials } from '../../lib/format.js';
import { useI18n } from '../../lib/i18n.js';

export function roleText(user, t, fallback = t('common.noRole')) {
    if (!user) return fallback;
    const roles = (user.roles ?? []).map(value => (['admin', 'manager', 'staff'].includes(value) ? t(`common.role.${value}`) : value)).filter(Boolean);
    return roles.length ? roles.join(', ') : t('common.noRole');
}

export function ProfilePage({ user }) {
    const { t } = useI18n();
    const name = user?.name?.trim() || t('common.user');
    const role = roleText(user, t);

    return <section className="profile-page" aria-labelledby="profile-title">
        <h1 id="profile-title">{t('profile.title')}</h1>
        <p className="profile-note">{t('profile.note')}</p>

        <article className="profile-card">
            <span className="profile-avatar" aria-hidden="true">{initials(name)}</span>
            <div className="profile-identity">
                <h2>{name}</h2>
                <p>{role}</p>
            </div>
            <dl className="profile-details">
                <div><dt>{t('profile.name')}</dt><dd>{name}</dd></div>
                <div><dt>{t('profile.userId')}</dt><dd>{user?.id ?? '—'}</dd></div>
                <div><dt>{t('profile.role')}</dt><dd>{role}</dd></div>
            </dl>
            <a className="profile-message-link" href="/profile/messages">{t('profile.openMessage')}</a>
        </article>
    </section>;
}
