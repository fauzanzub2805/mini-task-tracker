import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MessagePage } from '../../resources/js/pages/profile/MessagePage.jsx';
import { setLocale } from '../../resources/js/lib/i18n.js';

const me = { id: 1, name: 'Dewi Lestari', roles: ['staff'] };

function json(data, status = 200) {
    return Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => data });
}

function conversation(overrides = {}) {
    return {
        user: { id: 2, name: 'Henry Dholi' },
        last_message: 'Halo, apa kabar?',
        last_message_at: '2026-10-04T10:00:00+00:00',
        unread_count: 1,
        status: 'unread',
        ...overrides,
    };
}

function message(overrides = {}) {
    return {
        id: 10,
        sender_id: 2,
        recipient_id: 1,
        body: 'Halo, apa kabar?',
        created_at: '2026-10-04T10:00:00+00:00',
        read_at: null,
        attachment: null,
        ...overrides,
    };
}

function stubFetch(handler) {
    const fetch = vi.fn(handler);
    vi.stubGlobal('fetch', fetch);
    return fetch;
}

beforeEach(() => {
    document.head.innerHTML = '<meta name="csrf-token" content="csrf-test-token">';
});

afterEach(() => {
    cleanup();
    setLocale('en');
    vi.unstubAllGlobals();
    document.head.innerHTML = '';
});

it('opens the sender conversation directly from a notification link', async () => {
    const previous = window.location.href;
    window.history.replaceState({}, '', '/profile/messages?user=2');
    try {
        stubFetch(url => {
            if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 1 });
            if (url === '/messaging/users/2/messages') return json({ data: [message()] });
            return json({ data: [], unread_count: 0 });
        });
        render(<MessagePage user={me} />);
        expect(await screen.findByRole('heading', { name: 'Henry Dholi' })).toBeVisible();
        expect(await screen.findByText('Reply to message')).toBeVisible();
    } finally {
        window.history.replaceState({}, '', previous);
    }
});

it('renders the authenticated name, real conversations and green/red indicators', async () => {
    const fetch = stubFetch(url => {
        if (url.startsWith('/messaging/conversations')) {
            return json({
                data: [
                    conversation(),
                    conversation({ user: { id: 3, name: 'Rina Marlina' }, status: 'awaiting_reply', unread_count: 0, last_message: 'Menunggu balasan Anda' }),
                    conversation({ user: { id: 4, name: 'Budi' }, status: null, unread_count: 0, last_message: 'Selesai' }),
                ],
                unread_count: 2,
            });
        }
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);

    expect(await screen.findByText('Henry Dholi')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Dewi Lestari' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Unread incoming message' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Incoming message read, not replied yet' })).toBeInTheDocument();
    expect(screen.getByLabelText('1 unread message')).toBeVisible();
    expect(screen.getByText('Budi').closest('.message-conversation').querySelector('.message-status-dot')).toBeNull();
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin' });
    expect(screen.getByText(/up to the 100 most recent messages/)).toBeVisible();
});

it('loads the thread, renders bubbles and timestamps, then marks the conversation read up to the highest loaded id', async () => {
    const fetch = stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 1 });
        if (url === '/messaging/users/2/messages' && method === 'GET') {
            return json({
                data: [
                    message(),
                    message({ id: 11, sender_id: 1, recipient_id: 2, body: 'Baik, saya cek dulu', read_at: null }),
                ],
            });
        }
        if (url === '/messaging/users/2/read' && method === 'POST') {
            return json({ data: { updated: 1, unread_count: 0 }, unread_count: 0 });
        }
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));

    expect(await screen.findByText('Halo, apa kabar?')).toBeVisible();
    expect(screen.getByText('Baik, saya cek dulu')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Henry Dholi' })).toBeVisible();
    expect(screen.getByText('Reply to message')).toBeVisible();

    const bubbles = document.querySelectorAll('.message-bubble');
    expect(bubbles).toHaveLength(2);
    expect(bubbles[0]).toHaveClass('is-incoming');
    expect(bubbles[1]).toHaveClass('is-own');

    const times = [...document.querySelectorAll('.message-meta time')];
    expect(times).toHaveLength(2);
    times.forEach(time => {
        expect(time).toHaveAttribute('datetime', '2026-10-04T10:00:00+00:00');
        expect(time).toHaveTextContent(/\d{1,2}:\d{2}(am|pm)/);
    });

    await waitFor(() => {
        const call = fetch.mock.calls.find(([url]) => url === '/messaging/users/2/read');
        expect(call).toBeTruthy();
        expect(call[1].method).toBe('POST');
        expect(call[1].headers['X-CSRF-TOKEN']).toBe('csrf-test-token');
        expect(JSON.parse(call[1].body)).toEqual({ through_id: 11 });
    });
});

