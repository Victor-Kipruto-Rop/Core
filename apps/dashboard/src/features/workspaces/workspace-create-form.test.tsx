import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceCreateForm } from "./workspace-create-form";

const { mockApi, mockRouter } = vi.hoisted(() => ({
  mockApi: { createWorkspace: vi.fn() },
  mockRouter: { replace: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));

function renderWorkspaceForm() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceCreateForm />
    </QueryClientProvider>,
  );
}

describe("workspace creation onboarding entry", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.createWorkspace.mockResolvedValue({
      data: {
        id: "workspace-1",
        name: "Acme Analytics",
        slug: "acme-analytics",
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("saves organization profile before routing the owner to standalone onboarding", async () => {
    renderWorkspaceForm();

    fireEvent.change(
      screen.getByRole("combobox", { name: /^Workspace type/ }),
      { target: { value: "organization" } },
    );
    fireEvent.change(screen.getByPlaceholderText("Enter workspace name"), {
      target: { value: "Acme Analytics" },
    });
    fireEvent.change(screen.getByLabelText("Organization name *"), {
      target: { value: "Acme Inc." },
    });
    fireEvent.change(screen.getByLabelText("Industry"), {
      target: { value: "Technology" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    await waitFor(() =>
      expect(mockApi.createWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({
          workspace_type: "organization",
          organization_profile: expect.objectContaining({
            organization_name: "Acme Inc.",
            industry: "Technology",
          }),
        }),
      ),
    );
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        "/onboarding/acme-analytics",
      ),
    );
  });
});
