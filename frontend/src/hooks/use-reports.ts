"use client";

import { useQuery } from "@tanstack/react-query";
import { api, downloadFile } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type { ReportKind, RevenueReport } from "@/types/reports";

/**
 * Reports are Owner+; branch comparison is Super Owner only. Every report
 * takes ?year&month and defaults to the current month server-side - but the
 * backend's defaults are frozen at process start, so the year and month are
 * always sent explicitly here.
 */
export function useRevenueReport(year: number, month: number) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["reports", "revenue", year, month, branchId],
    queryFn: () =>
      api.get<RevenueReport>("/reports/revenue", { year, month, branchId }),
  });
}

/**
 * Downloads a report as a spreadsheet or PDF.
 *
 * Both come back as a stream behind the Authorization header, so this cannot
 * be a plain link - it has to be fetched as a blob. The real filename lives in
 * Content-Disposition, which CORS hides until the backend exposes it, hence
 * the generated fallback name.
 */
export function downloadReport(
  kind: ReportKind,
  format: "xlsx" | "pdf",
  period: { year: number; month: number },
  branchId?: string,
) {
  return downloadFile(
    `/reports/${kind}`,
    `${kind}-${period.year}-${String(period.month).padStart(2, "0")}.${format}`,
    { format, year: period.year, month: period.month, branchId },
  );
}
