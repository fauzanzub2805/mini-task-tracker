import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../lib/i18n.js';
import { Modal, ProjectDetail } from './ProjectDetail.jsx';
import { TaskDetail } from './TaskDetail.jsx';
import { ProjectImageField } from './ProjectImageField.jsx';
import { DEFAULT_TASK_FILTERS, filterTasks, filtersFromQuery, TaskFilters } from './TaskFilters.jsx';
import {
    notifyProjectsChanged,
    priorityLabel,
    priorityKey,
    projectsApi,
    statusClass,
    statusLabel,
} from './projectsApi.js';

// Label diterjemahkan saat render lewat `projects.sort.<id>`.
const SORT_OPTIONS = ['alphabet', 'newest', 'oldest', 'tasks'];

function readPath() {
    if (typeof window === 'undefined') return '/projects';
    return `${window.location.pathname}${window.location.search}`;
}

function useRoute(initialPath) {
    const [location, setLocation] = useState(initialPath ?? readPath());

    useEffect(() => {
        if (initialPath !== undefined) return undefined;
        const onPop = () => setLocation(readPath());
        window.addEventListener('popstate', onPop);
        window.addEventListener('app:navigate', onPop);
        return () => {
            window.removeEventListener('popstate', onPop);
            window.removeEventListener('app:navigate', onPop);
        };
    }, [initialPath]);

    const navigate = useCallback(to => {
        if (typeof window !== 'undefined' && window.history?.pushState) {
            window.history.pushState({}, '', to);
            window.dispatchEvent(new Event('projects:navigate'));
        }
        setLocation(to);
    }, []);

    return { location, navigate };
}

function parseRoute(location) {
    const [rawPath, rawQuery = ''] = String(location || '/projects').split('?');
    const segments = rawPath.split('/').filter(Boolean).map(decodeURIComponent);
    const params = new URLSearchParams(rawQuery);
    const projectId = segments[1] ? Number(segments[1]) : null;
    const taskId = segments[3] ? Number(segments[3]) : null;
    return {
        segments,
        params,
        projectId: Number.isFinite(projectId) ? projectId : null,
        taskId: Number.isFinite(taskId) ? taskId : null,
        view: params.get('view'),
        query: params.get('q') ?? '',
    };
}

function projectRole(members, user) {
    const membership = members.find(member => member.user_id === user?.id || member.user?.id === user?.id);
    return membership?.role?.name;
}

export function canManageProject(project, members, user) {
    if (!user) return false;
    if (project?.permissions) {
        const permissions = project.permissions;
        return Boolean(permissions.manageMembers ?? permissions.manage_members ?? permissions.manageAssignee ?? permissions.update);
    }
    if ((user.roles ?? []).includes('admin')) return true;
    return projectRole(members, user) === 'manager';
}

export function canCreateProject(user) {
    const roles = user?.roles ?? [];
    return roles.includes('admin') || roles.includes('manager');
}

function Toolbar({ search, onSearch, onCreate, canCreate, sortOpen, onSortOpen, sort, onSort, onApplySearch }) {
    const { t } = useI18n();
    return <div className="projects-toolbar">
        <form className="projects-search" role="search" onSubmit={event => { event.preventDefault(); onApplySearch(); }}>
            <input
                type="search"
                aria-label={t('projects.search.project')}
                placeholder={t('projects.search.projectPlaceholder')}
                value={search}
                onChange={event => onSearch(event.target.value)}
            />
            <button type="submit" className="projects-search-button" aria-label={t('projects.search.projectSubmit')}>⌕</button>
        </form>
        <div className="projects-sort">
            <button type="button" className="projects-tool-button" aria-label={t('projects.sort.button')} aria-expanded={sortOpen} onClick={onSortOpen}>⇅</button>
            {sortOpen && <ul className="projects-menu projects-sort-menu" role="listbox" aria-label={t('projects.sort.title')}>
                <li className="projects-sort-title" aria-hidden="true">{t('projects.sort.title')}</li>
                {SORT_OPTIONS.map(option => <li key={option}>
                    <button type="button" role="option" aria-selected={sort === option} onClick={() => onSort(option)}>
                        {t(`projects.sort.${option}`)}{sort === option && <span aria-hidden="true">✓</span>}
                    </button>
                </li>)}
            </ul>}
        </div>
        {canCreate && <button type="button" className="projects-create" onClick={onCreate}>{t('projects.create.button')}</button>}
    </div>;
}

