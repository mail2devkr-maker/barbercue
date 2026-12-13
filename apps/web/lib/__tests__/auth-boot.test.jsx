import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { AuthProvider, useAuth } from "../auth-context";
import { apiFetch, tryRefresh } from "../api";

jest.mock("../api", () => {
  let token = null;
  return {
    apiFetch: jest.fn(),
    tryRefresh: jest.fn(),
    getAccessToken: () => token,
    setAccessToken: (t) => {
      token = t;
    },
  };
});

const store = {};
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  globalThis.window = globalThis.window ?? {};
  window.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
  };
  apiFetch.mockReset();
  tryRefresh.mockReset();
});

let seen;
function Probe() {
  seen = useAuth();
  return null;
}
async function mount() {
  await act(async () => {
    TestRenderer.create(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
  });
}

// Perf (3 Dec 2026): no doomed /auth/me -> 401 -> refresh -> /auth/me chain on every page load.
it("known signed-out browser makes no auth calls", async () => {
  store.fq_session_hint = "out";
  await mount();
  expect(apiFetch).not.toHaveBeenCalled();
  expect(tryRefresh).not.toHaveBeenCalled();
  expect(seen.status).toBe("unauthenticated");
});

it("known signed-in browser refreshes first, then loads the user once", async () => {
  store.fq_session_hint = "in";
  tryRefresh.mockResolvedValue(true);
  apiFetch.mockResolvedValue({ id: "u1", roles: ["CUSTOMER"] });
  await mount();
  expect(tryRefresh).toHaveBeenCalledTimes(1);
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect(seen.status).toBe("authenticated");
});

it("an expired session flips the hint to signed out", async () => {
  store.fq_session_hint = "in";
  tryRefresh.mockResolvedValue(false);
  await mount();
  expect(apiFetch).not.toHaveBeenCalled();
  expect(seen.status).toBe("unauthenticated");
  expect(store.fq_session_hint).toBe("out");
});

it("unknown browser keeps the old self-healing path and remembers the result", async () => {
  apiFetch.mockResolvedValue({ id: "u1", roles: ["CUSTOMER"] });
  await mount();
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect(store.fq_session_hint).toBe("in");
});
