import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { AiChatbot } from '../../resources/js/pages/dashboard/AiChatbot.jsx';
import { setLocale } from '../../resources/js/lib/i18n.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); setLocale('en'); });

const reply = (status, data) => Promise.resolve({ ok: status < 400, status, json: async () => data });

it('sends the message with prior history and shows the AI reply', async () => {
    const fetch = vi.fn()
        .mockReturnValueOnce(reply(200, { reply: 'Ada 2 task.' }))
        .mockReturnValueOnce(reply(200, { reply: 'Sudah dibuat.' }));
    vi.stubGlobal('fetch', fetch);
    const changed = vi.fn();
    window.addEventListener('projects:changed', changed);

    render(<AiChatbot name="Dewi Lestari" />);
    expect(screen.getByRole('heading', { name: 'Welcome, Dewi!' })).toBeInTheDocument();

    const input = screen.getByRole('textbox', { name: 'AI Chatbot' });
    fireEvent.change(input, { target: { value: 'Task saya apa?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send to AI' }));

    expect(await screen.findByText('Ada 2 task.')).toBeInTheDocument();
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ message: 'Task saya apa?', history: [] });
    expect(changed).toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'Buat task X' } });
    fireEvent.submit(input.closest('form'));
    expect(await screen.findByText('Sudah dibuat.')).toBeInTheDocument();
    expect(JSON.parse(fetch.mock.calls[1][1].body).history).toEqual([
        { role: 'user', content: 'Task saya apa?' },
        { role: 'assistant', content: 'Ada 2 task.' },
    ]);
    window.removeEventListener('projects:changed', changed);
});

it('shows the server error and keeps the message for retry', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(503, { message: 'AI Chatbot belum dikonfigurasi.' })));
    render(<AiChatbot name="Dewi" />);

    fireEvent.click(screen.getByRole('button', { name: 'Show all my projects' }));

    // Pesan dari server ditampilkan apa adanya.
    expect(await screen.findByRole('alert')).toHaveTextContent('AI Chatbot belum dikonfigurasi.');
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'AI Chatbot' })).toHaveValue('Show all my projects'));
});

it('shows a translated rate-limit error', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(429, {})));
    render(<AiChatbot name="Dewi" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create a new task' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many messages. Wait a moment and try again.');
});

it('renders the chatbot UI in Indonesian', async () => {
    setLocale('id');
    vi.stubGlobal('fetch', vi.fn(() => reply(429, {})));
    render(<AiChatbot name="Dewi Lestari" />);

    expect(screen.getByRole('heading', { name: 'Selamat datang, Dewi!' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'AI Chatbot' })).toHaveAttribute('placeholder', 'Ketik di sini untuk mencari task atau membuat project & task baru...');
    expect(screen.getByRole('button', { name: 'Kirim ke AI' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan semua project saya' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Terlalu banyak pesan. Tunggu sebentar lalu coba lagi.');
});
