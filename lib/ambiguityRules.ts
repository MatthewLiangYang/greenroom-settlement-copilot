/**
 * Rule-based ambiguity detector — deterministic local analysis that runs
 * without an API key. Scans deal_notes_freetext + structured fields for
 * the same six categories the Claude analyzer looks for, using regex and
 * heuristics grounded in the patterns we found in the real database.
 *
 * Deployed in two modes:
 *   1. No ANTHROPIC_API_KEY → rules only (this file is the whole analysis)
 *   2. ANTHROPIC_API_KEY set → rules baseline + Claude on top, merged
 *
 * Why rules at all when we have Claude? Three reasons:
 *   - Demo reliability (no API dependency for showcase shows)
 *   - Always-on baseline coverage (catches known patterns even if Claude
 *     mis-prioritizes them)
 *   - Cost (rules are free; Claude is paid)
 */

import type { Deal } from "@/db/schema";

export type AmbiguityIssue = {
  severity: "high" | "medium" | "low";
  category:
    | "recoup_placement"
    | "structured_mismatch"
    | "unresolved_term"
    | "missing_term"
    | "variant_clause"
    | "other";
  title: string;
  summary: string;
  suggestion: string;
  evidence?: string;
  /** Which analyzer surfaced this issue. */
  source?: "rules" | "ai";
};

