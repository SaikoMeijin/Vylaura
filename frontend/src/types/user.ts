import type { Role } from "./auth";

/**
 * An app_user row. This row IS the invite: no email is sent and no password
 * exists. The person signs in with Google, the auth middleware looks their
 * address up here, and finding this row is what turns a valid Google login
 * into access. No row means 403 NOT_INVITED.
 */
export type TeamMember = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  branch: { id: string; name: string | null; code: string | null } | null;
  isActive: boolean;
  /** False means invited but never signed in yet. */
  hasSignedIn: boolean;
};

export type InviteInput = {
  name: string;
  /** The Google address they will sign in with. */
  email: string;
  phone?: string | null;
  role: "owner" | "receptionist" | "staff";
  branchId?: string | null;
  /** Ticks a receptionist who also cuts hair - creates their staff row too. */
  alsoPerformsServices: boolean;
  commissionRate?: string;
};
