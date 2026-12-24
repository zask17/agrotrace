import { describe, expect, it } from "vitest";
import {
  canManageUsers,
  canManageDistribution,
  canManageSupplyChain,
} from "./permissions";

describe("role permissions", () => {
  it("only lets approved farmers and admins manage batches", () => {
    expect(canManageSupplyChain("farmer", "approved")).toBe(true);
    expect(canManageSupplyChain("farmer", "pending")).toBe(false);
    expect(canManageSupplyChain("consumer", "approved")).toBe(false);
    expect(canManageSupplyChain("admin", "approved")).toBe(true);
  });

  it("only lets approved distributors and admins manage logistics", () => {
    expect(canManageDistribution("distributor", "approved")).toBe(true);
    expect(canManageDistribution("distributor", "suspended")).toBe(false);
    expect(canManageDistribution("farmer", "approved")).toBe(false);
    expect(canManageDistribution("admin", "approved")).toBe(true);
  });

  it("only grants user and role management to admins", () => {
    expect(canManageUsers("admin")).toBe(true);
    expect(canManageUsers("farmer")).toBe(false);
    expect(canManageUsers("distributor")).toBe(false);
    expect(canManageUsers("consumer")).toBe(false);
  });
});
