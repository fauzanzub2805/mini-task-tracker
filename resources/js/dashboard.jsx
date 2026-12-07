import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DashboardApp } from './pages/dashboard/DashboardApp.jsx';
import { setLocale, storedLocale } from './lib/i18n.js';
import '../css/dashboard.css';

const root = document.getElementById('dashboard-app');
if (root) {
    const options = JSON.parse(root.dataset.dashboard ?? '{}');
    // Bahasa user dari server; preview memakai pilihan terakhir di browser ini.
    const locale = options.user?.settings?.locale;
    setLocale(locale ?? storedLocale(), { persist: Boolean(locale) });
    createRoot(root).render(<StrictMode><DashboardApp {...options} /></StrictMode>);
}