function ProjectCards({ projects, navigate }) {
    const { t } = useI18n();
    if (!projects.length) return <p className="projects-empty">{t('projects.list.empty')}</p>;

    return <div className="projects-grid">
        {projects.map(project => <a
            key={project.id}
            className="projects-card"
            href={`/projects/${project.id}`}
            onClick={event => { event.preventDefault(); navigate(`/projects/${project.id}`); }}
        >
            <div className="projects-card-media">
                {project.image_url
                    ? <img src={project.image_url} alt={t('projects.image.alt', { name: project.name })} />
                    : <div className="projects-image-placeholder" role="img" aria-label={t('projects.image.placeholder')}>
                        <span aria-hidden="true">!</span>
                        <p>{t('projects.image.placeholder')}</p>
                    </div>}
            </div>
            <h2>{project.name}</h2>
            <p>{project.description || t('projects.noDescription')}</p>
        </a>)}
    </div>;
}

function CreateProjectForm({ onClose, onCreated }) {
    const { t } = useI18n();
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [image, setImage] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function submit(event) {
        event.preventDefault();
        if (!name.trim()) { setError(t('projects.form.nameRequired')); return; }
        setBusy(true); setError('');
        try {
            const created = await projectsApi.create({ name: name.trim(), description, ...(image ? { image } : {}) });
            const project = created?.data ?? created;
            notifyProjectsChanged();
            onCreated(project);
        } catch (failure) {
            setError(failure.message);
            setBusy(false);
        }
    }

    return <form className="projects-form" onSubmit={submit} aria-label={t('projects.create.button')}>
        <div className="projects-field">
            <label className="projects-field-label" htmlFor="projects-new-name">{t('projects.form.name')}</label>
            <div className="projects-field-body"><input id="projects-new-name" disabled={busy} value={name} maxLength={200} required onChange={event => setName(event.target.value)} /></div>
        </div>
        <div className="projects-field">
            <label className="projects-field-label" htmlFor="projects-new-description">{t('projects.form.description')}</label>
            <div className="projects-field-body"><textarea id="projects-new-description" disabled={busy} rows={4} value={description} onChange={event => setDescription(event.target.value)} /></div>
        </div>
        <ProjectImageField image={image} onChange={setImage} disabled={busy} />
        {error && <p className="projects-error" role="alert">{error}</p>}
        <div className="projects-form-actions">
            <button type="submit" className="projects-primary" disabled={busy}>{t('projects.create.submit')}</button>
            <button type="button" className="projects-secondary" disabled={busy} onClick={onClose}>{t('projects.common.cancel')}</button>
        </div>
    </form>;
}

