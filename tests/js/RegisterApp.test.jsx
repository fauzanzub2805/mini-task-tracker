import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { RegisterApp } from '../../resources/js/pages/register/RegisterApp.jsx';
import { setLocale } from '../../resources/js/lib/i18n.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); act(() => setLocale('en')); });

const respond = (status, data) => Promise.resolve({ ok: status < 400, status, json: async () => data });
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const invite = { valid: true, token: 'tok-123', email: 'baru@example.com', role: 'manager', csrfToken: 'csrf' };

it('shows the invited email and role and keeps the email read-only', () => {
    render(<RegisterApp {...invite} />);

    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByText(/invited to join as Manager/)).toBeInTheDocument();
    expect(screen.getByLabelText('Company/Referral Email')).toHaveValue('baru@example.com');
    expect(screen.getByLabelText('Company/Referral Email')).toHaveAttribute('readonly');
});

it('validates name and password before sending', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<RegisterApp {...invite} />);

    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Enter your name.')).toBeInTheDocument();
    expect(screen.getByText('The password must be at least 8 characters.')).toBeInTheDocument();

    type('Full name', 'Peserta Baru');
    type('Password', 'rahasia123');
    type('Confirm password', 'rahasia124');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('The passwords do not match.')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
});

it('creates the account with the invitation token and goes to the dashboard', async () => {
    const fetch = vi.fn(() => respond(201, { data: { id: 5 } }));
    vi.stubGlobal('fetch', fetch);
    const redirect = vi.fn();
    render(<RegisterApp {...invite} redirect={redirect} />);

    type('Full name', '  Peserta Baru ');
    type('Password', 'rahasia123');
    type('Confirm password', 'rahasia123');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/dashboard'));
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/auth/register');
    expect(init.headers['X-CSRF-TOKEN']).toBe('csrf');
    // Email dan peran tidak dikirim: server mengambilnya dari undangan.
    expect(JSON.parse(init.body)).toEqual({ token: 'tok-123', name: 'Peserta Baru', password: 'rahasia123' });
});

it('explains an invalid link from the server or after the token expired mid-form', async () => {
    const { unmount } = render(<RegisterApp valid={false} />);
    expect(screen.getByRole('heading', { name: 'This invitation link is no longer valid' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Ask your admin to send you a new invitation.');
    expect(screen.queryByRole('button', { name: 'Create account' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Sign In' })).toHaveAttribute('href', '/login');
    unmount();

    vi.stubGlobal('fetch', vi.fn(() => respond(422, { errors: { token: ['kedaluwarsa'] } })));
    const redirect = vi.fn();
    render(<RegisterApp {...invite} redirect={redirect} />);
    type('Full name', 'Peserta Baru');
    type('Password', 'rahasia123');
    type('Confirm password', 'rahasia123');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'This invitation link is no longer valid' })).toBeInTheDocument();
    expect(redirect).not.toHaveBeenCalled();
});

it('keeps the form usable after a server error', async () => {
    vi.stubGlobal('fetch', vi.fn(() => respond(500, {})));
    render(<RegisterApp {...invite} />);
    type('Full name', 'Peserta Baru');
    type('Password', 'rahasia123');
    type('Confirm password', 'rahasia123');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on the server.');
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
    expect(screen.getByLabelText('Full name')).toHaveValue('Peserta Baru');
});
