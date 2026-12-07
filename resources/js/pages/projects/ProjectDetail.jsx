import { useEffect, useMemo, useRef, useState } from 'react';
import { translate, useI18n } from '../../lib/i18n.js';
import { CalendarPicker } from './CalendarPicker.jsx';
import {
    formatDay,
    formatCommentStamp,
    MAX_PROJECT_IMAGE_BYTES,
    PROJECT_IMAGE_TYPES,
    notifyProjectsChanged,
    priorityKey,
    priorityLabel,
    priorityOptions,
    projectsApi,
    statusClass,
    statusLabel,
    STATUS_OPTIONS,
} from './projectsApi.js';

export function ProjectTabs({ items, active, onChange, label }) {
    const { t } = useI18n();
    return <div className="projects-tabs" role="tablist" aria-label={label ?? t('projects.tabs.navLabel')}>
        {items.map(item => <button
            key={item.id}
            type="button"
            role="tab"
            id={`projects-tab-${item.id}`}
            aria-selected={active === item.id}
            aria-controls={`projects-panel-${item.id}`}
            className={`projects-tab${active === item.id ? ' is-active' : ''}`}
            onClick={() => onChange(item.id)}
        >{item.label}</button>)}
    </div>;
}

export function Modal({ title, onClose, children, labelledBy = 'projects-modal-title' }) {
    const { t } = useI18n();
    useEffect(() => {
        const onKey = event => { if (event.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    return <div className="projects-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
        <div className="projects-modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
            <div className="projects-modal-head">
                <h2 id={labelledBy}>{title}</h2>
                <button type="button" aria-label={t('projects.common.close')} onClick={onClose}>×</button>
            </div>
            {children}
        </div>
    </div>;
}

function projectDeadline(project, tasks) {
    if (project?.deadline) return project.deadline;
    if (project?.due_date) return project.due_date;
    const dates = tasks.map(task => task.due_date).filter(Boolean).sort();
    return dates.length ? dates[dates.length - 1] : null;
}

function ImageBlock({ project }) {
    const { t } = useI18n();
    if (project?.image_url) return <img className="projects-detail-image" src={project.image_url} alt={t('projects.image.alt', { name: project.name })} />;
    return <div className="projects-detail-image projects-image-placeholder" role="img" aria-label={t('projects.image.placeholder')}>
        <span aria-hidden="true">!</span>
        <p>{t('projects.image.placeholder')}</p>
    </div>;
}

export function ProjectInfoTab({ project, tasks, priorities, onAddTask, navigate }) {
    const { t } = useI18n();
    const deadline = projectDeadline(project, tasks);

    return <div className="projects-info">
        <ImageBlock project={project} />
        <h2 className="projects-info-title">{project.name}</h2>
        <p className="projects-info-description">{project.description || t('projects.noDescription')}</p>
        {deadline && <p className="projects-info-deadline">{t('projects.info.deadline', { date: formatDay(deadline) })}</p>}

        <div className="projects-task-list">
            {tasks.length === 0 && <p className="projects-empty">{t('projects.info.noTasks')}</p>}
            {tasks.map(task => <a
                key={task.id}
                className="projects-task-row"
                href={`/projects/${project.id}/tasks/${task.id}`}
                onClick={event => { event.preventDefault(); navigate(`/projects/${project.id}/tasks/${task.id}`); }}
            >
                <span className={`projects-priority-pill priority-${priorityKey(task.priority)}`}>{priorityLabel(task.priority)}</span>
                <span className="projects-task-text">
                    <strong>{task.title}</strong>
                    <small>{task.description || t('projects.info.noTaskDescription')}</small>
                </span>
                <span className={`projects-status-badge status-${statusClass(task.status)}`}>{statusLabel(task.status)}</span>
            </a>)}
        </div>

        <div className="projects-info-actions">
            <button type="button" className="projects-primary" onClick={onAddTask}>{t('projects.info.addTask')}</button>
        </div>
    </div>;
}

export function ActivityTab({ activities, emptyLabel }) {
    const { t } = useI18n();
    return <div className="projects-activity" role="tabpanel">
        {activities.length === 0
            ? <p className="projects-empty">{emptyLabel ?? t('projects.activity.empty')}</p>
            : <ul className="projects-activity-list">
                {activities.map(activity => <li key={activity.id}>
                    <span className="projects-activity-dot" aria-hidden="true" />
                    <div>
                        <p><strong>{activity.user?.name ?? t('projects.activity.system')}</strong> {activity.description}</p>
                        <small>{formatCommentStamp(activity.created_at)}</small>
                    </div>
                </li>)}
            </ul>}
    </div>;
}

// Peran project hanya "manager" dan "staff" (PRD 4.1) dan API anggota project
// hanya menerima role_id. role_id staff diambil dari anggota project yang ada,
// bukan angka hardcode, supaya tetap valid bila seed/id berubah.
/** Label tampilan peran project; nilai API (`manager`/`staff`) tidak diubah. */
function roleLabel(name) {
    return ['manager', 'staff'].includes(name) ? translate(`projects.role.${name}`) : name;
}

export function staffRoleId(members = []) {
    return members.find(member => member.role?.name === 'staff')?.role?.id ?? null;
}

export function SettingsTab({ project, members = [], canManage, navigate, onRefresh }) {
    const { t } = useI18n();
    const [name, setName] = useState(project.name ?? '');
    const [description, setDescription] = useState(project.description ?? '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [image, setImage] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [savedImageUrl, setSavedImageUrl] = useState(project.image_url ?? null);
    const [removeImage, setRemoveImage] = useState(false);
    const [imageError, setImageError] = useState('');
    const [draggingImage, setDraggingImage] = useState(false);
    const canManageMembers = project.permissions?.manageMembers ?? canManage;
    const imageInputRef = useRef(null);

    useEffect(() => {
        setSavedImageUrl(project.image_url ?? null);
    }, [project.id, project.image_url]);

    useEffect(() => {
        setImage(null);
        setRemoveImage(false);
        setImageError('');
        if (imageInputRef.current) imageInputRef.current.value = '';
    }, [project.id]);

    useEffect(() => {
        if (!image) { setPreviewUrl(null); return undefined; }
        const url = URL.createObjectURL(image);
        setPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [image]);

    function selectImage(files) {
        if (busy || !files?.length) return;
        if (files.length !== 1) {
            setImageError(t('projects.image.errorSingle'));
            return;
        }
        const file = files[0];
        if (!PROJECT_IMAGE_TYPES.includes(file.type) || file.size > MAX_PROJECT_IMAGE_BYTES) {
            setImageError(t('projects.image.errorType'));
            return;
        }
        setImageError('');
        setImage(file);
        setRemoveImage(false);
    }

    const displayedImageUrl = removeImage ? null : (image ? previewUrl : savedImageUrl);

    const [people, setPeople] = useState([]);
    const [peopleError, setPeopleError] = useState('');
    const [newMemberId, setNewMemberId] = useState('');
    const [memberBusy, setMemberBusy] = useState(false);
    const [memberError, setMemberError] = useState('');
    const [memberNotice, setMemberNotice] = useState('');
    const [removingMemberId, setRemovingMemberId] = useState(null);
    const managerCount = members.filter(member => member.role?.name === 'manager').length;

    // Draft nama/deskripsi tidak boleh tertimpa polling selama belum disimpan.
    const dirtyRef = useRef(false);
    const projectIdRef = useRef(project.id);

    useEffect(() => {
        const sameProject = projectIdRef.current === project.id;
        projectIdRef.current = project.id;
        if (sameProject && dirtyRef.current) return;
        dirtyRef.current = false;
        setName(project.name ?? '');
        setDescription(project.description ?? '');
    }, [project.id, project.name, project.description]);

    useEffect(() => {
        if (!canManageMembers) return undefined;
        let alive = true;
        projectsApi.users()
            .then(rows => { if (alive) { setPeople(rows); setPeopleError(''); } })
            .catch(failure => { if (alive) setPeopleError(failure.message); });
        return () => { alive = false; };
    }, [canManageMembers]);

    const roleId = staffRoleId(members);
    const existingIds = useMemo(() => new Set(members.map(member => member.user_id)), [members]);
    const candidates = people.filter(person => !existingIds.has(person.id));

    async function save(event) {
        event.preventDefault();
        if (!name.trim()) { setError(t('projects.form.nameRequired')); return; }
        setBusy(true); setError(''); setNotice('');
        try {
            const result = await projectsApi.update(project.id, {
                name: name.trim(), description,
                ...(image ? { image } : {}),
                ...(removeImage ? { remove_image: true } : {}),
            });
            const updated = result?.data ?? result;
            if (updated && 'image_url' in updated) setSavedImageUrl(updated.image_url);
            setImage(null);
            setRemoveImage(false);
            setImageError('');
            dirtyRef.current = false;
            notifyProjectsChanged();
            setNotice(t('projects.settings.saved'));
            onRefresh?.();
        } catch (failure) {
            setError(failure.message);
        } finally {
            setBusy(false);
        }
    }

    async function addMember(event) {
        event.preventDefault();
        if (!newMemberId) return;
        setMemberBusy(true); setMemberError(''); setMemberNotice('');
        try {
            await projectsApi.addMember(project.id, { user_id: Number(newMemberId), ...(roleId ? { role_id: roleId } : { role: 'staff' }) });
            setNewMemberId('');
            setMemberNotice(t('projects.members.added'));
            notifyProjectsChanged();
            onRefresh?.();
        } catch (failure) {
            setMemberError(failure.message);
        } finally {
            setMemberBusy(false);
        }
    }

    async function removeMember(member) {
        if (!canManageMembers || memberBusy) return;
        const memberName = member.user?.name ?? t('projects.members.unknownUser', { id: member.user_id });
        if (!window.confirm(t('projects.members.confirmRemove', { name: memberName }))) return;
        setMemberBusy(true); setRemovingMemberId(member.user_id); setMemberError(''); setMemberNotice('');
        try {
            await projectsApi.removeMember(project.id, member.user_id);
            setMemberNotice(t('projects.members.removed', { name: memberName }));
            notifyProjectsChanged();
            onRefresh?.();
        } catch (failure) {
            setMemberError(failure.message);
        } finally {
            setMemberBusy(false); setRemovingMemberId(null);
        }
    }

    async function remove() {
        if (!window.confirm(t('projects.settings.confirmDelete', { name: project.name }))) return;
        setBusy(true); setError(''); setNotice('');
        try {
            await projectsApi.remove(project.id);
            notifyProjectsChanged();
            navigate('/projects');
        } catch (failure) {
            setError(failure.message);
        } finally {
            setBusy(false);
        }
    }

    if (!canManage && !canManageMembers) {
        return <div className="projects-setting" role="tabpanel">
            <p className="projects-empty">{t('projects.settings.managerOnly')}</p>
        </div>;
    }

    return <div className="projects-setting" role="tabpanel">
        {canManage && <form className="projects-form" onSubmit={save}>
            <div className="projects-field">
                <label className="projects-field-label" htmlFor="projects-setting-name">{t('projects.form.name')}</label>
                <div className="projects-field-body"><input id="projects-setting-name" disabled={busy} value={name} maxLength={200} onChange={event => { dirtyRef.current = true; setName(event.target.value); }} /></div>
            </div>
            <div className="projects-field">
                <label className="projects-field-label" htmlFor="projects-setting-description">{t('projects.form.description')}</label>
                <div className="projects-field-body"><textarea id="projects-setting-description" disabled={busy} rows={5} value={description} onChange={event => { dirtyRef.current = true; setDescription(event.target.value); }} /></div>
            </div>
            <div className="projects-field projects-image-card">
                <label className="projects-field-label" htmlFor="projects-setting-image">{t('projects.image.label')}</label>
                <div className="projects-field-body projects-image-editor">
                    <input ref={imageInputRef} id="projects-setting-image" className="projects-image-input" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" disabled={busy} onChange={event => {
                        selectImage(event.target.files); event.target.value = '';
                    }} aria-describedby="projects-image-help" />
                    <button type="button" className={`projects-image-dropzone${draggingImage ? ' is-dragging' : ''}`} disabled={busy}
                        aria-label={displayedImageUrl ? t('projects.image.replace') : t('projects.image.choose')} aria-describedby="projects-image-help"
                        onClick={() => imageInputRef.current?.click()}
                        onDragOver={event => { event.preventDefault(); if (!busy) setDraggingImage(true); }}
                        onDragLeave={() => setDraggingImage(false)}
                        onDrop={event => { event.preventDefault(); setDraggingImage(false); selectImage(event.dataTransfer.files); }}>
                        {displayedImageUrl ? <img className="projects-image-preview" src={displayedImageUrl} alt={t('projects.image.previewAlt')} /> : <svg className="projects-image-icon" viewBox="0 0 80 80" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                            <rect x="8" y="8" width="64" height="64" rx="8" />
                            <circle cx="27" cy="27" r="6" />
                            <path d="M9 57 30 38l15 14 10-10 17 17" />
                        </svg>}
                        <span className="projects-image-prompt">{displayedImageUrl ? t('projects.image.replacePrompt') : t('projects.image.dropPrompt')}</span>
                        <span id="projects-image-help" className="projects-image-help">{t('projects.image.help')}</span>
                    </button>
                    <p className="projects-image-save-note">{t('projects.image.saveNote')}</p>
                    {(image || savedImageUrl) && !removeImage && <button type="button" className="projects-secondary" disabled={busy} onClick={() => {
                        setImage(null); setRemoveImage(true); setImageError('');
                    }}>{t('projects.image.remove')}</button>}
                    {(image || removeImage) && <button type="button" className="projects-secondary" disabled={busy} onClick={() => {
                        setImage(null); setRemoveImage(false); setImageError('');
                    }}>{t('projects.image.cancelChange')}</button>}
                    {removeImage && <p role="status">{t('projects.image.willRemove')}</p>}
                    {imageError && <p className="projects-error" role="alert">{imageError}</p>}
                </div>
            </div>
            {error && <p className="projects-error" role="alert">{error}</p>}
            {notice && <p className="projects-notice" role="status">{notice}</p>}
            <div className="projects-form-actions">
                <button type="submit" className="projects-primary" disabled={busy}>{t('projects.settings.save')}</button>
                <button type="button" className="projects-secondary" disabled={busy} onClick={remove}>{t('projects.settings.delete')}</button>
            </div>
        </form>}

        <section className="projects-setting-members" aria-label={t('projects.members.title')}>
            <h3>{t('projects.members.title')}</h3>
            <ul className="projects-setting-member-list">
                {members.map(member => <li key={member.user_id}>
                    <span className="projects-avatar" aria-hidden="true">{member.user?.name?.slice(0, 1)}</span>
                    {member.user?.name ?? t('projects.members.unknownUser', { id: member.user_id })}
                    <small> · {roleLabel(member.role?.name ?? 'staff')}</small>
                    {canManageMembers && <button type="button" className="projects-secondary projects-member-remove"
                        aria-label={t('projects.members.removeLabel', { name: member.user?.name ?? t('projects.members.unknownUser', { id: member.user_id }) })}
                        disabled={memberBusy || (member.role?.name === 'manager' && managerCount <= 1)}
                        title={member.role?.name === 'manager' && managerCount <= 1 ? t('projects.members.lastManager') : undefined}
                        onClick={() => removeMember(member)}>{removingMemberId === member.user_id ? t('projects.members.removing') : t('projects.members.remove')}</button>}
                </li>)}
            </ul>
            {canManageMembers && <form className="projects-member-form" onSubmit={addMember} aria-label={t('projects.members.formLabel')}>
                <label className="projects-field-label" htmlFor="projects-setting-new-member">{t('projects.members.addExisting')}</label>
                <div className="projects-member-row">
                    <select
                        id="projects-setting-new-member"
                        disabled={memberBusy}
                        value={newMemberId}
                        onChange={event => setNewMemberId(event.target.value)}
                    >
                        <option value="">{t('projects.members.choose')}</option>
                        {candidates.map(person => <option key={person.id} value={String(person.id)}>{person.name}</option>)}
                    </select>
                    <button type="submit" className="projects-primary" disabled={memberBusy || !newMemberId}>{t('projects.members.add')}</button>
                </div>
                {peopleError && <p className="projects-error" role="alert">{peopleError}</p>}
                {memberError && <p className="projects-error" role="alert">{memberError}</p>}
                {memberNotice && <p className="projects-notice" role="status">{memberNotice}</p>}
            </form>}
        </section>
    </div>;
}

export function CreateTaskForm({ project, members, priorities, canManage = false, navigate, onRefresh, onClose }) {
    const { t } = useI18n();
    const options = useMemo(() => priorityOptions(priorities), [priorities]);
    const [form, setForm] = useState({ title: '', description: '', status: 'todo', priority_id: options.find(option => option.name === 'medium')?.id ?? '', due_date: '', assignee_id: '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [image, setImage] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [imageError, setImageError] = useState('');
    const imageInputRef = useRef(null);

    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

    function update(key, value) {
        setForm(current => ({ ...current, [key]: value }));
    }

    // Foto task: hanya JPEG/PNG, maksimal 5 MB (sama dengan gambar project).
    function selectImage(files) {
        const file = files?.[0];
        if (!file) return;
        if (!/^image\/(jpeg|png)$/.test(file.type)) { setImageError(t('projects.task.photoTypeError')); return; }
        if (file.size > 5 * 1024 * 1024) { setImageError(t('projects.task.photoSizeError')); return; }
        setImageError('');
        setImage(file);
        setPreviewUrl(current => { if (current) URL.revokeObjectURL(current); return URL.createObjectURL(file); });
    }

    function clearImage() {
        setImage(null); setImageError('');
        setPreviewUrl(current => { if (current) URL.revokeObjectURL(current); return null; });
    }

    async function submit(event) {
        event.preventDefault();
        if (!form.title.trim()) { setError(t('projects.task.titleRequired')); return; }
        setBusy(true); setError('');
        try {
            const payload = {
                title: form.title.trim(),
                description: form.description,
                status: form.status,
                due_date: form.due_date || null,
            };
            // Staff tidak berwenang mengatur assignee: field tidak dikirim sama sekali.
            if (canManage) payload.assignee_id = form.assignee_id ? Number(form.assignee_id) : null;
            if (form.priority_id) payload.priority_id = Number(form.priority_id);
            // Bila ada foto, kirim sebagai multipart; tanpa foto tetap JSON.
            let body = payload;
            if (image) {
                body = new FormData();
                Object.entries(payload).forEach(([key, value]) => {
                    if (value !== null && value !== undefined) body.append(key, value);
                });
                body.append('image', image);
            }
            const created = await projectsApi.createTask(project.id, body);
            const task = created?.data ?? created;
            notifyProjectsChanged();
            onRefresh?.();
            onClose?.();
            if (task?.id) navigate(`/projects/${project.id}/tasks/${task.id}`);
        } catch (failure) {
            setError(failure.message);
        } finally {
            setBusy(false);
        }
    }

    return <form className="projects-form" onSubmit={submit} aria-label={t('projects.info.addTask')}>
        <div className="projects-field">
            <label className="projects-field-label" htmlFor="projects-task-title">{t('projects.task.title')}</label>
            <div className="projects-field-body"><input id="projects-task-title" value={form.title} maxLength={200} required onChange={event => update('title', event.target.value)} /></div>
        </div>
        <div className="projects-field">
            <label className="projects-field-label" htmlFor="projects-task-description">{t('projects.form.description')}</label>
            <div className="projects-field-body"><textarea id="projects-task-description" rows={4} value={form.description} onChange={event => update('description', event.target.value)} /></div>
        </div>
        <div className="projects-grid-2">
            <div className="projects-field">
                <label className="projects-field-label" htmlFor="projects-task-priority">{t('projects.col.priority')}</label>
                <div className="projects-field-body"><select id="projects-task-priority" value={form.priority_id} onChange={event => update('priority_id', event.target.value)}>
                    {options.map(option => <option key={option.name} value={option.id ?? ''} disabled={option.id === null}>{priorityLabel(option)}</option>)}
                </select></div>
            </div>
            <div className="projects-field">
                <label className="projects-field-label" htmlFor="projects-task-status">{t('projects.col.status')}</label>
                <div className="projects-field-body"><select id="projects-task-status" value={form.status} onChange={event => update('status', event.target.value)}>
                    {STATUS_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select></div>
            </div>
        </div>
        {canManage && <div className="projects-field">
            <label className="projects-field-label" htmlFor="projects-task-assignee">{t('projects.col.assignee')}</label>
            <div className="projects-field-body"><select id="projects-task-assignee" value={form.assignee_id} onChange={event => update('assignee_id', event.target.value)}>
                <option value="">{t('projects.unassigned')}</option>
                {members.map(member => <option key={member.user_id} value={member.user_id}>{member.user?.name}</option>)}
            </select></div>
        </div>}
        <div className="projects-field">
            <span className="projects-field-label">{t('projects.task.dueDate')}</span>
            <div className="projects-field-body projects-calendar-body">
                <CalendarPicker value={form.due_date} onChange={value => update('due_date', value)} id="projects-task-calendar" />
            </div>
        </div>
        <div className="projects-field projects-image-card">
            <label className="projects-field-label" htmlFor="projects-task-image">{t('projects.task.photo')}</label>
            <div className="projects-field-body projects-image-editor">
                <input ref={imageInputRef} id="projects-task-image" className="projects-image-input" type="file"
                    accept="image/jpeg,image/png,.jpg,.jpeg,.png" disabled={busy}
                    onChange={event => { selectImage(event.target.files); event.target.value = ''; }}
                    aria-describedby="projects-task-image-help" />
                <button type="button" className="projects-image-dropzone" disabled={busy}
                    aria-label={previewUrl ? t('projects.task.replacePhoto') : t('projects.task.choosePhoto')}
                    onClick={() => imageInputRef.current?.click()}>
                    {previewUrl
                        ? <img className="projects-image-preview" src={previewUrl} alt={t('projects.task.photoPreviewAlt')} />
                        : <svg className="projects-image-icon" viewBox="0 0 80 80" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                            <rect x="8" y="8" width="64" height="64" rx="8" />
                            <circle cx="27" cy="27" r="6" />
                            <path d="M9 57 30 38l15 14 10-10 17 17" />
                        </svg>}
                    <span className="projects-image-prompt">{previewUrl ? t('projects.task.photoReplacePrompt') : t('projects.task.photoPrompt')}</span>
                    <span id="projects-task-image-help" className="projects-image-help">{t('projects.image.help')}</span>
                </button>
                {image && <button type="button" className="projects-secondary" disabled={busy} onClick={clearImage}>{t('projects.task.removePhoto')}</button>}
                {imageError && <p className="projects-error" role="alert">{imageError}</p>}
            </div>
        </div>
        {error && <p className="projects-error" role="alert">{error}</p>}
        <div className="projects-form-actions">
            <button type="submit" className="projects-primary" disabled={busy}>{t('projects.task.submit')}</button>
            <button type="button" className="projects-secondary" disabled={busy} onClick={onClose}>{t('projects.common.cancel')}</button>
        </div>
    </form>;
}

export function ProjectDetail({ project, tasks, members, activities, priorities, user, canManage, navigate, onRefresh }) {
    const { t } = useI18n();
    const [tab, setTab] = useState('project-info');
    const [addingTask, setAddingTask] = useState(false);

    useEffect(() => setTab('project-info'), [project.id]);

    const tabs = [
        { id: 'project-info', label: t('projects.tabs.info') },
        { id: 'project-activity', label: t('projects.tabs.activity') },
        { id: 'project-setting', label: t('projects.tabs.setting') },
    ];

    return <>
        <ProjectTabs items={tabs} active={tab} onChange={setTab} />
        <div className="projects-panel" id={`projects-panel-${tab}`} role="tabpanel" aria-labelledby={`projects-tab-${tab}`}>
            {tab === 'project-info' && <ProjectInfoTab
                project={project}
                tasks={tasks}
                priorities={priorities}
                navigate={navigate}
                onAddTask={() => setAddingTask(true)}
            />}
            {tab === 'project-activity' && <ActivityTab activities={activities} />}
            {tab === 'project-setting' && <SettingsTab project={project} members={members} canManage={canManage} navigate={navigate} onRefresh={onRefresh} />}
        </div>
        {addingTask && <Modal title={t('projects.info.addTask')} onClose={() => setAddingTask(false)} labelledBy="projects-add-task-title">
            <CreateTaskForm
                project={project}
                members={members}
                priorities={priorities}
                canManage={canManage}
                navigate={navigate}
                onRefresh={onRefresh}
                onClose={() => setAddingTask(false)}
            />
        </Modal>}
    </>;
}

export { projectDeadline };
