import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { App } from "./App";
describe("M0 web", () => {
  it("explains the bootstrap state without promising PDF export", () => {
    render(<App />);
    expect(
      screen.getByRole("heading", { name: "Handwriting Platform" }),
    ).toBeTruthy();
    expect(screen.getByText(/PDF generation is coming in M1/)).toBeTruthy();
  });
});
