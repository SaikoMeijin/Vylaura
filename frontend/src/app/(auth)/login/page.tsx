import { Suspense } from "react";
import { LoginForm } from "./login-form";
import { VylauraMark } from "@/components/vylaura-mark";

/**
 * The form reads ?error from the OAuth callback via useSearchParams, which
 * Next needs a Suspense boundary around so the rest of the route can still be
 * prerendered.
 */
export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center">
          <VylauraMark className="h-14 w-14 opacity-50" />
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
