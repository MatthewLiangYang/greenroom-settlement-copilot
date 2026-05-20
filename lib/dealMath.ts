/**
 * Deal calculation logic for the in-app settlement tool.
 *
 * Now supports the 90% case: flat, % of gross, % of net, and vs deals.
 * Door deals and complex variants (walkout pots, tier ratchets) still
 * surface as "needs manual review" — the worksheet shows the inputs but
 * flags the variant so Mariana doesn't get a wrong number silently.
 */

import type { Deal, Expense, TicketSale, Bonus } from "@/db/schema";

export type WorksheetStep = {
  label: string;
  value: number;
  /** Optional explanatory note (shown below the line in the UI). */
  note?: string;
  /**
   * Visual emphasis for the row:
   *  - subtotal: intermediate result, slightly bolder
   *  - total: final number, largest treatment
   *  - negative: deductions
   *  - winner / loser: for vs deal paths — winner gets brand color, loser muted
   *  - neutral: default
   */
  emphasis?:
    | "subtotal"
    | "total"
    | "negative"
    | "neutral"
    | "winner"
    | "loser";
  /**
   * Kind of source artifact this row pulls from. The UI uses this to
   * decide whether the source label is clickable and which viewer modal
   * to open.
   */
  sourceKind?:
    | "pos"
    | "ticket_platform"
    | "expense_receipts"
    | "deal_terms"
    | "bonus_structure";
};

export type SettlementCalculation =
  | {
      supported: true;
      dealType: Deal["dealType"];
      grossBoxOffice: number;
      totalFees: number;
      netBoxOffice: number;
      totalExpenses: number;
      cappedExpenses: number;
      expenseCap: number | null;
      expenseCapExceeded: boolean;
      totalToArtist: number;
      steps: WorksheetStep[];
      finalFormula: string;
      bonusesApplied: { label: string; amount: number; reason: string }[];
      bonusesNotTriggered: { label: string; amount: number; reason: string }[];
    }
  | {
      supported: false;
      reason: string;
      dealType: Deal["dealType"];
    };

interface CalcInput {
  deal: Deal;
  ticketSales: TicketSale[];
  expenses: Expense[];
  venueCapacity?: number;
  ticketsSold?: number;
}

