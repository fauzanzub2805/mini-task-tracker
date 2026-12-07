import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initials } from '../../lib/format.js';
import { getIntlLocale, getLocale, useI18n } from '../../lib/i18n.js';
import { FilterMenu, OptionList } from '../projects/TaskFilters.jsx';
import { parseISODate, priorityKey, priorityLabel, projectsApi, statusLabel, STATUS_OPTIONS } from '../projects/projectsApi.js';

const DAY_MS = 86400000;
// Lebar minimum linimasa agar chart tetap mengisi kartu pada rentang pendek.
const MIN_TIMELINE_WIDTH = 1100;

// Label skala diterjemahkan lewat kunci `board.gantt.scale.<key>` saat render.
export const GANTT_SCALES = {
    day: { width: 34, before: 3, after: 8 },
    week: { width: 14, before: 7, after: 21 },
    month: { width: 5, before: 15, after: 50 },
};

// Warna bar task mengikuti status yang sama dengan kolom Kanban.
const STATUS_TONES = { todo: 'open', in_progress: 'progress', finish_dev: 'finish-dev', testing: 'testing', done: 'finished' };

/** Tanggal lokal (tanpa jam) dari "YYYY-MM-DD" maupun timestamp ISO. */
export function toDay(value) {
    if (!value) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : new Date(value.getFullYear(), value.getMonth(), value.getDate());
    const text = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return parseISODate(text);
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/** Nomor hari berurutan; selisihnya aman dari pergantian zona waktu/DST. */
export function dayNumber(date) {
    return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

export function dateOfDay(number) {
    const utc = new Date(number * DAY_MS);
    return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
}

const numberOf = value => {
    const day = toDay(value);
    return day ? dayNumber(day) : null;
};

// Tanggal sengaja berformat hari-bulan-tahun ("10 Dec 2026"), jadi bahasa
// Inggris memakai en-GB; bahasa lain mengikuti locale Intl aktif.
const dateLocale = locale => (locale === 'en' ? 'en-GB' : getIntlLocale(locale));
const formatters = new Map();
function formatter(locale, kind) {
    const key = `${locale}:${kind}`;
    if (!formatters.has(key)) {
        const options = kind === 'month'
            ? { month: 'long', year: 'numeric' }
            : { day: 'numeric', month: kind, year: 'numeric' };
        formatters.set(key, new Intl.DateTimeFormat(kind === 'month' ? getIntlLocale(locale) : dateLocale(locale), options));
    }
    return formatters.get(key);
}
const shortDate = (date, locale = getLocale()) => formatter(locale, 'short').format(date);
const longDate = (date, locale = getLocale()) => formatter(locale, 'long').format(date);
const monthName = (date, locale = getLocale()) => formatter(locale, 'month').format(date);

// Deadline terdekat lebih dulu; baris tanpa deadline diletakkan paling bawah.
function byDeadline(a, b) {
    if (a.end === null && b.end === null) return a.name.localeCompare(b.name);
    if (a.end === null) return 1;
    if (b.end === null) return -1;
    return a.end - b.end || (a.start ?? 0) - (b.start ?? 0) || a.name.localeCompare(b.name);
}

function taskAssignees(task) {
    const people = task.assignees?.length ? task.assignees : task.assignee ? [task.assignee] : [];
    return people.map(person => person?.name).filter(Boolean);
}

/**
 * Satu baris per project. Tabel projects tidak punya kolom deadline, jadi
 * deadline project = due date task terakhirnya (sama dengan "Project Deadline"
 * di halaman detail project). Bar dimulai sejak project dibuat.
 */
export function projectRows(projects, tasksByProject, today = new Date()) {
    const todayNumber = dayNumber(today);
    return projects.map(project => {
        const tasks = tasksByProject[project.id] ?? [];
        const dues = tasks.map(task => numberOf(task.due_date)).filter(value => value !== null);
        const starts = [numberOf(project.created_at), ...tasks.map(task => numberOf(task.created_at))].filter(value => value !== null);
        const end = dues.length ? Math.max(...dues) : null;
        let start = starts.length ? Math.min(...starts) : end;
        if (start !== null && end !== null && start > end) start = end;
        const done = tasks.filter(task => task.status === 'done').length;
        const progress = tasks.length ? done / tasks.length : 0;
        return {
            id: project.id,
            name: project.name ?? '',
            tone: 'project',
            start,
            end,
            done,
            total: tasks.length,
            progress,
            overdue: end !== null && end < todayNumber && progress < 1,
        };
    }).sort(byDeadline);
}

/** Satu baris per task: bar dari tanggal task dibuat sampai due date-nya. */
export function taskRows(tasks, today = new Date()) {
    const todayNumber = dayNumber(today);
    return tasks.map(task => {
        const end = numberOf(task.due_date);
        let start = numberOf(task.created_at) ?? end;
        if (start !== null && end !== null && start > end) start = end;
        return {
            id: task.id,
            projectId: task.project_id,
            name: task.title ?? '',
            tone: STATUS_TONES[task.status] ?? 'open',
            status: task.status,
            priority: task.priority,
            assignees: taskAssignees(task),
            start,
            end,
            progress: null,
            overdue: end !== null && end < todayNumber && task.status !== 'done',
        };
    }).sort(byDeadline);
}

/** Rentang, lebar hari, dan garis bantu linimasa untuk kumpulan baris. */
export function buildTimeline(rows, today = new Date(), scale = 'auto', locale = getLocale()) {
    const todayNumber = dayNumber(today);
    const numbers = rows.flatMap(row => [row.start, row.end]).filter(value => value !== null);
    let first = Math.min(todayNumber, ...numbers);
    let last = Math.max(todayNumber, ...numbers);
    const span = last - first + 1;
    const key = GANTT_SCALES[scale] ? scale : span <= 62 ? 'day' : span <= 240 ? 'week' : 'month';
    const { width: dayWidth, before, after } = GANTT_SCALES[key];

    // Ruang di kanan dipakai label tanggal deadline setelah bar.
    first -= before;
    last += after;
    const minimumDays = Math.ceil(MIN_TIMELINE_WIDTH / dayWidth);
    if (last - first + 1 < minimumDays) last = first + minimumDays - 1;

    const months = [];
    const ticks = [];
    for (let number = first; number <= last; number += 1) {
        const date = dateOfDay(number);
        const offset = number - first;
        const monthKey = `${date.getFullYear()}-${date.getMonth()}`;
        const current = months[months.length - 1];
        if (current?.key === monthKey) current.days += 1;
        else months.push({ key: monthKey, label: monthName(date, locale), offset, days: 1 });

        const weekday = date.getDay();
        if (key === 'day') ticks.push({ offset, span: 1, label: date.getDate(), weekend: weekday === 0 || weekday === 6, today: number === todayNumber });
        else if (key === 'week' && weekday === 1) ticks.push({ offset, span: 7, label: date.getDate() });
        else if (key === 'month' && date.getDate() === 1) ticks.push({ offset, span: 0, label: '' });
    }

    return { scale: key, dayWidth, first, last, days: last - first + 1, width: (last - first + 1) * dayWidth, months, ticks, todayOffset: todayNumber - first };
}

function readView() {
    const params = new URLSearchParams(window.location.search);
    const project = Number(params.get('project'));
    return {
        mode: params.get('view') === 'tasks' ? 'tasks' : 'projects',
        projectId: Number.isInteger(project) && project > 0 ? project : null,
    };
}

// Menyimpan pilihan di URL agar reload dan tombol Back kembali ke tampilan yang sama.
function writeView(view) {
    if (window.location.pathname !== '/calendar' || !window.history?.replaceState) return;
    const query = view.mode === 'tasks' ? `?view=tasks${view.projectId ? `&project=${view.projectId}` : ''}` : '';
    if (`${window.location.pathname}${window.location.search}` !== `/calendar${query}`) window.history.replaceState({}, '', `/calendar${query}`);
}

function rangeText(row, t, locale) {
    if (row.end === null) return t('board.gantt.rangeNone');
    return t('board.gantt.range', { start: longDate(dateOfDay(row.start), locale), end: longDate(dateOfDay(row.end), locale) });
}

// Sama seperti kartu Kanban: maksimal 2 avatar, sisanya diringkas jadi "+N".
const AVATAR_LIMIT = 2;

/** Avatar inisial assignee; hiasan saja karena namanya sudah ada di teks baris. */
function AssigneeAvatars({ names }) {
    const shown = names.slice(0, AVATAR_LIMIT);
    const extra = names.length - shown.length;
    return <span className={`kanban-assignees${names.length ? '' : ' is-unassigned'}`} aria-hidden="true">
        {names.length
            ? shown.map((name, index) => <span key={`${name}-${index}`} className="kanban-avatar" style={{ zIndex: shown.length - index }}>{initials(name)}</span>)
            : <span className="kanban-avatar">?</span>}
        {extra > 0 && <span className="kanban-avatar kanban-avatar-more" style={{ zIndex: 0 }}>{`+${extra}`}</span>}
    </span>;
}

function GanttRow({ row, mode, timeline, onOpen }) {
    const { t, locale } = useI18n();
    const { dayWidth, first, todayOffset } = timeline;
    const dated = row.end !== null;
    const left = ((row.start ?? first + todayOffset) - first) * dayWidth;
    const width = dated ? (row.end - row.start + 1) * dayWidth : 0;
    const percent = Math.round((row.progress ?? 0) * 100);

    const meta = mode === 'projects'
        ? (row.total ? t('board.gantt.doneMeta', { done: row.done, count: row.total }) : t('board.gantt.noTasks'))
        : [statusLabel(row.status), row.assignees.join(', ') || t('board.gantt.unassigned')].filter(Boolean).join(' · ');
    const label = [
        mode === 'projects' ? t('board.gantt.projectRow', { name: row.name }) : t('board.gantt.taskRow', { name: row.name }),
        rangeText(row, t, locale),
        mode === 'projects'
            ? (row.total ? t('board.gantt.doneLabel', { done: row.done, count: row.total }) : t('board.gantt.noTasksLower'))
            : statusLabel(row.status),
        row.overdue ? t('board.gantt.overdueLower') : null,
    ].filter(Boolean).join(', ');
    const tooltip = dated
        ? `${row.name}\n${shortDate(dateOfDay(row.start), locale)} – ${shortDate(dateOfDay(row.end), locale)}`
        : row.name;

    return <div className={`gantt-row gantt-tone-${row.tone}${row.overdue ? ' is-overdue' : ''}`} role="listitem">
        <div className="gantt-label">
            <button type="button" className="gantt-row-button" aria-label={label} onClick={() => onOpen(row)}>
                {/* Inisial project berwarna sama dengan Progress Table di Dashboard. */}
                {mode === 'projects' && <span className={`task-dot task-dot-${row.id % 5}`} aria-hidden="true">{row.name.trim().slice(0, 1)}</span>}
                <span className="gantt-row-text">
                    <strong>{row.name}</strong>
                    <small>{meta}</small>
                </span>
                {mode === 'tasks' && <AssigneeAvatars names={row.assignees} />}
            </button>
        </div>
        <div className="gantt-track" style={{ width: timeline.width }}>
            {dated && <>
                {/* Bar hanya pintasan klik; nama dan rentang dibacakan lewat tombol baris. */}
                <div className="gantt-bar" style={{ left, width }} title={tooltip} aria-hidden="true" onClick={() => onOpen(row)}>
                    {row.progress !== null && <span className="gantt-bar-fill" style={{ width: `${percent}%` }} />}
                </div>
                <span className="gantt-bar-note" style={{ left: left + width }}>
                    {shortDate(dateOfDay(row.end), locale)}
                    {row.progress !== null && row.total > 0 && ` · ${percent}%`}
                    {mode === 'tasks' && row.priority?.name && <span className={`projects-priority-pill priority-${priorityKey(row.priority)}`}>{priorityLabel(row.priority)}</span>}
                    {row.overdue && <em className="gantt-overdue">{t('board.gantt.overdue')}</em>}
                </span>
            </>}
            {!dated && <span className="gantt-undated" style={{ left }}>{mode === 'projects' ? t('board.gantt.noDeadline') : t('board.gantt.noDueDate')}</span>}
        </div>
    </div>;
}

/**
 * Calendar: Gantt chart dengan dua tampilan.
 * - Project Deadlines: satu bar per project sampai deadline-nya.
 * - Task Timeline: bar tiap task dari satu project sampai due date-nya.
 */
export function GanttCalendar() {
    const { t, locale } = useI18n();
    const [projects, setProjects] = useState([]);
    const [tasksByProject, setTasksByProject] = useState({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [view, setView] = useState(readView);
    const [scale, setScale] = useState('auto');
    const [menu, setMenu] = useState(null);
    const barRef = useRef(null);
    const scrollRef = useRef(null);

    const load = useCallback(async signal => {
        try {
            const projectRowsData = await projectsApi.list({ signal });
            const groups = await Promise.all(projectRowsData.map(async project => [project.id, await projectsApi.tasks(project.id, { signal })]));
            if (signal?.aborted) return;
            setProjects(projectRowsData);
            setTasksByProject(Object.fromEntries(groups));
            setError('');
        } catch (failure) {
            if (failure.name !== 'AbortError' && !signal?.aborted) setError(failure.message);
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        load(controller.signal);
        const refresh = () => { if (document.visibilityState !== 'hidden') load(controller.signal); };
        const timer = setInterval(refresh, 30000);
        window.addEventListener('focus', refresh);
        window.addEventListener('projects:changed', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            controller.abort();
            clearInterval(timer);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('projects:changed', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [load]);

    // Link sidebar dan tombol Back mengubah URL tanpa memasang ulang komponen.
    useEffect(() => {
        const sync = () => { if (window.location.pathname === '/calendar') setView(readView()); };
        window.addEventListener('popstate', sync);
        window.addEventListener('app:navigate', sync);
        return () => {
            window.removeEventListener('popstate', sync);
            window.removeEventListener('app:navigate', sync);
        };
    }, []);

    useEffect(() => {
        if (!menu) return undefined;
        const close = event => { if (!barRef.current?.contains(event.target)) setMenu(null); };
        const escape = event => { if (event.key === 'Escape') setMenu(null); };
        document.addEventListener('mousedown', close);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('mousedown', close);
            document.removeEventListener('keydown', escape);
        };
    }, [menu]);

    const todayKey = new Date().toDateString();
    const today = useMemo(() => toDay(new Date()), [todayKey]);
    const projectList = useMemo(() => projectRows(projects, tasksByProject, today), [projects, tasksByProject, today]);

    const { mode } = view;
    // Tanpa pilihan eksplisit, Task Timeline membuka project dengan deadline terdekat.
    const activeProject = mode === 'tasks'
        ? (projects.find(project => project.id === view.projectId) ?? projects.find(project => project.id === projectList[0]?.id) ?? null)
        : null;
    const rows = useMemo(
        () => (mode === 'projects' ? projectList : taskRows(tasksByProject[activeProject?.id] ?? [], today)),
        [mode, projectList, tasksByProject, activeProject, today],
    );
    const timeline = useMemo(() => buildTimeline(rows, today, scale, locale), [rows, today, scale, locale]);

    function change(next) {
        setView(next);
        writeView(next);
        setMenu(null);
    }

    // Menggeser linimasa agar hari `offset` berada pada `fraction` lebar area bar.
    const scrollToDay = useCallback((offset, fraction) => {
        const node = scrollRef.current;
        if (!node) return;
        const labelWidth = node.querySelector('.gantt-label')?.offsetWidth ?? 0;
        const visible = Math.max(0, (node.clientWidth || 0) - labelWidth);
        node.scrollLeft = Math.max(0, (offset + 0.5) * timeline.dayWidth - visible * fraction);
    }, [timeline.dayWidth]);
    const scrollToToday = () => scrollToDay(timeline.todayOffset, 1 / 3);

    // Posisi awal: hari ini. Bila semua deadline sudah lewat, tampilkan deadline
    // terakhir supaya bar tidak tersembunyi di kiri layar. Bergantung pada nilai
    // primitif agar refresh data berkala tidak menggeser posisi scroll pengguna.
    const lastEnd = rows.reduce((latest, row) => (row.end !== null && (latest === null || row.end > latest) ? row.end : latest), null);
    const lastEndOffset = lastEnd === null ? null : lastEnd - timeline.first;
    useEffect(() => {
        if (loading) return;
        if (lastEndOffset !== null && lastEndOffset < timeline.todayOffset) scrollToDay(lastEndOffset, 0.7);
        else scrollToDay(timeline.todayOffset, 1 / 3);
    }, [loading, mode, activeProject?.id, lastEndOffset, timeline.todayOffset, scrollToDay]);

    function openRow(row) {
        if (mode === 'projects') {
            change({ mode: 'tasks', projectId: row.id });
            return;
        }
        // Detail task adalah tempat due date diatur.
        const to = `/projects/${row.projectId ?? activeProject?.id}/tasks/${row.id}`;
        if (window.history?.pushState) {
            window.history.pushState({}, '', to);
            window.dispatchEvent(new Event('app:navigate'));
            return;
        }
        window.location.assign(to);
    }

    const overdue = rows.filter(row => row.overdue).length;
    const undated = rows.filter(row => row.end === null).length;
    const summary = [
        t(mode === 'projects' ? 'board.gantt.projectCount' : 'board.gantt.taskCount', { count: rows.length }),
        overdue ? t('board.gantt.overdueCount', { count: overdue }) : null,
        undated ? t(mode === 'projects' ? 'board.gantt.undatedProjects' : 'board.gantt.undatedTasks', { count: undated }) : null,
    ].filter(Boolean).join(' · ');

    const scaleName = key => t(`board.gantt.scale.${key}`);
    const scaleOptions = [{ value: 'auto', label: scaleName('auto') }, ...Object.keys(GANTT_SCALES).map(value => ({ value, label: scaleName(value) }))];
    const scaleLabel = scale === 'auto'
        ? t('board.gantt.scaleAutoLabel', { scale: scaleName(timeline.scale) })
        : t('board.gantt.scaleLabel', { scale: scaleName(scale) });
    const legend = mode === 'projects'
        ? [{ key: 'range', tone: 'project', label: t('board.gantt.legendRange') }, { key: 'done', tone: 'project', solid: true, label: t('board.gantt.legendDone') }]
        : STATUS_OPTIONS.map(option => ({ key: option.value, tone: STATUS_TONES[option.value], label: statusLabel(option.value) }));
    const cardTitle = mode === 'projects' ? t('board.gantt.allProjects') : activeProject?.name ?? t('board.gantt.taskTimeline');
    const emptyText = mode === 'tasks' && activeProject ? t('board.gantt.emptyTasks') : t('board.gantt.emptyProjects');

    return <div className="gantt-page">
        <div className="kanban-heading">
            <h1>{mode === 'projects' ? t('board.gantt.titleProjects') : t('board.gantt.titleTasks')}</h1>
        </div>

        <div className="mytask-filters task-filters gantt-controls" role="group" aria-label={t('board.gantt.viewGroup')} ref={barRef}>
            <button type="button" className={`task-filter-button${mode === 'projects' ? ' is-active' : ''}`} aria-pressed={mode === 'projects'}
                onClick={() => change({ mode: 'projects', projectId: null })}>{t('board.gantt.projectDeadlines')}</button>
            <button type="button" className={`task-filter-button${mode === 'tasks' ? ' is-active' : ''}`} aria-pressed={mode === 'tasks'}
                onClick={() => change({ mode: 'tasks', projectId: view.projectId })}>{t('board.gantt.taskTimeline')}</button>

            {mode === 'tasks' && <FilterMenu id="gantt-project" open={menu === 'gantt-project'} onOpen={setMenu}
                label={activeProject?.name ?? t('board.gantt.selectProject')} active={Boolean(activeProject)}>
                <OptionList
                    options={projects.map(project => ({ value: project.id, label: project.name }))}
                    value={activeProject?.id ?? null}
                    onSelect={projectId => change({ mode: 'tasks', projectId })}
                />
            </FilterMenu>}

            <FilterMenu id="gantt-scale" open={menu === 'gantt-scale'} onOpen={setMenu} label={scaleLabel}>
                <OptionList options={scaleOptions} value={scale} onSelect={value => { setScale(value); setMenu(null); }} />
            </FilterMenu>

            <button type="button" className="task-filter-button" onClick={scrollToToday}>{t('board.gantt.today')}</button>
        </div>

        {loading && <p className="projects-empty" role="status">{t('board.gantt.loading')}</p>}
        {error && <p className="projects-error" role="alert">{error}</p>}

        {!loading && <section className="gantt-card" aria-label={mode === 'projects' ? t('board.gantt.chartProjects') : t('board.gantt.chartTasks', { name: activeProject?.name ?? '' }).trim()}>
            <div className="gantt-card-head">
                <div className="gantt-card-title">
                    <h2>{cardTitle}</h2>
                    <p className="gantt-summary">{summary}</p>
                </div>
                <ul className="gantt-legend" aria-label={t('board.gantt.legend')}>
                    {legend.map(item => <li key={item.key} className={`gantt-tone-${item.tone}${item.solid ? ' is-solid' : ''}`}><span className="gantt-swatch" aria-hidden="true" />{item.label}</li>)}
                    <li className="gantt-legend-today"><span className="gantt-swatch gantt-swatch-today" aria-hidden="true" />{t('board.gantt.todayLegend')}</li>
                </ul>
            </div>

            {rows.length === 0
                ? <p className="projects-empty">{emptyText}{mode === 'projects' || !activeProject ? <> <a href="/projects">{t('board.gantt.openProjects')}</a></> : null}</p>
                : <div className="gantt-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label={t('board.gantt.scrollRegion')}>
                    <div className="gantt-grid">
                        <div className="gantt-head" aria-hidden="true">
                            <div className="gantt-label">{mode === 'projects' ? t('board.gantt.columnProject') : t('board.gantt.columnTask')}</div>
                            <div className="gantt-timeline-head" style={{ width: timeline.width }}>
                                <div className="gantt-months">
                                    {timeline.months.map(month => <span key={month.key} style={{ width: month.days * timeline.dayWidth }}><b>{month.label}</b></span>)}
                                </div>
                                <div className="gantt-ticks">
                                    {timeline.ticks.filter(tick => tick.span > 0).map(tick => <span
                                        key={tick.offset}
                                        className={tick.today ? 'is-today' : undefined}
                                        style={{ left: tick.offset * timeline.dayWidth, width: tick.span * timeline.dayWidth }}
                                    >{tick.label}</span>)}
                                    {timeline.scale !== 'day' && <span className="gantt-today-flag" style={{ left: (timeline.todayOffset + 0.5) * timeline.dayWidth }}>{t('board.gantt.today')}</span>}
                                </div>
                            </div>
                        </div>
                        <div className="gantt-body">
                            <div className="gantt-lines" style={{ width: timeline.width }} aria-hidden="true">
                                {timeline.ticks.map(tick => <span
                                    key={tick.offset}
                                    className={tick.weekend ? 'gantt-line is-weekend' : 'gantt-line'}
                                    style={{ left: tick.offset * timeline.dayWidth, width: tick.weekend ? timeline.dayWidth : undefined }}
                                />)}
                                <span className="gantt-today" style={{ left: (timeline.todayOffset + 0.5) * timeline.dayWidth }} />
                            </div>
                            <div role="list" aria-label={mode === 'projects' ? t('board.gantt.listProjects') : t('board.gantt.listTasks')}>
                                {rows.map(row => <GanttRow key={row.id} row={row} mode={mode} timeline={timeline} onOpen={openRow} />)}
                            </div>
                        </div>
                    </div>
                </div>}

            <p className="gantt-hint">{mode === 'projects'
                ? t('board.gantt.hintProjects')
                : t('board.gantt.hintTasks')}</p>
        </section>}
    </div>;
}

export default GanttCalendar;
