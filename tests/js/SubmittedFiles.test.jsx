import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { TaskDetail } from '../../resources/js/pages/projects/TaskDetail.jsx';
import { setLocale } from '../../resources/js/lib/i18n.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); setLocale('en'); });

const members = [
    { user_id: 1, user: { id: 1, name: 'Fulan bin Fulan' }, role: { id: 1, name: 'manager' } },
    { user_id: 2, user: { id: 2, name: 'Dewi Anggraini' }, role: { id: 2, name: 'staff' } },
];
const priorities = [{ id: 3, name: 'high', level: 3 }];

function taskPayload(can) {
    return {
        id: 11, project_id: 1, title: 'Fiksasi Tim Google', description: 'desc',
        status: 'in_progress', priority_id: 3, priority: { id: 3, name: 'high' }, due_date: '2026-09-18',
        assignee_id: 2, assignee: { id: 2, name: 'Dewi Anggraini' }, assignees: [{ id: 2, name: 'Dewi Anggraini' }],
        creator: { id: 1, name: 'Fulan bin Fulan' }, created_by_id: 1,
        attachments: [
            { id: 1, kind: 'instruction', name: 'brief.pdf', size: 1024, mime_type: 'application/pdf', url: '/tasks/11/attachments/1', preview_url: '/tasks/11/attachments/1/preview', uploaded_by: { id: 1, name: 'Fulan bin Fulan' } },
            { id: 2, kind: 'submission', name: 'hasil.png', size: 2048, mime_type: 'image/png', url: '/tasks/11/attachments/2', preview_url: '/tasks/11/attachments/2/preview', uploaded_by: { id: 2, name: 'Dewi Anggraini' } },
        ],
        can,
    };
}

function stubTask(can) {
    vi.stubGlobal('fetch', vi.fn((url) => String(url) === '/tasks/11'
        ? Promise.resolve({ ok: true, status: 200, json: async () => ({ data: taskPayload(can) }) })
        : Promise.reject(new Error(`Unexpected ${url}`))));
}

function renderDetail() {
    return render(<TaskDetail
        taskId={11}
        project={{ id: 1, name: 'Google Vendor' }}
        members={members}
        activities={[]}
        priorities={priorities}
        user={{ id: 1, roles: ['manager'] }}
        canManage
        navigate={vi.fn()}
        onRefresh={vi.fn()}
        dirtyRef={{ current: false }}
    />);
}

it('splits Instructions File from Submitted Files and shows the submitter name', async () => {
    stubTask({ update: true, delete: true });
    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Instructions File' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Submitted Files' })).toBeInTheDocument();

    // Berkas instruksi muncul di daftar Instructions File.
    expect(await screen.findByText('brief.pdf')).toBeInTheDocument();
    // Berkas kumpulan muncul di Submitted Files beserta nama pengirimnya.
    expect(screen.getByText('hasil.png')).toBeInTheDocument();
    expect(screen.getByText('Dewi Anggraini', { selector: '.projects-submitted-sender' })).toBeInTheDocument();
});

it('shows the delete control on submitted files when the user may delete (Admin / Project Manager)', async () => {
    stubTask({ update: true, delete: true });
    renderDetail();
    expect(await screen.findByRole('button', { name: 'Delete hasil.png' })).toBeInTheDocument();
});

it('hides the delete control on submitted files when the user may not delete (Staff)', async () => {
    stubTask({ update: true, delete: false });
    renderDetail();
    // Tunggu task termuat lewat kehadiran nama berkasnya.
    expect(await screen.findByText('hasil.png')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete hasil.png' })).toBeNull();
});

function makeFile(name, size, type = 'application/pdf') {
    const file = new File(['x'], name, { type });
    Object.defineProperty(file, 'size', { value: size });
    return file;
}

// Menangkap unggahan Submit File dan memastikan tidak ada PATCH task yang ikut terkirim.
function stubSubmit(can) {
    const state = { posted: null, methods: [], created: [] };
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
        const method = (options.method ?? 'GET').toUpperCase();
        state.methods.push(`${method} ${url}`);
        if (String(url) === '/tasks/11' && method === 'GET') {
            // Seperti server: berkas yang sudah dikumpulkan ikut muncul saat task dimuat ulang.
            const payload = taskPayload(can);
            return Promise.resolve({ ok: true, status: 200, json: async () => ({ data: { ...payload, attachments: [...payload.attachments, ...state.created] } }) });
        }
        if (String(url) === '/tasks/11/attachments' && method === 'POST') {
            const form = options.body;
            state.posted = { kind: form.get('kind'), files: form.getAll('files[]').map(file => file.name) };
            const created = [{ id: 9, kind: 'submission', name: 'laporan.pdf', size: 4096, mime_type: 'application/pdf', url: '/tasks/11/attachments/9', uploaded_by: { id: 2, name: 'Dewi Anggraini' } }];
            state.created = created;
            return Promise.resolve({ ok: true, status: 201, json: async () => ({ data: created, attachments: created }) });
        }
        return Promise.reject(new Error(`Unexpected ${method} ${url}`));
    }));
    return state;
}

it('submits chosen files as a submission from the Task Info page without saving the task form', async () => {
    const state = stubSubmit({ update: true, delete: false });
    renderDetail();

    const group = await screen.findByRole('group', { name: 'Submit File' });
    const button = within(group).getByRole('button', { name: 'Submit File' });
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Choose file to submit'), { target: { files: [makeFile('laporan.pdf', 4096)] } });
    fireEvent.click(button);

    await waitFor(() => expect(state.posted).not.toBeNull());
    expect(state.posted).toEqual({ kind: 'submission', files: ['laporan.pdf'] });
    expect(await screen.findByText('Files submitted successfully.')).toBeInTheDocument();
    // Berkas baru langsung tampil di Submitted Files, dan form task tidak ikut disimpan.
    expect(screen.getByRole('link', { name: /laporan\.pdf/ })).toHaveAttribute('href', '/tasks/11/attachments/9');
    expect(state.methods.some(entry => entry.startsWith('PATCH') || entry.startsWith('PUT'))).toBe(false);
});

it('rejects submission files larger than 10 MB', async () => {
    const state = stubSubmit({ update: true, delete: false });
    renderDetail();
    const group = await screen.findByRole('group', { name: 'Submit File' });

    fireEvent.change(screen.getByLabelText('Choose file to submit'), { target: { files: [makeFile('besar.zip', 11 * 1024 * 1024)] } });

    expect(within(group).getByRole('alert')).toHaveTextContent('besar.zip exceeds the 10 MB limit per file.');
    expect(within(group).getByRole('button', { name: 'Submit File' })).toBeDisabled();
    expect(state.posted).toBeNull();
});

it('hides the Submit File form when the user may not update the task', async () => {
    stubSubmit({ update: false, delete: false });
    renderDetail();
    expect(await screen.findByText('hasil.png')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Submit File' })).toBeNull();
});

it('renders the Task Info page in Indonesian when the locale is id', async () => {
    setLocale('id');
    stubSubmit({ update: true, delete: true });
    renderDetail();

    expect(await screen.findByRole('heading', { name: 'File Instruksi' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'File Terkumpul' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Hapus hasil.png' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simpan Perubahan' })).toBeInTheDocument();

    const group = screen.getByRole('group', { name: 'Kumpulkan File' });
    fireEvent.change(screen.getByLabelText('Pilih file untuk dikumpulkan'), { target: { files: [makeFile('besar.zip', 11 * 1024 * 1024)] } });
    expect(within(group).getByRole('alert')).toHaveTextContent('besar.zip melebihi batas 10 MB per file.');
});
