/**
 * Helferschicht planen — 4-Schritt-Wizard.
 * Steps: 1) Veranstaltung wählen → 2) Schichten erfassen → 3) Helfer zuordnen → 4) Prüfen & anlegen.
 * Reads: veranstaltungen, mitglieder. Writes: helferschichten (eine pro Schicht, über flow.submit).
 * Composes: IntentWizardShell, EntitySelectStep, ListEntries, Bound, Field, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { ListEntries } from '@/components/blocks/ListEntries';
import { Bound } from '@/components/blocks/Bound';
import { Field } from '@/components/blocks/Field';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldDate } from '@/lib/journey';
import { useHelferschichtPlanenFlow } from '@/lib/journey/flows/HelferschichtPlanen';
import { tx } from '@/i18n';

export default function HelferschichtPlanenPage() {
  const [step, setStep] = useState(1);
  const flow = useHelferschichtPlanenFlow({
    steps: { veranstaltung: 1, bezeichnung: 2, beginn: 2, ende: 2, benoetigte_helfer: 2, bemerkung: 2, helfer: 3 },
    items: {
      veranstaltung: r => ({ id: r.id, title: fieldText(r, 'titel'), subtitle: fieldDate(r, 'datum') ?? undefined }),
      helfer: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: fieldText(r, 'mitgliedsnummer'),
      }),
    },
  });

  const form = flow.forms.helferschichten;

  return (
    <IntentWizardShell
      title={tx('Helferschicht planen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Plane für eine Veranstaltung mehrere Schichten mit Zeit, Bedarf und Helfern.'),
        needs: [tx('Die Veranstaltung'), tx('Zeiten und Bedarf je Schicht'), tx('Mitglieder als Helfer')],
      }}
    >
      <WizardStep label={tx('Veranstaltung')} description={tx('Für welche Veranstaltung planst du Schichten?')}>
        <EntitySelectStep
          {...flow.picks.veranstaltung.select}
          {...flow.pick('veranstaltung')}
          searchPlaceholder={tx('Titel der Veranstaltung …')}
        />
      </WizardStep>

      <WizardStep
        label={tx('Schichten')}
        description={tx('Erfasse jede Schicht mit Bezeichnung, Beginn, Ende und der Zahl benötigter Helfer.')}
        needs={['veranstaltung']}
      >
        <ListEntries list={flow.lists.helferschichten} addLabel={tx('Schicht hinzufügen')}>
          <Bound form={form} name="bezeichnung" />
          <Bound form={form} name="beginn" />
          <Bound form={form} name="ende" />
          <Bound form={form} name="benoetigte_helfer" />
          <Bound form={form} name="bemerkung" />
        </ListEntries>
        <StepNav
          onBack={() => setStep(1)}
          onNext={() => flow.validateStep(2)}
          nextStepLabel={tx('Helfer zuordnen')}
        />
      </WizardStep>

      <WizardStep
        label={tx('Helfer')}
        description={tx('Wähle Mitglieder, die bei diesen Schichten helfen.')}
        needs={['veranstaltung']}
      >
        <Field form={form} name="helfer">
          <EntitySelectStep
            {...flow.picks.helfer.select}
            {...flow.pickMany('helfer')}
            avatar="initials"
            searchPlaceholder={tx('Name oder Mitgliedsnummer …')}
          />
        </Field>
        <StepNav
          onBack={() => setStep(2)}
          onNext={() => flow.validateStep(3)}
          nextStepLabel={tx('Prüfen')}
        />
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            whatHappensNext={tx('Für jede Schicht wird eine Helferschicht zur Veranstaltung angelegt.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Veranstaltung anlegen'), href: '#/intents/veranstaltung-anlegen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
