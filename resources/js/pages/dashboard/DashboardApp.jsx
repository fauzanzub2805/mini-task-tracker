import { useEffect, useId, useState } from 'react';
import { useAppNavigation } from '../../lib/useAppNavigation.js';
import { HeaderInbox } from './HeaderInbox.jsx';
import { LiveHeaderInbox } from './LiveHeaderInbox.jsx';
import { MessagePage } from '../profile/MessagePage.jsx';
import { ProfilePage, roleText } from '../profile/ProfilePage.jsx';
import { SettingsPage } from '../settings/SettingsPage.jsx';
import { useI18n } from '../../lib/i18n.js';
import { BrandMark } from '../../lib/BrandMark.jsx';
import { messagingApi } from '../../lib/messagingApi.js';
import { initials } from '../../lib/format.js';
import { AccountMenu } from './AccountMenu.jsx';
import { ProjectMonitoring } from './ProjectMonitoring.jsx';
import { AiChatbot } from './AiChatbot.jsx';
import { ProjectsPage } from '../projects/ProjectsPage.jsx';
import { KanbanBoard } from '../kanban/KanbanBoard.jsx';
import { GanttCalendar } from '../calendar/GanttCalendar.jsx';
import { InvitationsPage } from '../invitations/InvitationsPage.jsx';
import '../../../css/projects.css';

const rows = [
    ['Fiksasi Tim Google', 'Google Vendor', 'Ardhito Pramono', 'You', 'In Progress'],
    ['Final Recap Reimburse', 'AI for PT. Bukaka', 'Ardhito Pramono', 'Zamrud', 'Finished'],
    ['Review requirement', 'Software for PT. xxx', 'Ardhito Pramono', 'Ahmad Dhani', 'Testing'],
    ['Susun dokumentasi', 'Software for PT. xxx', 'Ardhito Pramono', 'You', 'Open Task'],
    ['Implementasi tampilan', 'Software for PT. xxx', 'Ardhito Pramono', 'Reza Artamevia', 'Finish Dev'],
];
const statuses = ['Open Task', 'In Progress', 'Finish Dev', 'Testing', 'Finished'];
const statusClass = status => status.toLowerCase().replaceAll(' ', '-');

function SidebarChevron({ open = false }) {
    return <svg className={`dashboard-chevron${open ? ' is-open' : ''}`} width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7" /></svg>;
}

// Ikon gulungan cetak biru berisi grafik tren naik; ukuran dan gaya garis sama dengan ikon sidebar lain.
function DashboardIcon() {
    return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M3 17.4V5.7a3 3 0 0 1 6 0V17.4Z" fill="currentColor" />
        <path d="M3 17.4V18.3a2.3 2.3 0 0 0 2.3 2.3H21.5V5.4H11.2M9 17.4H5.8a1.6 1.6 0 0 0 0 3.2" />
        <path d="M11.4 13.9 13.8 11.4l2 2 2.4-2.4M11.4 17H19.4" />
        <path d="M19.8 9.3 16.6 10.1 19 12.5Z" fill="currentColor" strokeWidth="1" />
    </svg>;
}

