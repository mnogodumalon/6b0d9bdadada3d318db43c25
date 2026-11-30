/**
 * Zu Veranstaltung anmelden — 4-Schritt-Wizard.
 * Steps: 1) Offene Veranstaltung wählen → 2) Mitglied wählen → 3) Personenzahl & Bemerkung → 4) Prüfen & anmelden
 * (voll → Status „Warteliste“, sonst „Angemeldet“).
 * Reads: veranstaltungen, mitglieder, anmeldungen (belegte Plätze). Writes: anmeldungen.
 * Composes: IntentWizardShell, EntitySelectStep, Bound, BudgetTracker, StepNav, SummaryStep, SuccessStep.
 */
import { useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { BudgetTracker } from '@/components/blocks/BudgetTracker';
import { fieldText, fieldDate, fieldNumber, fieldLookup, refFilter, useLiveList } from '@/lib/journey';
import { useZuVeranstaltungAnmeldenFlow } from '@/lib/journey/flows/ZuVeranstaltungAnmelden';
import { tx } from '@/i18n';

function niceDate(iso: string | null): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'dd.MM.yyyy HH:mm');
  } catch {
    return iso;
  }
}

export default function ZuVeranstaltungAnmeldenPage() {
  const [step, setStep] = useState(1);
  // free places of the picked event — read by the status rule at submit time
  const freeRef = useRef<number | null>(null);

  const flow = useZuVeranstaltungAnmeldenFlow({
    steps: { veranstaltung: 1, mitglied: 2, anzahl_personen: 3, bemerkung: 3 },
    items: {
      veranstaltung: r => ({
        id: r.id,
        title: fieldText(r, 'titel'),
        subtitle: [niceDate(fieldDate(r, 'datum')), fieldText(r, 'ort')].filter(Boolean).join(' · '),
      }),
      mitglied: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: fieldText(r, 'mitgliedsnummer'),
      }),
    },
    initial: { anzahl_personen: 1 },
    compute: {
      status: forms => {
        const persons = Number(forms.anmeldungen.get('anzahl_personen')) || 1;
        const free = freeRef.current;
        return free === null || persons <= free ? 'angemeldet' : 'warteliste';
      },
    },
  });

  const form = flow.forms.anmeldungen;
  const eventId = (form.get('veranstaltung') as string | null) || null;
  const eventRecord = eventId ? flow.picks.veranstaltung.recordOf(eventId) : undefined;
  const maxPlaetze = eventRecord ? fieldNumber(eventRecord, 'max_teilnehmer') : null;

  const taken = useLiveList(flow.port, 'anmeldungen', {
    intervalMs: 0,
    list: { filter: eventId ? refFilter('veranstaltung', eventId) : undefined },
    enabled: Boolean(eventId),
  });
  const belegt = taken.records
    .filter(a => fieldLookup(a, 'status')?.key === 'angemeldet')
    .reduce((sum, a) => sum + (fieldNumber(a, 'anzahl_personen') ?? 1), 0);

  const hasCapacity = maxPlaetze !== null && maxPlaetze > 0;
  const free = hasCapacity ? Math.max(0, maxPlaetze - belegt) : null;
  freeRef.current = taken.loaded || !eventId ? free : free;

  const persons = Number(form.get('anzahl_personen')) || 1;
  const willWait = free !== null && persons > free;
  const statusText = willWait ? tx('Warteliste') : tx('Angemeldet');

  return (
    <IntentWizardShell
      title={tx('Zu Veranstaltung anmelden')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Melde ein Mitglied an; ist die Veranstaltung voll, kommt es auf die Warteliste.'),
        needs: [tx('Die Veranstaltung'), tx('Das Mitglied'), tx('Anzahl der Personen')],
      }}
    >
      <WizardStep label={tx('Veranstaltung')} description={tx('Für welche Veranstaltung soll angemeldet werden?')}>
        <EntitySelectStep
          {...flow.picks.veranstaltung.select}
          {...flow.pick('veranstaltung')}
          searchPlaceholder={tx('Titel oder Ort …')}
        />
      </WizardStep>

      <WizardStep label={tx('Mitglied')} description={tx('Wer nimmt teil?')} needs={['veranstaltung']}>
        <EntitySelectStep
          {...flow.picks.mitglied.select}
          {...flow.pick('mitglied')}
          searchPlaceholder={tx('Name oder Mitgliedsnummer …')}
        />
      </WizardStep>

      <WizardStep
        label={tx('Teilnahme')}
        description={tx('Wie viele Personen kommen? Gerne eine Bemerkung dazu.')}
        needs={['veranstaltung', 'mitglied']}
      >
        <div className="space-y-4">
          {hasCapacity && (
            <BudgetTracker
              format="count"
              unit={tx('Plätze')}
              budget={maxPlaetze}
              booked={belegt}
              label={tx('Auslastung der Veranstaltung')}
            />
          )}
          <Bound form={form} name="anzahl_personen" />
          {willWait && (
            <p className="text-sm text-amber-700 bg-amber-100 rounded-lg px-3 py-2">
              {tx`Nur noch ${free ?? 0} Plätze frei — die Anmeldung kommt auf die Warteliste.`}
            </p>
          )}
          <Bound form={form} name="bemerkung" rows={3} />
          <StepNav
            onBack={() => setStep(2)}
            onNext={() => flow.validateStep(3)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Status'), value: statusText }]}
            whatHappensNext={
              willWait
                ? tx('Die Veranstaltung ist voll — die Anmeldung wird auf die Warteliste gesetzt.')
                : tx('Die Anmeldung wird gespeichert und belegt die Plätze der Veranstaltung.')
            }
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          facts={[{ label: tx('Status'), value: statusText }]}
          next={[
            { label: tx('Weiteres Mitglied anmelden'), onClick: () => flow.reset() },
            { label: tx('Veranstaltung anlegen'), href: '#/intents/veranstaltung-anlegen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
