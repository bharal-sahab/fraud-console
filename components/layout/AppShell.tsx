import type { ReactNode } from 'react';

function Eyebrow({ children }: { children: string }) {
  return (
    <h2 className="text-11 font-medium uppercase tracking-[0.08em] text-text-muted">{children}</h2>
  );
}

function Panel({
  eyebrow,
  label,
  children,
  prominent = false,
}: {
  eyebrow: string;
  label: string;
  children?: ReactNode;
  prominent?: boolean;
}) {
  return (
    <section
      aria-label={label}
      className={`flex min-h-0 flex-col gap-2 border bg-surface p-3 ${prominent ? 'border-hairline border-l-2 border-l-accent' : 'border-hairline'}`}
    >
      <Eyebrow>{eyebrow}</Eyebrow>
      {children}
    </section>
  );
}

function Slot({ name }: { name: string }) {
  return (
    <div className="border border-dashed border-hairline bg-surface-raised px-2 py-1.5 text-12 text-text-muted">
      {name}
    </div>
  );
}

export type AppShellProps = {
  busy?: boolean;
  policyName?: ReactNode;
  baselineSelector?: ReactNode;
  saveScenario?: ReactNode;
  compareScenarios?: ReactNode;
  policyControls?: ReactNode;
  assumptions?: ReactNode;
  headlineMetrics?: ReactNode;
  moneyBridge?: ReactNode;
  responseCurve?: ReactNode;
  segmentPolicyTable?: ReactNode;
  transactionInspector?: ReactNode;
  declinedCustomerSample?: ReactNode;
};

export function AppShell({
  busy = false,
  policyName,
  baselineSelector,
  saveScenario,
  compareScenarios,
  policyControls,
  assumptions,
  headlineMetrics,
  moneyBridge,
  responseCurve,
  segmentPolicyTable,
  transactionInspector,
  declinedCustomerSample,
}: AppShellProps = {}) {
  return (
    <div
      className="min-h-screen bg-ground text-text-primary"
      aria-busy={busy || undefined}
    >
      <a
        href="#decision-workspace"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:border focus:border-accent focus:bg-surface-raised focus:px-3 focus:py-2 focus:text-12 focus:text-text-primary"
      >
        Skip to decision workspace
      </a>
      <header
        aria-label="Policy bar"
        className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-hairline bg-surface px-4 py-2.5"
      >
        <span className="h-5 w-0.5 shrink-0 bg-accent" aria-hidden="true" />
        <h1 className="text-14 font-medium">Fraud decisioning console</h1>
        <nav
          aria-label="Policy actions"
          className="ml-auto flex flex-wrap items-center gap-3 max-[1279px]:ml-0 max-[1279px]:w-full"
        >
          {policyName ?? <Slot name="Policy name" />}
          {baselineSelector ?? <Slot name="Baseline" />}
          {saveScenario ?? <Slot name="Save scenario" />}
          {compareScenarios ?? <Slot name="Compare" />}
        </nav>
      </header>

      <div className="grid min-h-[calc(100vh-45px)] grid-cols-[240px_minmax(0,1fr)_320px] max-[1279px]:grid-cols-1">
        <aside
          aria-label="Policy controls"
          className="flex flex-col gap-3 border-r border-hairline bg-surface p-3 max-[1279px]:border-b max-[1279px]:border-r-0"
        >
          <Eyebrow>Policy</Eyebrow>
          <div className="flex flex-col gap-2">
            {policyControls ?? (
              <>
                <Slot name="Decline above" />
                <Slot name="Review above" />
              </>
            )}
            {assumptions ?? <Slot name="Assumptions" />}
          </div>
        </aside>

        <main
          id="decision-workspace"
          aria-label="Decision workspace"
          className="grid grid-rows-[auto_minmax(240px,1.2fr)_minmax(220px,1fr)_auto] gap-3 p-3 max-[1279px]:grid-rows-none"
          tabIndex={-1}
        >
          <Panel eyebrow="Headline metrics" label="Headline metrics">
            {headlineMetrics}
          </Panel>
          <Panel eyebrow="The money bridge" label="The money bridge" prominent>
            {moneyBridge}
          </Panel>
          <Panel eyebrow="Threshold response" label="Threshold response">
            {responseCurve}
          </Panel>
          <Panel eyebrow="Segment policy" label="Segment policy">
            {segmentPolicyTable ?? <Slot name="Segment policy table" />}
          </Panel>
        </main>

        <aside
          aria-label="Inspection"
          className="grid grid-rows-[1fr_1fr] gap-3 border-l border-hairline bg-surface p-3 max-[1279px]:grid-rows-none max-[1279px]:border-l-0 max-[1279px]:border-t"
        >
          <Panel eyebrow="Transaction inspector" label="Transaction inspector">
            {transactionInspector ?? <Slot name="Reason codes" />}
          </Panel>
          <Panel eyebrow="Declined customers" label="Declined customer sample">
            {declinedCustomerSample ?? <Slot name="Declined customer sample" />}
          </Panel>
        </aside>
      </div>
    </div>
  );
}
