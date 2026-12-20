"use client";

import * as React from "react";
import { diffLines } from "diff";
import { cn } from "@/lib/utils";

interface CvDiffViewerProps {
  masterMarkdown: string;
  tailoredMarkdown: string;
}

interface DiffRow {
  left: string;
  right: string;
  leftType: "unchanged" | "removed" | "empty";
  rightType: "unchanged" | "added" | "empty";
}

export function CvDiffViewer({
  masterMarkdown,
  tailoredMarkdown,
}: CvDiffViewerProps) {
  const rows = React.useMemo<DiffRow[]>(() => {
    const parts = diffLines(masterMarkdown || "", tailoredMarkdown || "");
    const out: DiffRow[] = [];

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lines = part.value.replace(/\n$/, "").split("\n");

      if (part.removed && parts[i + 1]?.added) {
        const addedLines = parts[i + 1].value.replace(/\n$/, "").split("\n");
        const maxLen = Math.max(lines.length, addedLines.length);
        for (let j = 0; j < maxLen; j++) {
          out.push({
            left: lines[j] ?? "",
            right: addedLines[j] ?? "",
            leftType: j < lines.length ? "removed" : "empty",
            rightType: j < addedLines.length ? "added" : "empty",
          });
        }
        i += 1;
      } else if (part.removed) {
        for (const line of lines) {
          out.push({
            left: line,
            right: "",
            leftType: "removed",
            rightType: "empty",
          });
        }
      } else if (part.added) {
        for (const line of lines) {
          out.push({
            left: "",
            right: line,
            leftType: "empty",
            rightType: "added",
          });
        }
      } else {
        for (const line of lines) {
          out.push({
            left: line,
            right: line,
            leftType: "unchanged",
            rightType: "unchanged",
          });
        }
      }
    }
    return out;
  }, [masterMarkdown, tailoredMarkdown]);

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="grid grid-cols-2 border-b bg-muted/60 text-xs font-semibold text-muted-foreground">
        <div className="border-r px-3 py-2">Master CV (Read-Only Source)</div>
        <div className="px-3 py-2">Tailored CV (Generated / Edited)</div>
      </div>

      <div className="max-h-[520px] overflow-y-auto font-mono text-xs leading-relaxed">
        {rows.map((row, idx) => (
          <div key={idx} className="grid grid-cols-2 border-b border-border/40 last:border-b-0">
            <div
              className={cn(
                "whitespace-pre-wrap break-words border-r px-3 py-0.5",
                row.leftType === "removed" && "bg-rose-50 text-rose-900",
                row.leftType === "empty" && "bg-muted/30"
              )}
            >
              {row.leftType === "removed" ? `- ${row.left}` : row.left || "\u00a0"}
            </div>
            <div
              className={cn(
                "whitespace-pre-wrap break-words px-3 py-0.5",
                row.rightType === "added" && "bg-emerald-50 text-emerald-900",
                row.rightType === "empty" && "bg-muted/30"
              )}
            >
              {row.rightType === "added" ? `+ ${row.right}` : row.right || "\u00a0"}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
