import { useState } from 'react';
import { useI18n } from '../../lib/i18n.js';
import { formatFileSize } from './projectsApi.js';

export function TaskAttachmentItem({ attachment, onRemove }) {
    const { t } = useI18n();
    const [failedPreview, setFailedPreview] = useState(null);
    const previewUrl = attachment.preview_url;
    const isImage = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(attachment.mime_type);

    return <li>
        {previewUrl && isImage && failedPreview !== previewUrl && <a className="projects-task-attachment-thumb"
            href={previewUrl} target="_blank" rel="noopener noreferrer" aria-label={t('tasks.attachment.preview', { name: attachment.name })}>
            <img src={previewUrl} alt={t('tasks.attachment.thumbnail', { name: attachment.name })} loading="lazy" onError={() => setFailedPreview(previewUrl)} />
        </a>}
        <div className="projects-task-attachment-details">
            {previewUrl
                ? <a href={previewUrl} target="_blank" rel="noopener noreferrer" title={t('tasks.attachment.openPreview')}>{attachment.name}</a>
                : <span>{attachment.name}</span>}
            <small>{formatFileSize(attachment.size)}</small>
        </div>
        <a className="projects-task-attachment-download" href={attachment.url} download={attachment.name} aria-label={t('tasks.attachment.downloadName', { name: attachment.name })}>{t('tasks.attachment.download')}</a>
        <button type="button" aria-label={t('tasks.attachment.remove', { name: attachment.name })} onClick={() => onRemove(attachment)}>×</button>
    </li>;
}
