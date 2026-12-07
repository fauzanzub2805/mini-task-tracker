import { useCallback, useSyncExternalStore } from 'react';

/**
 * i18n ringan tanpa dependensi. Kamus per namespace ada di
 * `lib/locales/<locale>/<namespace>.js`; setiap file mengekspor objek datar
 * `{ 'namespace.key': 'Teks {var}' }`. Semua file digabung otomatis.
 *
 * - React: `const { t, locale, intlLocale } = useI18n();`
 * - Non-React (helper API): `translate('ns.key', vars)`.
 * - Plural: `t('ns.items', { count })` memakai kunci `ns.items_one` / `ns.items_other` bila ada.
 */
export const LOCALES = ['en', 'id'];
export const DEFAULT_LOCALE = 'en';
const STORAGE_KEY = 'app.locale';
const INTL = { en: 'en-US', id: 'id-ID' };

const modules = import.meta.glob('./locales/*/*.js', { eager: true });
const dictionaries = Object.fromEntries(LOCALES.map(locale => [locale, {}]));
for (const [path, mod] of Object.entries(modules)) {
    const locale = path.split('/')[2];
    if (dictionaries[locale]) Object.assign(dictionaries[locale], mod.default ?? {});
}

let current = DEFAULT_LOCALE;
const listeners = new Set();

export function normalizeLocale(value) {
    return LOCALES.includes(value) ? value : DEFAULT_LOCALE;
}

export function getLocale() {
    return current;
}

export function getIntlLocale(locale = current) {
    return INTL[locale] ?? INTL[DEFAULT_LOCALE];
}

/** Ganti bahasa aktif; semua komponen yang memakai useI18n ikut dirender ulang. */
export function setLocale(value, { persist = true } = {}) {
    const next = normalizeLocale(value);
    if (persist) {
        try { window.localStorage?.setItem(STORAGE_KEY, next); } catch { /* storage opsional */ }
    }
    if (typeof document !== 'undefined') document.documentElement.lang = next;
    if (next === current) return;
    current = next;
    listeners.forEach(listener => listener());
}

/** Bahasa terakhir yang dipilih di browser ini (dipakai halaman login sebelum ada user). */
export function storedLocale() {
    try { return normalizeLocale(window.localStorage?.getItem(STORAGE_KEY)); } catch { return DEFAULT_LOCALE; }
}

function lookup(locale, key) {
    return dictionaries[locale]?.[key] ?? dictionaries[DEFAULT_LOCALE]?.[key];
}

export function translate(key, vars = {}, locale = current) {
    let text;
    if (typeof vars.count === 'number') {
        const rule = new Intl.PluralRules(getIntlLocale(locale)).select(vars.count);
        text = lookup(locale, `${key}_${rule}`) ?? lookup(locale, `${key}_other`);
    }
    text ??= lookup(locale, key);
    if (text === undefined) {
        if (import.meta.env?.DEV) console.warn(`[i18n] missing key: ${key}`);
        return key;
    }
    return text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] ?? match));
}

/** Untuk test: daftar kunci per bahasa. */
export function dictionaryKeys(locale) {
    return Object.keys(dictionaries[locale] ?? {});
}

function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useI18n() {
    const locale = useSyncExternalStore(subscribe, getLocale, getLocale);
    const t = useCallback((key, vars) => translate(key, vars, locale), [locale]);
    return { t, locale, intlLocale: getIntlLocale(locale), setLocale };
}
