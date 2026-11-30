import { useMemo, useState } from 'react';
import { format, parseISO, differenceInCalendarDays } from 'date-fns';
import {
  IconAlertTriangle, IconCalendarEvent, IconHourglass, IconHeartHandshake, IconUsersGroup,
  IconCash, IconUserPlus, IconChevronRight,
} from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import { flowActionFor } from '@/config/plan';
import type { EnrichedBeitraege } from '@/types/enriched';
import { extractRecordId } from '@/services/livingAppsService';
import { formatDate, formatCurrency, lookupKey } from '@/lib/formatters';
import { tx, appLabel } from '@/i18n';
import { useClock, gruss, namen } from '@/lib/polish';
import { DashboardGrid } from '@/components/DashboardGrid';
import { HeroBanner } from '@/components/HeroBanner';
import { WorkList } from '@/components/WorkList';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { ChartWidget, type ChartRow } from '@/components/widgets/ChartWidget';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import type { EnrichedMitglieder } from '@/types/enriched';

type StatusFilter = 'offen' | 'gemahnt' | 'ueberfaellig' | 'bezahlt' | null;

const goFlow = (slug: string) => () => { window.location.hash = `/intents/${slug}`; };

// Primary surface is a hand-built Beiträge list: KanbanWidget was rejected because
// status changes belong to the Zahlung/Mahn flows (no drag-write possible) and a
// 400-row year list needs year + status filtering, which a board has no slot for.
export default function DashboardOverview({ data }: { data: DashboardData }) {
  const { fetchAll: _fetchAll } = data;
  const crud = useEntityCrud(data, {
    footer: (top) => {
      if (top.type !== 'beitraege') return undefined;
      return advance(top.record as EnrichedBeitraege);
    },
  });
  const enrichedMitglieder = crud.enriched.mitglieder;
  const enrichedBeitraege = crud.enriched.beitraege;
  const enrichedVeranstaltungen = crud.enriched.veranstaltungen;
  const enrichedAnmeldungen = crud.enriched.anmeldungen;
  const enrichedHelferschichten = crud.enriched.helferschichten;

  const clock = useClock();
  const today = format(clock, 'yyyy-MM-dd');
  const nowKey = format(clock, "yyyy-MM-dd'T'HH:mm");

  const [statusFilter, setStatusFilter] = useState<StatusFilter>(null);
  const [year, setYear] = useState<string>('all');
  const [showAll, setShowAll] = useState(false);

  const isUnpaid = (b: EnrichedBeitraege) => {
    const k = lookupKey(b.fields.status);
    return k === 'offen' || k === 'gemahnt';
  };
  const isOverdue = (b: EnrichedBeitraege) =>
    isUnpaid(b) && !!b.fields.faellig_am && b.fields.faellig_am.slice(0, 10) < today;

  // ONE shared advance helper: hero, list rows and overlay footer all use it.
  function advance(b: EnrichedBeitraege): { label: string; onClick: () => void } | undefined {
    const k = lookupKey(b.fields.status);
    if (k === 'offen' && isOverdue(b)) {
      const go = flowActionFor('beitraege', 'status', b.record_id, 'gemahnt');
      if (go) return { label: tx('Mahnen'), onClick: go };
    }
    if (k === 'offen' || k === 'gemahnt') {
      const go = flowActionFor('beitraege', 'status', b.record_id, 'bezahlt');
      if (go) return { label: tx('Zahlung verbuchen'), onClick: go };
    }
    return undefined;
  }

  const overdue = useMemo(
    () => enrichedBeitraege.filter(isOverdue).sort((a, b) => (a.fields.faellig_am ?? '').localeCompare(b.fields.faellig_am ?? '')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enrichedBeitraege, today],
  );
  const offenCount = enrichedBeitraege.filter(b => lookupKey(b.fields.status) === 'offen').length;
  const gemahntCount = enrichedBeitraege.filter(b => lookupKey(b.fields.status) === 'gemahnt').length;
  const bezahltCount = enrichedBeitraege.filter(b => lookupKey(b.fields.status) === 'bezahlt').length;

  const years = useMemo(
    () => Array.from(new Set(enrichedBeitraege.map(b => b.fields.jahr).filter((y): y is number => typeof y === 'number'))).sort((a, b) => b - a),
    [enrichedBeitraege],
  );

  const visibleBeitraege = useMemo(() => {
    const rows = enrichedBeitraege.filter(b => {
      if (year !== 'all' && String(b.fields.jahr) !== year) return false;
      if (statusFilter === 'ueberfaellig') return isOverdue(b);
      if (statusFilter) return lookupKey(b.fields.status) === statusFilter;
      return true;
    });
    // unpaid first, oldest due date first
    return rows.sort((a, b) => {
      const ua = isUnpaid(a) ? 0 : 1;
      const ub = isUnpaid(b) ? 0 : 1;
      if (ua !== ub) return ua - ub;
      return (a.fields.faellig_am ?? '').localeCompare(b.fields.faellig_am ?? '');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrichedBeitraege, year, statusFilter, today]);
  const openSum = visibleBeitraege.filter(isUnpaid).reduce((s, b) => s + (b.fields.betrag ?? 0), 0);

  // Events: free places
  const takenFor = (eventId: string) =>
    enrichedAnmeldungen
      .filter(a => extractRecordId(a.fields.veranstaltung) === eventId && ['angemeldet', 'teilgenommen'].includes(lookupKey(a.fields.status) ?? ''))
      .reduce((s, a) => s + (a.fields.anzahl_personen ?? 1), 0);

  const openEvents = useMemo(
    () => enrichedVeranstaltungen
      .filter(v => lookupKey(v.fields.status) === 'offen_fuer_anmeldung')
      .sort((a, b) => (a.fields.datum ?? '').localeCompare(b.fields.datum ?? '')),
    [enrichedVeranstaltungen],
  );

  const waitlist = useMemo(
    () => enrichedAnmeldungen
      .filter(a => lookupKey(a.fields.status) === 'warteliste')
      .sort((a, b) => (a.fields.angemeldet_am ?? '').localeCompare(b.fields.angemeldet_am ?? '')),
    [enrichedAnmeldungen],
  );

  const understaffed = useMemo(
    () => enrichedHelferschichten
      .filter(s => (s.fields.helfer?.length ?? 0) < (s.fields.benoetigte_helfer ?? 0) && (s.fields.ende ?? s.fields.beginn ?? '') >= nowKey)
      .sort((a, b) => (a.fields.beginn ?? '').localeCompare(b.fields.beginn ?? '')),
    [enrichedHelferschichten, nowKey],
  );

  const chartRows = useMemo<ChartRow<EnrichedMitglieder>[]>(
    () => enrichedMitglieder
      .filter(m => lookupKey(m.fields.status) !== 'ausgetreten')
      .map(m => ({ id: `mitglieder:${m.record_id}`, data: m })),
    [enrichedMitglieder],
  );

  const toggle = (f: Exclude<StatusFilter, null>) => setStatusFilter(cur => (cur === f ? null : f));

  const isEmpty = data.mitglieder.length === 0 && data.beitraege.length === 0;

  const nextEvent = openEvents[0];
  let sentence: string;
  if (overdue.length > 0) {
    const names = namen(overdue.map(b => b.mitgliedName));
    sentence = overdue.length === 1
      ? tx`${names} hat einen überfälligen Beitrag.`
      : tx`${names} haben überfällige Beiträge.`;
  } else if (nextEvent) {
    const title = nextEvent.fields.titel ?? '';
    const when = formatDate(nextEvent.fields.datum);
    sentence = tx`Alle Beiträge im Plan — als Nächstes: ${title} am ${when}.`;
  } else {
    sentence = tx`Alle Beiträge sind im Plan.`;
  }

  const heroAdvance = overdue.length > 0 ? overdue.map(advance).find(Boolean) : undefined;

  const shown = showAll ? visibleBeitraege : visibleBeitraege.slice(0, 10);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">
            {isEmpty ? tx('Richte deinen Verein ein') : gruss(clock)}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isEmpty ? tx('Lege zuerst Abteilungen und Mitglieder an.') : sentence}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <a href="#/intents/jahresbeitraege-erzeugen"><IconCash size={16} className="shrink-0" />{tx('Jahresbeiträge erzeugen')}</a>
          </Button>
          <Button asChild size="sm" variant="outline">
            <a href="#/intents/zahlung-verbuchen">{tx('Zahlung verbuchen')}</a>
          </Button>
          <Button asChild size="sm" variant="outline">
            <a href="#/intents/veranstaltung-anlegen"><IconCalendarEvent size={16} className="shrink-0" />{tx('Veranstaltung anlegen')}</a>
          </Button>
          <Button asChild size="sm" variant="outline">
            <a href="#/intents/helferschicht-planen"><IconHeartHandshake size={16} className="shrink-0" />{tx('Helferschicht planen')}</a>
          </Button>
          {crud.mitglieder.canWrite && (
            <Button size="sm" onClick={() => crud.mitglieder.openCreate({})}>
              <IconUserPlus size={16} className="shrink-0" />{tx('Neues Mitglied')}
            </Button>
          )}
        </div>
      </div>

      <DashboardGrid
        variant="wide"
        hero={
          isEmpty ? (
            <HeroBanner
              tone="primary"
              icon={<IconUsersGroup size={48} />}
              action={{ label: tx('Erstes Mitglied aufnehmen'), onClick: () => crud.mitglieder.openCreate({}) }}
            >
              {tx('Noch keine Daten — nimm das erste Mitglied auf und erzeuge danach die Jahresbeiträge.')}
            </HeroBanner>
          ) : overdue.length > 0 ? (
            <HeroBanner
              icon={<IconAlertTriangle size={18} />}
              action={heroAdvance
                ? { label: heroAdvance.label, onClick: heroAdvance.onClick }
                : { label: tx('Beiträge mahnen'), onClick: goFlow('beitraege-mahnen') }}
            >
              <b>{namen(overdue.map(b => b.mitgliedName))}</b>{' '}
              {tx('überfällig — älteste Fälligkeit war am')} {formatDate(overdue[0].fields.faellig_am)}
              {' '}({formatCurrency(overdue.reduce((s, b) => s + (b.fields.betrag ?? 0), 0))})
            </HeroBanner>
          ) : undefined
        }
        kpis={
          isEmpty ? undefined : (
            <StatStrip>
              <StatStripItem
                title={tx('Offen')} value={offenCount}
                onClick={() => toggle('offen')} active={statusFilter === 'offen'}
              />
              <StatStripItem
                title={tx('Gemahnt')} value={gemahntCount}
                onClick={() => toggle('gemahnt')} active={statusFilter === 'gemahnt'}
              />
              <StatStripItem
                title={tx('Überfällig')} value={overdue.length}
                onClick={() => toggle('ueberfaellig')} active={statusFilter === 'ueberfaellig'}
              />
              <StatStripItem
                title={tx('Bezahlt')} value={`${bezahltCount} / ${enrichedBeitraege.length}`}
                onClick={() => toggle('bezahlt')} active={statusFilter === 'bezahlt'}
              />
            </StatStrip>
          )
        }
        primary={
          <section className="rounded-[27px] bg-card p-5 shadow-lg overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{appLabel('beitraege')}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {tx`Ausstehend in dieser Ansicht: ${formatCurrency(openSum)}`}
                </p>
              </div>
              <Select value={year} onValueChange={v => { setYear(v); setShowAll(false); }}>
                <SelectTrigger className="w-full sm:w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tx('Alle Jahre')}</SelectItem>
                  {years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {shown.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">
                {tx('Keine Beiträge für diese Auswahl.')}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {shown.map(b => {
                  const k = lookupKey(b.fields.status);
                  const late = isOverdue(b);
                  const days = late && b.fields.faellig_am ? differenceInCalendarDays(parseISO(today), parseISO(b.fields.faellig_am.slice(0, 10))) : 0;
                  const act = advance(b);
                  const statusClass = late
                    ? 'text-destructive'
                    : k === 'gemahnt' ? 'text-amber-600'
                    : k === 'bezahlt' ? 'text-emerald-600'
                    : 'text-foreground';
                  return (
                    <li key={b.record_id}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => crud.beitraege.openDetail(b)}
                        onKeyDown={e => { if (e.key === 'Enter') crud.beitraege.openDetail(b); }}
                        className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 py-3 text-left hover:bg-muted/50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{b.mitgliedName || '—'}</div>
                          <div className="text-xs text-muted-foreground">
                            <span className={`font-medium ${statusClass}`}>{b.fields.status?.label ?? '—'}</span>
                            {' · '}{b.fields.jahr}{' · '}{formatCurrency(b.fields.betrag)}
                            {' · '}{tx('fällig')} {formatDate(b.fields.faellig_am)}
                            {late && <span className="font-medium text-destructive">{' · '}{days === 1 ? tx('1 Tag überfällig') : tx`${days} Tage überfällig`}</span>}
                          </div>
                        </div>
                        {act ? (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={e => { e.stopPropagation(); act.onClick(); }}
                            onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); act.onClick(); } }}
                            className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                          >
                            {act.label}
                          </span>
                        ) : (
                          <IconChevronRight size={16} className="shrink-0 text-muted-foreground" />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {visibleBeitraege.length > 10 && (
              <div className="mt-3">
                <Button variant="ghost" size="sm" onClick={() => setShowAll(s => !s)}>
                  {showAll ? tx('Weniger anzeigen') : tx`Alle ${visibleBeitraege.length} anzeigen`}
                </Button>
              </div>
            )}
          </section>
        }
        aside={
          isEmpty ? undefined : (
            <>
              <WorkList
                title={tx('Offen für Anmeldung')}
                icon={<IconCalendarEvent size={14} />}
                items={openEvents.map(v => {
                  const max = v.fields.max_teilnehmer;
                  const taken = takenFor(v.record_id);
                  const free = max != null ? Math.max(0, max - taken) : null;
                  return {
                    id: v.record_id,
                    title: v.fields.titel ?? '—',
                    secondLine: (
                      <>
                        {free == null
                          ? <span className="text-muted-foreground">{tx`${taken} angemeldet · unbegrenzt`}</span>
                          : free === 0
                            ? <span className="font-medium text-amber-600">{tx`Voll (${taken} von ${max})`}</span>
                            : <span className="font-medium text-emerald-600">{tx`${free} von ${max} Plätzen frei`}</span>}
                        <span className="text-muted-foreground"> · {formatDate(v.fields.datum)}</span>
                      </>
                    ),
                    action: { label: tx('Anmelden'), onClick: goFlow('zu-veranstaltung-anmelden') },
                  };
                })}
                onItemClick={id => { const r = openEvents.find(x => x.record_id === id); if (r) crud.veranstaltungen.openDetail(r); }}
                empty={{
                  text: tx('Keine Veranstaltung offen für Anmeldung.'),
                  action: { label: tx('Veranstaltung anlegen'), onClick: goFlow('veranstaltung-anlegen') },
                }}
              />
              <WorkList
                title={tx('Warteliste')}
                icon={<IconHourglass size={14} />}
                items={waitlist.map(a => ({
                  id: a.record_id,
                  title: a.mitgliedName || '—',
                  secondLine: (
                    <>
                      <span className="font-medium text-amber-600">{tx('Wartet')}</span>
                      <span className="text-muted-foreground"> · {a.veranstaltungName}</span>
                    </>
                  ),
                  action: crud.anmeldungen.canWrite ? { label: tx('Nachrücken'), onClick: () => crud.anmeldungen.openEdit(a) } : undefined,
                }))}
                onItemClick={id => { const r = waitlist.find(x => x.record_id === id); if (r) crud.anmeldungen.openDetail(r); }}
                empty={{ text: tx('Niemand steht auf einer Warteliste.') }}
              />
              <WorkList
                title={tx('Helfer gesucht')}
                icon={<IconHeartHandshake size={14} />}
                items={understaffed.map(s => {
                  const missing = (s.fields.benoetigte_helfer ?? 0) - (s.fields.helfer?.length ?? 0);
                  return {
                    id: s.record_id,
                    title: s.fields.bezeichnung ?? '—',
                    secondLine: (
                      <>
                        <span className="font-medium text-destructive">{missing === 1 ? tx('1 Helfer fehlt') : tx`${missing} Helfer fehlen`}</span>
                        <span className="text-muted-foreground"> · {s.veranstaltungName} · {formatDate(s.fields.beginn)}</span>
                      </>
                    ),
                    action: crud.helferschichten.canWrite ? { label: tx('Helfer eintragen'), onClick: () => crud.helferschichten.openEdit(s) } : undefined,
                  };
                })}
                onItemClick={id => { const r = understaffed.find(x => x.record_id === id); if (r) crud.helferschichten.openDetail(r); }}
                empty={{
                  text: tx('Alle kommenden Schichten sind besetzt.'),
                  action: { label: tx('Helferschicht planen'), onClick: goFlow('helferschicht-planen') },
                }}
              />
              <ChartWidget<EnrichedMitglieder>
                title={tx('Mitglieder je Abteilung')}
                rows={chartRows}
                dimension={{ kind: 'category', accessor: r => r.data.abteilungName || null, label: tx('Abteilung') }}
              />
            </>
          )
        }
      />
      {crud.surfaces}
    </div>
  );
}
