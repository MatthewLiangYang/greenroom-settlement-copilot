"use client";

/**
 * AI ambiguity panel — calls /api/settlement/analyze on mount and renders
 * any issues the model finds. Designed to surface Coastal-Spell-class
 * ambiguities before the 2am settlement conversation.
 */

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Sparkles,
  Check,
  ChevronDown,
  ChevronUp,
  Mail,
  Cpu,
} from "lucide-react";
import type {
  AmbiguityIssue,
  AmbiguityResponse,
} from "@/app/api/settlement/analyze/route";

type Props = {
  showId: string;
  dealNotesFreetext: string | null;
  dealType: string;
  structuredTerms: {
    guaranteeAmount: number | null;
    percentage: number | null;
    expenseCap: number | null;
    hospitalityCap: number | null;
  };
};

const SEVERITY_META: Record<
  AmbiguityIssue["severity"],
  { label: string; bg: string; ring: string; fg: string; dot: string }
> = {
  high: {
    label: "High",
    bg: "bg-rose-50",
    ring: "ring-rose-200/80",
    fg: "text-rose-800",
    dot: "bg-rose-600",
  },
  medium: {
    label: "Medium",
    bg: "bg-amber-50",
    ring: "ring-amber-200/80",
    fg: "text-amber-800",
    dot: "bg-amber-600",
  },
  low: {
    label: "Low",
    bg: "bg-ink-100",
    ring: "ring-ink-200/80",
    fg: "text-ink-700",
    dot: "bg-ink-500",
  },
};

const CATEGORY_LABELS: Record<AmbiguityIssue["category"], string> = {
  recoup_placement: "Recoup placement",
  structured_mismatch: "Structured field mismatch",
  unresolved_term: "Unresolved term",
  missing_term: "Missing term",
  variant_clause: "Variant clause",
  other: "Other",
};

