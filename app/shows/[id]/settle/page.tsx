import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  FileWarning,
  ArrowRight,
  Check,
  AlertTriangle,
  Mail,
  Pencil,
  XCircle,
  Wallet,
  TrendingUp,
  Sparkles,
  Music,
  Lightbulb,
  Coffee,
  Megaphone,
  Wrench,
  ShieldCheck,
  Box,
  Tag,
  FileText,
  Database,
  Receipt,
  Scale,
} from "lucide-react";
import { getShowById } from "@/lib/queries";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { StatusBadge, DealTypeBadge, PlainBadge } from "@/components/ui/badge";
import { calculateSettlement, type WorksheetStep } from "@/lib/dealMath";
import { formatMoney, formatShowDateFull } from "@/lib/format";
import type {
  Settlement,
  Recoup,
  Expense,
  Deal,
} from "@/db/schema";
import { Logomark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { AmbiguityPanel } from "./AmbiguityPanel";
import { ReceiptButton } from "./ReceiptViewer";
import { EmailButton } from "./EmailViewer";
import { SourceLabel } from "./SourceViewer";
import type { TicketSale } from "@/db/schema";

const RECOUP_LABELS: Record<Recoup["category"], string> = {
  marketing: "Marketing",
  hospitality_overage: "Hospitality overage",
  production_overage: "Production overage",
  prior_advance: "Prior advance",
  damages: "Damages",
  other: "Other",
};

const EXPENSE_META: Record<
  Expense["category"],
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  sound: { label: "Sound", icon: Music },
  lights: { label: "Lights", icon: Lightbulb },
  hospitality: { label: "Hospitality", icon: Coffee },
  marketing: { label: "Marketing", icon: Megaphone },
  production: { label: "Production", icon: Wrench },
  security: { label: "Security", icon: ShieldCheck },
  backline: { label: "Backline", icon: Box },
  other: { label: "Other", icon: Tag },
};

// Phrases in signoff text that suggest the artist team was happy.
// If we see one of these alongside a `disputed` status, we surface a
// data-integrity warning — the status machine is inconsistent. Settlement
// status should not flip to `disputed` after a positive sign-off without
// a clear post-sign-off recoup trail.
const POSITIVE_SIGNOFF_PATTERNS = [
  /\blooks good\b/i,
  /\ball good\b/i,
  /\bok(ay)?\b/i,
  /\bapproved\b/i,
  /\bsign(ed)?\s*off\b/i,
  /\ball set\b/i,
  /\bperfect\b/i,
  /\bgreat\b/i,
  /\bconfirmed\b/i,
  /\bwire\s+(it|the|to|monday|when)/i,
  /\bgood night\b/i,
  /[\u{1F44D}\u{1F44C}\u{2705}\u{1F389}]/u, // 👍 👌 ✅ 🎉
];

function signoffLooksPositive(text: string | null): boolean {
  if (!text) return false;
  return POSITIVE_SIGNOFF_PATTERNS.some((p) => p.test(text));
}

