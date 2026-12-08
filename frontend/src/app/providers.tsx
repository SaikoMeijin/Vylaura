"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { isApiError } from "@/lib/api/errors";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            /**
             * Retry only genuine transport failures. A 403, a 404, or a
             * validation error is a decision the server already made - asking
             * again wastes time and, on the billing screen, delays the answer
             * the receptionist is waiting for.
             */
            retry: (failureCount, error) => {
              if (isApiError(error) && error.code !== "NETWORK") return false;
              return failureCount < 2;
            },
          },
          mutations: {
            /**
             * Never retry a mutation automatically. Invoice creation is
             * idempotent only because the client reuses one Idempotency-Key,
             * and an automatic retry here would bypass that reasoning
             * entirely. Retries are always an explicit user action.
             */
            retry: false,
          },
        },
      }),
  );

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
