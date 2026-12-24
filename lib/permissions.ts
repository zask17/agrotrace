import type { ApprovalStatus, Role } from "@/lib/database.types";

export function canManageSupplyChain(
  role: Role,
  approvalStatus: ApprovalStatus,
) {
  return approvalStatus === "approved" && (role === "farmer" || role === "admin");
}

export function canManageDistribution(
  role: Role,
  approvalStatus: ApprovalStatus,
) {
  return approvalStatus === "approved" && (role === "distributor" || role === "admin");
}

export function canManageUsers(role: Role) {
  return role === "admin";
}