it('searches user names and message bodies and lets you start a new conversation', async () => {
    const fetch = stubFetch((url, options = {}) => {
        if (url.startsWith('/messaging/conversations?q=ha')) return json({ data: [], unread_count: 0 });
        if (url.startsWith('/messaging/conversations')) return json({
            data: [conversation({ last_message: 'Halo, apa kabar?' })],
            unread_count: 1,
        });
        if (url.startsWith('/messaging/users?q=ha')) return json({ data: [{ id: 5, name: 'Hana' }] });
        if (url.startsWith('/messaging/users?q=')) return json({ data: [] });
        if (url === '/messaging/users/5/messages' && (options.method ?? 'GET') === 'GET') return json({ data: [] });
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    await screen.findByText('Henry Dholi');

    fireEvent.change(screen.getByLabelText('Search user names or message text'), { target: { value: 'ha' } });

    expect(await screen.findByRole('button', { name: /Hana/ })).toBeVisible();
    expect(screen.getByText('Other users')).toBeVisible();
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/messaging/conversations?q=ha')).toBe(true));
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/messaging/users?q=ha')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: /Hana/ }));
    expect(screen.getByRole('heading', { name: 'Hana' })).toBeVisible();
    expect(await screen.findByText('No messages yet. Send your first message.')).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Write a message' })).toBeVisible();
});

it('lists real accounts from the user directory on an empty query', async () => {
    const fetch = stubFetch(url => {
        if (url.startsWith('/messaging/conversations')) return json({ data: [], unread_count: 0 });
        if (url === '/messaging/users?q=') {
            return json({ data: [{ id: 2, name: 'Henry Dholi' }, { id: 3, name: 'Rina Marlina' }] });
        }
        if (url === '/messaging/users/2/messages') return json({ data: [] });
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);

    // Tanpa mengetik pencarian, akun yang ada di database langsung terlihat.
    expect(await screen.findByRole('heading', { name: 'Start a conversation' })).toBeVisible();
    expect(await screen.findByRole('button', { name: /Henry Dholi/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /Rina Marlina/ })).toBeVisible();
    expect(screen.getByText('No conversations yet. Pick a user below to get started.')).toBeVisible();
    expect(fetch.mock.calls.some(([url]) => url === '/messaging/users?q=')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Henry Dholi/ }));
    expect(screen.getByRole('heading', { name: 'Henry Dholi' })).toBeVisible();
});

it('shows a loading state and a retry when the user directory fails', async () => {
    let attempts = 0;

    stubFetch(url => {
        if (url.startsWith('/messaging/conversations')) return json({ data: [], unread_count: 0 });
        if (url === '/messaging/users?q=') {
            attempts += 1;
            return attempts === 1
                ? json({ message: 'Server error' }, 500)
                : json({ data: [{ id: 2, name: 'Henry Dholi' }] });
        }
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the user list.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: /Henry Dholi/ })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('sends to two different accounts and keeps a separate draft per recipient', async () => {
    const sent = [];

    stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [], unread_count: 0 });
        if (url === '/messaging/users?q=') {
            return json({ data: [{ id: 2, name: 'Henry Dholi' }, { id: 3, name: 'Rina Marlina' }] });
        }
        if (url === '/messaging/users/2/messages' && method === 'GET') return json({ data: [] });
        if (url === '/messaging/users/3/messages' && method === 'GET') return json({ data: [] });
        if (url === '/messaging/users/2/messages' && method === 'POST') {
            sent.push({ userId: 2, body: options.body.get('body') });
            return json({ data: message({ id: 21, sender_id: 1, recipient_id: 2, body: options.body.get('body') }) }, 201);
        }
        if (url === '/messaging/users/3/messages' && method === 'POST') {
            sent.push({ userId: 3, body: options.body.get('body') });
            return json({ data: message({ id: 22, sender_id: 1, recipient_id: 3, body: options.body.get('body') }) }, 201);
        }
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);

    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));
    const henryComposer = await screen.findByRole('textbox', { name: 'Write a message' });
    fireEvent.change(henryComposer, { target: { value: 'Halo Henry, ini draf saya' } });

    // Pindah ke akun lain: draf Henry tersimpan, draf Rina masih kosong.
    fireEvent.click(screen.getByRole('button', { name: /Rina Marlina/ }));
    expect(screen.getByRole('heading', { name: 'Rina Marlina' })).toBeVisible();
    const rinaComposer = await screen.findByRole('textbox', { name: 'Write a message' });
    expect(rinaComposer).toHaveValue('');

    fireEvent.change(rinaComposer, { target: { value: 'Halo Rina' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(sent).toEqual([{ userId: 3, body: 'Halo Rina' }]));
    expect(await screen.findByText('Halo Rina', { selector: '.message-body' })).toBeVisible();

    // Kembali ke Henry: draf lamanya masih utuh dan terkirim ke penerima yang benar.
    fireEvent.click(screen.getByRole('button', { name: /Henry Dholi/ }));
    const backToHenry = await screen.findByRole('textbox', { name: 'Write a message' });
    expect(backToHenry).toHaveValue('Halo Henry, ini draf saya');

    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({ userId: 2, body: 'Halo Henry, ini draf saya' });
    expect(await screen.findByText('Halo Henry, ini draf saya', { selector: '.message-body' })).toBeVisible();
});

