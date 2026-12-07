import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsPage } from '../../resources/js/pages/settings/SettingsPage.jsx';
import { getLocale, setLocale } from '../../resources/js/lib/i18n.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); act(() => setLocale('en')); });

const user = (settings = {}) => ({ id: 1, name: 'Dewi', roles: ['staff'], settings: {
    locale: 'en', email_notifications: true, whatsapp_notifications: false, whatsapp_number: null, ...settings,
} });
const respond = (status, data) => Promise.resolve({ ok: status < 400, status, json: async () => data });
const echo = base => vi.fn((url, init) => respond(200, { data: { ...base, ...JSON.parse(init.body) } }));

it('renders language and notification settings like the design', () => {
    render(<SettingsPage user={user({ whatsapp_number: '628111280528', whatsapp_notifications: true })} />);
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByText('Manage your personal preferences.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'English' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Bahasa Indonesia' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'Email notifications' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'WhatsApp notifications' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('textbox', { name: 'WhatsApp number' })).toHaveValue('628111280528');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

it('switches the whole UI language and saves it', async () => {
    const fetch = echo(user().settings);
    vi.stubGlobal('fetch', fetch);
    const onSettingsChange = vi.fn();
    render(<SettingsPage user={user()} onSettingsChange={onSettingsChange} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Bahasa Indonesia' }));
    expect(await screen.findByRole('heading', { name: 'Pengaturan' })).toBeInTheDocument();
    expect(getLocale()).toBe('id');
    await waitFor(() => expect(onSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ locale: 'id' })));
    expect(fetch).toHaveBeenCalledWith('/settings/preferences', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ locale: 'id' }) }));
    expect(screen.getByRole('switch', { name: 'Notifikasi email' })).toBeInTheDocument();
});

it('reverts the language when saving fails', async () => {
    vi.stubGlobal('fetch', vi.fn(() => respond(500, {})));
    render(<SettingsPage user={user()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Bahasa Indonesia' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Settings could not be saved. Try again.');
    expect(getLocale()).toBe('en');
    expect(screen.getByRole('radio', { name: 'English' })).toHaveAttribute('aria-checked', 'true');
});

it('toggles email notifications and rolls back on error', async () => {
    const fetch = vi.fn()
        .mockImplementationOnce(() => respond(200, { data: { ...user().settings, email_notifications: false } }))
        .mockImplementationOnce(() => respond(500, {}));
    vi.stubGlobal('fetch', fetch);
    render(<SettingsPage user={user()} />);
    const toggle = screen.getByRole('switch', { name: 'Email notifications' });

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    await waitFor(() => expect(toggle).not.toBeDisabled());
    fireEvent.click(toggle);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-checked', 'false');
});

it('requires a saved number before WhatsApp can be turned on', async () => {
    const fetch = echo(user().settings);
    vi.stubGlobal('fetch', fetch);
    render(<SettingsPage user={user()} />);
    const toggle = screen.getByRole('switch', { name: 'WhatsApp notifications' });

    fireEvent.click(toggle);
    expect(screen.getByRole('alert')).toHaveTextContent('Save your WhatsApp number first.');
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), { target: { value: '0812abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Use digits only with the country code');

    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), { target: { value: '+62 811-1280-528' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('status')).toHaveTextContent('WhatsApp number saved.');
    expect(screen.getByRole('textbox', { name: 'WhatsApp number' })).toHaveValue('628111280528');

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(fetch).toHaveBeenLastCalledWith('/settings/preferences', expect.objectContaining({ body: JSON.stringify({ whatsapp_notifications: true }) }));
});

it('is read-only in the preview', () => {
    render(<SettingsPage user={null} />);
    expect(screen.getByRole('note')).toHaveTextContent('Preview');
    expect(screen.getByRole('switch', { name: 'Email notifications' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'English' })).toBeDisabled();
});
