/**
 * Jahresbeiträge erzeugen — 3-Schritt-Wizard.
 * Steps: 1) Jahr und Fälligkeitsdatum → 2) Beträge je Mitglied bestimmen (alle aktiven Mitglieder, Betrag nach
 * Beitragsklasse und Abteilung, Duplikat-Prüfung je Mitglied und Jahr) → 3) Prüfen & anlegen.
 * Reads: mitglieder (aktiv), abteilungen, beitraege (nur Duplikat-Prüfung). Writes: beitraege (je Mitglied einer, Status „offen“).
 * Composes: IntentWizardShell, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useEffect, useRef, useState } from 'react';
import { IconUsers, IconX, IconCalculator } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldLookup, fieldNumber, fieldRef, fieldText, readJourneyExtra, writeJourneyExtra } from '@/lib/journey';
import type { JourneyRecord } from '@/lib/journey';
import { useJahresbeitraegeErzeugenFlow } from '@/lib/journey/flows/JahresbeitraegeErzeugen';
import type { JahresbeitraegeErzeugenFlow } from '@/lib/journey/flows/JahresbeitraegeErzeugen';
import { formatCurrency } from '@/lib/formatters';
import { tx } from '@/i18n';

interface MemberInfo { name: string; betrag: number }
type InfoMap = Record<string, MemberInfo>;

const INFO_KEY = 'betraege';
const DRAFT = 'jahresbeitraege-erzeugen';
const PAGE = 100;

export default function JahresbeitraegeErzeugenPage() {
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [info, setInfo] = useState<InfoMap>(() => readJourneyExtra<InfoMap>(DRAFT, INFO_KEY) ?? {});

  const flowRef = useRef<JahresbeitraegeErzeugenFlow | null>(null);
  const infoRef = useRef<InfoMap>(info);
  infoRef.current = info;
  const served = useRef<Set<string>>(new Set());

  const flow = useJahresbeitraegeErzeugenFlow({
    steps: { jahr: 1, faellig_am: 1, mitglied: 2 },
    // The plan asks for the amount once per created record, in list order: serve the next entry that
    // is neither created nor in flight and read its amount from the member the entry belongs to.
    compute: {
      betrag: () => {
        const f = flowRef.current;
        if (!f) throw new Error(tx('Flow nicht bereit'));
        const entry = f.lists.beitraege.entries.find(
          e => f.submit.status[`beitraege:${e.id}`] !== 'done' && !served.current.has(e.id),
        );
        if (!entry) throw new Error(tx('Kein offener Beitrag'));
        served.current.add(entry.id);
        const memberId = String(entry.values.mitglied ?? '');
        const hit = infoRef.current[memberId];
        if (!hit) throw new Error(tx('Betrag fehlt — bitte Beiträge in Schritt 2 neu erzeugen.'));
        return hit.betrag;
      },
    },
  });
  flowRef.current = flow;
  // a failed entry may be tried again
  for (const e of flow.lists.beitraege.entries) {
    if (flow.submit.status[`beitraege:${e.id}`] === 'failed') served.current.delete(e.id);
  }

  useEffect(() => {
    flow.form.prefill('jahr', new Date().getFullYear());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);

  useEffect(() => {
    writeJourneyExtra(DRAFT, INFO_KEY, Object.keys(info).length ? info : null);
  }, [info]);

  const entries = flow.lists.beitraege.entries;
  const total = entries.reduce((sum, e) => sum + (info[String(e.values.mitglied ?? '')]?.betrag ?? 0), 0);

  const setAny = (f: JahresbeitraegeErzeugenFlow, key: string, value: unknown, label?: string) =>
    (f.form.set as (k: string, v: unknown, l?: string) => void)(key, value, label);

  const listAll = async (entity: 'mitglieder' | 'abteilungen' | 'beitraege', filter?: string): Promise<JourneyRecord[]> => {
    const out: JourneyRecord[] = [];
    for (let offset = 0; offset < 20000; offset += PAGE) {
      const page = await flow.port.list(entity, { limit: PAGE, offset, filter });
      out.push(...page);
      if (page.length < PAGE) break;
    }
    return out;
  };

  const existingMembers = async (jahr: number): Promise<Set<string>> => {
    let rows: JourneyRecord[];
    try {
      rows = await listAll('beitraege', `r.v_jahr == ${jahr}`);
    } catch {
      rows = await listAll('beitraege');
    }
    const ids = new Set<string>();
    for (const b of rows) {
      const m = fieldRef(b, 'mitglied');
      if (m && fieldNumber(b, 'jahr') === jahr) ids.add(m);
    }
    return ids;
  };

  const betragFor = (klasse: string | undefined, erwachsene: number, kinder: number): number => {
    if (klasse === 'ehrenmitglied') return 0;
    if (klasse === 'kind') return kinder;
    return erwachsene; // erwachsener, familie
  };

  const tick = () => new Promise<void>(resolve => setTimeout(resolve, 10));

  const generate = async () => {
    const f0 = flowRef.current;
    if (!f0) return;
    if (!f0.form.validate(['jahr', 'faellig_am'])) {
      setNote(tx('Bitte zuerst Jahr und Fälligkeitsdatum in Schritt 1 angeben.'));
      return;
    }
    const jahr = Number(f0.form.get('jahr'));
    const faellig = String(f0.form.get('faellig_am') ?? '');
    setBusy(true);
    setNote(null);
    try {
      const [members, abteilungen, vorhanden] = await Promise.all([
        listAll('mitglieder', tx('r.v_status == \'aktiv\'')),
        listAll('abteilungen'),
        existingMembers(jahr),
      ]);
      const abt = new Map(abteilungen.map(a => [a.id, a]));
      for (const e of f0.lists.beitraege.entries) f0.lists.beitraege.remove(e.id);
      served.current.clear();
      await tick();

      const aktive = members
        .filter(m => fieldLookup(m, 'status')?.key === 'aktiv')
        .sort((a, b) => fieldText(a, 'nachname').localeCompare(fieldText(b, 'nachname')));
      const nextInfo: InfoMap = {};
      const skippedNames: string[] = [];
      const nameOf = (m: JourneyRecord) =>
        `${fieldText(m, 'mitgliedsnummer')} · ${fieldText(m, 'vorname')} ${fieldText(m, 'nachname')}`.trim();

      for (const m of aktive) {
        if (vorhanden.has(m.id)) {
          skippedNames.push(nameOf(m));
          continue;
        }
        const a = abt.get(fieldRef(m, 'abteilung') ?? '');
        const betrag = betragFor(
          fieldLookup(m, 'beitragsklasse')?.key,
          fieldNumber(a ?? ({ fields: {} } as JourneyRecord), 'jahresbeitrag_erwachsene') ?? 0,
          fieldNumber(a ?? ({ fields: {} } as JourneyRecord), 'jahresbeitrag_kinder') ?? 0,
        );
        nextInfo[m.id] = { name: nameOf(m), betrag };
        const f = flowRef.current!;
        setAny(f, 'mitglied', m.id, nameOf(m));
        setAny(f, 'jahr', jahr);
        setAny(f, 'faellig_am', faellig);
        await tick();
        flowRef.current!.lists.beitraege.add();
        await tick();
      }
      const f = flowRef.current!;
      setAny(f, 'jahr', jahr);
      setAny(f, 'faellig_am', faellig);
      setInfo(nextInfo);
      setSkipped(skippedNames);
      if (aktive.length === 0) setNote(tx('Es gibt keine aktiven Mitglieder.'));
      else if (Object.keys(nextInfo).length === 0) setNote(tx('Alle aktiven Mitglieder haben für dieses Jahr schon einen Beitrag.'));
    } catch (e) {
      setNote(e instanceof Error ? e.message : tx('Die Mitglieder konnten nicht geladen werden.'));
    } finally {
      setBusy(false);
    }
  };

  const restart = () => {
    flow.reset();
    served.current.clear();
    setInfo({});
    setSkipped([]);
    setNote(null);
    setStep(1);
  };

  const checkStep1 = (): boolean | string => {
    if (!flow.form.validate(['jahr', 'faellig_am'])) return false;
    const jahr = Number(flow.form.get('jahr'));
    if (!Number.isInteger(jahr) || jahr < 2000 || jahr > 2100) return tx('Bitte ein gültiges Jahr angeben, z. B. 2027.');
    return true;
  };

  const checkStep2 = async (): Promise<boolean | string> => {
    if (entries.length === 0) return tx('Erzeuge zuerst die Beiträge für die aktiven Mitglieder.');
    const jahr = Number(flow.form.get('jahr'));
    const faellig = String(flow.form.get('faellig_am') ?? '');
    if (entries.some(e => Number(e.values.jahr) !== jahr || String(e.values.faellig_am ?? '') !== faellig)) {
      return tx('Jahr oder Fälligkeit wurden geändert — bitte die Beiträge neu erzeugen.');
    }
    const vorhanden = await existingMembers(jahr);
    if (entries.some(e => vorhanden.has(String(e.values.mitglied ?? '')))) {
      return tx('Für dieses Mitglied gibt es in diesem Jahr schon einen Beitrag.');
    }
    return true;
  };

  const result = flow.submit.result;
  const doneJahr = entries[0] ? String(entries[0].values.jahr ?? '') : '';
  const doneFaellig = entries[0] ? String(entries[0].values.faellig_am ?? '') : '';

  return (
    <IntentWizardShell
      title={tx('Jahresbeiträge erzeugen')}
      currentStep={step}
      onStepChange={setStep}
      forms={[flow.form]}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Für alle aktiven Mitglieder wird ein Jahresbeitrag angelegt.'),
        needs: [tx('Beitragsjahr'), tx('Fälligkeitsdatum')],
      }}
    >
      <WizardStep label={tx('Jahr')} description={tx('Für welches Jahr sollen die Beiträge erzeugt werden und wann sind sie fällig?')}>
        <div className="space-y-4">
          <Bound form={flow.forms.beitraege} name="jahr" />
          <Bound form={flow.forms.beitraege} name="faellig_am" />
          <StepNav onNext={checkStep1} nextStepLabel={tx('Beträge')} hideBack />
        </div>
      </WizardStep>

      <WizardStep
        label={tx('Beträge')}
        description={tx('Der Betrag richtet sich nach Beitragsklasse und Abteilung des Mitglieds.')}
        needs={['jahr', 'faellig_am']}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground space-y-1">
            <p>{tx('Erwachsene und Familien zahlen den Erwachsenenbeitrag ihrer Abteilung, Kinder den Kinderbeitrag.')}</p>
            <p>{tx('Ehrenmitglieder zahlen nichts.')}</p>
          </div>

          <Button type="button" onClick={generate} disabled={busy} className="w-full sm:w-auto">
            {entries.length > 0 ? <IconCalculator size={16} className="shrink-0" /> : <IconUsers size={16} className="shrink-0" />}
            <span>{busy ? tx('Beiträge werden berechnet …') : entries.length > 0 ? tx('Neu berechnen') : tx('Aktive Mitglieder laden und Beträge berechnen')}</span>
          </Button>

          {note && <p className="text-sm text-destructive" role="alert">{note}</p>}

          {skipped.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <p className="font-medium">{tx`${skipped.length} Mitglieder haben für dieses Jahr schon einen Beitrag und werden übersprungen:`}</p>
              <p className="mt-1 break-words">{skipped.join(', ')}</p>
            </div>
          )}

          {entries.length > 0 && (
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                <span className="text-sm font-medium">{tx`${entries.length} Beiträge`}</span>
                <span className="text-sm text-muted-foreground">{tx`Summe ${formatCurrency(total)}`}</span>
              </div>
              <ul className="max-h-96 divide-y divide-border overflow-y-auto">
                {entries.map(e => {
                  const m = info[String(e.values.mitglied ?? '')];
                  return (
                    <li key={e.id} className="flex items-center gap-3 px-4 py-2">
                      <span className="min-w-0 flex-1 truncate text-sm">{m?.name ?? String(e.values.mitglied ?? '')}</span>
                      <span className="shrink-0 text-sm font-medium tabular-nums">{formatCurrency(m?.betrag ?? 0)}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={tx('Entfernen')}
                        onClick={() => flow.lists.beitraege.remove(e.id)}
                      >
                        <IconX size={16} />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <StepNav onBack={() => setStep(1)} onNext={checkStep2} nextStepLabel={tx('Prüfen')} nextDisabled={busy} />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[
              { key: 'jahr', label: tx('Jahr'), value: doneJahr || '—' },
              { key: 'faellig', label: tx('Fällig am'), value: doneFaellig || '—' },
              { key: 'anzahl', label: tx('Anzahl Beiträge'), value: String(entries.length) },
              { key: 'summe', label: tx('Summe aller Beiträge'), value: formatCurrency(total) },
              { key: 'status', label: tx('Status'), value: tx('offen') },
            ]}
            whatHappensNext={tx('Für jedes aktive Mitglied wird ein offener Beitrag angelegt. Gezahlt wird später im Ablauf „Zahlung verbuchen“.')}
          />
        )}
      </WizardStep>

      {result && (
        <SuccessStep
          result={result}
          forms={flow.formList}
          facts={[
            { label: tx('Jahr'), value: doneJahr || '—' },
            { label: tx('Betrag gesamt'), value: formatCurrency(total) },
            { label: tx('Fällig am'), value: doneFaellig || '—' },
          ]}
          next={[
            { label: tx('Zahlung verbuchen'), href: '#/intents/zahlung-verbuchen' },
            { label: tx('Noch einmal'), onClick: restart },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
          actions={{ copy: false, print: false }}
        />
      )}
    </IntentWizardShell>
  );
}