it('sends the typed message to the selected recipient and clears the draft', async () => {
    const fetch = stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 1 });
        if (url === '/messaging/users/2/messages' && method === 'GET') return json({ data: [message()] });
        if (url === '/messaging/users/2/messages' && method === 'POST') {
            return json({ data: message({ id: 12, sender_id: 1, recipient_id: 2, body: 'Siap, terima kasih', read_at: null }) }, 201);
        }
        if (url === '/messaging/users/2/read') return json({ data: { updated: 1, unread_count: 0 }, unread_count: 0 });
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));
    const composer = await screen.findByRole('textbox', { name: 'Write a message' });

    fireEvent.change(composer, { target: { value: 'Siap, terima kasih' } });
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => {
        const call = fetch.mock.calls.find(([url, options]) => url === '/messaging/users/2/messages' && options.method === 'POST');
        expect(call).toBeTruthy();
        const body = call[1].body;
        expect(body).toBeInstanceOf(FormData);
        expect(body.get('body')).toBe('Siap, terima kasih');
        expect(body.get('attachment')).toBeNull();
        expect(call[1].credentials).toBe('same-origin');
        expect(call[1].headers['X-CSRF-TOKEN']).toBe('csrf-test-token');
    });

    expect(await screen.findByText('Siap, terima kasih', { selector: '.message-body' })).toBeVisible();
    await waitFor(() => expect(composer).toHaveValue(''));
});

it('uploads an allowed attachment and rejects a disallowed extension before sending', async () => {
    const fetch = stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 1 });
        if (url === '/messaging/users/2/messages' && method === 'GET') return json({ data: [message()] });
        if (url === '/messaging/users/2/messages' && method === 'POST') {
            return json({
                data: message({
                    id: 13,
                    sender_id: 1,
                    recipient_id: 2,
                    body: null,
                    attachment: { name: 'laporan.pdf', size: 2048, url: '/messaging/messages/13/attachment' },
                }),
            }, 201);
        }
        if (url === '/messaging/users/2/read') return json({ data: { updated: 1, unread_count: 0 }, unread_count: 0 });
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));
    const input = await screen.findByLabelText('Attach file');

    const file = new File([new Uint8Array(2048)], 'laporan.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/laporan\.pdf/)).toBeVisible();
    expect(within(screen.getByText(/laporan\.pdf/).closest('.message-pending-file')).getByText(/2 KB/)).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => {
        const call = fetch.mock.calls.find(([url, options]) => url === '/messaging/users/2/messages' && options.method === 'POST');
        expect(call).toBeTruthy();
        expect(call[1].body.get('attachment').name).toBe('laporan.pdf');
    });

    expect(await screen.findByRole('link', { name: /laporan\.pdf/ })).toHaveAttribute('href', '/messaging/messages/13/attachment');

    const blocked = new File(['<svg/>'], 'gambar.svg', { type: 'image/svg+xml' });
    fireEvent.change(input, { target: { files: [blocked] } });
    expect(await screen.findByText(/File type \.svg isn’t allowed/)).toBeVisible();
    await waitFor(() => {
        const posts = fetch.mock.calls.filter(([url, options]) => url === '/messaging/users/2/messages' && options.method === 'POST');
        expect(posts).toHaveLength(1);
    });
});

