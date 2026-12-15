import 'server-only';
import { cache } from 'react';
import { fundraisePermissions } from './access';
import { getMeta, inList, query } from './db';
import { listContributions, listExpenses } from './fundraise';
import { date as formatDate } from './format';
import { latestSchedule } from './mandal-filters';

// Mandal (savings circle) — a fundraise of kind 'mandal' inside a group. Its members
// (fundraise_subscribers) pay a fixed amount at its meetings (the fundraise's own meetings).
// Per meeting (events_listmeta): collect '1' | '0' (default '1') and installment (default: the
// Mandal's, fundraise_campaignsmeta.installment). Per meeting and member
// (fundraise_mandal_marks): present, paid, and the fundraise_contributions row of that payment —
// so totals, the ledger and print include Mandal money. Dues = installments of the collecting
// meetings held since they joined − what they paid; missed = absent marks since they last came.

/**
 * May `user` run this Mandal (add / remove members, mark attendance and payments)? Admins and
 * sub-admins (app-level, the fundraise's admins, admins / sub-admins of its groups) and its
 * Treasurer and Collector — not plain members.
 */
export async function canRunMandal(user, campaign) {
    if (!user || !campaign) return false;
    const perms = await fundraisePermissions(user, campaign);
    // Its own people only — app admins / sub-admins, its team admins, treasurers and collectors. A group
    // admin / sub-admin with no role in the Mandal only views it (no + Contribution, sheet Edit, members, schedules).
    return perms.manage || perms.teamRoles.includes('treasurer') || perms.teamRoles.includes('collector');
}

/**
 * The Mandal's schedules (its meetings — one per Mandal day, "21 Oct 2026 - Mandal"), newest first, with whether money is collected and how much, and who it is
 * for: everyone (audience 'all', or older meetings without one) or the chosen members (`invited`),
 * archived (money in, closed: no more changes), who holds its money (`holder`) and whose home it is at (`host`, with
 * `pin` 'lat,lng' when that home is on the map; null = another place, in `location`).
 */
export async function mandalMeetings(campaignId, defaultInstallment) {
    // Four lookups side by side, each found by the Mandal (not by the schedule ids) — one round trip
    // to the database instead of four in a row.
    const ofMandal = `JOIN events_list e ON e.id = m.event_id AND e.event_type = 'meeting' AND e.campaign_id = :campaignId`;
    const [rows, metaRows, personRows, att] = await Promise.all([
        query(
            `SELECT id, title, title_local, start_date, start_time, location FROM events_list
              WHERE event_type = 'meeting' AND campaign_id = :campaignId ORDER BY start_date DESC, start_time DESC LIMIT 100`,
            { campaignId },
        ),
        query(
            `SELECT m.event_id, m.meta_key, m.meta_value FROM events_listmeta m ${ofMandal}
              WHERE m.meta_key IN ('collect', 'installment', 'audience', 'archived', 'held_by', 'handed_over')`,
            { campaignId },
        ),
        // Who keeps the money collected at each schedule (events_listmeta held_by = a user id), and who hosts it (host_id).
        query(
            `SELECT m.event_id, m.meta_key, u.id, u.full_name, u.full_name_local, la.meta_value AS lat, ln.meta_value AS lng
               FROM events_listmeta m ${ofMandal}
               JOIN users_list u ON u.id = CAST(m.meta_value AS UNSIGNED)
               LEFT JOIN users_listmeta la ON la.user_id = u.id AND la.meta_key = 'home_lat' AND la.meta_value <> ''
               LEFT JOIN users_listmeta ln ON ln.user_id = u.id AND ln.meta_key = 'home_lng' AND ln.meta_value <> ''
              WHERE m.meta_key IN ('held_by', 'host_id')`,
            { campaignId },
        ),
        // The chosen people of "selected" schedules.
        query(
            `SELECT a.event_id, a.user_id FROM events_attendees a
               JOIN events_listmeta m ON m.event_id = a.event_id AND m.meta_key = 'audience' AND m.meta_value = 'selected' ${ofMandal}`,
            { campaignId },
        ),
    ]);
    const meta = {};
    for (const r of metaRows) (meta[r.event_id] ??= {})[r.meta_key] = r.meta_value;
    const person = (h) => ({ id: h.id, full_name: h.full_name, full_name_local: h.full_name_local });
    const holders = new Map(personRows.filter((h) => h.meta_key === 'held_by').map((h) => [h.event_id, person(h)]));
    const hosts = new Map(personRows.filter((h) => h.meta_key === 'host_id').map((h) => [h.event_id, { ...person(h), pin: pinOf(h) }]));
    return rows.map((r) => ({
        ...r,
        everyone: meta[r.id]?.audience !== 'selected',
        archived: meta[r.id]?.archived === '1',
        holder: holders.get(r.id) ?? null,
        host: hosts.get(r.id) ?? null,
        // Its money has been handed to the treasurer (set on the schedule; applies to all its payments).
        handedOver: meta[r.id]?.handed_over === '1',
        invited: att.filter((a) => a.event_id === r.id).map((a) => a.user_id),
        collect: (meta[r.id]?.collect ?? '1') === '1',
        installment: Number(meta[r.id]?.installment ?? defaultInstallment ?? 0) || 0,
    }));
}

