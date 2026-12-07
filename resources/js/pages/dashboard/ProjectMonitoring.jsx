import { useCallback, useEffect, useState } from 'react';
import { translate, useI18n } from '../../lib/i18n.js';
// Impor projectsApi juga meneruskan perubahan dari tab lain sebagai event 'projects:changed'.
import { statusLabel } from '../projects/projectsApi.js';

// Nama kelas CSS status tetap memakai nama bahasa Inggris; teks tampilannya lewat statusLabel().
const statusNames = { todo: 'Open Task', in_progress: 'In Progress', finish_dev: 'Finish Dev', testing: 'Testing', done: 'Finished' };
const statusClass = status => status.toLowerCase().replaceAll(' ', '-');
const names = people => (people ?? []).map(person => person?.name).filter(Boolean).join(', ');

// Tiga keadaan sinkronisasi: abu-abu saat memuat, hijau saat tersinkron, merah saat gagal.
const syncStates = {
    syncing: { labelKey: 'board.monitoring.syncing', className: ' is-syncing' },
    synced: { labelKey: 'board.monitoring.synced', className: '' },
    failed: { labelKey: 'board.monitoring.failed', className: ' is-failed' },
};

// Jeda polling. Selama data belum berubah server menjawab 304 tanpa body,
// jadi interval rapat ini tetap ringan.
export const MONITORING_POLL_MS = 3000;

/** Satu permintaan = satu snapshot: angka ringkasan dan daftar task selalu selaras. */
async function fetchMonitoring(etag, signal) {
    const headers = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
    if (etag) headers['If-None-Match'] = etag;
    const response = await fetch('/dashboard/monitoring', { credentials: 'same-origin', cache: 'no-store', headers, signal });
    if (response.status === 304) return null;
    if (!response.ok) {
        throw new Error(translate([401, 419].includes(response.status) ? 'board.monitoring.sessionExpired' : 'board.monitoring.loadFailed'));
    }
    const body = await response.json();
    return { etag: response.headers?.get?.('ETag') ?? null, summary: body?.summary ?? {}, rows: body?.data ?? [] };
}

export function ProjectMonitoring({ userId }) {
    const { t } = useI18n();
    const [snapshot, setSnapshot] = useState({ summary: {}, rows: [] });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);
    const retry = useCallback(() => {
        setError('');
        setLoading(true);
        setRevision(value => value + 1);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        let running = false;
        let queued = false;
        let etag = null;

        async function load(mustRun = false) {
            if (document.visibilityState === 'hidden') return;
            if (running) {
                // Perubahan yang datang saat permintaan masih berjalan tidak boleh
                // hilang: jalankan sekali lagi begitu permintaan itu selesai.
                if (mustRun) queued = true;
                return;
            }
            running = true;
            try {
                const result = await fetchMonitoring(etag, controller.signal);
                if (controller.signal.aborted) return;
                if (result) {
                    etag = result.etag;
                    setSnapshot({ summary: result.summary, rows: result.rows });
                }
                setError('');
            } catch (failure) {
                if (!controller.signal.aborted) setError(failure.message);
            } finally {
                running = false;
                if (!controller.signal.aborted) {
                    setLoading(false);
                    if (queued) {
                        queued = false;
                        load();
                    }
                }
            }
        }

        const refresh = () => load(true);
        load();
        const timer = setInterval(load, MONITORING_POLL_MS);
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
    }, [userId, revision]);

    const { summary, rows } = snapshot;
    // Polling latar belakang tidak mengubah label agar tidak berkedip tiap 3 detik.
    const sync = syncStates[error ? 'failed' : loading ? 'syncing' : 'synced'];

    return <section id="progress-table" className="dashboard-progress" aria-labelledby="progress-title">
        <h2 className="sr-only" id="progress-title">{t('board.monitoring.title')}</h2>
        <div className="dashboard-stats">{Object.entries(statusNames).map(([key, name]) => <div key={key} className={`dashboard-stat ${statusClass(name)}`}><span>{statusLabel(key)}</span><strong>{summary[key] ?? 0}</strong></div>)}</div>
        <div className="dashboard-table-card">
            <h3>{t('board.monitoring.tableTitle')}</h3>
            <p className="dashboard-table-note" aria-live="polite">
                <span className={`dashboard-live${sync.className}`} aria-hidden="true" />
                {t(sync.labelKey)}
            </p>
            {error && <p role="alert">{error} <button onClick={retry}>{t('board.monitoring.retry')}</button></p>}
            {loading && <p role="status">{t('board.monitoring.loading')}</p>}
            <div className="dashboard-table-scroll" tabIndex={0} role="region" aria-label={t('board.monitoring.tableRegion')}>
                <table><caption className="sr-only">{t('board.monitoring.caption')}</caption>
                    <thead><tr>{['Task', 'Project', 'Assignee', 'Pm', 'Status'].map(column => <th key={column} scope="col">{t(`board.monitoring.column${column}`)}</th>)}</tr></thead>
                    <tbody>{rows.map(task => {
                        const className = statusClass(statusNames[task.status] ?? task.status);
                        const status = statusLabel(task.status);
                        return <tr key={task.id}>
                            {/* Warna titik mengikuti project, jadi tidak berganti saat urutan baris berubah. */}
                            <td><a className="dashboard-task" href={`/projects/${task.project.id}/tasks/${task.id}`}><span className={`task-dot task-dot-${task.project.id % 5}`} aria-hidden="true">{task.project.name.trim().slice(0, 1)}</span>{task.title}</a></td>
                            <td><a href={`/projects/${task.project.id}`}>{task.project.name}</a></td>
                            <td>{names(task.assignees) || t('board.monitoring.unassigned')}</td>
                            <td>{names(task.managers) || '—'}</td><td><span className={`dashboard-badge ${className}`}>{status}</span></td>
                        </tr>;
                    })}{!loading && !error && rows.length === 0 && <tr><td colSpan={5}>{t('board.monitoring.empty')} <a href="/projects">{t('board.monitoring.openProjects')}</a></td></tr>}</tbody>
                </table>
            </div>
        </div>
    </section>;
}