function TasksOverview({ projects, priorities, users, user, query, params, navigate }) {
    const { t } = useI18n();
    const [rows, setRows] = useState([]);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [filters, setFilters] = useState(() => filtersFromQuery(params));

    useEffect(() => {
        let alive = true;
        const controller = new AbortController();
        setLoading(true);
        Promise.all(projects.map(async project => (await projectsApi.tasks(project.id, { signal: controller.signal }))
            .map(task => ({ ...task, project }))))
            .then(groups => { if (alive) { setRows(groups.flat()); setError(''); } })
            .catch(failure => { if (alive && failure.name !== 'AbortError') setError(failure.message); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; controller.abort(); };
    }, [projects]);

    const visibleRows = useMemo(
        () => filterTasks(rows, filters, user?.id ?? null, query),
        [rows, filters, user, query],
    );

    const filtered = Object.entries(filters).some(([key, value]) => (key === 'mine' ? value === true : value !== null));

    return <>
        <TaskFilters
            filters={filters}
            onChange={setFilters}
            projects={projects}
            priorities={priorities}
            users={users}
        />
        <div className="projects-table-card">
            <h2>{t('projects.tasks.title')}</h2>
            {loading && <p role="status">{t('projects.tasks.loading')}</p>}
            {error && <p className="projects-error" role="alert">{error}</p>}
            {!loading && visibleRows.length === 0 && <p className="projects-empty">
                {filtered || query ? t('projects.tasks.noMatch') : t('projects.tasks.empty')}
            </p>}
            {visibleRows.length > 0 && <div className="projects-table-scroll">
                <table className="projects-table">
                    <thead><tr>{['task', 'project', 'assignee', 'priority', 'status'].map(column => <th key={column} scope="col">{t(`projects.col.${column}`)}</th>)}</tr></thead>
                    <tbody>{visibleRows.map(task => <tr key={`${task.project.id}-${task.id}`}>
                        <td><a href={`/projects/${task.project.id}/tasks/${task.id}`}>{task.title}</a></td>
                        <td><a href={`/projects/${task.project.id}`}>{task.project.name}</a></td>
                        <td>{task.assignees?.map(person => person.name).join(', ') || task.assignee?.name || t('projects.unassigned')}</td>
                        <td><span className={`projects-priority-pill priority-${priorityKey(task.priority)}`}>{priorityLabel(task.priority)}</span></td>
                        <td><span className={`projects-status-badge status-${statusClass(task.status)}`}>{statusLabel(task.status)}</span></td>
                    </tr>)}</tbody>
                </table>
            </div>}
        </div>
    </>;
}

function TeamsOverview({ projects }) {
    const { t } = useI18n();
    const [rows, setRows] = useState([]);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let alive = true;
        const controller = new AbortController();
        setLoading(true);
        Promise.all(projects.map(async project => ({ project, members: await projectsApi.members(project.id, { signal: controller.signal }) })))
            .then(groups => { if (alive) { setRows(groups); setError(''); } })
            .catch(failure => { if (alive && failure.name !== 'AbortError') setError(failure.message); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; controller.abort(); };
    }, [projects]);

    return <div className="projects-table-card">
        <h2>{t('projects.teams.title')}</h2>
        {loading && <p role="status">{t('projects.teams.loading')}</p>}
        {error && <p className="projects-error" role="alert">{error}</p>}
        {!loading && rows.length === 0 && <p className="projects-empty">{t('projects.teams.empty')}</p>}
        {rows.length > 0 && <div className="projects-table-scroll">
            <table className="projects-table">
                <thead><tr>{['project', 'manager', 'members', 'total'].map(column => <th key={column} scope="col">{t(`projects.col.${column}`)}</th>)}</tr></thead>
                <tbody>{rows.map(({ project, members }) => <tr key={project.id}>
                    <td><a href={`/projects/${project.id}`}>{project.name}</a></td>
                    <td>{members.filter(member => member.role?.name === 'manager').map(member => member.user?.name).join(', ') || '—'}</td>
                    <td>{members.map(member => member.user?.name).filter(Boolean).join(', ') || '—'}</td>
                    <td>{members.length}</td>
                </tr>)}</tbody>
            </table>
        </div>}
    </div>;
}

