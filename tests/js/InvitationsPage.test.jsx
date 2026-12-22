import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { InvitationsPage } from '../../resources/js/pages/invitations/InvitationsPage.jsx';
import { DashboardApp } from '../../resources/js/pages/dashboard/DashboardApp.jsx';
import { appPage } from '../../resources/js/lib/useAppNavigation.js';
import { setLocale } from '../../resources/js/lib/i18n.js';

afterEach(() => {
    cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
    act(() => setLocale('en')); window.history.replaceState({}, '', '/');
});

const admin = { id: 1, name: 'Admin Satu', roles: ['admin'], can: { invite: true } };
const respond = (status, data) => Promise.resolve({ ok: status < 400, status, json: async () => data });
const row = (id, email, state, extra = {}) => ({
    id, email, state, status: state === 'expired' ? 'pending' : state,
    role: { id: 3, name: 'staff' }, invited_by: { id: 1, name: 'Admin Satu' },
    expires_at: '2026-12-22T10:10:00Z', accepted_at: null, created_at: '2026-12-22T10:00:00Z', ...extra,
});
const page = (rows, extra = {}) => ({
    data: rows,
    meta: { current_page: 1, last_page: 1, total: rows.length },
    counts: { all: rows.length, pending: 1, expired: 1, accepted: 1, revoked: 0 },
    ttl_minutes: 10,
    ...extra,
});
const rows = [
    row(1, 'aktif@example.com', 'pending'),
    row(2, 'telat@example.com', 'expired', { invited_by: null }),
    row(3, 'gabung@example.com', 'accepted', { accepted_at: '2026-12-22T10:05:00Z', role: { id: 2, name: 'manager' } }),
];
/** fetch tiruan: GET /invitations mengembalikan `list`, sisanya lewat `handler`. */
function stubFetch(list, handler = () => respond(200, {})) {
    const fetch = vi.fn((url, init = {}) => ((init.method ?? 'GET') === 'GET' && String(url).startsWith('/invitations')
        ? respond(200, typeof list === 'function' ? list(url) : list)
        : handler(url, init)));
    vi.stubGlobal('fetch', fetch);
    return fetch;
}
const calls = (fetch, method) => fetch.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === method);

it('lists invitations with state, role, inviter and the right actions per state', async () => {
    stubFetch(page(rows));
    render(<InvitationsPage user={admin} />);

    const pending = (await screen.findByRole('rowheader', { name: 'aktif@example.com' })).closest('tr');
    expect(within(pending).getByText('Pending')).toBeInTheDocument();
    expect(within(pending).getByText('Staff')).toBeInTheDocument();
    expect(within(pending).getByText('Admin Satu')).toBeInTheDocument();
    expect(within(pending).getByRole('button', { name: 'Resend invitation to aktif@example.com' })).toBeInTheDocument();
    expect(within(pending).getByRole('button', { name: 'Revoke invitation for aktif@example.com' })).toBeInTheDocument();

    const expired = screen.getByRole('rowheader', { name: 'telat@example.com' }).closest('tr');
    expect(within(expired).getByText('Expired')).toBeInTheDocument();
    expect(within(expired).getByText('System')).toBeInTheDocument();
    expect(within(expired).getByRole('button', { name: /^Resend/ })).toBeInTheDocument();
    expect(within(expired).queryByRole('button', { name: /^Revoke/ })).not.toBeInTheDocument();

    const accepted = screen.getByRole('rowheader', { name: 'gabung@example.com' }).closest('tr');
    expect(within(accepted).getByText('Manager')).toBeInTheDocument();
    expect(within(accepted).queryByRole('button')).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'All3' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/valid for 10 minutes/)).toBeInTheDocument();
});

