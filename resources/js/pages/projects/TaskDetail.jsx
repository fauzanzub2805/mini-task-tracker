import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPicker } from './CalendarPicker.jsx';
import { TaskAttachmentItem } from './TaskAttachmentItem.jsx';
import { initials } from '../../lib/format.js';
import { useI18n } from '../../lib/i18n.js';
import { ActivityTab, ProjectTabs, SettingsTab } from './ProjectDetail.jsx';
import {
    formatCommentStamp,
    formatFileSize,
    MAX_FILE_BYTES,
    notifyProjectsChanged,
    priorityKey,
    priorityLabel,
    priorityOptions,
    projectsApi,
    statusClass,
    statusLabel,
    STATUS_OPTIONS,
} from './projectsApi.js';

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function CommentAvatar({ author }) {
    const { t } = useI18n();
    const [failedUrl, setFailedUrl] = useState(null);
    const name = author?.name || t('tasks.userFallback');
    const url = author?.avatar_url || author?.profile_photo_url;
    return <span className="projects-comment-avatar" role="img" aria-label={t('tasks.comments.avatarLabel', { name })}>
        {url && failedUrl !== url
            ? <img src={url} alt="" loading="lazy" onError={() => setFailedUrl(url)} />
            : <span aria-hidden="true">{initials(name)}</span>}
    </span>;
}

function CommentBody({ body, names }) {
    const pattern = useMemo(() => {
        const safe = names.filter(Boolean).map(escapeRegExp);
        return safe.length ? new RegExp(`(@(?:${safe.join('|')}))`, 'gi') : /(@[^\s]+)/g;
    }, [names]);

    return <div className="projects-comment-body">
        {String(body).split(pattern).map((part, index) => part.startsWith('@')
            ? <mark key={index} className="projects-mention">{part}</mark>
            : <span key={index}>{part}</span>)}
    </div>;
}

function CommentAttachments({ attachments }) {
    const { t } = useI18n();
    if (!attachments?.length) return null;
    return <ul className="projects-comment-attachments" aria-label={t('tasks.comments.attachments')}>
        {attachments.map(attachment => <CommentAttachmentItem key={attachment.id} attachment={attachment} />)}
    </ul>;
}

function CommentAttachmentItem({ attachment }) {
    const { t } = useI18n();
    const [previewFailed, setPreviewFailed] = useState(false);
    const preview = attachment.preview_url;

    return <li>
        {preview && !previewFailed && <a
            className="projects-comment-attachment-thumb"
            href={attachment.url}
            target="_blank"
            rel="noreferrer"
            aria-label={t('tasks.comments.previewAttachment', { name: attachment.name })}
        >
            <img src={preview} alt="" loading="lazy" onError={() => setPreviewFailed(true)} />
        </a>}
        <a className="projects-comment-attachment-file" href={attachment.url} target="_blank" rel="noreferrer">
            {attachment.name} <small>{formatFileSize(attachment.size)}</small>
        </a>
    </li>;
}

// Thumbnail hanya untuk gambar raster; SVG dan berkas lain tetap berupa tautan.
const RASTER_MIME = /^image\/(?:png|jpe?g|gif|webp|bmp)$/i;
const RASTER_EXTENSION = /\.(?:png|jpe?g|gif|webp|bmp)$/i;

function isRasterImage(file) {
    const type = file?.type ?? '';
    return type ? RASTER_MIME.test(type) : RASTER_EXTENSION.test(file?.name ?? '');
}

