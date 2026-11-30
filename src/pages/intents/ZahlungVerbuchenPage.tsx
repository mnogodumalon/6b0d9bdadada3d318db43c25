/**
 * Zahlung verbuchen — 3-Schritt-Wizard.
 * Steps: 1) Offenen oder gemahnten Beitrag wählen → 2) Zahlungsdatum und Zahlungsart eintragen → 3) Prüfen & als bezahlt speichern.
 * Reads: beitraege (mitglied-Namen über die Referenz). Writes: beitraege (update: bezahlt_am, zahlungsart, status = bezahlt).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldDate, fieldLookup, fieldNumber, todayIso } from '@/lib/journey';
import { useZahlungVerbuchenFlow } from '@/lib/journey/flows/ZahlungVerbuchen';
import { formatCurrency } from '@/lib/formatters';
import { tx } from '@/i18n';

export default function ZahlungVerbuchenPage() {
  const [step, setStep] = useState(1);
  const flow = useZahlungVerbuchenFlow({
    steps: { beitraege: 1, bezahlt_am: 2, zahlungsart: 2 },
    initial: { bezahlt_am: todayIso() },
    where: {
      beitraege: r => {
        const key = fieldLookup(r, 'status')?.key;
        return key === 'offen' || key === 'gemahnt';
      },
    },
    items: {
      beitraege: (r, ctx) => {
        const jahr = fieldNumber(r, 'jahr');
        const betrag = fieldNumber(r, 'betrag');
        const faellig = fieldDate(r, 'faellig_am');
        const faelligText = faellig ? format(parseISO(faellig), 'dd.MM.yyyy') : '—';
        const status = fieldLookup(r, 'status');
        return {
          id: r.id,
          title: tx`${ctx.ref('mitglied') ?? '—'} · Beitrag ${jahr ?? ''}`,
          subtitle: tx`${betrag != null ? formatCurrency(betrag) : '—'} · fällig am ${faelligText}`,
          status: status ? { key: status.key, label: status.label } : undefined,
        };
      },
    },
  });

  return (
    <IntentWizardShell
      title={tx('Zahlung verbuchen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Eine eingegangene Zahlung einem Beitrag zuordnen.'),
        needs: [tx('Name des Mitglieds oder Beitragsjahr'), tx('Zahlungsdatum'), tx('Zahlungsart')],
      }}
    >
      <WizardStep label={tx('Beitrag')} description={tx('Welcher offene oder gemahnte Beitrag wurde bezahlt?')}>
        <EntitySelectStep
          {...flow.picks.beitraege.select}
          {...flow.pick('beitraege')}
          searchPlaceholder={tx('Beitrag suchen …')}
          emptyText={tx('Es gibt keinen offenen oder gemahnten Beitrag.')}
        />
      </WizardStep>
      <WizardStep
        label={tx('Zahlung')}
        description={tx('Wann und womit wurde bezahlt?')}
        needs={['beitraege']}
      >
        <div className="space-y-4">
          <Bound form={flow.forms.beitraege} name="bezahlt_am" />
          <Bound form={flow.forms.beitraege} name="zahlungsart" />
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>
      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Neuer Status'), value: tx('Bezahlt') }]}
            whatHappensNext={tx('Der Beitrag gilt danach als bezahlt und taucht nicht mehr bei den offenen Beiträgen auf.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          whatHappensNext={tx('Die Zahlung ist beim Beitrag vermerkt.')}
          next={[
            { label: tx('Beiträge mahnen'), href: '#/intents/beitraege-mahnen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