it('validates the email before sending', async () => {
    const fetch = stubFetch(page([]));
    render(<InvitationsPage user={admin} />);
    await screen.findByText('No invitations yet. Invite your first colleague above.');

    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(screen.getByText('Enter an email address.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'bukan-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toHaveAttribute('aria-invalid', 'true');
    expect(calls(fetch, 'POST')).toHaveLength(0);
});

it('sends an invitation with the chosen role and refreshes the list', async () => {
    const fetch = stubFetch(page([]), () => respond(201, { data: row(9, 'baru@example.com', 'pending'), meta: { mail_sent: true } }));
    render(<InvitationsPage user={admin} />);
    await screen.findByText('No invitations yet. Invite your first colleague above.');

    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: ' Baru@Example.com ' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'manager' } });
    expect(screen.getByText('Creates and manages projects, members and tasks.', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Invitation sent to baru@example.com.');
    const [url, init] = calls(fetch, 'POST')[0];
    expect(url).toBe('/invitations');
    expect(JSON.parse(init.body)).toEqual({ email: 'Baru@Example.com', role: 'manager' });
    expect(screen.getByLabelText('Work email')).toHaveValue('');
    await waitFor(() => expect(calls(fetch, 'GET').length).toBeGreaterThanOrEqual(2));
});

it('shows server rejections next to the email field and warns when the email was not sent', async () => {
    let reply = respond(422, { errors: { email: ['Email ini sudah terdaftar sebagai pengguna.'] } });
    stubFetch(page([]), () => reply);
    render(<InvitationsPage user={admin} />);
    await screen.findByText('No invitations yet. Invite your first colleague above.');

    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'ada@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByText('This email already has an account.')).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toHaveValue('ada@example.com');

    reply = respond(201, { data: row(9, 'ada@example.com', 'pending'), meta: { mail_sent: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('the email could not be sent');
});

it('resends and revokes from a row', async () => {
    const fetch = stubFetch(page(rows), (url, init) => (init.method === 'DELETE'
        ? respond(200, { data: row(1, 'aktif@example.com', 'revoked') })
        : respond(201, { data: row(2, 'telat@example.com', 'pending'), meta: { mail_sent: true } })));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    render(<InvitationsPage user={admin} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Resend invitation to telat@example.com' }));
    expect(await screen.findByRole('status')).toHaveTextContent('A new invitation link was sent to telat@example.com.');
    expect(JSON.parse(calls(fetch, 'POST')[0][1].body)).toEqual({ email: 'telat@example.com', role: 'staff' });

    const revoke = screen.getByRole('button', { name: 'Revoke invitation for aktif@example.com' });
    fireEvent.click(revoke);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('aktif@example.com'));
    expect(calls(fetch, 'DELETE')).toHaveLength(0);
    fireEvent.click(revoke);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The invitation for aktif@example.com was revoked.'));
    expect(calls(fetch, 'DELETE')[0][0]).toBe('/invitations/1');
});

it('filters by state, searches by email and pages through results', async () => {
    const fetch = stubFetch(url => page(rows, String(url).includes('page=2')
        ? { meta: { current_page: 2, last_page: 2, total: 28 } }
        : { meta: { current_page: 1, last_page: 2, total: 28 } }));
    render(<InvitationsPage user={admin} />);
    await screen.findByRole('rowheader', { name: 'aktif@example.com' });
    const lastUrl = () => calls(fetch, 'GET').at(-1)[0];

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(lastUrl()).toBe('/invitations?page=2'));
    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expired1' }));
    await waitFor(() => expect(lastUrl()).toBe('/invitations?status=expired'));
    expect(screen.getByRole('button', { name: 'Expired1' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search by email' }), { target: { value: ' telat ' } });
    await waitFor(() => expect(lastUrl()).toBe('/invitations?status=expired&q=telat'));
});

it('shows a retry when the list cannot be loaded', async () => {
    let ok = false;
    vi.stubGlobal('fetch', vi.fn(() => (ok ? respond(200, page(rows)) : respond(500, {}))));
    render(<InvitationsPage user={admin} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Invitations could not be loaded.');
    ok = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('rowheader', { name: 'aktif@example.com' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('does not call the API for users without the invitation permission', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<InvitationsPage user={{ id: 2, name: 'Staf', roles: ['staff'], can: { invite: false } }} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Only admins can manage invitations.');
    expect(screen.queryByRole('button', { name: 'Send invitation' })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
});

it('shows the Invitations menu only to admins and opens the page without a reload', async () => {
    vi.stubGlobal('scrollTo', vi.fn());
    stubFetch(page(rows));
    window.history.replaceState({}, '', '/dashboard');
    const view = render(<DashboardApp user={{ id: 2, name: 'Budi', roles: ['manager'], can: { invite: false } }} />);
    expect(within(document.getElementById('dashboard-sidebar')).queryByRole('link', { name: 'Invitations' })).not.toBeInTheDocument();
    view.unmount();

    render(<DashboardApp user={admin} />);
    const link = within(document.getElementById('dashboard-sidebar')).getByRole('link', { name: 'Invitations' });
    fireEvent.click(link);
    expect(window.location.pathname).toBe('/invitations');
    expect(await screen.findByRole('heading', { level: 1, name: 'Invitations' })).toBeInTheDocument();
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(document.title).toBe('Invitations · Rekayasa Task Tracker');
    expect(appPage('/invitations')).toBe('invitations');
    expect(appPage('/invitations/abc')).toBeNull();
});

it('renders in Indonesian', async () => {
    stubFetch(page(rows));
    act(() => setLocale('id'));
    render(<InvitationsPage user={admin} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Undangan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kirim undangan' })).toBeInTheDocument();
    const pending = (await screen.findByRole('rowheader', { name: 'aktif@example.com' })).closest('tr');
    expect(within(pending).getByText('Menunggu')).toBeInTheDocument();
    expect(within(pending).getByText('Staf')).toBeInTheDocument();
});
