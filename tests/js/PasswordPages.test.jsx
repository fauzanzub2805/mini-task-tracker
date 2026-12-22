import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { PasswordApp } from '../../resources/js/pages/password/PasswordApp.jsx';
import { SettingsPage } from '../../resources/js/pages/settings/SettingsPage.jsx';
import { setLocale } from '../../resources/js/lib/i18n.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); act(() => setLocale('en')); });

const respond = (status, data) => Promise.resolve({ ok: status < 400, status, json: async () => data });
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('sends a reset link and shows the same message for any email', async () => {
    const fetch = vi.fn(() => respond(200, { message: 'ok' }));
    vi.stubGlobal('fetch', fetch);
    render(<PasswordApp mode="forgot" csrfToken="t" />);

    type('Company/Referral Email', 'dewi@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByRole('status')).toHaveTextContent('If that email is registered');
    expect(fetch).toHaveBeenCalledWith('/auth/forgot-password', expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'dewi@example.com' }) }));
});

it('validates the reset form before sending', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<PasswordApp mode="reset" token="abc" email="dewi@example.com" csrfToken="t" />);

    type('New password', 'longenough');
    type('Confirm new password', 'different1');
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(screen.getByText('The passwords do not match.')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
});

it('resets the password and links back to sign in', async () => {
    const fetch = vi.fn(() => respond(200, {}));
    vi.stubGlobal('fetch', fetch);
    render(<PasswordApp mode="reset" token="abc" email="dewi@example.com" csrfToken="t" />);

    type('New password', 'longenough');
    type('Confirm new password', 'longenough');
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(await screen.findByRole('link', { name: 'Go to Sign In' })).toHaveAttribute('href', '/login');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ token: 'abc', email: 'dewi@example.com', password: 'longenough', password_confirmation: 'longenough' });
});

it('offers a new link when the token is invalid', async () => {
    vi.stubGlobal('fetch', vi.fn(() => respond(422, { errors: { token: ['bad'] } })));
    render(<PasswordApp mode="reset" token="abc" email="dewi@example.com" csrfToken="t" />);

    type('New password', 'longenough');
    type('Confirm new password', 'longenough');
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('invalid or has expired');
    expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/forgot-password');
});

const settingsUser = { id: 1, name: 'Dewi', roles: ['staff'], settings: {} };

it('changes the password from Settings', async () => {
    const fetch = vi.fn(() => respond(200, { message: 'Password updated.' }));
    vi.stubGlobal('fetch', fetch);
    render(<SettingsPage user={settingsUser} />);

    type('Current password', 'old-password');
    type('New password', 'new-password-1');
    type('Confirm new password', 'new-password-1');
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));

    expect(await screen.findByText('Password updated.')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/settings/password', expect.objectContaining({ method: 'PUT' }));
    expect(screen.getByLabelText('Current password')).toHaveValue('');
});

it('shows a wrong current password next to the field', async () => {
    vi.stubGlobal('fetch', vi.fn(() => respond(422, { errors: { current_password: ['x'] } })));
    render(<SettingsPage user={settingsUser} />);

    type('Current password', 'wrong-pass');
    type('New password', 'new-password-1');
    type('Confirm new password', 'new-password-1');
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));

    await waitFor(() => expect(screen.getByText('The current password is incorrect.')).toBeInTheDocument());
    expect(screen.getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true');
});
