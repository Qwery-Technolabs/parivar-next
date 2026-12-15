import { House, MapPin, Navigation } from 'lucide-react';
import { schedulePlace } from '@/lib/mandal-host';

/**
 * A home on Google Maps (Directions) as a small light-blue square — nothing without a pin.
 * `pin`: 'lat,lng' | null; `label`: its tooltip / screen-reader name.
 */
export function HomeDirections({ pin, label, className = 'size-6' }) {
    if (!pin) return null;
    return (
        <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${pin}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            title={label}
            className={`inline-flex shrink-0 items-center justify-center rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 ${className}`}
        >
            <Navigation className="size-3.5" />
        </a>
    );
}

/** Where a schedule is held: house + the host's name with Directions to their home, or pin + the typed place. */
export default function SchedulePlace({ schedule, locale, t }) {
    const place = schedulePlace(schedule, locale);
    if (!place) return null;
    const Icon = schedule.host ? House : MapPin;
    return (
        <span className="inline-flex max-w-full items-center gap-1.5">
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{place}</span>
            <HomeDirections pin={schedule.host?.pin} label={t('mandal.directionsTo', { name: place })} />
        </span>
    );
}
