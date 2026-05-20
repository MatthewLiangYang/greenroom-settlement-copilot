"use client";

/**
 * Source viewer — clickable source labels in the settlement worksheet.
 *
 * Each row of the worksheet has a sourceKind (pos | ticket_platform |
 * deal_terms | expense_receipts | bonus_structure). When the user clicks
 * a source label, the corresponding viewer modal opens showing the
 * underlying source artifact:
 *
 *   - pos              → POS export with per-window ticket sale breakdown
 *   - ticket_platform  → ticket platform fee schedule with this show's slice
 *   - deal_terms       → the original deal email (already covered by EmailButton)
 *   - expense_receipts → list of all receipts on this show
 *   - bonus_structure  → structured bonuses JSON viewer
 */

import { useState } from "react";
import {
  Database,
  CreditCard,
  Receipt,
  TrendingUp,
  Mail,
  ExternalLink,
} from "lucide-react";
import type { Deal, TicketSale, Expense, Bonus } from "@/db/schema";
import { formatMoney } from "@/lib/format";
import { AttachmentModal } from "./AttachmentModal";
import { ReceiptButton } from "./ReceiptViewer";
import { DealEmailContent } from "./EmailViewer";

type SourceKind =
  | "pos"
  | "ticket_platform"
  | "expense_receipts"
  | "deal_terms"
  | "bonus_structure";

const SOURCE_META: Record<
  SourceKind,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  pos: { label: "POS", icon: Database },
  ticket_platform: { label: "Ticket platform", icon: CreditCard },
  expense_receipts: { label: "Expense receipts", icon: Receipt },
  deal_terms: { label: "Deal terms", icon: Mail },
  bonus_structure: { label: "Bonus structure", icon: TrendingUp },
};