/** 'lat,lng' of a home pin (users_listmeta home_lat / home_lng), or null. */
const pinOf = (r) => (r.lat && r.lng && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng)) ? `${Number(r.lat)},${Number(r.lng)}` : null);

/**
 * Members with what they owe and how long they have been away.
 * @returns {Promise<Array<{ id, full_name, full_name_local, phone, joined, due: number, paid: number, missed: number, missedTotal: number, daysAway: number|null, lastPresent: string|null, pin: string|null }>>}
 */
export async function mandalMembers(campaignId, meetings, today) {
    const [members, marks] = await Promise.all([
        query(
            `SELECT u.id, u.full_name, u.full_name_local, u.middle_name, u.middle_name_local, u.gender, u.phone, DATE(s.created_at) AS joined,
                    la.meta_value AS lat, ln.meta_value AS lng
               FROM fundraise_subscribers s JOIN users_list u ON u.id = s.user_id
               LEFT JOIN users_listmeta la ON la.user_id = u.id AND la.meta_key = 'home_lat' AND la.meta_value <> ''
               LEFT JOIN users_listmeta ln ON ln.user_id = u.id AND ln.meta_key = 'home_lng' AND ln.meta_value <> ''
              WHERE s.campaign_id = :campaignId ORDER BY u.full_name`,
            { campaignId },
        ),
        query('SELECT event_id, user_id, present, paid FROM fundraise_mandal_marks WHERE campaign_id = :campaignId', { campaignId }),
    ]);
    if (!members.length) return [];
    const held = meetings.filter((m) => m.start_date <= today).sort((a, b) => a.start_date.localeCompare(b.start_date));
    const day = (d) => Math.round((Date.parse(today) - Date.parse(d)) / 86400000);
    return members.map((m) => {
        const mine = new Map(marks.filter((x) => x.user_id === m.id).map((x) => [x.event_id, x]));
        // Count from the meeting they joined at (or the first meeting, if they joined before it) —
        // only meetings they were asked to (everyone, or chosen), or ones they were marked at.
        const theirs = held.filter((e) => (e.start_date >= m.joined && isFor(e, m.id)) || mine.has(e.id));
        const owed = theirs.filter((e) => e.collect).reduce((s, e) => s + e.installment, 0);
        const paid = [...mine.values()].reduce((s, x) => s + Number(x.paid || 0), 0);
        // Missed in a row: their meetings since the last one they came to. Nothing recorded = absent.
        let missed = 0;
        let lastPresent = null;
        for (const e of [...theirs].reverse()) {
            if (mine.get(e.id)?.present) {
                lastPresent = e.start_date;
                break;
            }
            missed++;
        }
        return {
            ...m,
            due: Math.max(0, Math.round((owed - paid) * 100) / 100),
            paid,
            missed,
            // All the meetings they did not come to, in a row or not.
            missedTotal: theirs.filter((e) => !mine.get(e.id)?.present).length,
            lastPresent,
            pin: pinOf(m),
            daysAway: missed ? day(lastPresent ?? theirs[0]?.start_date ?? m.joined) : null,
        };
    });
}