export default async function SettlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await getShowById(id);
  if (!data) notFound();

  const { show, artist, deal, ticketSales, expenses, settlement, recoups } =
    data;

  if (!deal) {
    return (
      <div className="px-12 py-10 max-w-4xl">
        <BackLink showId={show.id} />
        <div className="text-[13px] text-ink-400">
          No deal entered for this show. Settlement can&apos;t run yet.
        </div>
      </div>
    );
  }

  const calc = calculateSettlement({
    deal,
    ticketSales,
    expenses,
    venueCapacity: data.venue?.capacity ?? undefined,
  });

  const disputedRecoups = recoups.filter((r) => r.status === "disputed");
  const isDisputed =
    settlement?.status === "disputed" ||
    settlement?.status === "revised" ||
    !!settlement?.disputedAt;
  const disputedRecoupValue = disputedRecoups.reduce((s, r) => s + r.amount, 0);

  // Data anomaly: settlement marked disputed but signoff text is positive.
  // This is the embedded "Disputed status with positive sign-off" pattern.
  const statusSignoffConflict =
    settlement?.status === "disputed" &&
    signoffLooksPositive(settlement?.signoffText ?? null);

  return (
    <div
      className={`px-12 py-10 max-w-7xl ${
        isDisputed ? "bg-gradient-to-b from-rose-50/30 via-canvas to-canvas" : ""
      }`}
    >
      <BackLink showId={show.id} />

      <div className="mb-10">
        <div className="flex items-center gap-1.5 mb-4">
          <StatusBadge status={show.status} />
          <DealTypeBadge type={deal.dealType} />
          {settlement?.status === "disputed" && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-medium ring-1 ring-inset bg-rose-50 text-rose-800 ring-rose-200/80">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-500" />
              </span>
              Disputed
            </span>
          )}
          {settlement?.status === "voided" && (
            <PlainBadge variant="default">Voided</PlainBadge>
          )}
        </div>
        <h1
          className="font-display text-[48px] font-medium text-ink-900 leading-[1.05]"
          style={{ letterSpacing: "-0.02em", fontOpticalSizing: "auto" }}
        >
          Settlement · {artist?.name}
        </h1>
        <div className="text-[14px] text-ink-400 mt-3">
          {formatShowDateFull(show.date)}
        </div>
      </div>

      {/* Data integrity callout: status says disputed, signoff says OK */}
      {statusSignoffConflict && (
        <StatusSignoffConflictBanner
          signoffText={settlement!.signoffText!}
          disputedRecoupCount={disputedRecoups.length}
          disputedRecoupValue={disputedRecoupValue}
        />
      )}

      {/* AI ambiguity panel — analyzes deal notes for unresolved terms */}
      <AmbiguityPanel
        showId={show.id}
        dealNotesFreetext={deal.dealNotesFreetext}
        dealType={deal.dealType}
        structuredTerms={{
          guaranteeAmount: deal.guaranteeAmount,
          percentage: deal.percentage,
          expenseCap: deal.expenseCap,
          hospitalityCap: deal.hospitalityCap,
        }}
      />

      {/* Disputed callout — surfaces contested recoups */}
      {isDisputed && disputedRecoupValue > 0 && !statusSignoffConflict && (
        <div className="mb-6 rounded-lg border border-rose-200/60 bg-rose-50/40 p-5 flex gap-3">
          <AlertTriangle className="h-4 w-4 text-rose-700 mt-0.5 shrink-0" />
          <div>
            <div className="text-[13px] font-semibold text-rose-800">
              {disputedRecoups.length} recoup
              {disputedRecoups.length === 1 ? "" : "s"} in dispute ·{" "}
              {formatMoney(disputedRecoupValue)} contested
            </div>
            <p className="text-[12.5px] text-ink-600 mt-1 leading-relaxed">
              The artist team has flagged recoup line items. This settlement
              cannot be finalized until the dispute is resolved.
            </p>
          </div>
        </div>
      )}

      {settlement && (
        <LifecycleBar
          settlement={settlement}
          disputedRecoups={disputedRecoups.length}
        />
      )}

      <div className="space-y-6 mt-6">
        {calc.supported ? (
          <>
            {/* Hero number */}
            <HeroNumber
              total={calc.totalToArtist}
              dealType={deal.dealType}
              settlement={settlement}
            />

            {/* The transparent settlement worksheet */}
            <SettlementWorksheet
              steps={calc.steps}
              finalFormula={calc.finalFormula}
              dealType={deal.dealType}
              expenseCapExceeded={calc.expenseCapExceeded}
              expenseCap={calc.expenseCap}
              passedThroughExpenses={calc.totalExpenses}
              sourceContext={{
                showName: artist?.name ?? "Show",
                showDate: show.date,
                ticketSales,
                expenses,
                deal,
                artistName: artist?.name ?? "—",
                agentName: data.agent?.name ?? null,
                agentEmail: data.agent?.email ?? null,
                agencyName: data.agency?.name ?? null,
              }}
            />

            {/* Expense breakdown — every line categorized, no miscellaneous */}
            <ExpenseBreakdown expenses={expenses} />

            {/* Bonuses not triggered (transparency) */}
            {calc.bonusesNotTriggered.length > 0 && (
              <BonusesNotTriggered bonuses={calc.bonusesNotTriggered} />
            )}
          </>
        ) : (
          <UnsupportedDeal calc={calc} deal={deal} settlement={settlement} />
        )}

        {/* Deal terms anchor — the prose Mariana trusts */}
        <DealTermsAnchor
          deal={deal}
          artistName={artist?.name ?? "—"}
          agentName={data.agent?.name ?? null}
          agentEmail={data.agent?.email ?? null}
          agencyName={data.agency?.name ?? null}
          showDate={show.date}
        />

        {recoups.length > 0 && <RecoupsSection recoups={recoups} />}

        {settlement && (settlement.signoffText || settlement.notes) && (
          <SignoffSection
            settlement={settlement}
            statusConflict={statusSignoffConflict}
          />
        )}
      </div>

      <div className="mt-16 pt-10 border-t border-ink-200/60">
        <div className="flex gap-4 items-start max-w-3xl">
          <Logomark size={40} className="shrink-0" />
          <div>
            <h2
              className="font-display text-[20px] font-medium text-ink-900 mb-2"
              style={{ letterSpacing: "-0.02em" }}
            >
              Settlement that shows its work.
            </h2>
            <p className="text-[13px] text-ink-500 leading-relaxed">
              Every line in this worksheet has a source. The formula is visible.
              Deal-note ambiguities are flagged before the 2am conversation, not
              during it. This is the slice this case study targets.{" "}
              <Link
                href="/context"
                className="text-brand-700 font-medium hover:text-brand-800 hover:underline inline-flex items-center gap-0.5"
              >
                Where to start <ArrowRight className="h-3 w-3" />
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function BackLink({ showId }: { showId: string }) {
  return (
    <Link
      href={`/shows/${showId}`}
      className="inline-flex items-center gap-1 text-[12px] text-ink-400 hover:text-ink-900 mb-8 transition-colors"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Back to show
    </Link>
  );
}

