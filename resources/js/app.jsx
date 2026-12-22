import { StrictMode, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { LoginApp } from './pages/login/LoginApp.jsx';
import { PasswordApp } from './pages/password/PasswordApp.jsx';
import { RegisterApp } from './pages/register/RegisterApp.jsx';
import { setLocale, storedLocale } from './lib/i18n.js';
import '../css/login.css';

/**
 * Entry point Vite — memuat aplikasi React pada host Blade minimal.
 *
 * Bootstrapping aman: data awal (token CSRF, email lama, user sesi) dibaca
 * dari atribut `data-login-app` yang dirender Blade sebagai JSON. Tidak ada
 * token/kata sandi yang disimpan di localStorage/sessionStorage; autentikasi
 * sepenuhnya memakai cookie sesi Laravel (HttpOnly).
 */
function readOptions(el, key) {
    try {
        return JSON.parse(el.dataset[key] ?? '{}');
    } catch (error) {
        return {};
    }
}

function bootstrap() {
    // Halaman lupa/reset password memakai layout tamu yang sama.
    const passwordEl = document.getElementById('password-app');
    if (passwordEl) {
        setLocale(storedLocale(), { persist: false });
        createRoot(passwordEl).render(createElement(StrictMode, null, createElement(PasswordApp, readOptions(passwordEl, 'passwordApp'))));
        return;
    }

    // Halaman registrasi dari tautan undangan memakai layout tamu yang sama.
    const registerEl = document.getElementById('register-app');
    if (registerEl) {
        setLocale(storedLocale(), { persist: false });
        createRoot(registerEl).render(createElement(StrictMode, null, createElement(RegisterApp, readOptions(registerEl, 'registerApp'))));
        return;
    }

    const el = document.getElementById('login-app');
    if (!el) {
        return;
    }

    let options = {};
    try {
        options = JSON.parse(el.dataset.loginApp ?? '{}');
    } catch (error) {
        options = {};
    }

    // Belum ada user: pakai bahasa terakhir yang dipilih di browser ini
    // (disimpan dashboard), tanpa menulis ulang ke storage.
    setLocale(storedLocale(), { persist: false });

    createRoot(el).render(createElement(StrictMode, null, createElement(LoginApp, { ...options, previewState: new URLSearchParams(window.location.search).get('preview') })));
}

bootstrap();