/**
 * Who came to each schedule, for the Meetings tab: eventId → { archived, people: [{ id, full_name,
 * full_name_local, present: true | false | null (not marked) }] } — the members it is for, plus anyone marked there.
 */
export async function mandalAttendance(campaignId, meetings) {
    const [members, marks] = await Promise.all([
        query(
            `SELECT u.id, u.full_name, u.full_name_local FROM fundraise_subscribers s JOIN users_list u ON u.id = s.user_id
              WHERE s.campaign_id = :campaignId ORDER BY u.full_name`,
            { campaignId },
        ),
        query('SELECT event_id, user_id, present FROM fundraise_mandal_marks WHERE campaign_id = :campaignId', { campaignId }),
    ]);
    const mark = new Map(marks.map((x) => [`${x.event_id}:${x.user_id}`, Boolean(x.present)]));
    return Object.fromEntries(
        meetings.map((e) => [
            e.id,
            {
                archived: Boolean(e.archived),
                people: members
                    .filter((m) => isFor(e, m.id) || mark.has(`${e.id}:${m.id}`))
                    .map((m) => ({ ...m, present: mark.has(`${e.id}:${m.id}`) ? mark.get(`${e.id}:${m.id}`) : null })),
            },
        ]),
    );
}

/** The Meetings tab's attendance line per schedule: { archived, came, absent, total } — the list loads on open. */
export async function mandalAttendanceCounts(campaignId, meetings) {
    const full = await mandalAttendance(campaignId, meetings);
    return Object.fromEntries(
        Object.entries(full).map(([id, a]) => [
            id,
            {
                archived: a.archived,
                came: a.people.filter((p) => p.present === true).length,
                absent: a.people.filter((p) => p.present === false).length,
                total: a.people.length,
            },
        ]),
    );
}

/** Is this meeting for this member: everyone's, or they were chosen? */
export function isFor(meeting, userId) {
    return meeting.everyone || meeting.invited.includes(userId);
}

/** Marks of one meeting: user_id → { present, paid }. */
export async function meetingMarks(eventId) {
    const rows = await query('SELECT user_id, present, paid FROM fundraise_mandal_marks WHERE event_id = :eventId', { eventId });
    return Object.fromEntries(
        rows.map((r) => [
            r.user_id,
            {
                present: Boolean(r.present),
                paid: r.paid == null ? null : Number(r.paid),
            },
        ]),
    );
}

/** Pending for each member BEFORE this meeting (what they still owe from earlier ones). */
export function pendingBefore(members, meetings, marksByMeeting, eventId) {
    const target = meetings.find((m) => m.id === eventId);
    if (!target) return {};
    const earlier = meetings.filter((m) => m.collect && m.start_date < target.start_date);
    const out = {};
    for (const mem of members) {
        const owed = earlier
            .filter((e) => (e.start_date >= mem.joined && isFor(e, mem.id)) || marksByMeeting[e.id]?.[mem.id])
            .reduce((s, e) => s + e.installment, 0);
        const paid = earlier.reduce((s, e) => s + Number(marksByMeeting[e.id]?.[mem.id]?.paid || 0), 0);
        out[mem.id] = Math.max(0, Math.round((owed - paid) * 100) / 100);
    }
    return out;
}

/**
 * What one member still owes, schedule by schedule, oldest first: everything they paid at these
 * schedules clears the oldest dues first (a missed month paid later is no longer pending).
 * `before` (a date): only schedules before it — the sheet of that meeting; else `upTo` (today): held ones.
 * @returns {Array<{ id: number, date: string, amount: number }>}
 */
export function unpaidBySchedule(member, meetings, marksByMeeting, { before = null, upTo = null } = {}) {
    const theirs = meetings
        .filter((e) => (before ? e.start_date < before : !upTo || e.start_date <= upTo))
        .filter((e) => e.collect && ((e.start_date >= member.joined && isFor(e, member.id)) || marksByMeeting[e.id]?.[member.id]))
        .sort((a, b) => a.start_date.localeCompare(b.start_date));
    let paid = theirs.reduce((s, e) => s + Number(marksByMeeting[e.id]?.[member.id]?.paid || 0), 0);
    const out = [];
    for (const e of theirs) {
        const take = Math.min(paid, e.installment);
        paid -= take;
        const left = Math.round((e.installment - take) * 100) / 100;
        if (left > 0) out.push({ id: e.id, date: e.start_date, amount: left });
    }
    return out;
}