it('deletes only own messages through the API', async () => {
    const fetch = stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 1 });
        if (url === '/messaging/users/2/messages' && method === 'GET') {
            return json({ data: [message(), message({ id: 11, sender_id: 1, recipient_id: 2, body: 'Pesan saya' })] });
        }
        if (url === '/messaging/messages/11' && method === 'DELETE') {
            return Promise.resolve({ ok: true, status: 204, json: async () => { throw new Error('no body'); } });
        }
        if (url === '/messaging/users/2/read') return json({ data: { updated: 1, unread_count: 0 }, unread_count: 0 });
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));

    expect(await screen.findByText('Pesan saya')).toBeVisible();
    expect(screen.getAllByRole('button', { name: /Delete message/ })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Delete message: Pesan saya' }));

    await waitFor(() => {
        const call = fetch.mock.calls.find(([url]) => url === '/messaging/messages/11');
        expect(call).toBeTruthy();
        expect(call[1].method).toBe('DELETE');
    });
    await waitFor(() => expect(screen.queryByText('Pesan saya')).not.toBeInTheDocument());
});

it('keeps the draft when sending fails and surfaces validation errors', async () => {
    stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 1 });
        if (url === '/messaging/users/2/messages' && method === 'GET') return json({ data: [message()] });
        if (url === '/messaging/users/2/messages' && method === 'POST') {
            return json({ message: 'Unprocessable', errors: { body: ['Pesan maksimal 4000 karakter.'] } }, 422);
        }
        if (url === '/messaging/users/2/read') return json({ data: { updated: 1, unread_count: 0 }, unread_count: 0 });
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));
    const composer = await screen.findByRole('textbox', { name: 'Write a message' });

    fireEvent.change(composer, { target: { value: 'Draft penting' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Pesan maksimal 4000 karakter.');
    expect(composer).toHaveValue('Draft penting');
});

it('offers a login link when the session expired', async () => {
    stubFetch(() => json({ message: 'Unauthenticated.' }, 419));

    render(<MessagePage user={me} />);

    // Daftar percakapan dan direktori pengguna sama-sama memberi tahu sesi berakhir.
    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(2);
    alerts.forEach(alert => expect(alert).toHaveTextContent('Your session has ended.'));
    screen.getAllByRole('link', { name: 'Sign in again' })
        .forEach(link => expect(link).toHaveAttribute('href', '/login'));
});

it('ignores a delayed thread GET that resolves after a successful send', async () => {
    let resolveOldGet;
    let getCount = 0;

    const fetch = stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 0 });
        if (url === '/messaging/users/2/messages' && method === 'GET') {
            getCount += 1;
            if (getCount === 1) {
                return new Promise(resolve => {
                    resolveOldGet = () => resolve({
                        ok: true,
                        status: 200,
                        json: async () => ({ data: [message({ id: 10, read_at: '2026-10-04T10:05:00+00:00' })] }),
                    });
                });
            }
            return json({ data: [message({ id: 10, read_at: '2026-10-04T10:05:00+00:00' })] });
        }
        if (url === '/messaging/users/2/messages' && method === 'POST') {
            return json({ data: message({ id: 12, sender_id: 1, recipient_id: 2, body: 'Pesan baru' }) }, 201);
        }
        if (url === '/messaging/users/2/read') return json({ data: { updated: 1, unread_count: 0 }, unread_count: 0 });
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));

    const composer = await screen.findByRole('textbox', { name: 'Write a message' });
    fireEvent.change(composer, { target: { value: 'Pesan baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText('Pesan baru', { selector: '.message-body' })).toBeVisible();
    expect(fetch.mock.calls.some(([url, options]) => url === '/messaging/users/2/messages' && options.method === 'POST')).toBe(true);

    // GET lama akhirnya selesai; hasilnya harus dibuang, bukan menimpa pesan baru.
    await act(async () => { resolveOldGet(); });

    expect(screen.getByText('Pesan baru', { selector: '.message-body' })).toBeVisible();
    expect(screen.queryByText('Halo, apa kabar?', { selector: '.message-body' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('.message-bubble')).toHaveLength(1);
});

it('marks the conversation read automatically on open through the highest loaded id', async () => {
    const fetch = stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation({ status: 'unread', unread_count: 1 })], unread_count: 1 });
        if (url === '/messaging/users/2/messages' && method === 'GET') {
            // Hanya pesan keluar yang termuat; pesan masuk lama berada di luar
            // jendela 100 terbaru dan tidak terlihat oleh auto-read.
            return json({
                data: [
                    message({ id: 150, sender_id: 1, recipient_id: 2, body: 'Pesan keluar lama' }),
                    message({ id: 160, sender_id: 1, recipient_id: 2, body: 'Pesan keluar baru' }),
                ],
            });
        }
        if (url === '/messaging/users/2/read' && method === 'POST') {
            return json({ data: { updated: 2, unread_count: 0 }, unread_count: 0 });
        }
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));

    await screen.findByText('Pesan keluar baru');
    expect(screen.queryByRole('button', { name: 'Mark conversation as read' })).not.toBeInTheDocument();

    await waitFor(() => {
        const call = fetch.mock.calls.find(([url]) => url === '/messaging/users/2/read');
        expect(call).toBeTruthy();
        expect(call[1].method).toBe('POST');
        expect(call[1].headers['X-CSRF-TOKEN']).toBe('csrf-test-token');
        expect(JSON.parse(call[1].body)).toEqual({ through_id: 160 });
    });
});

