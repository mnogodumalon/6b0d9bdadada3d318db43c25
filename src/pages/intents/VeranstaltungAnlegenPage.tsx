/**
 * Veranstaltung anlegen — 4-Schritt-Wizard für den Vorstand.
 * Steps: 1) Titel, Beschreibung, Datum, Ort → 2) Abteilung wählen (oder vereinsweit) → 3) Plätze, Anmeldeschluss, Kostenbeitrag → 4) Prüfen & anlegen (Status).
 * Reads: abteilungen. Writes: veranstaltungen (status geplant oder offen_fuer_anmeldung über die Abschluss-Varianten).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldLookup } from '@/lib/journey';
import { useVeranstaltungAnlegenFlow } from '@/lib/journey/flows/VeranstaltungAnlegen';
import { tx } from '@/i18n';

export default function VeranstaltungAnlegenPage() {
  const [step, setStep] = useState(1);
  const flow = useVeranstaltungAnlegenFlow({
    steps: {
      titel: 1, beschreibung: 1, datum: 1, ort: 1,
      abteilung: 2,
      max_teilnehmer: 3, anmeldeschluss: 3, kostenbeitrag: 3,
    },
    items: {
      abteilung: r => ({ id: r.id, title: fieldLookup(r, 'name')?.label ?? tx('Abteilung') }),
    },
  });
  const form = flow.forms.veranstaltungen;

  return (
    <IntentWizardShell
      title={tx('Veranstaltung anlegen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Lege eine Veranstaltung für den ganzen Verein oder eine Abteilung an.'),
        needs: [tx('Titel und Termin'), tx('Ort'), tx('Anzahl Plätze')],
      }}
    >
      <WizardStep label={tx('Grunddaten')} description={tx('Wie heißt die Veranstaltung, wann und wo findet sie statt?')}>
        <div className="space-y-4">
          <Bound form={form} name="titel" />
          <Bound form={form} name="beschreibung" rows={3} />
          <Bound form={form} name="datum" />
          <Bound form={form} name="ort" />
          <StepNav onNext={() => flow.validateStep(1)} nextStepLabel={tx('Abteilung')} />
        </div>
      </WizardStep>

      <WizardStep label={tx('Abteilung')} description={tx('Wähle eine Abteilung — oder lass das Feld leer, dann gilt die Veranstaltung vereinsweit.')}>
        <div className="space-y-4">
          <EntitySelectStep
            {...flow.picks.abteilung.select}
            {...flow.pick('abteilung')}
            searchPlaceholder={tx('Abteilung suchen …')}
          />
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Plätze und Kosten')}
          />
        </div>
      </WizardStep>

      <WizardStep label={tx('Plätze & Kosten')} description={tx('Wie viele Plätze gibt es, bis wann kann man sich anmelden und was kostet es?')}>
        <div className="space-y-4">
          <Bound form={form} name="max_teilnehmer" hint={tx('Anzahl der verfügbaren Plätze')} />
          <Bound form={form} name="anmeldeschluss" />
          <Bound form={form} name="kostenbeitrag" hint={tx('In Euro, z. B. 15')} />
          <StepNav
            onBack={() => setStep(2)}
            onNext={() => flow.validateStep(3)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')} description={tx('Prüfe die Angaben und lege die Veranstaltung an.')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            variants={flow.actions}
            whatHappensNext={tx('Mit „Anlegen“ ist die Veranstaltung geplant. Mit „Anlegen und für Anmeldung öffnen“ können sich Mitglieder sofort anmelden.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Helferschicht planen'), href: '#/intents/helferschicht-planen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