export function detectAmbiguitiesByRules(deal: Deal): AmbiguityIssue[] {
  const issues: AmbiguityIssue[] = [];
  const notes = deal.dealNotesFreetext ?? "";

  if (notes.trim().length < 10) return issues;

  // ---- Rule 1: explicit "confirm before settlement" flag from the booker ----
  // Mariana sometimes annotates her own notes when she knows a term drifted.
  // These are always high-severity by definition — the booker herself flagged them.
  const confirmMatch = notes.match(/\[([^\]]*confirm before settlement[^\]]*)\]/i);
  if (confirmMatch) {
    issues.push({
      severity: "high",
      category: "structured_mismatch",
      title: "Booker flagged this deal for pre-settlement verification",
      summary:
        "Mariana's own bracketed note says 'confirm before settlement.' " +
        "She knew a term drifted. Don't let it slip to the 2am conversation.",
      suggestion:
        "Reply to the agent in writing to lock in the noted clarification. " +
        "Add the confirmation reply to the deal record so future settlements can reference it.",
      evidence: confirmMatch[1].slice(0, 140),
      source: "rules",
    });
  }

  // ---- Rule 2: explicit renegotiation language with a number drift ----
  // Patterns like "bonus threshold dropped to $6,000" or "(was 75/25)" indicate
  // the structured field may not have been updated.
  const renegotiationPatterns: RegExp[] = [
    /(threshold|guarantee|cap|split|percentage|rate)\s+(?:was|originally|previously)\s+\$?[\d,/]+/i,
    /(?:dropped|raised|changed|updated|moved)\s+(?:to|from)\s+\$?[\d,]+/i,
    /\(?\s*was\s+\$?[\d,/]+\s*\)?/i,
  ];
  const renegMatched = renegotiationPatterns
    .map((p) => notes.match(p))
    .find((m) => m != null);
  if (renegMatched && !confirmMatch) {
    issues.push({
      severity: "high",
      category: "structured_mismatch",
      title: "Deal terms appear to have been renegotiated",
      summary:
        "Notes reference an updated/original value — the structured fields in " +
        "Greenroom may still reflect the pre-negotiation number. Verify before the math runs.",
      suggestion:
        "Open the deal record, compare structured fields (guarantee, percentage, expense cap, " +
        "bonuses_json) against the latest prose, and update any stale value.",
      evidence: renegMatched[0].slice(0, 140),
      source: "rules",
    });
  }

  // ---- Rule 3: recoup mentioned without clear cap relationship ----
  // The Coastal Spell pattern. Look for "$X marketing recoup" or similar,
  // and check if there's an explicit "inside" / "outside" / "in addition to"
  // clarifier nearby.
  const recoupPattern =
    /\$?[\d,]+\s+(marketing|prior\s+advance|production|damages?)\s+recoup/i;
  const recoupMatch = notes.match(recoupPattern);
  if (recoupMatch && deal.expenseCap != null) {
    const clarifierPattern =
      /(inside|outside|in addition to|separate from|on top of|part of|included in|within)\b[^.;]{0,40}\b(cap|expense|allowance)/i;
    const hasClarifier = clarifierPattern.test(notes);
    if (!hasClarifier) {
      issues.push({
        severity: "high",
        category: "recoup_placement",
        title: "Recoup placement vs expense cap unclear",
        summary:
          `A ${recoupMatch[1]} recoup is mentioned but its relationship to the $${deal.expenseCap.toLocaleString()} ` +
          "expense cap is not stated. This is the exact pattern of the March 2025 Coastal Spell dispute " +
          "($720 venue concession + agent goodwill cost).",
        suggestion:
          `Email the agent: "Confirming the ${recoupMatch[1]} recoup is INSIDE the $${deal.expenseCap.toLocaleString()} expense cap ` +
          "(reducing available expense allowance), not in addition to it. Please reply 'confirmed.'",
        evidence: recoupMatch[0],
        source: "rules",
      });
    }
  }

  // ---- Rule 4: walkout pot with ambiguous trigger ----
  // Walkout pot mentioned alongside BOTH a dollar threshold AND a breakeven
  // condition — these can produce different settlements.
  const hasWalkoutPot = /walkout\s+pot/i.test(notes);
  if (hasWalkoutPot) {
    const hasBreakeven = /breakeven|incremental\s+gross/i.test(notes);
    const hasDollarThreshold = /above\s+\$?[\d,]+/i.test(notes);
    if (hasBreakeven && hasDollarThreshold) {
      const walkoutMatch = notes.match(/walkout\s+pot[^.;]*[.;]?/i);
      issues.push({
        severity: "medium",
        category: "variant_clause",
        title: "Walkout pot has two possible triggers",
        summary:
          "The walkout pot is described with both a dollar threshold and a breakeven " +
          "condition. These produce different settlements — clarify which applies.",
        suggestion:
          "Email the agent: 'For the walkout pot — please confirm whether the trigger is " +
          "the specific dollar threshold, the breakeven on guarantee + expenses, or both stacking. " +
          "These yield different artist totals.'",
        evidence: walkoutMatch?.[0]?.slice(0, 140) ?? "walkout pot",
        source: "rules",
      });
    } else {
      // Walkout pot mentioned but only one trigger — still flag as variant
      issues.push({
        severity: "low",
        category: "variant_clause",
        title: "Walkout pot requires manual review",
        summary:
          "A walkout pot is part of this deal. The base settlement math does not " +
          "automatically calculate walkout earnings — verify the prose calculation manually.",
        suggestion:
          "After the base math runs, manually compute the walkout earnings per the deal " +
          "definition and add to the settlement.",
        evidence: notes.match(/walkout\s+pot[^.;]*/i)?.[0]?.slice(0, 140),
        source: "rules",
      });
    }
  }

  // ---- Rule 5: tier ratchet / escalator clauses ----
  const tierRatchetPattern = /tier\s+ratchet|ratchet|escalator|escalat\w+/i;
  if (tierRatchetPattern.test(notes)) {
    const match = notes.match(/[^.;]*(?:ratchet|escalator|escalat\w+)[^.;]*/i);
    issues.push({
      severity: "medium",
      category: "variant_clause",
      title: "Tier ratchet / escalator clause",
      summary:
        "Deal contains a percentage escalator — the headline percentage doesn't apply uniformly. " +
        "The base math uses the headline percentage only. Verify which tier this show falls into.",
      suggestion:
        "Determine which tier the actual gross/attendance falls into and apply the corresponding " +
        "percentage. Cross-reference against deal notes to confirm.",
      evidence: match?.[0]?.slice(0, 140),
      source: "rules",
    });
  }

  // ---- Rule 6: unresolved terms (TBD, TBC, pending, subject to, etc.) ----
  const unresolvedPattern =
    /\b(TBD|TBC|TBA|to\s+be\s+(?:confirmed|determined|decided)|subject\s+to|pending|we'?ll\s+(?:work|figure|sort))\b[^.;,]{0,80}/i;
  const unresolvedMatch = notes.match(unresolvedPattern);
  if (unresolvedMatch) {
    issues.push({
      severity: "medium",
      category: "unresolved_term",
      title: "Unresolved deal term",
      summary:
        `Deal contains "${unresolvedMatch[1].toUpperCase()}" language — at least one ` +
        "term is not finalized. Resolve before show day to avoid a settlement-table surprise.",
      suggestion:
        "Pin down the open term in writing with the agent. The current setup means " +
        "settlement will block until this is resolved.",
      evidence: unresolvedMatch[0].slice(0, 140),
      source: "rules",
    });
  }

  // ---- Rule 7: vs deal missing required structured fields ----
  if (deal.dealType === "vs") {
    const missing: string[] = [];
    if (deal.guaranteeAmount == null) missing.push("guarantee amount");
    if (deal.percentage == null) missing.push("percentage");
    if (deal.expenseCap == null) missing.push("expense cap");
    if (missing.length > 0) {
      issues.push({
        severity: "high",
        category: "missing_term",
        title: "Vs deal missing required field",
        summary:
          `This vs deal can't be settled until the following is specified: ${missing.join(", ")}.`,
        suggestion: `Confirm with the agent and update the structured fields: ${missing
          .map((m) => `"${m}"`)
          .join(", ")}.`,
        source: "rules",
      });
    }
  }

  // ---- Rule 8: deal references external document ----
  // "Per the deal memo," "see email thread," etc. — settlement should not
  // depend on Mariana's email archive.
  const externalRefPattern =
    /per the deal memo|see\s+(?:the\s+)?email\s+thread|see\s+attached|as\s+discussed(?:\s+(?:on|in))?|per\s+(?:our|the)\s+(?:call|conversation|meeting)/i;
  const externalRefMatch = notes.match(externalRefPattern);
  if (externalRefMatch) {
    issues.push({
      severity: "low",
      category: "other",
      title: "Deal references an external document",
      summary:
        "Deal notes point to another document or conversation for some terms. Settlement " +
        "should not depend on Mariana's email archive — pull the referenced terms into the " +
        "deal record so the canonical source is in Greenroom.",
      suggestion:
        "Open the referenced email/memo, copy the relevant terms into deal_notes_freetext, " +
        "and update structured fields if needed.",
      evidence: externalRefMatch[0],
      source: "rules",
    });
  }

  // ---- Rule 9: hospitality cap mentioned without dollar amount ----
  const hospitalityCapTextOnly = /hospitality\s+cap(?!\s+\$)/i.test(notes);
  if (hospitalityCapTextOnly && deal.hospitalityCap == null) {
    issues.push({
      severity: "low",
      category: "missing_term",
      title: "Hospitality cap mentioned but no dollar amount",
      summary:
        "Notes reference a hospitality cap, but no dollar amount is captured in the " +
        "structured field. Without a number, the cap is unenforceable.",
      suggestion:
        "Confirm the hospitality cap dollar amount with the agent and store it in the deal record.",
      source: "rules",
    });
  }

  // Sort by severity (high → low)
  const sevOrder = { high: 0, medium: 1, low: 2 };
  issues.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity]);

  return issues;
}
