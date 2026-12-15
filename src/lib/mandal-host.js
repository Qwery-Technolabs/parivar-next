// A Mandal is held at a member's home most months: the schedule names that member (events_listmeta host_id) and
// keeps their name as its place text. Pure helpers, shared by the server and the browser.

/** Where a schedule is held: the host's name in the reader's language, else the place as typed. */
export function schedulePlace(e, locale) {
    if (e?.host) return (locale !== 'en' && e.host.full_name_local) || e.host.full_name;
    return e?.location || '';
}

/**
 * Who hosted when: member id → { last, next, times } ('YYYY-MM-DD'; last = latest up to today, next = soonest after it).
 * @param {Array<{ start_date: string, hostId: string|number|null }>} schedules
 * @param {string} today
 */
export function hostHistory(schedules, today) {
    const out = {};
    for (const s of schedules) {
        if (!s.hostId || !s.start_date) continue;
        const h = (out[s.hostId] ??= { last: null, next: null, times: 0 });
        if (s.start_date <= today) {
            h.times += 1;
            if (!h.last || s.start_date > h.last) h.last = s.start_date;
        } else if (!h.next || s.start_date < h.next) h.next = s.start_date;
    }
    return out;
}

/** Whose turn it is to host: never hosted first, then the longest ago; those already planned come last. */
export function byTurn(a, b) {
    return Number(Boolean(a.next)) - Number(Boolean(b.next)) || (a.last ?? '').localeCompare(b.last ?? '');
}