export function ProjectsPage({ user = null, path }) {
    const { t, locale } = useI18n();
    const { location, navigate } = useRoute(path);
    const route = parseRoute(location);
    const { projectId, taskId, view } = route;

    const [projects, setProjects] = useState([]);
    const [priorities, setPriorities] = useState([]);
    const [users, setUsers] = useState([]);
    const [search, setSearch] = useState(route.query);
    const [sort, setSort] = useState('newest');
    const [sortOpen, setSortOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [listError, setListError] = useState('');
    const [loadingList, setLoadingList] = useState(true);

    const [project, setProject] = useState(null);
    const [tasks, setTasks] = useState([]);
    const [members, setMembers] = useState([]);
    const [activities, setActivities] = useState([]);
    const [projectError, setProjectError] = useState('');
    const [loadingProject, setLoadingProject] = useState(false);

    const dirtyRef = useRef(false);

    const loadProjects = useCallback(async signal => {
        try {
            const rows = await projectsApi.list({ signal });
            setProjects(rows);
            setListError('');
        } catch (failure) {
            if (failure.name !== 'AbortError') setListError(failure.message);
        } finally {
            setLoadingList(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        loadProjects(controller.signal);
        return () => controller.abort();
    }, [loadProjects]);

    useEffect(() => {
        let alive = true;
        projectsApi.priorities()
            .then(response => { if (alive) setPriorities(response?.data ?? response ?? []); })
            .catch(() => { if (alive) setPriorities([]); });
        return () => { alive = false; };
    }, []);

    // Daftar anggota tim dipakai filter "Created by" dan "Assigned to".
    useEffect(() => {
        let alive = true;
        projectsApi.users()
            .then(rows => { if (alive) setUsers(rows); })
            .catch(() => { if (alive) setUsers([]); });
        return () => { alive = false; };
    }, []);

    // Daftar project tetap segar (10 detik + fokus + perubahan dari halaman lain).
    useEffect(() => {
        let pending = false;
        const refresh = async () => {
            if (pending || document.visibilityState === 'hidden') return;
            pending = true;
            await loadProjects();
            pending = false;
        };
        const timer = setInterval(refresh, 10000);
        window.addEventListener('focus', refresh);
        window.addEventListener('projects:changed', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            clearInterval(timer);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('projects:changed', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [loadProjects]);

    // Data project aktif: project, task, anggota, aktivitas.
    useEffect(() => {
        if (!projectId) {
            setProject(null); setTasks([]); setMembers([]); setActivities([]); setProjectError('');
            dirtyRef.current = false;
            return undefined;
        }

        const controller = new AbortController();
        let pending = false;
        dirtyRef.current = false;
        setProject(null);
        setTasks([]);
        setMembers([]);
        setActivities([]);
        setLoadingProject(true);

        async function load() {
            // Polling tetap berjalan walau ada draft; komponen anak yang menjaga
            // agar draft pengguna tidak tertimpa data server.
            if (pending || document.visibilityState === 'hidden') return;
            pending = true;
            try {
                const [freshProject, freshTasks, freshMembers, freshActivities] = await Promise.all([
                    projectsApi.get(projectId, { signal: controller.signal }),
                    projectsApi.tasks(projectId, { signal: controller.signal }),
                    projectsApi.members(projectId, { signal: controller.signal }),
                    projectsApi.activities(projectId, { signal: controller.signal }),
                ]);
                if (controller.signal.aborted) return;
                setProject(freshProject?.data ?? freshProject);
                setTasks(freshTasks);
                setMembers(freshMembers);
                setActivities(freshActivities);
                setProjectError('');
            } catch (failure) {
                if (!controller.signal.aborted && failure.name !== 'AbortError') setProjectError(failure.message);
            } finally {
                pending = false;
                if (!controller.signal.aborted) setLoadingProject(false);
            }
        }

        load();
        const timer = setInterval(load, 10000);
        window.addEventListener('focus', load);
        window.addEventListener('projects:changed', load);
        document.addEventListener('visibilitychange', load);
        return () => {
            controller.abort();
            clearInterval(timer);
            window.removeEventListener('focus', load);
            window.removeEventListener('projects:changed', load);
            document.removeEventListener('visibilitychange', load);
        };
    }, [projectId]);

    const visibleProjects = useMemo(() => {
        const term = search.trim().toLowerCase();
        const rows = projects.filter(project => !term
            || project.name.toLowerCase().includes(term)
            || (project.description ?? '').toLowerCase().includes(term));
        const sorted = [...rows];
        if (sort === 'alphabet') sorted.sort((a, b) => a.name.localeCompare(b.name, locale));
        if (sort === 'newest') sorted.sort((a, b) => new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0));
        if (sort === 'oldest') sorted.sort((a, b) => new Date(a.created_at ?? 0) - new Date(b.created_at ?? 0));
        if (sort === 'tasks') sorted.sort((a, b) => (b.tasks_count ?? 0) - (a.tasks_count ?? 0));
        return sorted;
    }, [projects, search, sort, locale]);

    // Mengetik pencarian di halaman detail mengarahkan kembali ke daftar project.
    useEffect(() => {
        if (projectId && route.query) setSearch(route.query);
    }, [projectId, route.query]);

    // URL adalah sumber kebenaran pencarian, termasuk saat dipanggil ulang.
    useEffect(() => { setSearch(route.query); }, [route.query]);

    function applySearch() {
        if (projectId) {
            navigate(`/projects?q=${encodeURIComponent(search)}`);
            return;
        }
        const base = view === 'tasks' ? '/projects?view=tasks' : '/projects';
        const term = search ? `${base}${view === 'tasks' ? '&' : '?'}q=${encodeURIComponent(search)}` : base;
        navigate(term);
    }

    const taskTitle = tasks.find(task => task.id === taskId)?.title;
    const manage = canManageProject(project, members, user);

    return <div className="projects-page">
        <div className="projects-heading">
            <h1>{taskId
                ? (taskTitle ?? t('projects.heading.taskDetail'))
                : projectId ? (project?.name ?? t('projects.heading.project'))
                    : view === 'tasks' ? t('projects.heading.myTasks')
                        : view === 'teams' ? t('projects.heading.teams') : t('projects.heading.project')}</h1>
        </div>

        {/* Halaman My Tasks: pencarian task di atas filter bar (urutan Figma). */}
        {view === 'tasks' && !projectId && <div className="projects-toolbar">
            <form className="projects-search" role="search" onSubmit={event => { event.preventDefault(); applySearch(); }}>
                <input
                    type="search"
                    aria-label={t('projects.search.task')}
                    placeholder={t('projects.search.taskPlaceholder')}
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                />
                <button type="submit" className="projects-search-button" aria-label={t('projects.search.taskSubmit')}>⌕</button>
            </form>
        </div>}

        {view !== 'tasks' && <Toolbar
            search={search}
            onSearch={setSearch}
            onApplySearch={applySearch}
            onCreate={() => setCreating(true)}
            canCreate={canCreateProject(user) && view !== 'teams'}
            sortOpen={sortOpen}
            onSortOpen={() => setSortOpen(!sortOpen)}
            sort={sort}
            onSort={value => { setSort(value); setSortOpen(false); }}
        />}

        {listError && <p className="projects-error" role="alert">{listError}</p>}
        {projectError && <p className="projects-error" role="alert">{projectError}</p>}

        {!projectId && loadingList && <p className="projects-empty" role="status">{t('projects.list.loading')}</p>}
        {!projectId && !loadingList && !view && <>
            {route.query && <p className="projects-search-note">{t('projects.search.resultsFor', { query: route.query })}</p>}
            <ProjectCards projects={visibleProjects} navigate={navigate} />
        </>}
        {!projectId && view === 'tasks' && <TasksOverview
            projects={projects}
            priorities={priorities}
            users={users}
            user={user}
            query={route.query}
            params={route.params}
            navigate={navigate}
        />}
        {!projectId && view === 'teams' && <TeamsOverview projects={projects} />}

        {projectId && loadingProject && !project && <p className="projects-empty" role="status">{t('projects.detail.loading')}</p>}
        {projectId && project && !taskId && <ProjectDetail
            project={project}
            tasks={tasks}
            members={members}
            activities={activities}
            priorities={priorities}
            user={user}
            canManage={manage}
            navigate={navigate}
            onRefresh={() => window.dispatchEvent(new Event('projects:changed'))}
        />}
        {projectId && project && taskId && <TaskDetail
            key={taskId}
            taskId={taskId}
            project={project}
            members={members}
            activities={activities}
            priorities={priorities}
            user={user}
            canManage={manage}
            navigate={navigate}
            onRefresh={() => window.dispatchEvent(new Event('projects:changed'))}
            dirtyRef={dirtyRef}
        />}

        {creating && <Modal title={t('projects.create.button')} onClose={() => setCreating(false)} labelledBy="projects-create-title">
            <CreateProjectForm
                onClose={() => setCreating(false)}
                onCreated={created => {
                    setCreating(false);
                    if (created?.id) navigate(`/projects/${created.id}`);
                    else navigate('/projects');
                }}
            />
        </Modal>}
    </div>;
}

export default ProjectsPage;