function revokePreview(item) {
    if (item?.preview && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(item.preview);
}

function DropdownChevron() {
    return <svg className="projects-dropdown-chevron" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="m9 5 7 7-7 7" />
    </svg>;
}

// Ikon berbeda untuk gambar dan berkas lain, mengikuti daftar Submitted Files di Figma.
function FileKindIcon({ mime }) {
    const isImage = /^image\//.test(mime || '');
    return isImage
        ? <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <circle cx="8.5" cy="9" r="1.6" />
            <path d="m4 17 4.5-4a1.7 1.7 0 0 1 2.3.1L16 18" />
            <path d="m14 15 1.8-1.6a1.7 1.7 0 0 1 2.3.1L21 16" />
        </svg>
        : <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
            <path d="M14 3v5h5" />
            <path d="m10.5 13.5 1.5 1.5 3-3" />
        </svg>;
}

// Satu baris pada daftar Submitted Files: ikon, nama berkas, nama pengirim,
// lalu ikon hapus yang hanya tampil bagi yang berwenang (Admin / Project Manager).
function SubmittedFileItem({ attachment, canDelete, onRemove }) {
    const { t } = useI18n();
    const sender = attachment.uploaded_by?.name || t('tasks.submitted.senderFallback');
    return <li className="projects-submitted-item">
        <span className="projects-submitted-icon" aria-hidden="true"><FileKindIcon mime={attachment.mime_type} /></span>
        <a className="projects-submitted-name" href={attachment.url} target="_blank" rel="noopener noreferrer" title={attachment.name}>
            {attachment.name} <small>{formatFileSize(attachment.size)}</small>
        </a>
        <span className="projects-submitted-sender" title={sender}>{sender}</span>
        {canDelete && <button type="button" className="projects-submitted-delete" aria-label={t('tasks.deleteFile', { name: attachment.name })} onClick={() => onRemove(attachment)}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 4h6l1 2h3v2H5V6h3Z" />
                <path d="M7 8v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V8" />
                <path d="M10 11v6M14 11v6" />
            </svg>
        </button>}
    </li>;
}

function PrioritySelect({ value, options, onChange }) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    const current = options.find(option => String(option.id) === String(value));

    return <div className="projects-select">
        <button type="button" className={`projects-pill priority-${priorityKey(current)}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
            {priorityLabel(current)} <DropdownChevron />
        </button>
        {open && <ul className="projects-menu" role="listbox" aria-label={t('tasks.detail.priority')}>
            {options.map(option => <li key={option.name}>
                <button
                    type="button"
                    role="option"
                    aria-selected={String(option.id) === String(value)}
                    className={`priority-${option.name}`}
                    disabled={option.id === null}
                    title={option.id === null ? t('tasks.priority.unavailable') : undefined}
                    onClick={() => { onChange(option.id); setOpen(false); }}
                >{priorityLabel(option)}{String(option.id) === String(value) && <span aria-hidden="true">✓</span>}</button>
            </li>)}
        </ul>}
    </div>;
}

function StatusSelect({ value, onChange }) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);

    return <div className="projects-select">
        <button type="button" className={`projects-status-badge status-${statusClass(value)}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
            {statusLabel(value)} <DropdownChevron />
        </button>
        {open && <ul className="projects-menu" role="listbox" aria-label={t('tasks.detail.status')}>
            {STATUS_OPTIONS.map(option => <li key={option.value}>
                <button type="button" role="option" aria-selected={option.value === value} onClick={() => { onChange(option.value); setOpen(false); }}>
                    <span className={`projects-status-badge status-${statusClass(option.value)}`}>{statusLabel(option.value)}</span>
                    {option.value === value && <span aria-hidden="true">✓</span>}
                </button>
            </li>)}
        </ul>}
    </div>;
}

function AssigneePicker({ ids, members, canManage, onChange }) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    const assigned = members.filter(member => ids.includes(member.user_id));
    const candidates = members.filter(member => !ids.includes(member.user_id));
    const label = assigned.length ? assigned.map(member => member.user?.name).filter(Boolean).join(', ') : t('tasks.assignee.unassigned');
    const short = label.length > 22 ? `${label.slice(0, 20)}...` : label;

    const toggle = userId => {
        if (!canManage) return;
        onChange(ids.includes(userId) ? ids.filter(id => id !== userId) : [...ids, userId]);
    };

    return <div className="projects-select projects-assignee">
        <button type="button" className="projects-pill projects-assignee-pill" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
            {short} <DropdownChevron />
        </button>
        {open && <div className="projects-assignee-menu" role="dialog" aria-label={t('tasks.assignee.dialog')}>
            <ul>
                {assigned.map(member => <li key={member.user_id}>
                    <button type="button" className="projects-assignee-option" disabled={!canManage} onClick={() => toggle(member.user_id)}>
                        <span className="projects-avatar" aria-hidden="true">{member.user?.name?.slice(0, 1)}</span>
                        {member.user?.name}
                        {canManage && <span className="projects-check" aria-hidden="true">✓</span>}
                    </button>
                </li>)}
                {assigned.length === 0 && <li className="projects-empty">{t('tasks.assignee.none')}</li>}
            </ul>
            <hr />
            {canManage
                ? <>
                    <p className="projects-assignee-note">{t('tasks.assignee.addNote')}</p>
                    <ul>
                        {candidates.map(member => <li key={member.user_id}>
                            <button type="button" className="projects-assignee-option" aria-label={t('tasks.assignee.add', { name: member.user?.name })} onClick={() => toggle(member.user_id)}>
                                <span className="projects-avatar" aria-hidden="true">{member.user?.name?.slice(0, 1)}</span>
                                {member.user?.name}
                                <span className="projects-add" aria-hidden="true">+</span>
                            </button>
                        </li>)}
                        {candidates.length === 0 && <li className="projects-empty">{t('tasks.assignee.allAssigned')}</li>}
                    </ul>
                </>
                : <p className="projects-assignee-note">{t('tasks.assignee.managerOnly')}</p>}
        </div>}
    </div>;
}