it('keeps text typed while a send is still in flight', async () => {
    let resolvePost;

    stubFetch((url, options = {}) => {
        const method = options.method ?? 'GET';
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 1 });
        if (url === '/messaging/users/2/messages' && method === 'GET') return json({ data: [message()] });
        if (url === '/messaging/users/2/messages' && method === 'POST') {
            return new Promise(resolve => {
                resolvePost = () => resolve({
                    ok: true,
                    status: 201,
                    json: async () => ({ data: message({ id: 12, sender_id: 1, recipient_id: 2, body: 'Terkirim' }) }),
                });
            });
        }
        if (url === '/messaging/users/2/read') return json({ data: { updated: 1, unread_count: 0 }, unread_count: 0 });
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);
    fireEvent.click(await screen.findByRole('button', { name: /Henry Dholi/ }));
    const composer = await screen.findByRole('textbox', { name: 'Write a message' });

    fireEvent.change(composer, { target: { value: 'Terkirim' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    // Pengguna mulai mengetik pesan berikutnya selagi POST belum selesai.
    fireEvent.change(composer, { target: { value: 'Draft berikutnya' } });

    await act(async () => { resolvePost(); });

    expect(await screen.findByText('Terkirim', { selector: '.message-body' })).toBeVisible();
    expect(composer).toHaveValue('Draft berikutnya');

    // Kirim pertama selesai, jadi isi composer bukan lagi snapshot awal.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled());
});

it('renders the page, indicators and API errors in Indonesian when the locale is id', async () => {
    setLocale('id');
    stubFetch(url => {
        if (url.startsWith('/messaging/conversations')) return json({ data: [conversation()], unread_count: 1 });
        if (url === '/messaging/users?q=') return json({ message: '' }, 403);
        return json({ data: [] });
    });

    render(<MessagePage user={me} />);

    expect(await screen.findByText('Henry Dholi')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Pesan', level: 1 })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Pesan masuk belum dibaca' })).toBeInTheDocument();
    expect(screen.getByLabelText('1 pesan belum dibaca')).toBeVisible();
    expect(screen.getByPlaceholderText('Cari...')).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent('Gagal memuat daftar pengguna.');
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeVisible();
    expect(screen.getByText('Pilih percakapan')).toBeVisible();
});