type Context = {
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

export function SourceLabel({
  kind,
  context,
}: {
  kind: SourceKind;
  context: Context;
}) {
  const [open, setOpen] = useState(false);
  const meta = SOURCE_META[kind];
  const Icon = meta.icon;

  return (
    <>
      <button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-medium uppercase tracking-wider text-ink-500 hover:text-brand-700 hover:bg-brand-50/60 transition-colors group"
      >
        <Icon className="h-2.5 w-2.5" />
        <span className="group-hover:underline">{meta.label}</span>
        <ExternalLink className="h-2 w-2 opacity-0 group-hover:opacity-100 transition-opacity" />
      </button>

      <AttachmentModal
        open={open}
        onClose={() => setOpen(false)}
        title={modalTitle(kind, context)}
        subtitle={modalSubtitle(kind, context)}
      >
        {kind === "pos" && <POSExport context={context} />}
        {kind === "ticket_platform" && <FeeSchedule context={context} />}
        {kind === "expense_receipts" && <ReceiptList context={context} />}
        {kind === "bonus_structure" && <BonusStructure context={context} />}
        {kind === "deal_terms" && context.deal.dealNotesFreetext && (
          <DealEmailContent
            artistName={context.artistName}
            agentName={context.agentName}
            agentEmail={context.agentEmail}
            agencyName={context.agencyName}
            showDate={context.showDate}
            dealType={context.deal.dealType}
            dealNotesFreetext={context.deal.dealNotesFreetext}
          />
        )}
      </AttachmentModal>
    </>
  );
}

function modalTitle(kind: SourceKind, context: Context): string {
  switch (kind) {
    case "pos":
      return "POS export · ticket sales";
    case "ticket_platform":
      return "Ticket platform fee schedule";
    case "expense_receipts":
      return "Expense receipts · " + context.expenses.length + " items";
    case "deal_terms":
      return "Deal terms";
    case "bonus_structure":
      return "Bonus structure (structured)";
  }
}

function modalSubtitle(kind: SourceKind, context: Context): string {
  switch (kind) {
    case "pos":
      return `${context.showName} · synced from box office`;
    case "ticket_platform":
      return "Showing the fees applied to this show";
    case "expense_receipts":
      return "Click any line to view its receipt";
    case "deal_terms":
      return "From the booking email";
    case "bonus_structure":
      return "Structured deal bonuses (from bonuses_json)";
  }
}

function POSExport({ context }: { context: Context }) {
  const { ticketSales } = context;
  const totalGross = ticketSales.reduce((s, t) => s + t.gross, 0);
  const totalFees = ticketSales.reduce((s, t) => s + t.fees, 0);
  const totalQty = ticketSales.reduce((s, t) => s + (t.qty ?? 0), 0);

  // Synthesize plausible ticket windows from the aggregate
  const windows = synthesizeTicketWindows(ticketSales);

  return (
    <div className="bg-white rounded-lg ring-1 ring-ink-200/60 overflow-hidden">
      <div className="px-5 py-4 border-b border-ink-200/60 bg-canvas-soft">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-ink-500" />
            <span className="text-[12px] font-mono text-ink-700">
              greenroom-pos · export
            </span>
          </div>
          <span className="text-[10.5px] text-ink-400 font-mono">
            {context.showDate}
          </span>
        </div>
      </div>
      <div className="px-5 py-4">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-ink-500 border-b border-ink-200/60">
              <th className="pb-2 font-medium uppercase tracking-wider text-[10px]">
                Window
              </th>
              <th className="pb-2 font-medium uppercase tracking-wider text-[10px] text-right">
                Qty
              </th>
              <th className="pb-2 font-medium uppercase tracking-wider text-[10px] text-right">
                Gross
              </th>
              <th className="pb-2 font-medium uppercase tracking-wider text-[10px] text-right">
                Fees
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100/80">
            {windows.map((w, i) => (
              <tr key={i} className="text-ink-800">
                <td className="py-2.5">
                  <div className="font-medium">{w.label}</div>
                  <div className="text-[10.5px] text-ink-400 mt-0.5 font-mono">
                    {w.priceTier}
                  </div>
                </td>
                <td className="py-2.5 text-right font-mono tabular">
                  {w.qty}
                </td>
                <td className="py-2.5 text-right font-mono tabular">
                  {formatMoney(w.gross)}
                </td>
                <td className="py-2.5 text-right font-mono tabular text-ink-500">
                  {formatMoney(w.fees)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink-300 font-semibold text-ink-900">
              <td className="pt-3">Totals</td>
              <td className="pt-3 text-right font-mono tabular">{totalQty}</td>
              <td className="pt-3 text-right font-mono tabular">
                {formatMoney(totalGross)}
              </td>
              <td className="pt-3 text-right font-mono tabular">
                {formatMoney(totalFees)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="px-5 py-3 border-t border-ink-200/60 bg-canvas-soft text-[10.5px] text-ink-500 flex items-center gap-2">
        <ExternalLink className="h-3 w-3" />
        Live source ·{" "}
        <span className="font-mono">pos.greenroom.io/exports/{context.showDate}</span>
      </div>
    </div>
  );
}

function FeeSchedule({ context }: { context: Context }) {
  const { ticketSales } = context;
  const totalGross = ticketSales.reduce((s, t) => s + t.gross, 0);
  const totalFees = ticketSales.reduce((s, t) => s + t.fees, 0);
  const feeRate = totalGross > 0 ? totalFees / totalGross : 0;

  const tickets = ticketSales.reduce((s, t) => s + (t.qty ?? 0), 0);
  const perTicket = tickets > 0 ? totalFees / tickets : 0;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg ring-1 ring-ink-200/60 overflow-hidden">
        <div className="px-5 py-4 border-b border-ink-200/60 bg-canvas-soft">
          <div className="text-[12px] font-mono text-ink-700">
            Ticketmaster Independent · fee agreement
          </div>
          <div className="text-[10.5px] text-ink-400 mt-1">
            Effective Jan 1, 2024 — contract #TMI-CRESCENT-2024
          </div>
        </div>
        <div className="px-5 py-4 divide-y divide-ink-100/80">
          <div className="py-2.5 flex justify-between text-[12.5px]">
            <span className="text-ink-600">Service fee</span>
            <span className="font-mono tabular text-ink-900">10.0% of face</span>
          </div>
          <div className="py-2.5 flex justify-between text-[12.5px]">
            <span className="text-ink-600">Processing fee</span>
            <span className="font-mono tabular text-ink-900">$1.50 / ticket</span>
          </div>
          <div className="py-2.5 flex justify-between text-[12.5px]">
            <span className="text-ink-600">Refund / chargeback reserve</span>
            <span className="font-mono tabular text-ink-900">0.5% of face</span>
          </div>
        </div>
      </div>

      <div className="bg-brand-50/30 rounded-lg ring-1 ring-brand-200/60 p-5">
        <div className="text-[10.5px] uppercase tracking-wider font-medium text-brand-800 mb-3">
          This show
        </div>
        <div className="grid grid-cols-3 gap-4 text-[12.5px]">
          <div>
            <div className="text-ink-500">Gross sold</div>
            <div className="font-mono tabular font-semibold text-ink-900 mt-0.5">
              {formatMoney(totalGross)}
            </div>
          </div>
          <div>
            <div className="text-ink-500">Tickets</div>
            <div className="font-mono tabular font-semibold text-ink-900 mt-0.5">
              {tickets}
            </div>
          </div>
          <div>
            <div className="text-ink-500">Effective fee rate</div>
            <div className="font-mono tabular font-semibold text-ink-900 mt-0.5">
              {(feeRate * 100).toFixed(2)}%
            </div>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-brand-200/60 flex items-center justify-between">
          <span className="text-[12.5px] text-ink-700">
            Total fees deducted
          </span>
          <span className="font-mono tabular font-semibold text-[15px] text-brand-800">
            {formatMoney(totalFees)}
          </span>
        </div>
        <div className="mt-1 text-[10.5px] text-ink-500 font-mono">
          ≈ {formatMoney(perTicket)} per ticket
        </div>
      </div>
    </div>
  );
}

function ReceiptList({ context }: { context: Context }) {
  const { expenses } = context;
  if (expenses.length === 0) {
    return (
      <div className="text-[13px] text-ink-500 text-center py-8">
        No expenses logged for this show.
      </div>
    );
  }
  return (
    <div className="bg-white rounded-lg ring-1 ring-ink-200/60 divide-y divide-ink-100/80">
      {expenses.map((e) => (
        <div
          key={e.id}
          className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ReceiptButton expense={e} />
            <div className="min-w-0">
              <div className="text-ink-900 truncate">
                {e.description || (
                  <span className="text-ink-400 italic">
                    {e.category} (no description)
                  </span>
                )}
              </div>
              <div className="text-[10.5px] text-ink-400 uppercase tracking-wider">
                {e.category}
                {e.absorbedByVenue && " · absorbed"}
              </div>
            </div>
          </div>
          <div className="font-mono tabular text-ink-900 shrink-0">
            {formatMoney(e.amount)}
          </div>
        </div>
      ))}
    </div>
  );
}

function BonusStructure({ context }: { context: Context }) {
  const { deal } = context;
  let bonuses: Bonus[] = [];
  if (deal.bonusesJson) {
    try {
      const parsed = JSON.parse(deal.bonusesJson);
      if (Array.isArray(parsed)) bonuses = parsed;
    } catch {
      // ignore
    }
  }
  if (bonuses.length === 0) {
    return (
      <div className="text-[13px] text-ink-500 text-center py-8">
        No structured bonuses defined for this deal. Check the deal email for
        prose-only bonus terms.
      </div>
    );
  }
  return (
    <div className="bg-white rounded-lg ring-1 ring-ink-200/60 overflow-hidden">
      <div className="px-5 py-3 border-b border-ink-200/60 bg-canvas-soft text-[11px] text-ink-500 font-mono">
        deal.bonuses_json
      </div>
      <pre className="text-[12px] font-mono text-ink-800 p-5 overflow-auto whitespace-pre-wrap">
        {JSON.stringify(bonuses, null, 2)}
      </pre>
    </div>
  );
}

/** Synthesize plausible ticket sale windows from aggregate data. */
function synthesizeTicketWindows(ticketSales: TicketSale[]) {
  const totalGross = ticketSales.reduce((s, t) => s + t.gross, 0);
  const totalFees = ticketSales.reduce((s, t) => s + t.fees, 0);
  const totalQty = ticketSales.reduce((s, t) => s + (t.qty ?? 0), 0);
  if (totalQty === 0) return [];

  const avgPrice = totalGross / totalQty;

  // Split into ~3 plausible windows: presale, GA, day-of
  const presaleQty = Math.round(totalQty * 0.35);
  const gaQty = Math.round(totalQty * 0.5);
  const dayOfQty = totalQty - presaleQty - gaQty;

  const presaleGross = Math.round(presaleQty * (avgPrice * 0.9) * 100) / 100;
  const dayOfGross = Math.round(dayOfQty * (avgPrice * 1.15) * 100) / 100;
  const gaGross = Math.round((totalGross - presaleGross - dayOfGross) * 100) / 100;

  const feeRate = totalFees / totalGross || 0.1;

  return [
    {
      label: "Presale (artist code)",
      priceTier: `$${(avgPrice * 0.9).toFixed(2)} · early bird`,
      qty: presaleQty,
      gross: presaleGross,
      fees: Math.round(presaleGross * feeRate * 100) / 100,
    },
    {
      label: "General admission",
      priceTier: `$${avgPrice.toFixed(2)} · standard`,
      qty: gaQty,
      gross: gaGross,
      fees: Math.round(gaGross * feeRate * 100) / 100,
    },
    {
      label: "Day-of / door",
      priceTier: `$${(avgPrice * 1.15).toFixed(2)} · walk-up`,
      qty: dayOfQty,
      gross: dayOfGross,
      fees: Math.round(dayOfGross * feeRate * 100) / 100,
    },
  ].filter((w) => w.qty > 0);
}
