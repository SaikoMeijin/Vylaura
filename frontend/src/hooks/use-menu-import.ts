"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, downloadFile } from "@/lib/api/client";

export type DraftService = {
  category: string;
  name: string;
  /** A money string. Blank when the reader could not make it out. */
  price: string;
  gender: "male" | "female" | "unisex";
  isPriceVariable: boolean;
  /** Shown against the row. Present when something needs a human eye. */
  warning?: string;
};

export type MenuDraft = {
  rows: DraftService[];
  issues: string[];
  /** Reasons the draft cannot be committed as it stands. */
  blocking: string[];
};

/** Whether the paste box works on this server, or only the spreadsheet does. */
export function useImportStatus() {
  return useQuery({
    queryKey: ["menu-import", "status"],
    queryFn: () =>
      api.get<{ templateAvailable: boolean; pasteAvailable: boolean; note: string }>(
        "/services/import/status",
      ),
  });
}

/**
 * Reads an uploaded spreadsheet. EXACT: no model is involved.
 *
 * This is the path to use when the prices have to be right first time.
 */
export function useParseWorkbook() {
  return useMutation({
    mutationFn: (file: string) =>
      api.post<MenuDraft>("/services/import/parse", { file }),
  });
}

/**
 * Structures a pasted menu with a model.
 *
 * Convenience, not accuracy. It saves typing a hundred and fifty rows; it does
 * not remove the need to check the prices, and nothing here commits anything.
 */
export function usePasteMenu() {
  return useMutation({
    mutationFn: (text: string) =>
      api.post<MenuDraft>("/services/import/paste", { text }),
  });
}

/**
 * Writes the reviewed rows into the catalogue.
 *
 * Sends what is ON SCREEN after any edits, not what was parsed earlier, and the
 * server re-validates all of it.
 */
export function useCommitMenu() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (rows: Omit<DraftService, "warning">[]) =>
      api.post<{ categoriesCreated: number; servicesCreated: number }>(
        "/services/import/commit",
        { rows },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["services"] });
      queryClient.invalidateQueries({ queryKey: ["service-categories"] });
    },
  });
}

/**
 * Downloads the blank spreadsheet.
 *
 * Not a plain link: the endpoint needs an Authorization header, and a browser
 * navigation sends none, so it would come back 401. Fetched as a blob instead.
 */
export function downloadTemplate() {
  return downloadFile("/services/import/template", "vylaura-menu-template.xlsx");
}