// Ikon folder dengan penggaris dan pensil bersilang; ukuran dan gaya garis sama dengan ikon sidebar lain.
// Mask memberi celah di folder dan penggaris tempat alat-alat itu menimpanya.
function ProjectsIcon() {
    const id = useId();
    const pencilCut = `${id}-pencil`;
    const toolsCut = `${id}-tools`;
    const pencil = 'M9 16.5 12 14.9H22.2V18.1H12Z';
    const pencilMask = <path d={pencil} transform="rotate(-45 16 16.5)" fill="#000" stroke="#000" strokeWidth="2.6" />;

    return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <defs>
            <mask id={pencilCut} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
                <rect width="24" height="24" fill="#fff" stroke="none" />{pencilMask}
            </mask>
            <mask id={toolsCut} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
                <rect width="24" height="24" fill="#fff" stroke="none" />{pencilMask}
                <rect x="9.4" y="14.8" width="13.2" height="3.4" transform="rotate(45 16 16.5)" fill="#000" stroke="#000" strokeWidth="2.6" />
            </mask>
        </defs>
        <g mask={`url(#${toolsCut})`}>
            <path d="M2.5 19.5V4.6a1 1 0 0 1 1-1H9l2 2h9.5a1 1 0 0 1 1 1V19.5H2.5Z" />
            <path d="M2.5 8.2H21.5M5.2 11.4H9.4M5.2 14.2H9.8M5.2 17H8.4" />
        </g>
        <g mask={`url(#${pencilCut})`}>
            <g transform="rotate(45 16 16.5)">
                <rect x="9.5" y="14.9" width="13" height="3.2" rx=".4" />
                <path d="M11.5 14.9v1.4M13.5 14.9v.9M15.5 14.9v1.4M17.5 14.9v.9M19.5 14.9v1.4" strokeWidth="1.2" />
            </g>
        </g>
        <g transform="rotate(-45 16 16.5)">
            <path d={pencil} />
            <path d="M12 14.9V18.1M20.3 14.9V18.1" strokeWidth="1.3" />
        </g>
    </svg>;
}

// Ikon amplop dengan tanda tambah; ukuran dan gaya garis sama dengan ikon sidebar lain.
function InvitationIcon() {
    return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M21.5 11.2V7.2A2.2 2.2 0 0 0 19.3 5H4.7A2.2 2.2 0 0 0 2.5 7.2V16.8A2.2 2.2 0 0 0 4.7 19H12.6" />
        <path d="m3.2 6.4 8.8 6.2 8.8-6.2" />
        <path d="M18.5 14.4V21M15.2 17.7H21.8" />
    </svg>;
}

