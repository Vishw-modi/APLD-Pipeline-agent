"use client";

import { FileText } from "lucide-react";
import { generalBusinessRulesText } from "@/data/generalBusinessRules";

export default function BusinessRulesViewer() {
  return (
    <div className="rounded-2xl border border-border bg-white shadow-sm animate-slide-up flex flex-col shrink-0 overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-5 py-4 bg-surface/40">
        <FileText className="h-4 w-4 text-primary" />
        <span className="text-sm font-medium text-text-primary">
          Initial Business Context
        </span>
      </div>
      <div className="p-5 bg-surface/20">
        <pre className="whitespace-pre-wrap text-xs leading-relaxed text-text-secondary font-mono bg-white rounded-xl p-4 max-h-[220px] overflow-y-auto border border-border-light">
          {generalBusinessRulesText}
        </pre>
      </div>
    </div>
  );
}
