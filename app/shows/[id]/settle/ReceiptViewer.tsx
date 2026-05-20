"use client";

/**
 * Receipt viewer — paperclip button next to each expense line.
 *
 * For the prototype we render a styled fake receipt from the expense data
 * rather than hosting actual uploaded files. In production this would point
 * to S3 / object storage with real scanned uploads. The UI affordance is
 * what matters for the case study: a one-click way to ground the number
 * in a source document.
 */

import { useState } from "react";
import { Paperclip, Upload, Camera, CheckCircle2 } from "lucide-react";
import type { Expense } from "@/db/schema";
import { formatMoney } from "@/lib/format";
import { AttachmentModal } from "./AttachmentModal";

const VENDOR_BY_CATEGORY: Record<Expense["category"], string> = {
  sound: "Sound Engineering Co.",
  lights: "Stage Lighting Rental",
  hospitality: "Whiskey Wholesale + Catering",
  marketing: "Local Press & Digital Ads",
  production: "Stage Hands Local 257",
  security: "Nashville Event Security",
  backline: "Backline Rental Nashville",
  other: "Vendor",
};

const RECEIPT_TYPE: Record<Expense["category"], string> = {
  sound: "Service invoice",
  lights: "Equipment rental",
  hospitality: "Bar + catering receipt",
  marketing: "Ad spend invoice",
  production: "Labor receipt",
  security: "Service invoice",
  backline: "Rental receipt",
  other: "Receipt",
};

// Deterministic: most expenses have receipts, some don't (realistic — Mariana
// doesn't always get a paper trail for cash hospitality runs etc.)
function hasReceipt(expense: Expense): boolean {
  const last = expense.id.charCodeAt(expense.id.length - 1);
  return last % 5 !== 0;
}

export function ReceiptButton({ expense }: { expense: Expense }) {
  const [open, setOpen] = useState(false);
  const present = hasReceipt(expense);

  return (
    <>
      <button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={`shrink-0 h-6 w-6 rounded-md flex items-center justify-center transition-colors ${
          present
            ? "bg-brand-50/60 ring-1 ring-brand-200/60 text-brand-700 hover:bg-brand-100"
            : "bg-ink-50 ring-1 ring-ink-200/60 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
        }`}
        aria-label={present ? "View receipt" : "Upload receipt"}
        title={present ? "View receipt" : "Upload receipt"}
      >
        {present ? (
          <Paperclip className="h-3 w-3" />
        ) : (
          <Upload className="h-3 w-3" />
        )}
      </button>

      <AttachmentModal
        open={open}
        onClose={() => setOpen(false)}
        title={present ? "Receipt — " + VENDOR_BY_CATEGORY[expense.category] : "Upload receipt"}
        subtitle={
          present
            ? RECEIPT_TYPE[expense.category] + " · attached by Mariana"
            : "No receipt attached yet — drag a file here or click to upload"
        }
      >
        {present ? <ReceiptScan expense={expense} /> : <UploadDropzone />}
      </AttachmentModal>
    </>
  );
}

function ReceiptScan({ expense }: { expense: Expense }) {
  const vendor = VENDOR_BY_CATEGORY[expense.category];
  const description = expense.description ?? VENDOR_BY_CATEGORY[expense.category];
  // Generate plausible-looking receipt date from enteredAt
  const enteredAt =
    expense.enteredAt instanceof Date
      ? expense.enteredAt
      : new Date(expense.enteredAt);
  const receiptDate = enteredAt.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const receiptTime = enteredAt.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  const receiptId = expense.id.slice(-6).toUpperCase();

  // Decompose amount into plausible line items
  const items = decomposeAmount(expense.amount, expense.category, description);
  const subtotal = items.reduce((s, i) => s + i.price, 0);
  const tax = Math.round((expense.amount - subtotal) * 100) / 100;

  return (
    <div className="flex justify-center">
      <div
        className="font-mono bg-[#fefdf8] ring-1 ring-ink-200/60 shadow-md px-8 py-7 w-full max-w-[420px] text-[11px] text-ink-800"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, rgba(0,0,0,0.02) 0%, transparent 4%, transparent 96%, rgba(0,0,0,0.02) 100%)",
        }}
      >
        <div className="text-center mb-4">
          <div className="text-[14px] font-bold tracking-wider">{vendor}</div>
          <div className="text-[10px] text-ink-500 mt-1 leading-tight">
            123 Music Row · Nashville, TN 37203
            <br />
            (615) 555-{receiptId.slice(-4)}
          </div>
        </div>

        <div className="border-t border-dashed border-ink-300 my-3" />

        <div className="grid grid-cols-2 gap-1 text-[10px] mb-3">
          <div className="text-ink-500">Receipt #</div>
          <div className="text-right">{receiptId}</div>
          <div className="text-ink-500">Date</div>
          <div className="text-right">{receiptDate}</div>
          <div className="text-ink-500">Time</div>
          <div className="text-right">{receiptTime}</div>
          <div className="text-ink-500">Show</div>
          <div className="text-right">The Crescent</div>
        </div>

        <div className="border-t border-dashed border-ink-300 my-3" />

        <div className="space-y-1.5 text-[11px]">
          {items.map((item, i) => (
            <div key={i} className="flex justify-between gap-3">
              <span className="truncate">{item.label}</span>
              <span className="shrink-0">{formatMoney(item.price)}</span>
            </div>
          ))}
        </div>

        <div className="border-t border-dashed border-ink-300 my-3" />

        <div className="space-y-1 text-[11px]">
          <div className="flex justify-between">
            <span className="text-ink-500">Subtotal</span>
            <span>{formatMoney(subtotal)}</span>
          </div>
          {tax > 0 && (
            <div className="flex justify-between">
              <span className="text-ink-500">Tax (9.25%)</span>
              <span>{formatMoney(tax)}</span>
            </div>
          )}
        </div>

        <div className="border-t border-ink-400 my-3" />

        <div className="flex justify-between text-[13px] font-bold">
          <span>TOTAL</span>
          <span>{formatMoney(expense.amount)}</span>
        </div>

        <div className="border-t border-dashed border-ink-300 my-3" />

        <div className="text-center text-[10px] text-ink-500 leading-relaxed">
          PAID · Card ending 4729
          <br />
          {expense.absorbedByVenue
            ? "VENUE EXPENSE — Not passed to artist"
            : "Pass-through · Settlement charge"}
        </div>

        <div className="mt-4 flex justify-center">
          {/* Fake barcode */}
          <div className="flex gap-px h-8">
            {Array.from({ length: 32 }).map((_, i) => {
              const width = ((i * 7 + receiptId.charCodeAt(i % 6)) % 3) + 1;
              return (
                <div
                  key={i}
                  className="bg-ink-900"
                  style={{ width: `${width}px` }}
                />
              );
            })}
          </div>
        </div>
        <div className="text-center text-[9px] text-ink-400 mt-1.5 tracking-widest">
          {receiptId}-{vendor.split(" ")[0].toUpperCase()}
        </div>
      </div>
    </div>
  );
}