export function AmbiguityPanel({
  showId,
  dealNotesFreetext,
  dealType,
  structuredTerms,
}: Props) {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "result"; data: AmbiguityResponse }
  >({ kind: "loading" });
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    if (!dealNotesFreetext || dealNotesFreetext.trim().length < 10) {
      setState({
        kind: "result",
        data: { issues: [], analyzer: "rules" },
      });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/settlement/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dealNotesFreetext,
            dealType,
            structuredTerms,
          }),
        });
        const data = (await res.json()) as AmbiguityResponse;
        if (!cancelled) setState({ kind: "result", data });
      } catch {
        if (!cancelled)
          setState({
            kind: "result",
            data: { issues: [], analyzer: "rules" },
          });
      }
    })();
    return () => {
      cancelled = true;
    };
    // showId is intentionally a dep so the analysis re-runs across shows
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId]);

  if (state.kind === "loading") {
    return (
      <div className="mb-6 rounded-lg border border-ink-200/80 bg-white px-5 py-4 flex items-center gap-3">
        <div className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-50 ring-1 ring-brand-200/80">
          <Sparkles className="h-3.5 w-3.5 text-brand-700 animate-pulse" />
        </div>
        <div>
          <div className="text-[12.5px] font-medium text-ink-900">
            Analyzing deal notes for ambiguities…
          </div>
          <div className="text-[11px] text-ink-400 mt-0.5">
            Checking for Coastal-Spell-class issues before settlement.
          </div>
        </div>
      </div>
    );
  }

  const { issues, analyzer } = state.data;
  const analyzerLabel =
    analyzer === "rules+ai"
      ? "Pattern detector + Claude Sonnet 4.6"
      : "Pattern detector";

  if (issues.length === 0) {
    return (
      <div className="mb-6 rounded-lg border border-brand-200/60 bg-brand-50/30 px-5 py-4 flex items-center gap-3">
        <div className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-50 ring-1 ring-brand-200/80">
          <Check className="h-3.5 w-3.5 text-brand-700" />
        </div>
        <div className="flex-1">
          <div className="text-[12.5px] font-medium text-brand-900">
            Deal notes look clean
          </div>
          <div className="text-[11px] text-ink-500 mt-0.5">
            No ambiguities detected by {analyzerLabel.toLowerCase()}. Still scan
            the deal terms below before sign-off.
          </div>
        </div>
      </div>
    );
  }

  // Sort: high > medium > low
  const severityOrder = { high: 0, medium: 1, low: 2 };
  const sorted = [...issues].sort(
    (a, b) => severityOrder[a.severity] - severityOrder[b.severity],
  );

  const highCount = issues.filter((i) => i.severity === "high").length;

  return (
    <div className="mb-6 rounded-lg border border-amber-200/60 bg-amber-50/30 overflow-hidden">
      <button
        onClick={() => setExpanded((e) => !e)}
        className="w-full px-5 py-4 flex items-center gap-3 hover:bg-amber-50/40 transition-colors"
      >
        <div className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-amber-50 ring-1 ring-amber-300/60 shrink-0">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
        </div>
        <div className="flex-1 min-w-0 text-left">
          <div className="text-[12.5px] font-semibold text-amber-900">
            {issues.length} ambiguit{issues.length === 1 ? "y" : "ies"} found in
            deal notes
            {highCount > 0 && (
              <span className="text-rose-800 font-semibold">
                {" "}
                · {highCount} high-severity
              </span>
            )}
          </div>
          <div className="text-[11.5px] text-ink-600 mt-0.5">
            Resolve these with the agent now — not at 2am on settlement night.
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800 shrink-0">
          {analyzer === "rules+ai" ? (
            <Sparkles className="h-3 w-3" />
          ) : (
            <Cpu className="h-3 w-3" />
          )}
          {analyzer === "rules+ai" ? "Pattern + AI" : "Pattern"}
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 ml-1" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 ml-1" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="px-5 pb-5 space-y-3 border-t border-amber-200/40">
          {sorted.map((issue, i) => (
            <IssueCard key={i} issue={issue} />
          ))}
          <div className="pt-2 flex items-center justify-between text-[10.5px] text-ink-500">
            <span className="inline-flex items-center gap-1.5">
              {analyzer === "rules+ai" ? (
                <Sparkles className="h-3 w-3" />
              ) : (
                <Cpu className="h-3 w-3" />
              )}
              Analyzed by{" "}
              <span className="font-medium text-ink-700">{analyzerLabel}</span>
            </span>
            {analyzer === "rules" && (
              <span className="text-ink-400">
                Configure <code className="font-mono">ANTHROPIC_API_KEY</code>{" "}
                to layer Claude analysis on top.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function IssueCard({ issue }: { issue: AmbiguityIssue }) {
  const meta = SEVERITY_META[issue.severity];
  return (
    <div className="rounded-md bg-white ring-1 ring-ink-200/60 p-4">
      <div className="flex items-start gap-3">
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-medium ring-1 ring-inset shrink-0 mt-0.5 ${meta.bg} ${meta.fg} ${meta.ring}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
          {meta.label}
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="text-[13px] font-semibold text-ink-900">
              {issue.title}
            </div>
            <span className="text-[10.5px] uppercase tracking-wider text-ink-400 font-medium">
              {CATEGORY_LABELS[issue.category]}
            </span>
            {issue.source === "ai" && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-medium uppercase tracking-wider bg-sky-50 text-sky-800 ring-1 ring-sky-200/60">
                <Sparkles className="h-2.5 w-2.5" />
                AI
              </span>
            )}
          </div>
          <p className="text-[12.5px] text-ink-700 mt-1.5 leading-relaxed">
            {issue.summary}
          </p>
          {issue.evidence && (
            <div className="mt-2 text-[11.5px] text-ink-500 border-l-2 border-ink-200 pl-3 italic">
              &ldquo;{issue.evidence}&rdquo;
            </div>
          )}
          <div className="mt-3 rounded-md bg-brand-50/40 ring-1 ring-brand-200/40 px-3 py-2 flex items-start gap-2">
            <Mail className="h-3 w-3 text-brand-700 mt-0.5 shrink-0" />
            <div className="text-[11.5px] text-ink-700 leading-relaxed">
              <span className="font-medium text-brand-800">Send to agent:</span>{" "}
              {issue.suggestion}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
