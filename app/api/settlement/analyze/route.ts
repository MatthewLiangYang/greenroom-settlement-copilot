/**
 * Deal-note ambiguity analysis endpoint.
 *
 * Always runs the local rule-based detector. When ANTHROPIC_API_KEY is set,
 * additionally calls Claude Sonnet 4.6 and merges its findings on top of the
 * rule-based baseline. The panel always has something useful to show.
 *
 * Returns:
 *   { issues: AmbiguityIssue[], analyzer: "rules" | "rules+ai" }
 */

import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";
import {
  detectAmbiguitiesByRules,
  type AmbiguityIssue,
} from "@/lib/ambiguityRules";
import type { Deal } from "@/db/schema";

export type { AmbiguityIssue } from "@/lib/ambiguityRules";

export type AmbiguityResponse = {
  issues: AmbiguityIssue[];
  analyzer: "rules" | "rules+ai";
};

const SYSTEM_PROMPT = `You are a senior settlement-ops advisor for an independent music venue (a 650-cap indie room in Nashville). You read booking deal emails for a living. Your job is to read the deal terms a booker captured for a single show and surface ambiguities that would cause a dispute at settlement time.

You know the venue lost $720 + agent goodwill last March on the "Coastal Spell" show because a deal email was ambiguous about whether a $900 marketing recoup was inside or outside the $2,500 expense cap. That class of mistake is what you are here to prevent.

You will be given:
1. The free-text deal notes the booker wrote (the canonical truth).
2. The structured deal fields entered into the system (sometimes drifted from the prose).
3. Issues already flagged by a rule-based detector — DO NOT duplicate these; only surface issues the rules missed.

Surface NEW issues in these categories (only what the rules missed):
- recoup_placement: A recoup (marketing, prior advance, etc.) whose relationship to the expense cap is unclear ("inside the cap" vs "in addition to the cap")
- structured_mismatch: A clear inconsistency between the prose and the structured field (e.g. prose says bonus threshold was renegotiated to $6,000 but structured field still shows $11,000)
- unresolved_term: A deal element that is explicitly "TBD" / "to be confirmed" / "subject to" / "pending"
- missing_term: A deal type (vs, % of net) where a critical input is omitted in both prose and structured fields
- variant_clause: A walkout pot, tier ratchet, escalator, or other clause that needs special calculation but isn't fully specified
- other: Anything else that would obviously cause friction at the settlement table

Severity:
- high: Will almost certainly cause a dispute
- medium: Likely to come up in the settlement conversation
- low: Worth a sentence of clarification but unlikely to blow up

Return STRICT JSON matching:
{
  "issues": [
    {
      "severity": "high" | "medium" | "low",
      "category": "<one of above>",
      "title": "<5-8 word headline>",
      "summary": "<1-2 sentences>",
      "suggestion": "<concrete one-line fix the booker should send the agent>",
      "evidence": "<short quoted phrase from the deal notes, under 20 words>"
    }
  ]
}

If the rules already caught everything important, return { "issues": [] }. Be precise. Be skeptical. Do not invent issues that aren't grounded in the actual text. No prose outside the JSON.`;

export async function POST(req: NextRequest) {
  const body = await req.json();
  const {
    dealNotesFreetext,
    dealType,
    structuredTerms,
  }: {
    dealNotesFreetext: string | null;
    dealType: string;
    structuredTerms: {
      guaranteeAmount: number | null;
      percentage: number | null;
      expenseCap: number | null;
      hospitalityCap: number | null;
    };
  } = body;

  // Build a partial Deal object for the rule detector.
  const dealForRules = {
    dealType,
    dealNotesFreetext,
    guaranteeAmount: structuredTerms.guaranteeAmount,
    percentage: structuredTerms.percentage,
    expenseCap: structuredTerms.expenseCap,
    hospitalityCap: structuredTerms.hospitalityCap,
    bonusesJson: null,
  } as unknown as Deal;

  // 1. Always run rule-based detector first.
  const ruleIssues = detectAmbiguitiesByRules(dealForRules);

  // 2. If no API key, return rule-based results only.
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || !dealNotesFreetext || dealNotesFreetext.trim().length < 10) {
    return NextResponse.json<AmbiguityResponse>({
      issues: ruleIssues,
      analyzer: "rules",
    });
  }

  // 3. With API key, additionally call Claude and merge.
  const client = new Anthropic({ apiKey });
  const userMessage = `Deal type (structured field): ${dealType}
Structured deal fields:
- Guarantee: ${structuredTerms.guaranteeAmount != null ? `$${structuredTerms.guaranteeAmount.toLocaleString()}` : "—"}
- Percentage: ${structuredTerms.percentage != null ? `${Math.round(structuredTerms.percentage * 100)}%` : "—"}
- Expense cap: ${structuredTerms.expenseCap != null ? `$${structuredTerms.expenseCap.toLocaleString()}` : "—"}
- Hospitality cap: ${structuredTerms.hospitalityCap != null ? `$${structuredTerms.hospitalityCap.toLocaleString()}` : "—"}

Deal notes (free text — the canonical truth from the booker):
"""
${dealNotesFreetext}
"""

Issues already flagged by rules (DO NOT duplicate):
${
  ruleIssues.length === 0
    ? "(none)"
    : ruleIssues.map((i) => `- [${i.severity}] ${i.title}`).join("\n")
}

Analyze for any ADDITIONAL ambiguities the rules missed. Return JSON only.`;

  try {
    const response = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      system: [
        {
          type: "text",
          text: SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{ role: "user", content: userMessage }],
    });

    const text = response.content
      .filter((c) => c.type === "text")
      .map((c) => (c as { type: "text"; text: string }).text)
      .join("");

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return NextResponse.json<AmbiguityResponse>({
        issues: ruleIssues,
        analyzer: "rules",
      });
    }

    const parsed = JSON.parse(jsonMatch[0]) as { issues: AmbiguityIssue[] };
    const aiIssues = (parsed.issues ?? []).map((i) => ({
      ...i,
      source: "ai" as const,
    }));

    // Merge: rule issues first (higher confidence on known patterns),
    // then AI issues. Dedup by category+title prefix.
    const merged = [...ruleIssues];
    for (const aiIssue of aiIssues) {
      const isDup = merged.some(
        (r) =>
          r.category === aiIssue.category &&
          r.title.toLowerCase().slice(0, 20) ===
            aiIssue.title.toLowerCase().slice(0, 20),
      );
      if (!isDup) merged.push(aiIssue);
    }

    // Re-sort by severity
    const sevOrder = { high: 0, medium: 1, low: 2 };
    merged.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity]);

    return NextResponse.json<AmbiguityResponse>({
      issues: merged,
      analyzer: "rules+ai",
    });
  } catch {
    // If Claude call fails, fall back to rule-based results.
    return NextResponse.json<AmbiguityResponse>({
      issues: ruleIssues,
      analyzer: "rules",
    });
  }
}