export function DashboardApp({ user = null, notifications = [], page: initialPage = 'dashboard' }) {
    const { t, intlLocale } = useI18n();
    const page = useAppNavigation(initialPage);
    const [account, setAccount] = useState(user);
    const name = user ? (user.name?.trim() || t('common.user')) : 'Fulan bin Fulan';
    const initial = initials(name);
    const role = roleText(user, t, t('common.demoRole'));
    const isDashboard = page === 'dashboard';
    // Menu Invitation hanya untuk peran dengan izin undangan (admin); server tetap memeriksa ulang.
    const canInvite = Boolean(user?.can?.invite);
    const [expanded, setExpanded] = useState(page !== 'projects');
    const [calendarExpanded, setCalendarExpanded] = useState(page === 'calendar' || page === 'kanban');
    const [mobileOpen, setMobileOpen] = useState(false);
    const [active, setActive] = useState(() => window.location.hash === '#progress-table' ? 'progress-table' : 'ai-chatbot');
    const projectSection = () => {
        const view = new URLSearchParams(window.location.search).get('view');
        if (view === 'teams') return 'teams';
        if (view === 'tasks' || /\/projects\/\d+\/tasks\/\d+/.test(window.location.pathname)) return 'tasks';
        return 'projects';
    };
    const [activeProject, setActiveProject] = useState(projectSection);

    useEffect(() => {
        const sync = () => {
            setActive(window.location.hash === '#progress-table' ? 'progress-table' : 'ai-chatbot');
            setActiveProject(projectSection());
        };
        sync();
        window.addEventListener('popstate', sync);
        window.addEventListener('hashchange', sync);
        window.addEventListener('projects:navigate', sync);
        window.addEventListener('app:navigate', sync);
        return () => {
            window.removeEventListener('popstate', sync);
            window.removeEventListener('hashchange', sync);
            window.removeEventListener('projects:navigate', sync);
            window.removeEventListener('app:navigate', sync);
        };
    }, [page]);
    const [chatUnread, setChatUnread] = useState(0);

    useEffect(() => {
        setExpanded(page !== 'projects');
        setCalendarExpanded(page === 'calendar' || page === 'kanban');
        setMobileOpen(false);
    }, [page]);

    // Badge chat pada header memakai hitungan nyata. Halaman Message memegang
    // polling-nya sendiri agar tidak ada dua permintaan paralel.
    useEffect(() => {
        if (!user?.id || page === 'messages') return undefined;

        let live = true;
        const load = async () => {
            if (document.visibilityState === 'hidden') return;
            try {
                const data = await messagingApi.conversations();
                if (live) setChatUnread(data?.unread_count ?? 0);
            } catch {
                // Badge opsional: halaman Message menampilkan galat yang detail.
            }
        };

        load();
        const timer = setInterval(load, 5000);
        const onVisibility = () => load();
        document.addEventListener('visibilitychange', onVisibility);

        return () => {
            live = false;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [user?.id, page]);

    useEffect(() => {
        if (!user?.id) setChatUnread(0);
    }, [user?.id]);

    function navigate(id) {
        setActive(id);
        setMobileOpen(false);
        // Native anchors retain keyboard behavior, URL hash and no-JS semantics.
    }
    function closeMobile() {
        setMobileOpen(false);
    }

    return <div className={`dashboard-shell ${isDashboard ? '' : 'dashboard-profile-theme'}`}>
        <aside className={`dashboard-sidebar ${mobileOpen ? 'is-open' : ''}`} id="dashboard-sidebar" aria-label={t('nav.mainNavigation')}>
            <a className="dashboard-brand" href="/dashboard" onClick={closeMobile}><BrandMark /><div><strong>{t('common.brandTitle')}</strong><span>{t('common.brandSubtitle')}</span></div></a>
            <nav>
                <button className="dashboard-nav-item" aria-expanded={expanded} aria-controls="dashboard-sections" onClick={() => setExpanded(!expanded)}><DashboardIcon />{t('nav.dashboard')}<SidebarChevron open={expanded} /></button>
                {expanded && <div id="dashboard-sections" className="dashboard-subnav">
                    <a href={isDashboard ? '#ai-chatbot' : '/dashboard#ai-chatbot'} aria-current={isDashboard && active === 'ai-chatbot' ? 'location' : undefined} onClick={() => navigate('ai-chatbot')}>{t('nav.aiChatbot')}</a>
                    <a href={isDashboard ? '#progress-table' : '/dashboard#progress-table'} aria-current={isDashboard && active === 'progress-table' ? 'location' : undefined} onClick={() => navigate('progress-table')}>{t('nav.progressTable')}</a>
                </div>}
                <a className="dashboard-nav-item" href="/projects"><ProjectsIcon />{t('nav.projects')}<SidebarChevron open={page === 'projects'} /></a>
                {page === 'projects' && <div id="project-sections" className="dashboard-subnav">
                    {['projects', 'tasks', 'teams'].map(section => <a key={section}
                        href={section === 'projects' ? '/projects' : `/projects?view=${section}`}
                        aria-current={activeProject === section ? 'page' : undefined}
                        onClick={closeMobile}
                    >{t(`nav.projectsSection.${section}`)}</a>)}
                </div>}
                <button className="dashboard-nav-item" aria-expanded={calendarExpanded} aria-controls="calendar-sections" onClick={() => setCalendarExpanded(!calendarExpanded)}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5.7 5H18.3a2.2 2.2 0 0 1 2.2 2.2V19.3a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2V7.2A2.2 2.2 0 0 1 5.7 5Z" /><path d="M3.5 8.3H20.5M3.5 9.8H20.5" strokeWidth="1.2" /><rect x="5.7" y="2.4" width="1.2" height="3.6" rx=".6" strokeWidth="1.1" /><rect x="9.5" y="2.4" width="1.2" height="3.6" rx=".6" strokeWidth="1.1" /><rect x="13.3" y="2.4" width="1.2" height="3.6" rx=".6" strokeWidth="1.1" /><rect x="17.1" y="2.4" width="1.2" height="3.6" rx=".6" strokeWidth="1.1" /><rect x="5.6" y="11.5" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="9.1" y="11.5" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="12.6" y="11.5" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="16.1" y="11.5" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="5.6" y="14.3" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="9.1" y="14.3" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="12.6" y="14.3" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="16.1" y="14.3" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="5.6" y="17.1" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="9.1" y="17.1" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="12.6" y="17.1" width="2.4" height="2.4" strokeWidth="1" rx=".2" /><rect x="16.1" y="17.1" width="2.4" height="2.4" strokeWidth="1" rx=".2" /></svg> {t('nav.calendar')} <SidebarChevron open={calendarExpanded} /></button>
                {calendarExpanded && <div id="calendar-sections" className="dashboard-subnav">
                    <a href="/calendar" aria-current={page === 'calendar' ? 'page' : undefined} onClick={closeMobile}>{t('nav.calendar')}</a>
                    <a href="/kanban" aria-current={page === 'kanban' ? 'page' : undefined} onClick={closeMobile}>{t('nav.kanban')}</a>
                </div>}

                <a className="dashboard-nav-item" href="/profile/messages" aria-current={page === 'messages' ? 'page' : undefined} onClick={closeMobile}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6.2 3H13.8a3.2 3.2 0 0 1 3.2 3.2V10.3a3.2 3.2 0 0 1-3.2 3.2H9.6L6.6 17 6.2 13.5a3.2 3.2 0 0 1-3.2-3.2V6.2A3.2 3.2 0 0 1 6.2 3Z" /><path d="M17 7H17.9a3.1 3.1 0 0 1 3.1 3.1V13.3a3.1 3.1 0 0 1-3.1 3.1H17.8L18.3 20 15.3 16.4H7.1" /><circle cx="7" cy="8.25" r=".9" fill="currentColor" stroke="none" /><circle cx="10" cy="8.25" r=".9" fill="currentColor" stroke="none" /><circle cx="13" cy="8.25" r=".9" fill="currentColor" stroke="none" /></svg> {t('nav.message')}</a>

                {canInvite && <a className="dashboard-nav-item" href="/invitations" aria-current={page === 'invitations' ? 'page' : undefined} onClick={closeMobile}><InvitationIcon />{t('nav.invitations')}</a>}

                {user?.id ? <a className="dashboard-nav-item" href="/settings" aria-current={page === 'settings' ? 'page' : undefined} onClick={closeMobile}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13.22 4.70 L14.60 1.93 L17.28 3.04 L16.30 5.98 L18.02 7.70 L20.96 6.72 L22.07 9.40 L19.30 10.78 L19.30 13.22 L22.07 14.60 L20.96 17.28 L18.02 16.30 L16.30 18.02 L17.28 20.96 L14.60 22.07 L13.22 19.30 L10.78 19.30 L9.40 22.07 L6.72 20.96 L7.70 18.02 L5.98 16.30 L3.04 17.28 L1.93 14.60 L4.70 13.22 L4.70 10.78 L1.93 9.40 L3.04 6.72 L5.98 7.70 L7.70 5.98 L6.72 3.04 L9.40 1.93 L10.78 4.70Z" /><circle cx="12" cy="12" r="3.1" /></svg>{t('nav.settings')}</a>
                    : <button className="dashboard-nav-item" disabled title={t('nav.settingsPreview')}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13.22 4.70 L14.60 1.93 L17.28 3.04 L16.30 5.98 L18.02 7.70 L20.96 6.72 L22.07 9.40 L19.30 10.78 L19.30 13.22 L22.07 14.60 L20.96 17.28 L18.02 16.30 L16.30 18.02 L17.28 20.96 L14.60 22.07 L13.22 19.30 L10.78 19.30 L9.40 22.07 L6.72 20.96 L7.70 18.02 L5.98 16.30 L3.04 17.28 L1.93 14.60 L4.70 13.22 L4.70 10.78 L1.93 9.40 L3.04 6.72 L5.98 7.70 L7.70 5.98 L6.72 3.04 L9.40 1.93 L10.78 4.70Z" /><circle cx="12" cy="12" r="3.1" /></svg>{t('nav.settings')}</button>}
            </nav>
        </aside>
        <div className="dashboard-main">
            <header className="dashboard-header">
                <button className="dashboard-menu-toggle" aria-label={t('nav.toggleNavigation')} aria-expanded={mobileOpen} aria-controls="dashboard-sidebar" onClick={() => setMobileOpen(!mobileOpen)}>☰</button>
                <time dateTime={new Date().toISOString()}>{new Intl.DateTimeFormat(intlLocale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())}</time>
                <div className="dashboard-account">{user?.id ? <LiveHeaderInbox key={user.id} userId={user.id} chatUnread={chatUnread} /> : <HeaderInbox notifications={notifications} />}<div><strong>{name}</strong><small>{role}</small></div><AccountMenu user={user} initial={initial} /></div>
            </header>
            <main className="dashboard-content">
                {page === 'messages' && <MessagePage user={user} onUnreadChange={setChatUnread} />}
                {page === 'profile' && <ProfilePage user={user} />}
                {page === 'settings' && <SettingsPage user={account} onSettingsChange={settings => setAccount(current => ({ ...current, settings }))} />}
                {page === 'projects' && <ProjectsPage user={user} />}
                {page === 'kanban' && <KanbanBoard user={user} />}
                {page === 'calendar' && <GanttCalendar />}
                {page === 'invitations' && <InvitationsPage user={user} />}
                {page === 'dashboard' && <>
                    {!user?.id && <div className="dashboard-demo" role="note">{t('dashboard.demoNote')}</div>}
                    {user?.id ? <AiChatbot name={name} /> : <section id="ai-chatbot" className="dashboard-welcome" aria-labelledby="welcome-title"><h1 id="welcome-title">{t('dashboard.welcome', { name: name.split(/\s+/)[0] })}</h1><p>{t('dashboard.welcomeLead')}</p><div className="dashboard-search"><div><input aria-label={t('dashboard.searchLabel')} placeholder={t('dashboard.searchPlaceholder')} disabled /><button disabled aria-label={t('dashboard.attachDisabled')}>+</button></div><button disabled aria-label={t('dashboard.sendDisabled')}>➤</button></div><img src="/images/login-illustration.png" alt="" className="dashboard-illustration" /></section>}
                    {user?.id ? <ProjectMonitoring userId={user.id} /> : <section id="progress-table" className="dashboard-progress" aria-labelledby="progress-title"><h2 className="sr-only" id="progress-title">{t('dashboard.progressTitle')}</h2><div className="dashboard-stats">{statuses.map(status => <div key={status} className={`dashboard-stat ${statusClass(status)}`}><span>{status}</span><strong>{rows.filter(row => row[4] === status).length}</strong></div>)}</div>
                        <div className="dashboard-table-card"><h3>{t('dashboard.tableTitle')}</h3><p className="dashboard-table-note">{t('dashboard.tableNote')}</p><div className="dashboard-table-scroll" tabIndex={0} role="region" aria-label={t('dashboard.tableRegion')}><table><caption className="sr-only">{t('dashboard.tableCaption')}</caption><thead><tr>{['task', 'project', 'assignee', 'pm', 'status'].map(label => <th key={label} scope="col">{t(`dashboard.col.${label}`)}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={row[0]}>{row.map((value, j) => <td key={j}>{j === 3 && value === 'You' ? t('dashboard.you') : j === 4 ? <span className={`dashboard-badge ${statusClass(value)}`}>{value}</span> : j === 0 ? <div className="dashboard-task"><span className={`task-dot task-dot-${i}`} aria-hidden="true">{i === 0 ? 'G' : ''}</span>{value}</div> : value}</td>)}</tr>)}</tbody></table></div></div>
                    </section>}
                </>}
            </main>
        </div>
    </div>;
}
