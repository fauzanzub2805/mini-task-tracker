import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginApp } from '../../resources/js/pages/login/LoginApp.jsx';
import { useLogin } from '../../resources/js/pages/login/useLogin.js';
import { setLocale } from '../../resources/js/lib/i18n.js';

const response = (status, body = {}, retry = null) => ({ ok: status < 300, status, json: async () => body, headers: { get: () => retry } });
const user = { id: 1, name: 'Budi', email: 'b@x.id', roles: ['staff'] };
function fill() {
    fireEvent.change(screen.getByLabelText('Company/Referral Email'), { target: { value: ' b@x.id ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'rahasia' } });
}
function submit() { fireEvent.submit(screen.getByTestId('login-submit').closest('form')); }
afterEach(() => { setLocale('en', { persist: false }); cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); document.cookie = 'XSRF-TOKEN=; max-age=0'; });

describe('React login', () => {
    it('renders accessible inputs and toggles password visibility', () => {
        render(<LoginApp />);
        expect(screen.getByLabelText('Company/Referral Email')).toHaveAttribute('autocomplete', 'username');
        expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
        fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
        expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
        expect(document.querySelector('[name="remember"]')).toBeNull();
        expect(document.querySelector('a[href="/register"]')).toBeNull();
    });
    it('validates without sending requests and clears field errors on edit', () => {
        const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
        render(<LoginApp />); submit();
        expect(fetch).not.toHaveBeenCalled();
        expect(screen.getByLabelText('Company/Referral Email')).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByLabelText('Company/Referral Email')).toHaveFocus();
        fill();
        expect(screen.getByLabelText('Company/Referral Email')).toHaveAttribute('aria-invalid', 'false');
    });
    it('posts same-origin JSON with CSRF, renders success without storage', async () => {
        const storage = vi.spyOn(Storage.prototype, 'setItem');
        const fetch = vi.fn().mockResolvedValue(response(200, { data: user })); vi.stubGlobal('fetch', fetch);
        render(<LoginApp csrfToken="meta-token" />); fill(); submit();
        expect(await screen.findByText('Signed in successfully')).toBeInTheDocument();
        expect(screen.getByText('Budi')).toBeInTheDocument();
        expect(fetch).toHaveBeenCalledWith('/auth/login', expect.objectContaining({
            method: 'POST', credentials: 'same-origin', body: JSON.stringify({ email: 'b@x.id', password: 'rahasia' }),
            headers: expect.objectContaining({ 'X-CSRF-TOKEN': 'meta-token', Accept: 'application/json' }),
        }));
        expect(storage).not.toHaveBeenCalled();
    });
    it('blocks repeated submits during loading', async () => {
        let resolve;
        const fetch = vi.fn(() => new Promise(r => { resolve = r; })); vi.stubGlobal('fetch', fetch);
        render(<LoginApp />); fill();
        const form = screen.getByTestId('login-submit').closest('form');
        act(() => { fireEvent.submit(form); fireEvent.submit(form); });
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Processing…');
        expect(screen.queryByTestId('login-submit')).toBeNull();
        await act(async () => resolve(response(200, { data: user })));
    });
    it('maps 422 to fields and clears password', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(422, { errors: { email: ['These credentials do not match our records.'] } })));
        render(<LoginApp />); fill(); submit();
        await waitFor(() => expect(screen.getByLabelText('Company/Referral Email')).toHaveAttribute('aria-invalid', 'true'));
        expect(screen.getByLabelText('Password')).toHaveValue('');
        expect(screen.getByRole('alert')).toHaveTextContent('Incorrect email or password');
    });
    it('offers reload after 419', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(419)));
        render(<LoginApp />); fill(); submit();
        expect(await screen.findByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    });
    it('locks on 429 and unlocks when countdown ends; cleans timer on unmount', async () => {
        vi.useFakeTimers();
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(429, {}, '2')));
        const view = render(<LoginApp />); fill();
        await act(async () => submit());
        expect(screen.getByTestId('login-submit')).toHaveTextContent('Wait 2 seconds');
        expect(screen.getByTestId('login-submit')).toBeDisabled();
        await act(async () => vi.advanceTimersByTime(2000));
        expect(screen.getByTestId('login-submit')).toBeEnabled();
        expect(screen.queryByRole('alert')).toBeNull();
        await act(async () => submit());
        view.unmount();
        expect(vi.getTimerCount()).toBe(0);
    });
    it.each([500, 'network'])('handles %s failure and allows retry', async status => {
        const fetch = status === 'network' ? vi.fn().mockRejectedValue(new Error('offline')) : vi.fn().mockResolvedValue(response(status));
        vi.stubGlobal('fetch', fetch);
        render(<LoginApp />); fill(); submit();
        expect(await screen.findByRole('alert')).toHaveTextContent(status === 'network' ? 'connection' : 'server');
        expect(screen.getByTestId('login-submit')).toBeEnabled();
    });
    it('renders existing session and escapes user content', () => {
        render(<LoginApp user={{ ...user, name: '<script>alert(1)</script>' }} />);
        expect(screen.getByText('Signed in successfully')).toBeInTheDocument();
        expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
        expect(document.querySelector('script')).toBeNull();
        expect(screen.queryByLabelText('Password')).toBeNull();
    });
    it('logout uses rotated cookie and reloads to get actual session state', async () => {
        const reload = vi.fn(); vi.stubGlobal('window', { location: { reload } });
        const fetch = vi.fn().mockResolvedValue(response(200)); vi.stubGlobal('fetch', fetch);
        const { result } = renderHook(() => useLogin({ user, csrfToken: 'old-token' }));
        document.cookie = 'XSRF-TOKEN=new-token';
        await act(async () => result.current.logout());
        expect(fetch).toHaveBeenCalledWith('/auth/logout', expect.objectContaining({ method: 'POST', credentials: 'same-origin', headers: expect.objectContaining({ 'X-XSRF-TOKEN': 'new-token' }) }));
        expect(reload).toHaveBeenCalledOnce();
    });
    it('renders Indonesian copy when the locale is id', async () => {
        setLocale('id', { persist: false });
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(422, { errors: { email: ['These credentials do not match our records.'] } })));
        render(<LoginApp />);
        expect(screen.getByRole('heading', { name: 'Masuk ke Rekayasa Task Tracker' })).toBeInTheDocument();
        expect(screen.getByLabelText('Kata Sandi')).toHaveAttribute('placeholder', 'Masukkan kata sandi Anda di sini');
        fireEvent.change(screen.getByLabelText('Email Perusahaan/Referral'), { target: { value: 'b@x.id' } });
        fireEvent.change(screen.getByLabelText('Kata Sandi'), { target: { value: 'rahasia' } });
        submit();
        expect(await screen.findByRole('alert')).toHaveTextContent('tidak cocok');
    });
    it('switches language with the EN | ID toggle and remembers the choice', () => {
        const storage = vi.spyOn(Storage.prototype, 'setItem');
        render(<LoginApp />);
        const id = screen.getByRole('button', { name: 'Bahasa Indonesia' });
        expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(id);
        expect(id).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Masuk' })).toBeInTheDocument();
        expect(document.documentElement.lang).toBe('id');
        expect(storage).toHaveBeenCalledWith('app.locale', 'id');
    });
});