export function parseBonuses(deal: Deal): Bonus[] {
  if (!deal.bonusesJson) return [];
  try {
    const parsed = JSON.parse(deal.bonusesJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function calculateSettlement(input: CalcInput): SettlementCalculation {
  const { deal, ticketSales, expenses, venueCapacity, ticketsSold } = input;

  const grossBoxOffice = ticketSales.reduce((sum, t) => sum + t.gross, 0);
  const totalFees = ticketSales.reduce((sum, t) => sum + t.fees, 0);
  const netBoxOffice = grossBoxOffice - totalFees;
  const passedThroughExpenses = expenses
    .filter((e) => !e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);

  const expenseCap = deal.expenseCap ?? null;
  const cappedExpenses =
    expenseCap != null
      ? Math.min(passedThroughExpenses, expenseCap)
      : passedThroughExpenses;
  const expenseCapExceeded =
    expenseCap != null && passedThroughExpenses > expenseCap;

  const tickets =
    ticketsSold ?? ticketSales.reduce((sum, t) => sum + (t.qty ?? 0), 0);

  const bonusCtx = {
    gross: grossBoxOffice,
    tickets,
    capacity: venueCapacity,
  };

  // ---------- flat guarantee ----------
  if (deal.dealType === "flat") {
    if (deal.guaranteeAmount == null) {
      return {
        supported: false,
        reason: "Flat deal is missing a guarantee amount.",
        dealType: deal.dealType,
      };
    }
    const bonusResult = applyBonuses(parseBonuses(deal), bonusCtx);
    const total = deal.guaranteeAmount + bonusResult.totalApplied;

    return {
      supported: true,
      dealType: deal.dealType,
      grossBoxOffice,
      totalFees,
      netBoxOffice,
      totalExpenses: passedThroughExpenses,
      cappedExpenses,
      expenseCap,
      expenseCapExceeded,
      totalToArtist: total,
      steps: [
        {
          label: "Flat guarantee",
          value: deal.guaranteeAmount,
          note: "No expense deductions. The guarantee is the floor.",
          sourceKind: "deal_terms",
          emphasis: "subtotal",
        },
        ...bonusResult.applied.map((b) => ({
          label: b.label,
          value: b.amount,
          note: b.reason,
          sourceKind: "bonus_structure" as const,
        })),
        {
          label: "Total to artist",
          value: total,
          emphasis: "total" as const,
        },
      ],
      finalFormula: bonusResult.applied.length
        ? `flat ${deal.guaranteeAmount} + bonuses ${bonusResult.totalApplied} = ${total.toFixed(2)}`
        : `flat guarantee = ${deal.guaranteeAmount}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- percentage of gross ----------
  if (deal.dealType === "percentage_of_gross") {
    if (deal.percentage == null) {
      return {
        supported: false,
        reason: "Percentage-of-gross deal is missing a percentage.",
        dealType: deal.dealType,
      };
    }
    const payout = grossBoxOffice * deal.percentage;
    const bonusResult = applyBonuses(parseBonuses(deal), bonusCtx);
    const total = payout + bonusResult.totalApplied;

    return {
      supported: true,
      dealType: deal.dealType,
      grossBoxOffice,
      totalFees,
      netBoxOffice,
      totalExpenses: passedThroughExpenses,
      cappedExpenses,
      expenseCap,
      expenseCapExceeded,
      totalToArtist: total,
      steps: [
        {
          label: "Gross box office",
          value: grossBoxOffice,
          sourceKind: "pos",
        },
        {
          label: `× ${formatPct(deal.percentage)} of gross`,
          value: payout,
          note: "Percentage of gross — no expense deductions.",
          sourceKind: "deal_terms",
          emphasis: "subtotal",
        },
        ...bonusResult.applied.map((b) => ({
          label: b.label,
          value: b.amount,
          note: b.reason,
          sourceKind: "bonus_structure" as const,
        })),
        {
          label: "Total to artist",
          value: total,
          emphasis: "total" as const,
        },
      ],
      finalFormula: bonusResult.applied.length
        ? `gross × ${formatPct(deal.percentage)} + bonuses = ${total.toFixed(2)}`
        : `gross × ${formatPct(deal.percentage)} = ${payout.toFixed(2)}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- percentage of net ----------
  if (deal.dealType === "percentage_of_net") {
    if (deal.percentage == null) {
      return {
        supported: false,
        reason: "Percentage-of-net deal is missing a percentage.",
        dealType: deal.dealType,
      };
    }
    const netAfterExpenses = netBoxOffice - cappedExpenses;
    const payout = netAfterExpenses * deal.percentage;
    const bonusResult = applyBonuses(parseBonuses(deal), bonusCtx);
    const total = payout + bonusResult.totalApplied;

    return {
      supported: true,
      dealType: deal.dealType,
      grossBoxOffice,
      totalFees,
      netBoxOffice,
      totalExpenses: passedThroughExpenses,
      cappedExpenses,
      expenseCap,
      expenseCapExceeded,
      totalToArtist: total,
      steps: [
        { label: "Gross box office", value: grossBoxOffice, sourceKind: "pos" },
        {
          label: "Ticket platform fees",
          value: -totalFees,
          sourceKind: "ticket_platform",
          emphasis: "negative",
        },
        {
          label: "Net box office",
          value: netBoxOffice,
          emphasis: "subtotal",
        },
        {
          label:
            expenseCap != null
              ? `Allowable expenses (cap: ${formatMoney(expenseCap)})`
              : "Allowable expenses",
          value: -cappedExpenses,
          note: expenseCapExceeded
            ? `Pass-through expenses ${formatMoney(passedThroughExpenses)} exceeded the cap. ${formatMoney(passedThroughExpenses - cappedExpenses)} absorbed by venue.`
            : undefined,
          sourceKind: "expense_receipts",
          emphasis: "negative",
        },
        {
          label: "Net after expenses",
          value: netAfterExpenses,
          emphasis: "subtotal",
        },
        {
          label: `× ${formatPct(deal.percentage)} of net`,
          value: payout,
          sourceKind: "deal_terms",
        },
        ...bonusResult.applied.map((b) => ({
          label: b.label,
          value: b.amount,
          note: b.reason,
          sourceKind: "bonus_structure" as const,
        })),
        {
          label: "Total to artist",
          value: total,
          emphasis: "total" as const,
        },
      ],
      finalFormula: `(${formatMoney(netBoxOffice)} − ${formatMoney(cappedExpenses)}) × ${formatPct(deal.percentage)} = ${formatMoney(payout)}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- vs deal (guarantee vs % of net) ----------
  if (deal.dealType === "vs") {
    if (deal.guaranteeAmount == null || deal.percentage == null) {
      return {
        supported: false,
        reason:
          "Vs deal is missing a guarantee or percentage. Both are required.",
        dealType: deal.dealType,
      };
    }
    const netAfterExpenses = netBoxOffice - cappedExpenses;
    const percentagePayout = netAfterExpenses * deal.percentage;
    const guarantee = deal.guaranteeAmount;
    const basePayout = Math.max(guarantee, percentagePayout);
    const percentageWins = percentagePayout > guarantee;

    const bonusResult = applyBonuses(parseBonuses(deal), bonusCtx);
    const total = basePayout + bonusResult.totalApplied;

    return {
      supported: true,
      dealType: deal.dealType,
      grossBoxOffice,
      totalFees,
      netBoxOffice,
      totalExpenses: passedThroughExpenses,
      cappedExpenses,
      expenseCap,
      expenseCapExceeded,
      totalToArtist: total,
      steps: [
        { label: "Gross box office", value: grossBoxOffice, sourceKind: "pos" },
        {
          label: "Ticket platform fees",
          value: -totalFees,
          sourceKind: "ticket_platform",
          emphasis: "negative",
        },
        {
          label: "Net box office",
          value: netBoxOffice,
          emphasis: "subtotal",
        },
        {
          label:
            expenseCap != null
              ? `Allowable expenses (cap: ${formatMoney(expenseCap)})`
              : "Allowable expenses",
          value: -cappedExpenses,
          note: expenseCapExceeded
            ? `Pass-through expenses ${formatMoney(passedThroughExpenses)} exceeded the cap. ${formatMoney(passedThroughExpenses - cappedExpenses)} absorbed by venue.`
            : undefined,
          sourceKind: "expense_receipts",
          emphasis: "negative",
        },
        {
          label: "Net after expenses",
          value: netAfterExpenses,
          emphasis: "subtotal",
        },
        {
          label: `${formatPct(deal.percentage)} of net`,
          value: percentagePayout,
          sourceKind: "deal_terms",
          emphasis: percentageWins ? "winner" : "loser",
          note: percentageWins
            ? "Percentage path wins — this is what the artist takes home."
            : "Percentage path doesn't beat the guarantee.",
        },
        {
          label: "Guarantee",
          value: guarantee,
          sourceKind: "deal_terms",
          emphasis: percentageWins ? "loser" : "winner",
          note: !percentageWins
            ? "Guarantee path wins — this is the floor."
            : "Guarantee is the floor, but the percentage beats it.",
        },
        {
          label: `max(guarantee, ${formatPct(deal.percentage)} of net)`,
          value: basePayout,
          emphasis: "subtotal",
        },
        ...bonusResult.applied.map((b) => ({
          label: b.label,
          value: b.amount,
          note: b.reason,
          sourceKind: "bonus_structure" as const,
        })),
        {
          label: "Total to artist",
          value: total,
          emphasis: "total" as const,
        },
      ],
      finalFormula: `max(${formatMoney(guarantee)}, ${formatPct(deal.percentage)} × ${formatMoney(netAfterExpenses)}) = ${formatMoney(basePayout)}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- door deal — not yet handled ----------
  return {
    supported: false,
    dealType: deal.dealType,
    reason:
      "Door deals aren't supported in the in-app tool yet. The math depends on door-only revenue separation that isn't captured here.",
  };
}

/** Format a percentage as e.g. "85%". */
function formatPct(p: number): string {
  return `${Math.round(p * 100)}%`;
}

/** Format money for inline use in formula strings (no $ symbol decoration). */
function formatMoney(n: number): string {
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

/** Evaluate a list of bonuses against the show's actual numbers. */
function applyBonuses(
  bonuses: Bonus[],
  ctx: { gross: number; tickets: number; capacity?: number },
) {
  const applied: { label: string; amount: number; reason: string }[] = [];
  const notTriggered: { label: string; amount: number; reason: string }[] = [];

  for (const b of bonuses) {
    if (b.type === "gross_threshold") {
      if (ctx.gross >= b.threshold) {
        applied.push({
          label: b.label,
          amount: b.amount,
          reason: `Gross ${ctx.gross.toLocaleString()} ≥ ${b.threshold.toLocaleString()}`,
        });
      } else {
        notTriggered.push({
          label: b.label,
          amount: b.amount,
          reason: `Gross ${ctx.gross.toLocaleString()} < ${b.threshold.toLocaleString()}`,
        });
      }
    } else if (b.type === "sellout") {
      if (ctx.capacity != null && ctx.tickets >= ctx.capacity * 0.95) {
        applied.push({
          label: b.label,
          amount: b.amount,
          reason: `${ctx.tickets} of ${ctx.capacity} sold`,
        });
      } else {
        notTriggered.push({
          label: b.label,
          amount: b.amount,
          reason:
            ctx.capacity != null
              ? `${ctx.tickets} of ${ctx.capacity} sold (sellout = ≥95%)`
              : `Capacity unknown — can't evaluate`,
        });
      }
    } else if (b.type === "attendance_threshold") {
      if (ctx.tickets >= b.threshold) {
        applied.push({
          label: b.label,
          amount: b.amount,
          reason: `${ctx.tickets} ≥ ${b.threshold}`,
        });
      } else {
        notTriggered.push({
          label: b.label,
          amount: b.amount,
          reason: `${ctx.tickets} < ${b.threshold}`,
        });
      }
    } else if (b.type === "tier_ratchet") {
      notTriggered.push({
        label: b.label,
        amount: 0,
        reason:
          "Tier ratchet detected — base math uses headline percentage only. Verify the tier clause manually.",
      });
    }
  }

  return {
    applied,
    notTriggered,
    totalApplied: applied.reduce((s, b) => s + b.amount, 0),
  };
}