function UploadDropzone() {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-6 rounded-lg border-2 border-dashed border-ink-300 bg-white">
      <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 ring-1 ring-brand-200/80 mb-4">
        <Camera className="h-6 w-6 text-brand-700" />
      </div>
      <div className="text-[14px] font-medium text-ink-900 mb-1">
        Drop a receipt here
      </div>
      <p className="text-[12px] text-ink-500 text-center max-w-xs leading-relaxed">
        Photo, PDF, or screenshot. We&apos;ll OCR the vendor, amount, and date
        and link it to this expense line.
      </p>
      <button className="mt-5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-brand-700 text-white text-[12px] font-medium hover:bg-brand-800 transition-colors">
        <Upload className="h-3 w-3" />
        Choose file
      </button>
      <div className="mt-5 flex items-center gap-1.5 text-[10.5px] text-ink-400">
        <CheckCircle2 className="h-3 w-3" />
        Accepted: JPG, PNG, HEIC, PDF (up to 10MB)
      </div>
    </div>
  );
}

/** Break a total amount into 2-4 plausible line items based on category. */
function decomposeAmount(
  total: number,
  category: Expense["category"],
  description: string,
): { label: string; price: number }[] {
  // Aim for 70-90% of total in subtotal, rest is tax
  const subtotal = Math.round(total / 1.0925 * 100) / 100;
  switch (category) {
    case "hospitality": {
      const beer = Math.round(subtotal * 0.45 * 100) / 100;
      const liquor = Math.round(subtotal * 0.3 * 100) / 100;
      const food = Math.round((subtotal - beer - liquor) * 100) / 100;
      return [
        { label: "Beer (case x 4)", price: beer },
        { label: "Whiskey + setups", price: liquor },
        { label: "Backstage food platter", price: food },
      ];
    }
    case "sound": {
      const tech = Math.round(subtotal * 0.7 * 100) / 100;
      const rental = Math.round((subtotal - tech) * 100) / 100;
      return [
        { label: "FOH engineer (6 hrs)", price: tech },
        { label: "Monitor desk rental", price: rental },
      ];
    }
    case "lights": {
      return [
        { label: "LED wash + mover package", price: Math.round(subtotal * 0.6 * 100) / 100 },
        { label: "LD operator (5 hrs)", price: Math.round(subtotal * 0.4 * 100) / 100 },
      ];
    }
    case "marketing": {
      return [
        { label: "Instagram boost", price: Math.round(subtotal * 0.5 * 100) / 100 },
        { label: "Local radio mention", price: Math.round(subtotal * 0.3 * 100) / 100 },
        { label: "Print poster run", price: Math.round(subtotal * 0.2 * 100) / 100 },
      ];
    }
    case "production": {
      return [
        { label: "Stage hands (2 x 5 hrs)", price: Math.round(subtotal * 0.65 * 100) / 100 },
        { label: "Load-in / load-out", price: Math.round(subtotal * 0.35 * 100) / 100 },
      ];
    }
    case "security": {
      return [
        { label: "Door security (3 x 5 hrs)", price: Math.round(subtotal * 0.7 * 100) / 100 },
        { label: "Floor walker", price: Math.round(subtotal * 0.3 * 100) / 100 },
      ];
    }
    case "backline": {
      return [{ label: description || "Backline rental package", price: subtotal }];
    }
    default:
      return [{ label: description || "Service charge", price: subtotal }];
  }
}
