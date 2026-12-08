"use client";

import { useState } from "react";
import { ClipboardPaste, Download, FileSpreadsheet } from "lucide-react";
import {
  downloadPlatformTemplate,
  useCommitPlatformMenu,
  useParsePlatformMenu,
  usePastePlatformMenu,
  usePlatformMenuStatus,
} from "@/hooks/use-platform";
import type { DraftService } from "@/hooks/use-menu-import";
import { MenuDraftReview } from "@/components/services/menu-draft-review";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ErrorNote } from "@/components/ui/states";

/**
 * Loading a salon's price list during onboarding.
 *
 * A salon cannot raise a single bill until its catalogue exists, so this is
 * part of opening one rather than something that happens later. The list
 * normally arrives as a spreadsheet attached to an email, before the owner has
 * ever signed in, which is the whole reason this exists on Vylaura's side.
 *
 * TWO WAYS IN, ONE WAY TO COMMIT, exactly as on the owner's own screen. A
 * spreadsheet is read exactly; a pasted list is structured by a model.
 *
 * The paste box is a convenience and not an accuracy claim, and that matters
 * more here than on the owner's screen: they would spot a wrong price in their
 * own list instantly, while somebody reading a salon's prices for the first
 * time has nothing to compare against. It earns its place only because of what
 * follows it. Nothing is written until a person has read the rows and pressed
 * Confirm, every price is editable on that screen, and the owner can change any
 * of it afterwards.
 *
 * The review table and the rules for what may be committed are shared with the
 * owner's import, so the two cannot drift apart.
 */
export function OnboardMenuDialog({
  franchiseId,
  franchiseName,
  onClose,
}: {
  franchiseId: string;
  franchiseName: string;
  onClose: () => void;
}) {
  const status = usePlatformMenuStatus();
  const parse = useParsePlatformMenu();
  const paste = usePastePlatformMenu();
  const commit = useCommitPlatformMenu(franchiseId);

  const [rows, setRows] = useState<DraftService[] | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [done, setDone] = useState<{
    services: number;
    categories: number;
  } | null>(null);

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
            {done.services} service{done.services === 1 ? "" : "s"} added to{" "}
            {franchiseName}
            {done.categories > 0
              ? ` across ${done.categories} categor${done.categories === 1 ? "y" : "ies"}`
              : ""}
            . They can bill now.
          </p>
          <p className="text-xs text-dim">
            Membership benefits are not set. Which services count toward the
            Standard and Premium pools is a judgement about their own pricing,
            so nothing was assumed: leave it to the owner on their Services
            page.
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
    <Modal title={`Import ${franchiseName}'s menu`} onClose={onClose} wide>
      {!rows ? (
        <div className="space-y-5">
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
              From a spreadsheet
            </h3>
            <p className="text-sm text-dim">
              Read <span className="text-cream">exactly as typed</span>. Use
              this when the prices have to be right first time.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="ghost"
                onClick={() => downloadPlatformTemplate()}
              >
                <Download className="h-4 w-4" />
                Download template
              </Button>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-gold-wash px-3.5 py-2 text-sm font-medium text-gold hover:bg-gold/20">
                <FileSpreadsheet className="h-4 w-4" />
                {parse.isPending ? "Reading…" : "Upload their price list"}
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
              Paste their price list however it arrived, from an email or a
              photo of the wall board. This saves typing;{" "}
              <span className="text-cream">check every price</span> on the next
              screen before confirming.
            </p>

            {status.data?.pasteAvailable ? (
              <>
                <textarea
                  className="min-h-[9rem] w-full rounded-lg border border-line bg-bg px-3.5 py-2.5 text-sm text-cream outline-none placeholder:text-dim focus:border-gold/60"
                  placeholder={
                    "Haircut & Styling\nAny Hair Cut  169\nHair Straightening  from 2499\n\nColour\nGlobal Colour  1499 onwards"
                  }
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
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
                <ErrorNote error={paste.error} />
              </>
            ) : (
              <p className="rounded-lg border border-line bg-bg/40 px-3.5 py-2.5 text-xs text-dim">
                {status.data?.note ??
                  "Reading a pasted menu is not switched on for this server. Use the spreadsheet template."}
              </p>
            )}
          </section>

          <p className="text-xs text-dim">
            The owner can do all of this themselves once they sign in, and can
            change any of it afterwards. Doing it here is for the common case
            where the price list arrives before they do.
          </p>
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
