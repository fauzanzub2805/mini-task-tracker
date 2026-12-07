import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { DashboardApp } from '../../resources/js/pages/dashboard/DashboardApp.jsx';
import { setLocale } from '../../resources/js/lib/i18n.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); setLocale('en'); window.history.replaceState({}, '', '/'); });

const user = { id: 1, name: 'Dewi Lestari', roles: ['staff'] };
const json = data => Promise.resolve({ ok: true, status: 200, json: async () => data });

it('tracks the active project submenu across query, detail and history navigation', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ data: [] })));
    window.history.replaceState({}, '', '/projects?view=teams');
    render(<DashboardApp page="projects" />);
    const menu = within(document.getElementById('project-sections'));
    // Header grup Projects tetap merah seperti Dashboard/Calendar; hanya submenu yang disorot.
    expect(document.querySelector('.dashboard-nav-item[href="/projects"]')).not.toHaveAttribute('aria-current');
    expect(menu.getByRole('link', { name: 'Teams' })).toHaveAttribute('aria-current', 'page');
    expect(menu.getByRole('link', { name: 'Projects' })).not.toHaveAttribute('aria-current');
    window.history.pushState({}, '', '/projects/1/tasks/2');
    fireEvent(window, new Event('projects:navigate'));
    expect(menu.getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page');
    expect(menu.getByRole('link', { name: 'Teams' })).not.toHaveAttribute('aria-current');
    window.history.replaceState({}, '', '/projects');
    fireEvent.popState(window);
    expect(menu.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(screen.queryByText('Memuat project…')).not.toBeInTheDocument());
});

it('initializes and updates Dashboard highlight from the URL hash', () => {
    window.history.replaceState({}, '', '/dashboard#progress-table');
    render(<DashboardApp />);
    expect(screen.getByRole('link', { name: 'Progress Table' })).toHaveAttribute('aria-current', 'location');
    window.history.replaceState({}, '', '/dashboard#ai-chatbot');
    fireEvent(window, new Event('hashchange'));
    expect(screen.getByRole('link', { name: 'AI Chatbot' })).toHaveAttribute('aria-current', 'location');
    expect(screen.getByRole('link', { name: 'Progress Table' })).not.toHaveAttribute('aria-current');
});

it('renders idle dashboard with clearly labeled demo data and disabled AI', () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    render(<DashboardApp />);
    expect(screen.getByRole('note')).toHaveTextContent('sample data');
    expect(screen.getByRole('heading', { name: 'Welcome, Fulan!' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /AI Chatbot/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Sending to AI is not available yet' }));
    expect(fetch).not.toHaveBeenCalled();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(6);
});

it('links both submenus to sections on the same page and supports collapse', () => {
    render(<DashboardApp />);
    const progress = screen.getByRole('link', { name: 'Progress Table' });
    expect(progress).toHaveAttribute('href', '#progress-table');
    expect(document.getElementById('progress-table')).toBeInTheDocument();
    fireEvent.click(progress);
    expect(progress).toHaveAttribute('aria-current', 'location');
    expect(screen.getByRole('link', { name: 'AI Chatbot' })).toHaveAttribute('href', '#ai-chatbot');
    const toggle = screen.getByRole('button', { name: /Dashboard/ });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Progress Table' })).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByRole('link', { name: 'Progress Table' })).toBeInTheDocument();
});

it('uses bold sidebar chevrons pointing down only when the submenu is open', () => {
    render(<DashboardApp />);
    for (const name of ['Dashboard']) {
        const toggle = screen.getByRole('button', { name });
        const icon = toggle.querySelector('svg.dashboard-chevron');
        expect(icon).toHaveAttribute('stroke-width', '3');
        expect(icon).toHaveAttribute('aria-hidden', 'true');
        const wasOpen = toggle.getAttribute('aria-expanded') === 'true';
        expect(icon.classList.contains('is-open')).toBe(wasOpen);
        fireEvent.click(toggle);
        expect(icon.classList.contains('is-open')).toBe(!wasOpen);
    }
});

it('uses authenticated name, role and initial instead of demo identity', () => {
    render(<DashboardApp user={{ name: 'Dewi Lestari', roles: ['staff'] }} />);
    expect(screen.getByText('Dewi Lestari')).toBeInTheDocument();
    expect(screen.getByText('Staff')).toBeInTheDocument();
    expect(document.querySelector('.dashboard-avatar')).toHaveTextContent('DL');
    expect(screen.getByRole('heading', { name: 'Welcome, Dewi!' })).toBeInTheDocument();
    expect(screen.queryByText('Fulan bin Fulan')).toBeNull();
});

it('opens mobile navigation and closes it after section selection', () => {
    render(<DashboardApp />);
    const toggle = screen.getByRole('button', { name: 'Open/close navigation' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('link', { name: 'AI Chatbot' }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('link', { name: /Projects/ })).toHaveAttribute('href', '/projects');
});

it('shows a single Message item in the sidebar (Profile lives in the header menu) and navigates back to Dashboard', () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ data: [], unread_count: 0 })));
    render(<DashboardApp user={user} page="profile" />);

    const sidebar = screen.getByRole('complementary', { hidden: true });
    const message = within(sidebar).getByRole('link', { name: 'Message' });
    expect(within(sidebar).queryByRole('link', { name: 'Profile' })).toBeNull();
    expect(within(sidebar).queryByRole('button', { name: 'Profile' })).toBeNull();
    expect(message).toHaveAttribute('href', '/profile/messages');
    expect(message).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'AI Chatbot' })).toHaveAttribute('href', '/dashboard#ai-chatbot');
    expect(screen.getByRole('link', { name: /Rekayasa/ })).toHaveAttribute('href', '/dashboard');
    expect(screen.getByRole('heading', { name: 'Profile', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText('Dewi Lestari').length).toBeGreaterThan(0);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
});

it('shows the polled chat unread count on the header chat link', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ data: [], unread_count: 3 })));
    render(<DashboardApp user={user} page="messages" />);
    expect(await screen.findByRole('link', { name: /Chat.*3/ })).toHaveAttribute('href', '/profile/messages');
});

it('links Settings in the sidebar for signed-in users and renders the Settings page', () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ data: [], unread_count: 0 })));
    window.history.replaceState({}, '', '/settings');
    render(<DashboardApp user={{ ...user, settings: { locale: 'en', email_notifications: true, whatsapp_notifications: false, whatsapp_number: null } }} page="settings" />);
    const sidebar = screen.getByRole('complementary', { hidden: true });
    expect(within(sidebar).getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: 'Settings', level: 1 })).toBeInTheDocument();
    expect(document.title).toBe('Settings · Rekayasa Task Tracker');
});

it('keeps Settings disabled in the preview', () => {
    render(<DashboardApp />);
    expect(screen.getByRole('button', { name: 'Settings' })).toBeDisabled();
});

it('renders the sidebar and header in Indonesian when the locale is id', () => {
    setLocale('id');
    vi.stubGlobal('fetch', vi.fn(() => json({ data: [], unread_count: 0 })));
    render(<DashboardApp user={user} page="profile" />);
    const sidebar = screen.getByRole('complementary', { hidden: true });
    expect(within(sidebar).getByRole('link', { name: 'Pengaturan' })).toHaveAttribute('href', '/settings');
    expect(within(sidebar).getByRole('link', { name: 'Pesan' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Profil', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText('Staf').length).toBeGreaterThan(0);
});
