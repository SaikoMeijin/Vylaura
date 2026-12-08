"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, ClipboardPaste } from "lucide-react";
import {
  downloadTemplate,
  useCommitMenu,
  useImportStatus,
  useParseWorkbook,
  usePasteMenu,
  type DraftService,
} from "@/hooks/use-menu-import";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ErrorNote } from "@/components/ui/states";
import { MenuDraftReview } from "./menu-draft-review";

/**
 * Bringing a salon's existing price list in.
 *
 * TWO WAYS IN, ONE WAY TO COMMIT. A spreadsheet is read exactly; a pasted menu
 * is structured by a model. Both land in the same review table, and nothing is
 * written until somebody has looked at the prices and pressed Confirm.
 *
 * That gate is the whole design and it is not ceremony. An import that gets a
 * price wrong does not fail loudly - it produces a catalogue that looks right
 * and charges the wrong amount to every customer until someone notices.
 */
export function MenuImportDialog({ onClose }: { onClose: () => void }) {
  const status = useImportStatus();
  const parse = useParseWorkbook();
  const paste = usePasteMenu();
  const commit = useCommitMenu();

  const [rows, setRows] = useState<DraftService[] | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [done, setDone] = useState<{
    services: number;
    categories: number;
  } | null>(null);

  const pasteAvailable = status.data?.pasteAvailable ?? false;

  function edit(index: number, patch: Partial<DraftService>) {
    setRows((current) =>
      current
        ? current.map((row, i) => (i === index ? { ...row, ...patch } : row))
        : current,
    );
  }

  if (done) {
    return (
      <Modal title="Menu imported" onClose={onClose}>
        <div className="space-y-4">
          <p className="text-sm text-cream">
            {done.services} service{done.services === 1 ? "" : "s"} added
            {done.categories > 0
              ? ` across ${done.categories} new categor${done.categories === 1 ? "y" : "ies"}`
              : ""}
            .
          </p>
          <p className="text-xs text-dim">
            Membership benefits are not set yet. Decide which of these count
            toward the Standard and Premium pools on the Services page: that is
            a judgement about your own pricing, so nothing was assumed.
          </p>
          <div className="flex justify-end">
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Import your menu" onClose={onClose} wide>
      {!rows ? (
        <div className="space-y-5">
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
              From a spreadsheet
            </h3>
            <p className="text-sm text-dim">
              Read exactly as typed. Use this when the prices have to be right
              first time.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button variant="ghost" onClick={() => downloadTemplate()}>
                <Download className="h-4 w-4" />
                Download template
              </Button>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-gold-wash px-3.5 py-2 text-sm font-medium text-gold hover:bg-gold/20">
                <FileSpreadsheet className="h-4 w-4" />
                {parse.isPending ? "Reading…" : "Upload filled template"}
                <input
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  disabled={parse.isPending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      parse.mutate(String(reader.result), {
                        onSuccess: (draft) => {
                          setRows(draft.rows);
                          setIssues(draft.issues);
                        },
                      });
                    };
                    reader.readAsDataURL(file);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <ErrorNote error={parse.error} />
          </section>

          <section className="space-y-2 border-t border-line pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
              Or paste it
            </h3>
            <p className="text-sm text-dim">
              Paste your price list however you have it. This saves typing;{" "}
              <span className="text-cream">check every price</span> on the next
              screen before confirming.
            </p>

            {pasteAvailable ? (
              <>
                <textarea
                  className="min-h-[9rem] w-full rounded-lg border border-line bg-bg px-3.5 py-2.5 text-sm text-cream outline-none placeholder:text-dim focus:border-gold/60"
                  placeholder={
                    "Haircut & Styling\nAny Hair Cut  169\nHair Straightening  from 2499\n\nColour\nGlobal Colour  1499 onwards"
                  }
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <div className="flex items-center gap-3">
                  <Button
                    variant="ghost"
                    disabled={text.trim().length < 10 || paste.isPending}
                    onClick={() =>
                      paste.mutate(text, {
                        onSuccess: (draft) => {
                          setRows(draft.rows);
                          setIssues(draft.issues);
                        },
                      })
                    }
                  >
                    <ClipboardPaste className="h-4 w-4" />
                    {paste.isPending ? "Reading…" : "Read this menu"}
                  </Button>
                </div>
                <ErrorNote error={paste.error} />
              </>
            ) : (
              <p className="rounded-lg border border-line bg-bg/40 px-3.5 py-2.5 text-xs text-dim">
                {status.data?.note ??
                  "Reading a pasted menu is not switched on for this server. Use the spreadsheet template."}
              </p>
            )}
          </section>
        </div>
      ) : (
        <MenuDraftReview
          rows={rows}
          issues={issues}
          onEdit={edit}
          onStartOver={() => setRows(null)}
          onCancel={onClose}
          isPending={commit.isPending}
          error={commit.error}
          onConfirm={(payload) =>
            commit.mutate(payload, {
              onSuccess: (result) =>
                setDone({
                  services: result.servicesCreated,
                  categories: result.categoriesCreated,
                }),
            })
          }
        />
      )}
    </Modal>
  );
}
