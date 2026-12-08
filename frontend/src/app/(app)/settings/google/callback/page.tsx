"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useGoogleConnect } from "@/hooks/use-google-connection";
import { useBranchScope } from "@/lib/branch-scope";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ErrorNote } from "@/components/ui/states";

/**
 * Where Google sends the salon owner back to.
 *
 * WHY THE REDIRECT LANDS HERE AND NOT ON THE API. Google finishes the flow by
 * navigating the browser to the registered redirect URI. A browser navigation
 * carries no Authorization header, so an API endpoint receiving it would have to
 * accept an unauthenticated write - precisely the hole the rest of this codebase
 * exists to avoid.
 *
 * This page already holds a Supabase session, so it takes the code off the URL
 * and hands it to the backend on an ordinary authenticated request. The whole
 * flow stays inside the existing auth model and nothing new is exposed.
 */
export default function GoogleCallbackPage() {
  return (
    <Suspense fallback={<Shell>Finishing the connection…</Shell>}>
      <GoogleCallback />
    </Suspense>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-5 py-6 md:px-8">
      <Card className="max-w-lg p-6">{children}</Card>
    </div>
  );
}

function GoogleCallback() {
  const params = useSearchParams();
  const router = useRouter();
  const { current } = useBranchScope();
  const connect = useGoogleConnect();
  const [done, setDone] = useState(false);

  const code = params.get("code");
  const state = params.get("state");
  const denied = params.get("error");

  /*
   * An authorization code is single use, and React runs effects twice in
   * development. Without this guard the second run spends an already-spent code
   * and the owner sees a failure after a connection that actually worked.
   */
  const attempted = useRef(false);

  useEffect(() => {
    if (attempted.current) return;
    if (!code || !state || !current?.id) return;
    attempted.current = true;

    connect.mutate(
      { branchId: current.id, code, state },
      { onSuccess: () => setDone(true) },
    );
  }, [code, state, current?.id, connect]);

  if (denied) {
    return (
      <Shell>
        <h1 className="text-base font-semibold text-cream">
          Connection cancelled
        </h1>
        <p className="mt-2 text-sm text-dim">
          Google was not given permission, so nothing has changed. You can try
          again from Settings whenever you are ready.
        </p>
        <div className="mt-4">
          <Button variant="primary" onClick={() => router.push("/settings")}>
            Back to Settings
          </Button>
        </div>
      </Shell>
    );
  }

  if (!code || !state) {
    return (
      <Shell>
        <h1 className="text-base font-semibold text-cream">
          This link is incomplete
        </h1>
        <p className="mt-2 text-sm text-dim">
          Start the connection from Settings rather than opening this page
          directly.
        </p>
        <div className="mt-4">
          <Button variant="primary" onClick={() => router.push("/settings")}>
            Back to Settings
          </Button>
        </div>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell>
        <h1 className="text-base font-semibold text-cream">
          Google connected
        </h1>
        <p className="mt-2 text-sm text-dim">
          Reviews for this branch will start appearing within the hour. Add your
          Google location id in Settings if you have not already.
        </p>
        <div className="mt-4">
          <Button variant="primary" onClick={() => router.push("/settings")}>
            Back to Settings
          </Button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="text-base font-semibold text-cream">
        {connect.isError ? "That did not work" : "Finishing the connection…"}
      </h1>
      {connect.isError ? (
        <>
          <ErrorNote error={connect.error} />
          <p className="mt-2 text-xs text-dim">
            Nothing has been changed. Start again from Settings.
          </p>
          <div className="mt-4">
            <Button variant="primary" onClick={() => router.push("/settings")}>
              Back to Settings
            </Button>
          </div>
        </>
      ) : (
        <p className="mt-2 text-sm text-dim">
          Storing the connection for {current?.name ?? "this branch"}.
        </p>
      )}
    </Shell>
  );
}
