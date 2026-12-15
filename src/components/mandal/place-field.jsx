'use client';
import Link from 'next/link';
import { useState } from 'react';
import Combobox from '@/components/ui/combobox';
import { textInput } from '@/components/ui/field';
import { date } from '@/lib/format';
import { useT } from '@/lib/i18n/client';
import { byTurn } from '@/lib/mandal-host';

/**
 * Where a Mandal schedule is held: "Member's home" (the default — pick the host; whose turn it is comes first, each with
 * when they last hosted) or "Other place" (typed). Controlled: `value` { host_id, location }, `onChange(value)`.
 * Choosing one way empties the other. `hosts`: [{ id, full_name, full_name_local, last, next, pin? }] — `pin` is whether
 * their home is on the map (undefined = not known here, nothing said).
 */
export default function PlaceField({ hosts, value, onChange, error = null }) {
    const { t, locale } = useT();
    // A place typed earlier (no host) opens as typed; everything else starts with the members.
    const [other, setOther] = useState(!value.host_id && Boolean(value.location));
    const name = (h) => (locale !== 'en' && h.full_name_local) || h.full_name;
    const chosen = hosts.find((h) => String(h.id) === String(value.host_id)) ?? null;
    const when = (h) =>
        [
            h.last ? t('mandal.host.last', { date: date(h.last, locale) }) : t('mandal.host.never'),
            h.next ? t('mandal.host.planned', { date: date(h.next, locale) }) : null,
        ]
            .filter(Boolean)
            .join(' · ');
    const search = async (q) => {
        const needle = q.trim().toLowerCase();
        return [...hosts]
            .sort((a, b) => byTurn(a, b) || name(a).localeCompare(name(b), locale))
            .filter((h) => !needle || h.full_name.toLowerCase().includes(needle) || (h.full_name_local ?? '').includes(needle))
            .map((h) => ({ value: String(h.id), label: name(h), hint: when(h) }));
    };
    const pick = (toOther) => {
        if (toOther === other) return;
        setOther(toOther);
        onChange({ host_id: '', location: '' });
    };

    return (
        <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-ink-gray">{t('fundraise.place')}</p>
                <div role="radiogroup" aria-label={t('fundraise.place')} className="inline-flex rounded-md bg-surface-bggray/70 p-0.5">
                    {[false, true].map((v) => (
                        <button
                            key={String(v)}
                            type="button"
                            role="radio"
                            aria-checked={other === v}
                            onClick={() => pick(v)}
                            className={`h-7 rounded px-2.5 text-xs font-medium ${other === v ? 'seg-active shadow-sm' : 'text-ink-gray hover:text-primary'}`}
                        >
                            {t(v ? 'mandal.host.otherPlace' : 'mandal.host.memberHome')}
                        </button>
                    ))}
                </div>
            </div>
            {other ? (
                <input
                    maxLength={200}
                    value={value.location}
                    onChange={(e) => onChange({ host_id: '', location: e.target.value })}
                    placeholder={t('mandal.host.otherHint')}
                    aria-label={t('mandal.host.otherPlace')}
                    className={`${textInput(Boolean(error))} w-full`}
                />
            ) : (
                <Combobox
                    value={String(value.host_id ?? '')}
                    valueLabel={chosen ? name(chosen) : ''}
                    onSelect={(opt) => {
                        const h = opt && hosts.find((x) => String(x.id) === opt.value);
                        onChange(h ? { host_id: String(h.id), location: h.full_name } : { host_id: '', location: '' });
                    }}
                    fetchOptions={search}
                    placeholder={t('mandal.host.choose')}
                    hasError={Boolean(error)}
                    emptyText={t('mandal.searchNone')}
                />
            )}
            {error ? (
                <p className="mt-1 text-xs font-medium text-destructive">{error}</p>
            ) : (
                chosen && (
                    <p className="mt-1 text-xs text-ink-gray">
                        {when(chosen)}
                        {/* No home on the map: members would get no Directions — say where to set it. */}
                        {chosen.pin === false && (
                            <>
                                {' · '}
                                <span className="text-amber-800">{t('mandal.host.noPin')}</span>{' '}
                                <Link href={`/members/${chosen.id}`} target="_blank" className="font-medium text-primary underline">
                                    {t('mandal.viewProfile')}
                                </Link>
                            </>
                        )}
                    </p>
                )
            )}
        </div>
    );
}