/** All marks of a Mandal, by meeting: eventId → userId → { present, paid, mode } (mode of the payment's contribution). */
export async function allMarks(campaignId) {
    const rows = await query(
        `SELECT m.event_id, m.user_id, m.present, m.paid, fc.mode
           FROM fundraise_mandal_marks m LEFT JOIN fundraise_contributions fc ON fc.id = m.contribution_id AND fc.deleted_at IS NULL
          WHERE m.campaign_id = :campaignId`,
        { campaignId },
    );
    const out = {};
    for (const r of rows)
        (out[r.event_id] ??= {})[r.user_id] = {
            present: Boolean(r.present),
            paid: r.paid == null ? null : Number(r.paid),
            mode: r.mode ?? null,
        };
    return out;
}

/**
 * Who a Mandal is for (meta members_mode): 'all' = everyone in its group — also people who join the
 * group later — or 'selected' = the chosen people (the default for older Mandals).
 * Adds group members who are not in yet; runs before the Mandal's members are read.
 */
export async function syncMandalMembers(campaign) {
    if (campaign?.kind !== 'mandal' || !campaign.group_id) return;
    const mode = campaign.meta?.members_mode ?? (await getMeta('fundraise_campaigns', campaign.id)).members_mode;
    if (mode !== 'all') return;
    await addGroupPeople(campaign.id, campaign.group_id);
}

// Once per request (the page, its Savings tab and the meetings list all ask).
const addGroupPeople = cache(async (c, g) => {
    await query(
        `INSERT IGNORE INTO fundraise_subscribers (campaign_id, user_id, added_by)
         SELECT :c, gm.user_id, NULL FROM admin_group_members gm WHERE gm.group_id = :g`,
        { c, g },
    );
});

/** mandalMeetings, once per request for pages (the header total, the tab and the meetings list share it). */
export const mandalMeetingsOnce = cache((campaignId, installment) => mandalMeetings(campaignId, installment));

/**
 * Each schedule's sheet for the printout / public page: [{ e, sheet, forThem }] — the schedule, its marks
 * (user → { present, paid, mode }) and the members it is for (plus anyone marked there). Optional
 * `from` / `to` (YYYY-MM-DD) keep schedules dated in that range. Everything loads at once.
 */
export async function mandalSheets(campaign, today, { from = '', to = '' } = {}) {
    const installment = Number(campaign.meta?.installment) || 0;
    const [meetings, marks, members] = await Promise.all([
        mandalMeetingsOnce(campaign.id, installment),
        allMarks(campaign.id),
        mandalMembersOnce(campaign.id, installment, today),
    ]);
    return meetings
        .filter((e) => (!from || e.start_date >= from) && (!to || e.start_date <= to))
        .map((e) => {
            const sheet = marks[e.id] ?? {};
            return { e, sheet, forThem: members.filter((mem) => isFor(e, mem.id) || sheet[mem.id]) };
        });
}

/** mandalMembers over mandalMeetingsOnce, once per request (after syncMandalMembers). */
export const mandalMembersOnce = cache(async (campaignId, installment, today) =>
    mandalMembers(campaignId, await mandalMeetingsOnce(campaignId, installment), today),
);

/** For the Mandal form: the group's people (+ anyone already in it) and who is in it now. */
export async function mandalChoice(groupId, campaignId = null) {
    const [rows, memberIds] = await Promise.all([
        query(
            `SELECT u.id, u.full_name, u.full_name_local FROM users_list u
              WHERE u.status = 'active' AND (u.id IN (SELECT user_id FROM admin_group_members WHERE group_id = :g)
                 OR u.id IN (SELECT user_id FROM fundraise_subscribers WHERE campaign_id = :c))
              ORDER BY u.full_name`,
            { g: groupId ?? 0, c: campaignId ?? 0 },
        ),
        campaignId ? subscriberIds(campaignId) : null,
    ]);
    return { people: rows, memberIds };
}

