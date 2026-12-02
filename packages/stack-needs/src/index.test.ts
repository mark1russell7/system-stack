import { describe, expect, it } from "vitest";
import * as entry from "./index.ts";

describe("the entry", () => {
  it("has the data, the gate, the need and the join", () => {
    expect(entry.CALORIE_TABLES).toContain(entry.DGA_CALORIES);
    expect(entry.checkCalorieTable).toBeTypeOf("function");
    expect(entry.calorieNeed).toBeTypeOf("function");
    expect(entry.householdFragment).toBeTypeOf("function");
    expect(entry.cookFragment).toBeTypeOf("function");
    expect(entry.waterTreatFragment).toBeTypeOf("function");
    expect(entry.heatStoveFragment).toBeTypeOf("function");
    expect(entry.rainCatchFragment).toBeTypeOf("function");
  });
});
