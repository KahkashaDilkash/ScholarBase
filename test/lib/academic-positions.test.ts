import { describe, expect, it } from "vitest";
import {
  EMPLOYMENT_TYPES,
  getEmploymentTypeLabel,
  parseEmploymentType,
} from "@/lib/academic-positions";

describe("academic positions employment types", () => {
  it("includes Tenure-Track and formats/parses it", () => {
    expect(
      EMPLOYMENT_TYPES.some(
        (t) => t.value === "TENURE_TRACK" && t.label === "Tenure-Track",
      ),
    ).toBe(true);
    expect(parseEmploymentType("TENURE_TRACK")).toBe("TENURE_TRACK");
    expect(getEmploymentTypeLabel("TENURE_TRACK")).toBe("Tenure-Track");
  });
});