function StatusSignoffConflictBanner({
  signoffText,
  disputedRecoupCount,
  disputedRecoupValue,
}: {
  signoffText: string;
  disputedRecoupCount: number;
  disputedRecoupValue: number;
}) {
  return (
    <Card accent="amber" className="mb-6">
      <CardContent className="py-5">
        <div className="flex items-start gap-3">
          <div className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 ring-1 ring-amber-200/80 shrink-0">
            <Scale className="h-4 w-4 text-amber-700" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-amber-900">
              Status / sign-off conflict
            </div>
            <p className="text-[12.5px] text-ink-700 mt-1.5 leading-relaxed">
              This settlement is marked <strong>disputed</strong>, but the tour
              manager&apos;s sign-off reads:
            </p>
            <div className="mt-2 rounded-md bg-white/80 ring-1 ring-amber-200/60 px-3 py-2 text-[12.5px] text-ink-800 italic">
              &ldquo;{signoffText}&rdquo;
            </div>
            <p className="text-[12px] text-ink-600 mt-2.5 leading-relaxed">
              {disputedRecoupCount > 0 ? (
                <>
                  The dispute is likely a <strong>post-sign-off recoup
                  contest</strong> — {disputedRecoupCount} recoup
                  {disputedRecoupCount === 1 ? "" : "s"} totaling{" "}
                  <span className="font-mono tabular">
                    {formatMoney(disputedRecoupValue)}
                  </span>{" "}
                  were flagged after the TM signed. The state machine doesn&apos;t
                  distinguish &ldquo;TM refused to sign&rdquo; from &ldquo;TM
                  signed, agent contested a recoup the next day&rdquo;.
                </>
              ) : (
                <>
                  The status and sign-off are inconsistent — either the status
                  is stale, or the dispute was raised through a channel that
                  didn&apos;t update the sign-off field.
                </>
              )}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

type Stage = {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  timestamp?: Date | null;
};

function LifecycleBar({
  settlement,
  disputedRecoups,
}: {
  settlement: Settlement;
  disputedRecoups: number;
}) {
  if (settlement.status === "voided") {
    return (
      <div className="rounded-lg border border-ink-200/80 bg-white px-5 py-4 flex items-center gap-3">
        <XCircle className="h-4 w-4 text-ink-400" />
        <div>
          <div className="text-[13px] font-medium text-ink-900">
            Settlement voided
          </div>
          <div className="text-[11.5px] text-ink-400 mt-0.5">
            The show was cancelled or the settlement was scrapped.
          </div>
        </div>
      </div>
    );
  }

  const stages: Stage[] = [
    {
      key: "draft",
      label: "Drafted",
      icon: Pencil,
      timestamp: settlement.draftedAt,
    },
    {
      key: "submitted",
      label: "Submitted",
      icon: Mail,
      timestamp: settlement.submittedAt,
    },
    {
      key: "review",
      label: "Reviewed",
      icon: TrendingUp,
      timestamp: settlement.reviewStartedAt,
    },
    {
      key: "signed",
      label: settlement.disputedAt ? "Finalized" : "Signed",
      icon: Check,
      timestamp: settlement.finalizedAt ?? settlement.signedAt,
    },
    {
      key: "paid",
      label: "Paid",
      icon: Wallet,
      timestamp: settlement.paidAt,
    },
  ];

  const currentIndex = (() => {
    switch (settlement.status) {
      case "draft":
        return 0;
      case "submitted":
        return 1;
      case "in_review":
        return 2;
      case "disputed":
      case "signed":
      case "revised":
      case "finalized":
        return 3;
      case "paid":
        return 4;
      default:
        return 0;
    }
  })();

  const isDisputed =
    settlement.status === "disputed" ||
    settlement.status === "revised" ||
    !!settlement.disputedAt;

  return (
    <Card>
      <CardContent className="py-5">
        <div className="flex items-center justify-between mb-4">
          <div className="eyebrow text-[10px] text-ink-400">
            Settlement lifecycle
          </div>
          {isDisputed && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-700">
              <AlertTriangle className="h-3 w-3" />
              {settlement.status === "disputed"
                ? "In dispute"
                : settlement.status === "revised"
                  ? "Revision sent"
                  : "Resolved after dispute"}
              {disputedRecoups > 0 && (
                <span className="text-rose-600">
                  · {disputedRecoups} disputed recoup
                  {disputedRecoups === 1 ? "" : "s"}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-5 gap-1 relative">
          <div className="absolute top-3.5 left-[10%] right-[10%] h-px bg-ink-200/60" />

          {stages.map((stage, i) => {
            const isComplete = i < currentIndex;
            const isCurrent = i === currentIndex;
            const isFuture = i > currentIndex;
            const Icon = stage.icon;

            const stageDot = (() => {
              if (isComplete) {
                return "bg-brand-700 ring-brand-700 text-white";
              }
              if (isCurrent) {
                return isDisputed
                  ? "bg-rose-50 ring-rose-500 text-rose-700"
                  : "bg-brand-50 ring-brand-700 text-brand-700";
              }
              return "bg-white ring-ink-200/80 text-ink-300";
            })();

            return (
              <div
                key={stage.key}
                className="flex flex-col items-center text-center"
              >
                <div
                  className={`relative z-10 w-7 h-7 rounded-full ring-2 flex items-center justify-center ${stageDot}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div
                  className={`mt-2.5 text-[11px] font-medium leading-tight ${
                    isFuture ? "text-ink-300" : "text-ink-900"
                  }`}
                >
                  {stage.label}
                </div>
                <div className="text-[10px] text-ink-400 mt-0.5 font-mono tabular leading-tight min-h-[12px]">
                  {stage.timestamp
                    ? new Date(stage.timestamp).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })
                    : ""}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function HeroNumber({
  total,
  dealType,
  settlement,
}: {
  total: number;
  dealType: Deal["dealType"];
  settlement: Settlement | null;
}) {
  return (
    <div className="text-center py-10 mb-2">
      <div className="eyebrow text-[10px] text-ink-400 mb-3">
        Total to artist
      </div>
      <div
        className="text-[72px] font-mono tabular font-bold text-ink-900 leading-none"
        style={{ letterSpacing: "-0.03em" }}
      >
        {formatMoney(total)}
      </div>
      <div className="mt-3 flex items-center justify-center gap-2">
        <DealTypeBadge type={dealType} />
        {settlement && (
          <>
            {settlement.status === "paid" ? (
              <PlainBadge variant="brand">Paid</PlainBadge>
            ) : settlement.status === "signed" ||
              settlement.status === "finalized" ? (
              <PlainBadge variant="brand">Signed</PlainBadge>
            ) : settlement.status === "disputed" ? (
              <PlainBadge variant="rose">Disputed</PlainBadge>
            ) : null}
          </>
        )}
      </div>
      {settlement?.totalToArtist != null &&
        Math.abs(settlement.totalToArtist - total) > 0.5 && (
          <div className="text-[12px] text-ink-400 mt-3">
            Originally settled at{" "}
            <span className="font-mono tabular text-ink-600">
              {formatMoney(settlement.totalToArtist)}
            </span>{" "}
            (off-platform)
          </div>
        )}
    </div>
  );
}

type WorksheetSourceContext = {
  showName: string;
  showDate: string;
  ticketSales: TicketSale[];
  expenses: Expense[];
  deal: Deal;
  artistName: string;
  agentName: string | null;
  agentEmail: string | null;
  agencyName: string | null;
};

function SettlementWorksheet({
  steps,
  finalFormula,
  dealType,
  expenseCapExceeded,
  expenseCap,
  passedThroughExpenses,
  sourceContext,
}: {
  steps: WorksheetStep[];
  finalFormula: string;
  dealType: Deal["dealType"];
  expenseCapExceeded: boolean;
  expenseCap: number | null;
  passedThroughExpenses: number;
  sourceContext: WorksheetSourceContext;
}) {
  return (
    <Card accent="brand">
      <CardHeader>
        <div>
          <CardTitle>Settlement worksheet</CardTitle>
          <CardDescription className="font-mono">{finalFormula}</CardDescription>
        </div>
        <PlainBadge variant="brand">
          <Check className="h-3 w-3 mr-1" />
          Auto-calculated
        </PlainBadge>
      </CardHeader>
      <CardContent className="py-2">
        <div className="divide-y divide-ink-100/80">
          {steps.map((step, i) => (
            <WorksheetRow
              key={i}
              step={step}
              sourceContext={sourceContext}
            />
          ))}
        </div>
        {expenseCapExceeded && expenseCap != null && (
          <div className="mt-4 rounded-md bg-amber-50/60 ring-1 ring-amber-200/80 px-3 py-2.5 flex gap-2.5 items-start">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-700 mt-0.5 shrink-0" />
            <div className="text-[12px] text-ink-700 leading-relaxed">
              Expense cap of{" "}
              <span className="font-mono tabular">
                {formatMoney(expenseCap)}
              </span>{" "}
              applied. Actual pass-through expenses of{" "}
              <span className="font-mono tabular">
                {formatMoney(passedThroughExpenses)}
              </span>{" "}
              exceeded the cap by{" "}
              <span className="font-mono tabular">
                {formatMoney(passedThroughExpenses - expenseCap)}
              </span>{" "}
              — the venue absorbs the overage.
            </div>
          </div>
        )}
        {dealType === "vs" && (
          <div className="mt-4 flex gap-2 items-start text-[11.5px] text-ink-500 leading-relaxed">
            <FileText className="h-3 w-3 mt-0.5 shrink-0" />
            <span>
              <span className="font-medium text-ink-700">Vs deal:</span> the
              artist gets the <span className="text-brand-700 font-medium">
                larger
              </span>{" "}
              of the guarantee or the percentage of net. The winning path is
              highlighted in green above.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function WorksheetRow({
  step,
  sourceContext,
}: {
  step: WorksheetStep;
  sourceContext: WorksheetSourceContext;
}) {
  const isNegative = step.value < 0 || step.emphasis === "negative";
  const isTotal = step.emphasis === "total";
  const isSubtotal = step.emphasis === "subtotal";
  const isWinner = step.emphasis === "winner";
  const isLoser = step.emphasis === "loser";

  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 py-3 transition-colors",
        isTotal && "bg-brand-50/50 -mx-5 px-5 border-y border-brand-200/40",
        isWinner && "bg-brand-50/25 -mx-5 px-5",
        isLoser && "opacity-75",
      )}
    >
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "flex items-center gap-2 flex-wrap",
            isTotal &&
              "text-[14px] font-semibold text-ink-900 uppercase tracking-wide",
            isSubtotal && "text-[13.5px] font-semibold text-ink-900",
            isWinner && "text-[13.5px] font-semibold text-brand-800",
            isLoser && "text-[12.5px] text-ink-500",
            !isTotal &&
              !isSubtotal &&
              !isWinner &&
              !isLoser &&
              "text-[13px] text-ink-700",
          )}
        >
          <span>{step.label}</span>
          {isWinner && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold uppercase tracking-wider bg-brand-100 text-brand-800 ring-1 ring-brand-200/60">
              <Check className="h-2.5 w-2.5" />
              winner
            </span>
          )}
          {isLoser && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-medium uppercase tracking-wider bg-ink-100 text-ink-500 ring-1 ring-ink-200/60">
              floor
            </span>
          )}
        </div>
        {(step.note || step.sourceKind) && (
          <div className="flex items-center gap-2.5 mt-1.5 flex-wrap">
            {step.sourceKind && (
              <SourceLabel
                kind={step.sourceKind}
                context={sourceContext}
              />
            )}
            {step.note && (
              <span
                className={cn(
                  "text-[11.5px] leading-snug",
                  isLoser ? "text-ink-400" : "text-ink-500",
                )}
              >
                {step.note}
              </span>
            )}
          </div>
        )}
      </div>
      <div
        className={cn(
          "font-mono tabular text-right shrink-0",
          isTotal && "text-[26px] font-bold text-ink-900 leading-none",
          isSubtotal && "text-[16px] font-semibold text-ink-900",
          isWinner && "text-[18px] font-bold text-brand-700",
          isLoser && "text-[13px] text-ink-400",
          isNegative && !isLoser && !isWinner && "text-[13.5px] text-rose-700",
          !isTotal &&
            !isSubtotal &&
            !isWinner &&
            !isLoser &&
            !isNegative &&
            "text-[13.5px] text-ink-900",
        )}
      >
        {formatMoney(step.value)}
      </div>
    </div>
  );
}

function ExpenseBreakdown({ expenses }: { expenses: Expense[] }) {
  if (expenses.length === 0) {
    return (
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Expense breakdown</CardTitle>
            <CardDescription>
              No expenses logged for this show.
            </CardDescription>
          </div>
        </CardHeader>
      </Card>
    );
  }

  // Group expenses by category
  const byCategory = new Map<Expense["category"], Expense[]>();
  for (const e of expenses) {
    const list = byCategory.get(e.category) ?? [];
    list.push(e);
    byCategory.set(e.category, list);
  }

  const totalPassedThrough = expenses
    .filter((e) => !e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);
  const totalAbsorbed = expenses
    .filter((e) => e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);

  // Categories ordered by total spend (largest first)
  const orderedCategories = Array.from(byCategory.entries()).sort(
    (a, b) =>
      b[1].reduce((s, e) => s + e.amount, 0) -
      a[1].reduce((s, e) => s + e.amount, 0),
  );

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Expense breakdown</CardTitle>
          <CardDescription>
            Every line categorized, every line sourced. No &ldquo;miscellaneous&rdquo;.
          </CardDescription>
        </div>
        <div className="text-right">
          <div className="text-[12px] text-ink-500">Passed through</div>
          <div className="text-[14px] font-mono tabular font-semibold text-ink-900">
            {formatMoney(totalPassedThrough)}
          </div>
        </div>
      </CardHeader>
      <CardContent className="divide-y divide-ink-100/80 py-0">
        {orderedCategories.map(([category, lines]) => {
          const Icon = EXPENSE_META[category].icon;
          const label = EXPENSE_META[category].label;
          const subtotal = lines.reduce((s, e) => s + e.amount, 0);
          const absorbedCount = lines.filter((e) => e.absorbedByVenue).length;
          const isSingleLine = lines.length === 1;

          // For single-line categories, collapse into one row: category icon +
          // label + description + receipt button + amount, no nesting.
          if (isSingleLine) {
            const line = lines[0];
            return (
              <div key={category} className="py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <div className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-ink-50 ring-1 ring-ink-200/60 shrink-0">
                      <Icon className="h-3 w-3 text-ink-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-medium text-ink-900">
                          {label}
                        </span>
                        {line.absorbedByVenue && (
                          <PlainBadge variant="sky">Absorbed</PlainBadge>
                        )}
                        {!line.approved && (
                          <PlainBadge variant="amber">Unapproved</PlainBadge>
                        )}
                      </div>
                      {line.description ? (
                        <div className="text-[11.5px] text-ink-500 mt-0.5 truncate">
                          {line.description}
                        </div>
                      ) : (
                        <div className="text-[11.5px] text-ink-400 italic mt-0.5">
                          No description — sourced from {label.toLowerCase()}{" "}
                          ledger
                        </div>
                      )}
                    </div>
                    <ReceiptButton expense={line} />
                  </div>
                  <div className="text-[13.5px] font-mono tabular font-medium text-ink-900 shrink-0">
                    {formatMoney(subtotal)}
                  </div>
                </div>
              </div>
            );
          }

          // Multi-line categories: header row + nested line items
          return (
            <div key={category} className="py-4">
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-ink-50 ring-1 ring-ink-200/60">
                    <Icon className="h-3 w-3 text-ink-600" />
                  </div>
                  <div className="text-[13px] font-medium text-ink-900">
                    {label}
                  </div>
                  <span className="text-[11px] text-ink-400">
                    {lines.length} lines
                  </span>
                </div>
                <div className="text-[13.5px] font-mono tabular font-medium text-ink-900">
                  {formatMoney(subtotal)}
                </div>
              </div>
              <div className="ml-8 space-y-1.5">
                {lines.map((line) => (
                  <div
                    key={line.id}
                    className="flex items-center justify-between gap-3 text-[12px]"
                  >
                    <div className="flex-1 min-w-0 flex items-center gap-2">
                      <ReceiptButton expense={line} />
                      <span className="text-ink-600 truncate">
                        {line.description || (
                          <span className="text-ink-400 italic">
                            No description — sourced from {label.toLowerCase()}{" "}
                            ledger
                          </span>
                        )}
                      </span>
                      {line.absorbedByVenue && (
                        <PlainBadge variant="sky" className="shrink-0">
                          Absorbed
                        </PlainBadge>
                      )}
                      {!line.approved && (
                        <PlainBadge variant="amber" className="shrink-0">
                          Unapproved
                        </PlainBadge>
                      )}
                    </div>
                    <div className="font-mono tabular text-ink-600 shrink-0">
                      {formatMoney(line.amount)}
                    </div>
                  </div>
                ))}
              </div>
              {absorbedCount > 0 && (
                <div className="ml-8 mt-2 text-[11px] text-sky-700 inline-flex items-center gap-1">
                  <Receipt className="h-3 w-3" />
                  {absorbedCount} item{absorbedCount === 1 ? "" : "s"} absorbed
                  by venue — not deducted from settlement
                </div>
              )}
            </div>
          );
        })}
      </CardContent>
      {totalAbsorbed > 0 && (
        <div className="px-5 py-3 border-t border-ink-100/80 bg-ink-50/40 flex items-center justify-between">
          <span className="text-[12px] text-ink-600">
            Venue-absorbed expenses (not deducted)
          </span>
          <span className="text-[13px] font-mono tabular text-ink-700">
            {formatMoney(totalAbsorbed)}
          </span>
        </div>
      )}
    </Card>
  );
}

function BonusesNotTriggered({
  bonuses,
}: {
  bonuses: { label: string; amount: number; reason: string }[];
}) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Bonuses not triggered</CardTitle>
          <CardDescription>
            Structured bonuses on this deal that didn&apos;t hit. Shown for
            transparency — useful when the agent asks &quot;what about that
            threshold bonus?&quot;
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="divide-y divide-ink-100/80">
        {bonuses.map((b, i) => (
          <div
            key={i}
            className="py-3 flex items-baseline justify-between gap-4"
          >
            <div className="min-w-0">
              <div className="text-[13px] text-ink-600">{b.label}</div>
              <div className="text-[11.5px] text-ink-400 mt-0.5">
                {b.reason}
              </div>
            </div>
            <div className="text-[12.5px] text-ink-300 font-mono tabular line-through">
              {formatMoney(b.amount)}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function DealTermsAnchor({
  deal,
  artistName,
  agentName,
  agentEmail,
  agencyName,
  showDate,
}: {
  deal: Deal;
  artistName: string;
  agentName: string | null;
  agentEmail: string | null;
  agencyName: string | null;
  showDate: string;
}) {
  if (!deal.dealNotesFreetext) return null;
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Deal terms (as written)</CardTitle>
          <CardDescription>
            The booker&apos;s notes from the deal email. Always the
            tiebreaker.
          </CardDescription>
        </div>
        <EmailButton
          artistName={artistName}
          agentName={agentName}
          agentEmail={agentEmail}
          agencyName={agencyName}
          showDate={showDate}
          dealType={deal.dealType}
          dealNotesFreetext={deal.dealNotesFreetext}
        />
      </CardHeader>
      <CardContent>
        <div className="text-[12.5px] text-ink-800 bg-canvas-soft rounded-lg p-4 ring-1 ring-ink-200/60 leading-relaxed whitespace-pre-wrap">
          {deal.dealNotesFreetext}
        </div>
        {(deal.guaranteeAmount != null ||
          deal.percentage != null ||
          deal.expenseCap != null) && (
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
            {deal.guaranteeAmount != null && (
              <div>
                <div className="eyebrow text-[10px] text-ink-400">
                  Guarantee
                </div>
                <div className="font-mono tabular text-ink-900 mt-0.5">
                  {formatMoney(deal.guaranteeAmount)}
                </div>
              </div>
            )}
            {deal.percentage != null && (
              <div>
                <div className="eyebrow text-[10px] text-ink-400">
                  Percentage
                </div>
                <div className="font-mono tabular text-ink-900 mt-0.5">
                  {Math.round(deal.percentage * 100)}%
                </div>
              </div>
            )}
            {deal.expenseCap != null && (
              <div>
                <div className="eyebrow text-[10px] text-ink-400">
                  Expense cap
                </div>
                <div className="font-mono tabular text-ink-900 mt-0.5">
                  {formatMoney(deal.expenseCap)}
                </div>
              </div>
            )}
            {deal.hospitalityCap != null && (
              <div>
                <div className="eyebrow text-[10px] text-ink-400">
                  Hospitality cap
                </div>
                <div className="font-mono tabular text-ink-900 mt-0.5">
                  {formatMoney(deal.hospitalityCap)}
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function UnsupportedDeal({
  calc,
  deal,
  settlement,
}: {
  calc: { supported: false; reason: string; dealType: Deal["dealType"] };
  deal: Deal;
  settlement: Settlement | null;
}) {
  return (
    <Card accent="amber">
      <CardContent className="py-10">
        <div className="flex flex-col items-center text-center max-w-xl mx-auto">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 ring-1 ring-amber-200/80 mb-5">
            <FileWarning className="h-5 w-5 text-amber-700" />
          </div>
          <h2
            className="font-display text-[22px] font-medium text-ink-900 mb-2"
            style={{ letterSpacing: "-0.02em" }}
          >
            This deal needs manual settlement.
          </h2>
          <p className="text-[13px] text-ink-500 leading-relaxed mb-4">
            {calc.reason}
          </p>
          {deal.dealNotesFreetext && (
            <p className="text-[12px] text-ink-400">
              The deal notes are shown below — Mariana would settle this in a
              spreadsheet for now.
            </p>
          )}
          {settlement?.totalToArtist != null && (
            <div className="mt-6 pt-6 border-t border-amber-200/40 w-full">
              <div className="text-[11px] text-ink-400 mb-1">
                Previously settled at
              </div>
              <div className="text-[28px] font-mono tabular font-semibold text-ink-900">
                {formatMoney(settlement.totalToArtist)}
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function RecoupsSection({ recoups }: { recoups: Recoup[] }) {
  const total = recoups.reduce((s, r) => s + r.amount, 0);
  const disputedTotal = recoups
    .filter((r) => r.status === "disputed")
    .reduce((s, r) => s + r.amount, 0);
  const hasDisputed = disputedTotal > 0;

  return (
    <Card accent={hasDisputed ? "rose" : undefined}>
      <CardHeader>
        <div>
          <CardTitle>Recoups</CardTitle>
          <CardDescription>
            Venue costs taken off the top before artist payment. Often the
            disputed line items in a settlement.
          </CardDescription>
        </div>
        <PlainBadge variant={hasDisputed ? "rose" : "default"}>
          {formatMoney(total)} total
        </PlainBadge>
      </CardHeader>
      <CardContent className="divide-y divide-ink-100/80">
        {recoups.map((r) => (
          <div
            key={r.id}
            className="py-3.5 grid grid-cols-[1fr_auto_auto] items-center gap-3"
          >
            <div className="min-w-0">
              <div className="text-[13px] text-ink-900 leading-tight">
                {r.label}
              </div>
              <div className="text-[11.5px] text-ink-400 mt-0.5">
                {RECOUP_LABELS[r.category]}
              </div>
            </div>
            <div>
              {r.status === "disputed" ? (
                <PlainBadge variant="rose">Disputed</PlainBadge>
              ) : r.status === "withdrawn" ? (
                <PlainBadge variant="default">Withdrawn</PlainBadge>
              ) : (
                <PlainBadge variant="brand">Agreed</PlainBadge>
              )}
            </div>
            <div className="text-[13.5px] font-mono tabular text-ink-900 text-right min-w-[80px]">
              {formatMoney(r.amount)}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function SignoffSection({
  settlement,
  statusConflict,
}: {
  settlement: Settlement;
  statusConflict: boolean;
}) {
  return (
    <Card accent={statusConflict ? "amber" : undefined}>
      <CardHeader>
        <CardTitle>Sign-off & notes</CardTitle>
        {statusConflict && (
          <PlainBadge variant="amber">
            <Sparkles className="h-3 w-3 mr-1" />
            See conflict above
          </PlainBadge>
        )}
      </CardHeader>
      <CardContent className="space-y-5">
        {settlement.signoffText && (
          <div>
            <div className="eyebrow text-[10px] text-ink-500 mb-2">
              From the artist team
            </div>
            <div
              className={`text-[13px] text-ink-800 rounded-lg p-4 ring-1 leading-relaxed ${
                statusConflict
                  ? "bg-amber-50/40 ring-amber-200/60"
                  : "bg-canvas-soft ring-ink-200/60"
              }`}
            >
              &ldquo;{settlement.signoffText}&rdquo;
            </div>
          </div>
        )}
        {settlement.notes && (
          <div>
            <div className="eyebrow text-[10px] text-ink-500 mb-2">
              Mariana&apos;s settlement notes
            </div>
            <div className="text-[12.5px] text-ink-800 bg-canvas-soft rounded-lg p-4 ring-1 ring-ink-200/60 leading-relaxed">
              {settlement.notes}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
