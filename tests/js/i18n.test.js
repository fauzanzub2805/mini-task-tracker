import { afterEach, expect, it } from 'vitest';
import { dictionaryKeys, getIntlLocale, setLocale, translate } from '../../resources/js/lib/i18n.js';

afterEach(() => setLocale('en'));

it('keeps English and Indonesian dictionaries in sync', () => {
    const en = dictionaryKeys('en').sort();
    const id = dictionaryKeys('id').sort();
    expect(en.filter(key => !id.includes(key))).toEqual([]);
    expect(id.filter(key => !en.includes(key))).toEqual([]);
    expect(en.length).toBeGreaterThan(0);
});

it('translates with variables, falls back to the key and follows the active locale', () => {
    expect(translate('dashboard.welcome', { name: 'Dewi' })).toBe('Welcome, Dewi!');
    setLocale('id');
    expect(translate('dashboard.welcome', { name: 'Dewi' })).toBe('Selamat datang, Dewi!');
    expect(getIntlLocale()).toBe('id-ID');
    expect(document.documentElement.lang).toBe('id');
    expect(translate('missing.key')).toBe('missing.key');
    setLocale('xx');
    expect(translate('settings.title')).toBe('Settings');
});