/** Ids of members, for pickers. */
export async function subscriberIds(campaignId) {
    const l = inList([campaignId], 's');
    return (await query(`SELECT user_id FROM fundraise_subscribers WHERE campaign_id IN (${l.sql})`, l.params)).map((r) => r.user_id);
}

/**
 * The public ledger of a Mandal (the /p/[token] page and its print): its schedules for the filter,
 * and the received income + expenses — all, ONE schedule (`schedule` = events_list id: that day's
 * sheet payments + expenses named for it), or a date range (`from` / `to`, YYYY-MM-DD, either end
 * open). Newest first; the page groups them by date.
 */
export async function mandalLedger(campaignId, { ids = [], latest = false, from = '', to = '' } = {}, today = '') {
    const [schedules, incomeAll, expenseAll] = await Promise.all([
        query("SELECT id, start_date, location FROM events_list WHERE campaign_id = :c AND event_type = 'meeting' ORDER BY start_date DESC, id DESC", {
            c: campaignId,
        }),
        listContributions(campaignId),
        listExpenses(campaignId),
    ]);
    const received = incomeAll.filter((r) => r.mode !== 'unpaid');
    const day = (v) => String(v ?? '').slice(0, 10);
    // Chosen schedules: those asked for, or (`latest` — the public link's default) the latest one held.
    const chosen = ids.length ? schedules.filter((s) => ids.includes(s.id)) : latest ? [latestSchedule(schedules, today)].filter(Boolean) : [];
    if (chosen.length) {
        const set = new Set(chosen.map((s) => s.id));
        return {
            schedules,
            ids: [...set],
            schedule: set.size === 1 ? chosen[0].id : null,
            incomes: received.filter((r) => set.has(r.event_id)),
            expenses: expenseAll.filter((x) => set.has(x.event_id)),
        };
    }
    const inRange = (d) => (!from || day(d) >= from) && (!to || day(d) <= to);
    return {
        schedules,
        ids: [],
        schedule: null,
        incomes: received.filter((r) => inRange(r.paid_on)),
        expenses: expenseAll.filter((x) => inRange(x.spent_on)),
    };
}

/**
 * The statement tables of a filtered Mandal ledger (public page / its print): contributions and
 * expenses as filtered, "by contributor" rebuilt from them (anonymous gifts folded into one row,
 * as on any public page), and the campaign with collected / spent of THIS selection.
 */
export function mandalStatement(campaign, ledger) {
    const byKey = new Map();
    for (const r of ledger.incomes) {
        const k = r.is_anonymous ? 'anon' : r.user_id ? `u${r.user_id}` : `n${r.donor_name}`;
        const c = byKey.get(k) ?? {
            k,
            donor_name: r.donor_name,
            donor_name_local: r.is_anonymous ? null : (r.donor_name_local ?? null),
            user_id: r.user_id,
            is_anonymous: r.is_anonymous,
            total: 0,
            paid_entries: 0,
            entries: 0,
        };
        c.total += Number(r.amount);
        c.paid_entries += 1;
        c.entries += 1;
        byKey.set(k, c);
    }
    const contributors = [...byKey.values()].sort((a, b) => b.total - a.total || String(a.donor_name).localeCompare(String(b.donor_name)));
    const collected = ledger.incomes.reduce((s, r) => s + Number(r.amount), 0);
    const spent = ledger.expenses.reduce((s, x) => s + Number(x.amount), 0);
    return {
        contributors,
        contributions: ledger.incomes,
        expenses: ledger.expenses,
        shownCampaign: { ...campaign, collected, spent },
    };
}

/** The filter in words, for the printout's sub-title: a schedule, a date range, or '' for all. */
export function mandalPeriod(ledger, filters, t, locale) {
    const chosen = filters.schedule ? ledger.schedules.find((s) => s.id === filters.schedule) : null;
    if (chosen) return `${formatDate(chosen.start_date, locale)} - ${t('mandal.word')}`;
    if (filters.from || filters.to) return `${filters.from ? formatDate(filters.from, locale) : '…'} – ${filters.to ? formatDate(filters.to, locale) : '…'}`;
    return '';
}