function CommentsPanel({ taskId, members, dirtyRef, onChanged }) {
    const { t } = useI18n();
    const [comments, setComments] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [draft, setDraft] = useState('');
    const [mentionIds, setMentionIds] = useState([]);
    const [mentionQuery, setMentionQuery] = useState(null);
    const [pending, setPending] = useState([]);
    const [sending, setSending] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const inputRef = useRef(null);
    const menuRef = useRef(null);
    const triggerRef = useRef(null);
    const fileInputRef = useRef(null);
    const imageInputRef = useRef(null);
    // Dibaca saat unmount/kirim agar objectURL thumbnail selalu dicabut.
    const pendingRef = useRef(pending);
    pendingRef.current = pending;
    const pendingKey = useRef(0);

    const load = useCallback(async signal => {
        try {
            const rows = await projectsApi.comments(taskId, { signal });
            setComments(rows);
            setError('');
        } catch (failure) {
            if (failure.name !== 'AbortError') setError(failure.message);
        } finally {
            setLoading(false);
        }
    }, [taskId]);

    useEffect(() => {
        const controller = new AbortController();
        load(controller.signal);
        return () => controller.abort();
    }, [load]);

    useEffect(() => {
        let alive = true;
        const refresh = async () => {
            if (document.visibilityState === 'hidden' || dirtyRef.current) return;
            try {
                const rows = await projectsApi.comments(taskId);
                if (alive) setComments(rows);
            } catch {
                // Polling senyap: galat ditampilkan saat pengiriman manual.
            }
        };
        const timer = setInterval(refresh, 10000);
        window.addEventListener('focus', refresh);
        window.addEventListener('projects:changed', refresh);
        return () => {
            alive = false;
            clearInterval(timer);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('projects:changed', refresh);
        };
    }, [taskId, dirtyRef]);

    const suggestions = useMemo(() => {
        if (mentionQuery === null) return [];
        return members
            .filter(member => (member.user?.name ?? '').toLowerCase().includes(mentionQuery))
            .slice(0, 5);
    }, [members, mentionQuery]);

    function onDraftChange(event) {
        const value = event.target.value;
        setDraft(value);
        const at = value.lastIndexOf('@');
        setMentionQuery(at >= 0 && !/\s/.test(value.slice(at + 1)) ? value.slice(at + 1).toLowerCase() : null);
    }

    function pickMention(member) {
        const at = draft.lastIndexOf('@');
        const name = member.user?.name ?? '';
        setDraft(`${at >= 0 ? draft.slice(0, at) : draft}@${name} `);
        setMentionIds(ids => (ids.includes(member.user_id) ? ids : [...ids, member.user_id]));
        setMentionQuery(null);
        inputRef.current?.focus();
    }

    useEffect(() => () => {
        pendingRef.current.forEach(item => revokePreview(item));
    }, []);

    // Menu lampiran ditutup oleh klik di luar maupun tombol Escape.
    useEffect(() => {
        if (!menuOpen) return undefined;
        const onPointerDown = event => {
            if (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return;
            setMenuOpen(false);
        };
        const onKeyDown = event => {
            if (event.key !== 'Escape') return;
            setMenuOpen(false);
            triggerRef.current?.focus();
        };
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [menuOpen]);

    function addFiles(fileList) {
        const files = Array.from(fileList ?? []);
        if (!files.length) return;
        const tooBig = files.filter(file => file.size > MAX_FILE_BYTES);
        const accepted = files.filter(file => file.size <= MAX_FILE_BYTES);
        setError(tooBig.length ? t('tasks.fileTooLarge', { names: tooBig.map(file => file.name).join(', '), count: tooBig.length }) : '');
        if (!accepted.length) return;
        const additions = accepted.map(file => ({
            key: `pending-${(pendingKey.current += 1)}`,
            file,
            preview: isRasterImage(file) && typeof URL.createObjectURL === 'function'
                ? URL.createObjectURL(file)
                : null,
        }));
        setPending(current => [...current, ...additions]);
    }

    function removePending(key) {
        const target = pending.find(item => item.key === key);
        revokePreview(target);
        setPending(current => current.filter(item => item.key !== key));
    }

    async function send(event) {
        event.preventDefault();
        if (sending) return;
        const body = draft.trim();
        const files = pending.map(item => item.file);
        // Komentar boleh hanya berisi lampiran; teks saja juga tetap sah.
        if (!body && files.length === 0) {
            setError(t('tasks.comments.emptyError'));
            return;
        }
        setSending(true); setError('');
        const payload = { body, mention_ids: mentionIds };
        if (files.length) payload.files = files;
        try {
            await projectsApi.addComment(taskId, payload);
            pendingRef.current.forEach(item => revokePreview(item));
            setPending([]);
            setDraft(''); setMentionIds([]); setMentionQuery(null); setMenuOpen(false);
            await load();
            notifyProjectsChanged();
            onChanged?.();
        } catch (failure) {
            setError(failure.message);
        } finally {
            setSending(false);
        }
    }

    return <div className="projects-comments">
        {loading && <p className="projects-empty" role="status">{t('tasks.comments.loading')}</p>}
        {!loading && comments.length === 0 && <p className="projects-empty">{t('tasks.comments.empty')}</p>}
        <ul className="projects-comment-list">
            {comments.map(comment => <li key={comment.id} className="projects-comment">
                <CommentAvatar author={comment.author} />
                <div className="projects-comment-content">
                <div className="projects-comment-bubble">
                    <div className="projects-comment-author">{comment.author?.name ?? t('tasks.userFallback')}</div>
                    {comment.body ? <CommentBody body={comment.body} names={members.map(member => member.user?.name).filter(Boolean)} /> : null}
                    <CommentAttachments attachments={comment.attachments} />
                </div>
                <div className="projects-comment-meta">
                    <time dateTime={comment.created_at}>{formatCommentStamp(comment.created_at)}</time>
                </div>
                </div>
            </li>)}
        </ul>

        <form className="projects-composer" onSubmit={send}>
            {pending.length > 0 && <ul className="projects-composer-pending" aria-label={t('tasks.comments.pending')}>
                {pending.map(item => <li key={item.key}>
                    {item.preview && <img className="projects-composer-thumb" src={item.preview} alt="" />}
                    <span className="projects-composer-file">{item.file.name} <small>{formatFileSize(item.file.size)}</small></span>
                    <button type="button" aria-label={t('tasks.removeFile', { name: item.file.name })} disabled={sending} onClick={() => removePending(item.key)}>×</button>
                </li>)}
            </ul>}
            <div className="projects-composer-row">
                <div className="projects-composer-input">
                <textarea
                    ref={inputRef}
                    aria-label={t('tasks.comments.inputLabel')}
                    placeholder={t('tasks.comments.placeholder')}
                    disabled={sending}
                    rows={1}
                    value={draft}
                    onChange={onDraftChange}
                />
                <button
                    ref={triggerRef}
                    type="button"
                    className="projects-composer-add"
                    aria-label={t('tasks.comments.addAttachment')}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    disabled={sending}
                    onClick={() => setMenuOpen(open => !open)}
                >+</button>
            {menuOpen && <div ref={menuRef} className="projects-comment-menu" role="menu" aria-label={t('tasks.comments.attachments')}>
                <button type="button" role="menuitem" disabled={sending} onClick={() => { setMenuOpen(false); fileInputRef.current?.click(); }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h2.4c.6 0 1.1.3 1.4.8l.7 1.2H17.5A2.5 2.5 0 0 1 20 8.5v9A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5v-11Z" /><path d="M12 10.5v5M9.5 13h5" /></svg>
                    {t('tasks.comments.uploadFiles')}
                </button>
                <button type="button" role="menuitem" disabled={sending} onClick={() => { setMenuOpen(false); imageInputRef.current?.click(); }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="5" /><circle cx="9" cy="9.5" r="1.5" /><path d="m5 16 3.5-3.2a1.6 1.6 0 0 1 2.2.1L15 17" /><path d="m13.5 15.5 1.6-1.5a1.6 1.6 0 0 1 2.2.1l1.7 1.6" /></svg>
                    {t('tasks.comments.addImage')}
                </button>
            </div>}
                <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    aria-label={t('tasks.comments.chooseFiles')}
                    disabled={sending}
                    onChange={event => { addFiles(event.target.files); event.target.value = ''; }}
                />
                <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    hidden
                    aria-label={t('tasks.comments.chooseImages')}
                    disabled={sending}
                    onChange={event => { addFiles(event.target.files); event.target.value = ''; }}
                />
                </div>
                <button type="submit" className="projects-composer-send" aria-label={t('tasks.comments.send')} disabled={sending || (!draft.trim() && pending.length === 0)}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21 3-6 18-4-8-8-4 18-6Z" /><path d="m11 13 10-10" /></svg>
                </button>
            </div>
            {suggestions.length > 0 && <ul className="projects-mention-menu" role="listbox" aria-label={t('tasks.comments.mentionSuggestions')}>
                {suggestions.map(member => <li key={member.user_id}>
                    <button type="button" role="option" aria-selected={false} onClick={() => pickMention(member)}>
                        <span className="projects-avatar" aria-hidden="true">{member.user?.name?.slice(0, 1)}</span>
                        {member.user?.name}
                    </button>
                </li>)}
            </ul>}
            {mentionIds.length > 0 && <p className="projects-composer-hint">{t('tasks.comments.mentionCount', { count: mentionIds.length })}</p>}
            {error && <p className="projects-error" role="alert">{error}</p>}
        </form>
    </div>;
}

export function TaskDetail({ taskId, project, members, activities, priorities, user, canManage, navigate, onRefresh, dirtyRef }) {
    const { t, intlLocale } = useI18n();
    const [task, setTask] = useState(null);
    const [form, setForm] = useState({ title: '', description: '', status: 'todo', priority_id: '', due_date: '', assignee_ids: [] });
    const [attachments, setAttachments] = useState([]);
    const [pending, setPending] = useState([]);
    const [fileError, setFileError] = useState('');
    // Submit File: berkas hasil kerja, dikirim terpisah dari Save Changes.
    const [submitPending, setSubmitPending] = useState([]);
    const [submitError, setSubmitError] = useState('');
    const [submitNotice, setSubmitNotice] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [saving, setSaving] = useState(false);
    const [loading, setLoading] = useState(true);
    const [tab, setTab] = useState('project-info');
    const localDirty = useRef(false);

    const options = useMemo(() => priorityOptions(priorities), [priorities]);
    // Instructions File vs Submitted Files. Lampiran lama tanpa `kind`
    // diperlakukan sebagai instruksi (bawaan server juga 'instruction').
    const instructionFiles = useMemo(
        () => attachments.filter(item => (item.kind ?? 'instruction') !== 'submission'),
        [attachments],
    );
    const submittedFiles = useMemo(
        () => attachments.filter(item => item.kind === 'submission'),
        [attachments],
    );
    // Hanya Admin & Project Manager boleh menghapus Submitted Files. `can.delete`
    // dari server adalah sumber kebenarannya; canManage sebagai cadangan.
    const canDeleteSubmission = task?.can?.delete ?? canManage;
    // Mengumpulkan berkas butuh izin task.update (Staff anggota project juga punya).
    const canSubmit = Boolean(task) && (task.can?.update ?? true);
    // Tab activity task hanya menampilkan aktivitas yang terkait task ini.
    const taskActivities = useMemo(
        () => (activities ?? []).filter(activity => Number(activity.task_id) === Number(taskId)),
        [activities, taskId],
    );

    const applyTask = useCallback(fresh => {
        setTask(fresh);
        setForm({
            title: fresh.title ?? '',
            description: fresh.description ?? '',
            status: fresh.status ?? 'todo',
            priority_id: fresh.priority_id ?? fresh.priority?.id ?? '',
            due_date: fresh.due_date ?? '',
            assignee_ids: fresh.assignees?.length
                ? fresh.assignees.map(person => person.id)
                : fresh.assignee_id ? [fresh.assignee_id] : [],
        });
        setAttachments(fresh.attachments ?? []);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        let alive = true;

        async function load() {
            // Draft tetap dipertahankan: data server selalu diambil, tetapi form
            // hanya diperbarui bila pengguna belum mengubah apa pun.
            try {
                const response = await projectsApi.task(taskId, { signal: controller.signal });
                if (!alive) return;
                const fresh = response?.data ?? response;
                if (!fresh) return;
                if (dirtyRef.current) {
                    setTask(fresh);
                    return;
                }
                applyTask(fresh);
                setError('');
            } catch (failure) {
                if (alive && failure.name !== 'AbortError') setError(failure.message);
            } finally {
                if (alive) setLoading(false);
            }
        }

        load();
        const timer = setInterval(load, 10000);
        const onFocus = () => { setLoading(false); load(); };
        window.addEventListener('focus', onFocus);
        window.addEventListener('projects:changed', load);
        document.addEventListener('visibilitychange', load);
        return () => {
            alive = false;
            controller.abort();
            clearInterval(timer);
            window.removeEventListener('focus', onFocus);
            window.removeEventListener('projects:changed', load);
            document.removeEventListener('visibilitychange', load);
        };
    }, [taskId, applyTask, dirtyRef]);

    useEffect(() => {
        localDirty.current = false;
        dirtyRef.current = false;
        setPending([]); setFileError(''); setError(''); setNotice('');
        setSubmitPending([]); setSubmitError(''); setSubmitNotice('');
        setTab(new URLSearchParams(window.location.search).get('tab') === 'comments' ? 'comments' : 'project-info');
    }, [taskId, dirtyRef]);

    function update(key, value) {
        localDirty.current = true;
        dirtyRef.current = true;
        setForm(current => ({ ...current, [key]: value }));
        setNotice('');
    }

    function onFiles(event) {
        const files = Array.from(event.target.files ?? []);
        const tooBig = files.filter(file => file.size > MAX_FILE_BYTES);
        setFileError(tooBig.length ? t('tasks.fileTooLarge', { names: tooBig.map(file => file.name).join(', '), count: tooBig.length }) : '');
        const accepted = files.filter(file => file.size <= MAX_FILE_BYTES);
        if (accepted.length) {
            setPending(current => [...current, ...accepted]);
            localDirty.current = true;
            dirtyRef.current = true;
        }
        event.target.value = '';
    }

    function onSubmitFiles(event) {
        const files = Array.from(event.target.files ?? []);
        const tooBig = files.filter(file => file.size > MAX_FILE_BYTES);
        setSubmitError(tooBig.length ? t('tasks.fileTooLarge', { names: tooBig.map(file => file.name).join(', '), count: tooBig.length }) : '');
        setSubmitNotice('');
        const accepted = files.filter(file => file.size <= MAX_FILE_BYTES);
        if (accepted.length) setSubmitPending(current => [...current, ...accepted]);
        event.target.value = '';
    }

    // Berkas langsung diunggah sebagai kind=submission tanpa menyentuh draft form,
    // sehingga Staff bisa mengumpulkan tanpa ikut menyimpan field task lainnya.
    async function submitFiles() {
        if (submitting || !submitPending.length) return;
        setSubmitting(true); setSubmitError(''); setSubmitNotice('');
        try {
            const response = await projectsApi.uploadAttachments(taskId, submitPending, 'submission');
            const created = response?.data ?? response?.attachments ?? [];
            setSubmitPending([]);
            if (Array.isArray(created) && created.length) {
                setAttachments(current => [...current.filter(item => !created.some(fresh => fresh.id === item.id)), ...created]);
            }
            setSubmitNotice(t('tasks.submitted.success'));
            notifyProjectsChanged();
        } catch (failure) {
            setSubmitError(failure.message);
        } finally {
            setSubmitting(false);
        }
    }

    async function removeAttachment(attachment) {
        setError('');
        try {
            await projectsApi.deleteAttachment(taskId, attachment.id);
            setAttachments(current => current.filter(item => item.id !== attachment.id));
            notifyProjectsChanged();
        } catch (failure) {
            setError(failure.status === 404 || failure.status === 405
                ? t('tasks.detail.deleteUnavailable')
                : failure.message);
        }
    }

    async function save(event) {
        event.preventDefault();
        if (!form.title.trim()) { setError(t('tasks.detail.titleRequired')); setTab('project-info'); return; }
        setSaving(true); setError(''); setNotice('');
        try {
            const payload = {
                title: form.title.trim(),
                description: form.description,
                status: form.status,
                due_date: form.due_date || null,
                assignee_id: form.assignee_ids[0] ?? null,
                assignee_ids: form.assignee_ids,
            };
            if (form.priority_id) payload.priority_id = Number(form.priority_id);
            const updated = await projectsApi.updateTask(taskId, payload);
            if (pending.length) await projectsApi.uploadAttachments(taskId, pending);
            setPending([]);
            localDirty.current = false;
            dirtyRef.current = false;
            const fresh = updated?.data ?? updated;
            if (fresh) applyTask(fresh);
            setNotice(t('tasks.detail.saved'));
            notifyProjectsChanged();
            onRefresh?.();
        } catch (failure) {
            setError(failure.message);
        } finally {
            setSaving(false);
        }
    }

    function cancel() {
        localDirty.current = false;
        dirtyRef.current = false;
        setPending([]);
        setFileError('');
        setError('');
        setNotice('');
        if (task) applyTask(task);
        if (project) navigate(`/projects/${project.id}`);
    }

    const creator = task?.creator?.name ?? members.find(member => member.user_id === task?.created_by_id)?.user?.name ?? '—';
    const tabs = [
        { id: 'project-info', label: t('tasks.tabs.info') },
        { id: 'comments', label: t('tasks.tabs.comments') },
        { id: 'project-activity', label: t('tasks.tabs.activity') },
        { id: 'project-setting', label: t('tasks.tabs.setting') },
    ];

    return <>
        <ProjectTabs items={tabs} active={tab} onChange={setTab} label={t('tasks.tabs.nav')} />
        <div className="projects-panel" id={`projects-panel-${tab}`} role="tabpanel" aria-labelledby={`projects-tab-${tab}`}>
            {tab === 'comments' && <CommentsPanel taskId={taskId} members={members} dirtyRef={dirtyRef} onChanged={onRefresh} />}
            {tab === 'project-activity' && <ActivityTab activities={taskActivities} emptyLabel={t('tasks.activity.empty')} />}
            {tab === 'project-setting' && project && <SettingsTab project={project} members={members} canManage={canManage} navigate={navigate} onRefresh={onRefresh} />}
            {tab === 'project-info' && <>
                {loading && !task && <p className="projects-empty" role="status">{t('tasks.detail.loading')}</p>}
                <form className="projects-task-detail" onSubmit={save}>
                    <div className="projects-field">
                        <label className="projects-field-label" htmlFor="projects-detail-title">{t('tasks.detail.title')}</label>
                        <div className="projects-field-body"><input id="projects-detail-title" value={form.title} maxLength={200} onChange={event => update('title', event.target.value)} /></div>
                    </div>

                    <div className="projects-grid-2">
                        <div className="projects-inline-field">
                            <span className="projects-inline-label">{t('tasks.detail.createdBy')}</span>
                            <span className="projects-pill projects-pill-static">
                                {creator} <span className="projects-avatar" aria-hidden="true">{creator.slice(0, 1)}</span>
                            </span>
                        </div>
                        <div className="projects-inline-field">
                            <span className="projects-inline-label">{t('tasks.detail.assignee')}</span>
                            <AssigneePicker ids={form.assignee_ids} members={members} canManage={canManage} onChange={value => update('assignee_ids', value)} />
                        </div>
                    </div>

                    <div className="projects-field">
                        <label className="projects-field-label" htmlFor="projects-detail-description">{t('tasks.detail.description')}</label>
                        <div className="projects-field-body"><textarea id="projects-detail-description" rows={7} value={form.description} onChange={event => update('description', event.target.value)} /></div>
                    </div>

                    <div className="projects-grid-2">
                        <div className="projects-inline-field">
                            <span className="projects-inline-label">{t('tasks.detail.priority')}</span>
                            <PrioritySelect value={form.priority_id} options={options} onChange={value => update('priority_id', value)} />
                        </div>
                        <div className="projects-inline-field">
                            <span className="projects-inline-label">{t('tasks.detail.status')}</span>
                            <StatusSelect value={form.status} onChange={value => update('status', value)} />
                        </div>
                    </div>

                    <div className="projects-grid-2 projects-grid-top">
                        <section className="projects-due">
                            <div className="projects-inline-field">
                                <h3 className="projects-inline-label">{t('tasks.detail.dueDate')}</h3>
                                <span className="projects-pill projects-pill-static">{form.due_date ? new Intl.DateTimeFormat(intlLocale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${form.due_date}T00:00:00`)) : t('tasks.detail.notSet')}</span>
                            </div>
                            <CalendarPicker value={form.due_date} onChange={value => update('due_date', value)} id="projects-detail-calendar" />
                        </section>

                        <section className="projects-files">
                            <h3>{t('tasks.files.instructions')}</h3>
                            <div className="projects-file-box">
                                <h4 className="projects-file-title">{t('tasks.files.upload')}</h4>
                                <div className="projects-file-row">
                                    <span>{t('tasks.files.attach')}</span>
                                    <label className="projects-file-choose">
                                        {t('tasks.files.choose')}
                                        <input type="file" multiple aria-label={t('tasks.files.choose')} onChange={onFiles} />
                                    </label>
                                    <span className="projects-file-name">{pending.length ? pending.map(file => file.name).join(', ') : t('tasks.files.noFile')}</span>
                                </div>
                                <p className="projects-file-limit">{t('tasks.files.limit')}</p>
                                {fileError && <p className="projects-error" role="alert">{fileError}</p>}
                                {pending.length > 0 && <ul className="projects-file-list">
                                    {pending.map((file, index) => <li key={`${file.name}-${index}`}>
                                        <span>{file.name} <small>{formatFileSize(file.size)}</small></span>
                                        <button type="button" aria-label={t('tasks.removeFile', { name: file.name })} onClick={() => setPending(current => current.filter((_, i) => i !== index))}>×</button>
                                    </li>)}
                                </ul>}
                                {instructionFiles.length > 0 && <ul className="projects-file-list projects-file-existing">
                                    {instructionFiles.map(attachment => <TaskAttachmentItem key={attachment.id} attachment={attachment} onRemove={removeAttachment} />)}
                                </ul>}
                            </div>
                        </section>
                    </div>

                    <section className="projects-submitted">
                        <h3>{t('tasks.submitted.heading')}</h3>
                        {submittedFiles.length === 0
                            ? <p className="projects-empty">{t('tasks.submitted.empty')}</p>
                            : <ul className="projects-submitted-list">
                                {submittedFiles.map(attachment => <SubmittedFileItem
                                    key={attachment.id}
                                    attachment={attachment}
                                    canDelete={canDeleteSubmission}
                                    onRemove={removeAttachment}
                                />)}
                            </ul>}

                        {canSubmit && <div className="projects-submit" role="group" aria-label={t('tasks.submitted.submit')}>
                            <div className="projects-file-box">
                                <h4 className="projects-file-title">{t('tasks.submitted.submit')}</h4>
                                <div className="projects-file-row">
                                    <span>{t('tasks.files.attach')}</span>
                                    <span className="projects-file-choose">
                                        {t('tasks.files.choose')}
                                        <input type="file" multiple aria-label={t('tasks.submitted.chooseToSubmit')} disabled={submitting} onChange={onSubmitFiles} />
                                    </span>
                                    <span className="projects-file-name">{submitPending.length ? submitPending.map(file => file.name).join(', ') : t('tasks.files.noFile')}</span>
                                </div>
                                <p className="projects-file-limit">{t('tasks.files.limit')}</p>
                                {submitPending.length > 0 && <ul className="projects-file-list">
                                    {submitPending.map((file, index) => <li key={`${file.name}-${index}`}>
                                        <span>{file.name} <small>{formatFileSize(file.size)}</small></span>
                                        <button type="button" aria-label={t('tasks.submitted.cancelFile', { name: file.name })} disabled={submitting} onClick={() => setSubmitPending(current => current.filter((_, i) => i !== index))}>×</button>
                                    </li>)}
                                </ul>}
                            </div>
                            {submitError && <p className="projects-error" role="alert">{submitError}</p>}
                            {submitNotice && <p className="projects-notice" role="status">{submitNotice}</p>}
                            <div className="projects-submit-actions">
                                <button type="button" className="projects-primary" disabled={submitting || submitPending.length === 0} onClick={submitFiles}>
                                    {submitting ? t('tasks.submitted.submitting') : t('tasks.submitted.submit')}
                                </button>
                            </div>
                        </div>}
                    </section>

                    {error && <p className="projects-error" role="alert">{error}</p>}
                    {notice && <p className="projects-notice" role="status">{notice}</p>}

                    <div className="projects-form-actions projects-form-actions-center">
                        <button type="submit" className="projects-primary" disabled={saving}>{t('tasks.detail.save')}</button>
                        <button type="button" className="projects-secondary" disabled={saving} onClick={cancel}>{t('tasks.detail.cancel')}</button>
                    </div>
                </form>
            </>}
        </div>
    </>;
}
