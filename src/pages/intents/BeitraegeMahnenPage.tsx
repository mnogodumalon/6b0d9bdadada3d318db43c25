/**
 * Beiträge mahnen — 3-Schritt-Wizard für den Kassenwart.
 * Steps: 1) Überfällige offene Beiträge ansehen → 2) Beitrag zum Mahnen auswählen → 3) Prüfen & Status auf „gemahnt“ setzen.
 * Reads: beitraege (offen + fällig in der Vergangenheit). Writes: beitraege.status (über den Flow-Hook).
 * Composes: IntentWizardShell, EntitySelectStep, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IconAlertTriangle, IconCircleCheck } from '@tabler/icons-react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldDate, fieldLookup, fieldNumber, todayIso } from '@/lib/journey';
import { useBeitraegeMahnenFlow } from '@/lib/journey/flows/BeitraegeMahnen';
import { formatCurrency } from '@/lib/formatters';
import { tx } from '@/i18n';

function dateText(iso: string | null): string {
  return iso ? format(parseISO(iso), 'dd.MM.yyyy') : '—';
}

export default function BeitraegeMahnenPage() {
  const [step, setStep] = useState(1);
  const today = todayIso();

  const flow = useBeitraegeMahnenFlow({
    steps: { beitraege: 2 },
    where: {
      beitraege: r => {
        const due = fieldDate(r, 'faellig_am');
        return fieldLookup(r, 'status')?.key === 'offen' && !!due && due < today;
      },
    },
    items: {
      beitraege: (r, ctx) => ({
        id: r.id,
        title: ctx.ref('mitglied') ?? tx('Ohne Mitglied'),
        subtitle: tx`${fieldNumber(r, 'jahr') ?? ''} · ${formatCurrency(fieldNumber(r, 'betrag') ?? 0)} · fällig seit ${dateText(fieldDate(r, 'faellig_am'))}`,
        status: fieldLookup(r, 'status') ?? undefined,
      }),
    },
  });

  const search = flow.picks.beitraege;
  const overdue = search.records;
  const total = overdue.reduce((sum, r) => sum + (fieldNumber(r, 'betrag') ?? 0), 0);

  return (
    <IntentWizardShell
      title={tx('Beiträge mahnen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Überfällige Beiträge auswählen und auf „gemahnt“ setzen.'),
        needs: [tx('Offene Beiträge mit abgelaufener Fälligkeit')],
      }}
    >
      <WizardStep label={tx('Überblick')} description={tx('So viele offene Beiträge sind aktuell überfällig.')}>
        {search.select.loading ? (
          <p className="text-sm text-muted-foreground">{tx('Beiträge werden geladen …')}</p>
        ) : overdue.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
            <IconCircleCheck size={32} className="shrink-0 text-emerald-600" />
            <p className="min-w-0 text-sm">{tx('Alles pünktlich — es gibt keine überfälligen offenen Beiträge.')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3 overflow-hidden rounded-xl border border-border bg-card p-4">
              <IconAlertTriangle size={32} className="shrink-0 text-amber-600" />
              <div className="min-w-0">
                <p className="font-medium">{tx`${overdue.length} überfällige Beiträge`}</p>
                <p className="text-sm text-muted-foreground">{tx`Offene Summe: ${formatCurrency(total)}`}</p>
              </div>
            </div>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {overdue.map(r => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="min-w-0 truncate font-medium">{search.refLabel(r, 'mitglied') ?? tx('Ohne Mitglied')}</span>
                  <span className="text-muted-foreground">
                    {formatCurrency(fieldNumber(r, 'betrag') ?? 0)} · {dateText(fieldDate(r, 'faellig_am'))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <StepNav hideBack nextStepLabel={tx('Beitrag auswählen')} />
      </WizardStep>

      <WizardStep label={tx('Auswählen')} description={tx('Welchen Beitrag möchtest du mahnen?')}>
        <EntitySelectStep
          {...flow.picks.beitraege.select}
          {...flow.pick('beitraege')}
          avatar="none"
          searchPlaceholder={tx('Mitglied suchen …')}
          emptyText={tx('Es gibt keine überfälligen offenen Beiträge.')}
        />
      </WizardStep>

      <WizardStep label={tx('Prüfen')} description={tx('Der Status wird auf „gemahnt“ gesetzt.')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Neuer Status'), value: tx('Gemahnt') }]}
            whatHappensNext={tx('Der Beitrag erscheint danach als gemahnt. Du kannst die Mahnung zurücknehmen.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          undo={flow.undo}
          actions={{ copy: false, print: false }}
          next={[
            { label: tx('Weiteren Beitrag mahnen'), onClick: () => { flow.reset(); setStep(1); } },
            { label: tx('Zahlung verbuchen'), href: '#/intents/zahlung-verbuchen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
