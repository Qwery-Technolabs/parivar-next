'use client';
import { House } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { addMandalMember } from '@/app/actions/mandal';
import { Card } from '@/components/shell/page-header';
import { selectInput } from '@/components/ui/field';
import { date, money } from '@/lib/format';
import { useT } from '@/lib/i18n/client';
import { byTurn } from '@/lib/mandal-host';
import MandalAddMember from './mandal-add-member';
import MandalMemberMenu from './member-menu';
import PendingList from './pending-list';
import { HomeDirections } from './schedule-place';

const SORTS = ['name', 'name_desc', 'father', 'father_desc', 'missed', 'missed_least', 'turn', 'hosted', 'due', 'due_least'];

/**
 * About → Members of a Mandal: what each one owes, meetings missed, when the Mandal was last at their home, Directions
 * there — with a sort in the header (in the browser, no reload). Fixed height, scrolls inside.
 * `members` (by name, in the reader's language): [{ id, full_name(_local), middle_name(_local), due, missed, missedTotal, daysAway, lastPresent, unpaid, pin,
 * last, next, times, canRemove }]; `canAdd`: the "+ Add a member" button (who runs it) — drawn here, not passed in
 * as an element from the server (React then warns about a missing key).
 */
export default function MandalMembers({ campaignId, members, canAdd = false }) {
    const { t, locale } = useT();
    const [sort, setSort] = useState('name');
    const name = (m) => (locale !== 'en' && m.full_name_local) || m.full_name;

    const sorted = useMemo(() => {
        const text = new Intl.Collator(locale === 'gu' ? ['gu', 'en'] : 'en', { sensitivity: 'base' }).compare;
        const label = (m, f) => (locale !== 'en' && m[`${f}_local`]) || m[f] || '';
        // A–Z is the order they come in (sorted on the server, so the first paint never differs from it).
        const at = new Map(members.map((m, i) => [m.id, i]));
        const byName = (a, b) => at.get(a.id) - at.get(b.id);
        // Without a father's name: last, whichever way it is sorted.
        const byFather = (dir) => (a, b) => {
            const [x, y] = [label(a, 'middle_name'), label(b, 'middle_name')];
            return Number(!x) - Number(!y) || dir * text(x, y);
        };
        const order = {
            name: () => 0,
            name_desc: (a, b) => byName(b, a),
            father: byFather(1),
            father_desc: byFather(-1),
            missed: (a, b) => b.missed - a.missed || b.missedTotal - a.missedTotal,
            missed_least: (a, b) => a.missed - b.missed || a.missedTotal - b.missedTotal,
            turn: byTurn,
            hosted: (a, b) => (b.last ?? '').localeCompare(a.last ?? ''),
            due: (a, b) => b.due - a.due,
            due_least: (a, b) => a.due - b.due,
        }[sort];
        return [...members].sort((a, b) => order(a, b) || byName(a, b));
    }, [members, sort, locale]);

    return (
        <Card
            title={t('mandal.members')}
            bodyClass="max-h-[26rem] overflow-y-auto"
            actions={
                <div className="flex min-w-0 items-center gap-2">
                    {members.length > 1 && (
                        <select
                            value={sort}
                            onChange={(e) => setSort(e.target.value)}
                            aria-label={t('members.sortBy')}
                            title={t('members.sortBy')}
                            className={`${selectInput(false, 'h-8')} max-w-44 min-w-0`}
                        >
                            {SORTS.map((k) => (
                                <option key={k} value={k}>
                                    {t(`mandal.memberSorts.${k}`)}
                                </option>
                            ))}
                        </select>
                    )}
                    {canAdd && <MandalAddMember campaignId={campaignId} action={addMandalMember} exclude={members.map((m) => m.id)} />}
                </div>
            }
        >
            {members.length === 0 ? (
                <p className="px-4 py-5 text-sm text-ink-gray">{t('mandal.noMembers')}</p>
            ) : (
                <ul className="divide-y divide-surface-border">
                    {sorted.map((m) => (
                        <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                            <div className="min-w-0 flex-1">
                                <Link href={`/members/${m.id}`} className="font-medium text-primary hover:underline">
                                    {name(m)}
                                </Link>
                                <p className="text-xs text-ink-gray tabular-nums">
                                    {m.due > 0 ? (
                                        <span className="font-semibold text-destructive">{t('mandal.pending', { amount: money(m.due) })}</span>
                                    ) : (
                                        t('mandal.upToDate')
                                    )}
                                    {m.missed > 0 && (
                                        <>
                                            {' · '}
                                            <span className="text-amber-800">
                                                {t('mandal.missed', { count: m.missed })}
                                                {' · '}
                                                {m.lastPresent ? t('mandal.lastCame', { count: m.daysAway ?? 0 }) : t('mandal.neverCame')}
                                            </span>
                                        </>
                                    )}
                                </p>
                                {/* The Mandal at their home; "Not hosted yet" only while sorting by whose turn it is. */}
                                {(m.last || m.next || sort === 'turn') && (
                                    <p className="flex items-start gap-1 text-xs text-ink-gray tabular-nums">
                                        <House className="mt-0.5 size-3 shrink-0" aria-hidden />
                                        <span>
                                            {[
                                                m.last ? t('mandal.host.lastAtHome', { date: date(m.last, locale) }) : m.next ? null : t('mandal.host.never'),
                                                m.times > 1 ? t('mandal.host.times', { count: m.times }) : null,
                                                m.next ? t('mandal.host.nextAtHome', { date: date(m.next, locale) }) : null,
                                            ]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </span>
                                    </p>
                                )}
                                <PendingList items={m.unpaid} />
                            </div>
                            <HomeDirections pin={m.pin} label={t('mandal.directionsTo', { name: name(m) })} className="size-8" />
                            {/* ⋮: View profile; Remove (who runs it, added-by-phone members only). */}
                            <MandalMemberMenu campaignId={campaignId} member={{ id: m.id, name: name(m) }} canRemove={m.canRemove} />
                        </li>
                    ))}
                </ul>
            )}
        </Card>
    );
}
