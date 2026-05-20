"use client";

/**
 * Email viewer — "View original email" button on the Deal terms card.
 *
 * Renders a Gmail-style thread reconstructed from the deal notes + agent /
 * artist metadata. Same product story as the receipt viewer: every piece of
 * the settlement should be one click away from its source artifact.
 */

import { useState } from "react";
import { Mail, Star, Reply, Forward, MoreVertical } from "lucide-react";
import { AttachmentModal } from "./AttachmentModal";
import { formatShowDateFull } from "@/lib/format";

export type Props = {
  artistName: string;
  agentName: string | null;
  agentEmail: string | null;
  agencyName: string | null;
  showDate: string;
  dealType: string;
  dealNotesFreetext: string;
};

const DEAL_TYPE_LABEL: Record<string, string> = {
  flat: "Flat guarantee",
  percentage_of_gross: "% of gross",
  percentage_of_net: "% of net",
  vs: "Vs deal",
  door: "Door deal",
};

export function EmailButton({
  artistName,
  agentName,
  agentEmail,
  agencyName,
  showDate,
  dealType,
  dealNotesFreetext,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-brand-50/60 ring-1 ring-brand-200/60 text-[11px] font-medium text-brand-700 hover:bg-brand-100 transition-colors"
      >
        <Mail className="h-3 w-3" />
        View original email
      </button>

      <AttachmentModal
        open={open}
        onClose={() => setOpen(false)}
        title="Original deal email"
        subtitle={`The thread Mariana referenced when entering deal terms`}
      >
        <DealEmailContent
          artistName={artistName}
          agentName={agentName}
          agentEmail={agentEmail}
          agencyName={agencyName}
          showDate={showDate}
          dealType={dealType}
          dealNotesFreetext={dealNotesFreetext}
        />
      </AttachmentModal>
    </>
  );
}

export function DealEmailContent({
  artistName,
  agentName,
  agentEmail,
  agencyName,
  showDate,
  dealType,
  dealNotesFreetext,
}: Props) {
  const fromName = agentName ?? "Booking agent";
  const fromEmail = agentEmail ?? "agent@agency.com";
  const initials = (fromName ?? "BA")
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  // Email date — typically a few weeks before the show
  const showDateObj = new Date(showDate);
  const emailDate = new Date(showDateObj);
  emailDate.setDate(emailDate.getDate() - 32);
  const emailDateString = emailDate.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const emailTime = "10:43 AM";

  return (
    <div className="bg-white rounded-lg ring-1 ring-ink-200/60 shadow-sm">
      {/* Gmail toolbar */}
      <div className="flex items-center gap-1.5 px-4 py-2.5 border-b border-ink-200/60">
        <button className="p-1.5 rounded hover:bg-ink-100 text-ink-500" title="Reply">
          <Reply className="h-3.5 w-3.5" />
        </button>
        <button className="p-1.5 rounded hover:bg-ink-100 text-ink-500" title="Forward">
          <Forward className="h-3.5 w-3.5" />
        </button>
        <button className="p-1.5 rounded hover:bg-ink-100 text-ink-500" title="Star">
          <Star className="h-3.5 w-3.5" />
        </button>
        <div className="flex-1" />
        <button className="p-1.5 rounded hover:bg-ink-100 text-ink-500">
          <MoreVertical className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Subject */}
      <div className="px-5 pt-4 pb-3 border-b border-ink-200/60">
        <div className="flex items-center gap-2 mb-1">
          <h2 className="text-[16px] font-medium text-ink-900 flex-1">
            {artistName} · {formatShowDateFull(showDate)} · {DEAL_TYPE_LABEL[dealType] ?? dealType}
          </h2>
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-ink-100 text-ink-600">
            Inbox
          </span>
        </div>
        <div className="text-[11px] text-ink-400">
          1 message · thread linked to deal record
        </div>
      </div>

      {/* Email message */}
      <div className="px-5 py-5">
        <div className="flex items-start gap-3 mb-4">
          <div className="h-9 w-9 rounded-full bg-gradient-to-br from-brand-500 to-brand-800 flex items-center justify-center text-white text-[12px] font-medium shrink-0">
            {initials}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-[13px] font-semibold text-ink-900">
                {fromName}
              </span>
              <span className="text-[11.5px] text-ink-500">
                &lt;{fromEmail}&gt;
              </span>
              {agencyName && (
                <span className="text-[11px] text-ink-400">
                  · {agencyName}
                </span>
              )}
            </div>
            <div className="text-[11px] text-ink-400 mt-0.5">
              to{" "}
              <span className="text-ink-700 font-medium">
                Mariana Reyes &lt;mariana@thecrescent.com&gt;
              </span>
              <span className="mx-1.5">·</span>
              {emailDateString}, {emailTime}
            </div>
          </div>
        </div>

        <div className="text-[13px] text-ink-800 leading-relaxed pl-12 whitespace-pre-wrap">
          Hey Mariana,
          {"\n\n"}
          Confirming the deal for {artistName} at The Crescent on{" "}
          {formatShowDateFull(showDate)}. Terms below.
          {"\n\n"}
          <span className="font-medium text-ink-900">{dealNotesFreetext}</span>
          {"\n\n"}
          Let me know if anything looks off. Sending the rider + tech advance
          separately next week.
          {"\n\n"}
          Thanks,
          {"\n"}
          {fromName}
          {agencyName && (
            <>
              {"\n"}
              <span className="text-ink-500">{agencyName}</span>
            </>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-ink-200/60 flex items-center gap-2">
          <button className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md ring-1 ring-ink-200 hover:bg-ink-50 text-[11.5px] text-ink-700 font-medium">
            <Reply className="h-3 w-3" />
            Reply
          </button>
          <button className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md ring-1 ring-ink-200 hover:bg-ink-50 text-[11.5px] text-ink-700 font-medium">
            <Forward className="h-3 w-3" />
            Forward
          </button>
        </div>
      </div>

      {/* Provenance footer */}
      <div className="px-5 py-3 border-t border-ink-200/60 bg-canvas-soft rounded-b-lg text-[10.5px] text-ink-500 flex items-center gap-2">
        <Mail className="h-3 w-3" />
        Email retrieved from{" "}
        <span className="font-mono text-ink-700">mariana@thecrescent.com</span>{" "}
        · synced{" "}
        {showDateObj.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        })}
      </div>
    </div>
  );
}
