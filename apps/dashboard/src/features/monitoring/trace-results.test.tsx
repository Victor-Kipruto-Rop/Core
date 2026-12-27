import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TraceResults } from "./trace-results";

it("handles missing trace measurements and filters only the returned summaries", () => {
  render(
    <TraceResults
      period="1h"
      response={{
        data: [
          {
            traceID: "11111111111111111111111111111111",
            rootTraceName: "import ledger",
            startTimeUnixNano: "invalid",
            durationMs: 0,
          },
          {
            traceID: "22222222222222222222222222222222",
            rootTraceName: "export ledger",
          },
        ],
      }}
    />,
  );
  expect(screen.getByText("0.00 ms")).toBeVisible();
  expect(screen.getByText("Not measured")).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox", { name: "Find a trace" }), {
    target: { value: "import" },
  });
  expect(screen.getByRole("heading", { name: "import ledger" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: "export ledger" })).toBeNull();
});
