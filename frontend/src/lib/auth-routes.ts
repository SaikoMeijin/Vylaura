import type { Role } from "@/types/auth";

/**
 * Where each role lands after signing in.
 *
 * A receptionist and a staff member should never see a revenue dashboard, so
 * they go straight to the screen they actually work in.
 */
export function landingFor(role: Role): string {
  switch (role) {
    case "super_owner":
    case "owner":
      return "/dashboard";
    case "receptionist":
      return "/home";
    case "staff":
      return "/billing";
  }
}
