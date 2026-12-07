import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../lib/i18n.js';
import { formatDay, parseISODate, toISODate } from './projectsApi.js';

const pad = value => String(value).padStart(2, '0');

function buildCells(year, month) {
    const first = new Date(year, month, 1);
    const offset = first.getDay();
    const start = new Date(year, month, 1 - offset);
    return Array.from({ length: 42 }, (_, index) => {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
        return { date, outside: date.getMonth() !== month };
    });
}

/**
 * Kalender bulanan inline untuk Due Date (referensi desain task detail).
 * Klik tanggal mengubah nilai; dropdown bulan/tahun hanya mengubah tampilan.
 */
export function CalendarPicker({ value = '', onChange, id = 'projects-calendar' }) {
    const { t, intlLocale } = useI18n();
    const selected = parseISODate(value);
    const [cursor, setCursor] = useState(() => selected ?? new Date());

    useEffect(() => {
        const next = parseISODate(value);
        if (next) setCursor(next);
    }, [value]);

    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const cells = useMemo(() => buildCells(year, month), [year, month]);
    const monthLabel = new Intl.DateTimeFormat(intlLocale, { month: 'long', year: 'numeric' }).format(new Date(year, month, 1));
    const selectedKey = selected ? toISODate(selected) : '';
    const todayKey = toISODate(new Date());
    const currentYear = new Date().getFullYear();
    const firstYear = Math.min(currentYear - 100, year);
    const lastYear = Math.max(currentYear + 100, year);
    const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index);
    const months = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat(intlLocale, { month: 'long' }).format(new Date(2000, index, 1)));

    const weekdays = t('projects.calendar.weekdays').split(',');

    function move(delta) {
        setCursor(current => new Date(current.getFullYear(), current.getMonth() + delta, 1));
    }

    return <div className="projects-calendar" id={id}>
        <div className="projects-calendar-head">
            <button type="button" className="projects-calendar-nav" aria-label={t('projects.calendar.prevMonth')} onClick={() => move(-1)}>‹</button>
            <span className="sr-only" aria-live="polite">{monthLabel}</span>
            <div className="projects-calendar-selectors">
                <select aria-label={t('projects.calendar.selectMonth')} value={month} onChange={event => setCursor(new Date(year, Number(event.target.value), 1))}>
                    {months.map((label, index) => <option key={label} value={index}>{label}</option>)}
                </select>
                <select aria-label={t('projects.calendar.selectYear')} value={year} onChange={event => setCursor(new Date(Number(event.target.value), month, 1))}>
                    {years.map(option => <option key={option} value={option}>{option}</option>)}
                </select>
            </div>
            <button type="button" className="projects-calendar-nav" aria-label={t('projects.calendar.nextMonth')} onClick={() => move(1)}>›</button>
            {value && <button type="button" className="projects-calendar-clear" aria-label={t('projects.calendar.clearDate')} onClick={() => onChange('')}>×</button>}
        </div>
        <div className="projects-calendar-weekdays" aria-hidden="true">{weekdays.map((day, index) => <span key={index}>{day}</span>)}</div>
        <div className="projects-calendar-grid" role="grid" aria-label={t('projects.calendar.gridLabel')}>
            {cells.map(({ date, outside }) => {
                const key = toISODate(date);
                const isSelected = key === selectedKey;
                const label = formatDay(key);
                return <button
                    type="button"
                    key={key}
                    role="gridcell"
                    aria-selected={isSelected}
                    aria-label={label}
                    className={`projects-calendar-day${outside ? ' is-outside' : ''}${isSelected ? ' is-selected' : ''}${key === todayKey ? ' is-today' : ''}`}
                    onClick={() => onChange(key)}
                >{date.getDate()}</button>;
            })}
        </div>
        <button type="button" className="projects-calendar-today" onClick={() => {
            const today = new Date();
            setCursor(today);
            onChange(toISODate(today));
        }}>{t('projects.calendar.today')}</button>
        <p className="projects-calendar-value">{value ? t('projects.calendar.dueDate', { date: formatDay(value) }) : t('projects.calendar.noDueDate')}</p>
    </div>;
}

export { pad };
