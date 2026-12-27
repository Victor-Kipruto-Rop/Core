import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";

test.use({ trace: "off", screenshot: "off" });

const keycloak = "http://127.0.0.1:8080";
const mailpit = "http://127.0.0.1:8025";

async function adminToken(request: APIRequestContext): Promise<string> {
  const file = await readFile(
    path.resolve(process.cwd(), "../../.env"),
    "utf8",
  );
  const values = new Map(
    file.split(/\r?\n/).flatMap((line) => {
      const match = /^([A-Z_]+)=(.*)$/.exec(line);
      return match
        ? [[match[1], match[2].replace(/^(["'])(.*)\1$/, "$2")]]
        : [];
    }),
  );
  const username =
    process.env.KEYCLOAK_ADMIN_USERNAME ??
    values.get("KEYCLOAK_ADMIN_USERNAME");
  const password =
    process.env.KEYCLOAK_ADMIN_PASSWORD ??
    values.get("KEYCLOAK_ADMIN_PASSWORD");
  if (!username || !password) {
    throw new Error("Local Keycloak admin access is unavailable.");
  }
  const response = await request.post(
    `${keycloak}/realms/master/protocol/openid-connect/token`,
    {
      form: {
        grant_type: "password",
        client_id: "admin-cli",
        username,
        password,
      },
    },
  );
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== "object" ||
    !("access_token" in body) ||
    typeof body.access_token !== "string"
  ) {
    throw new Error("Keycloak did not return an admin token.");
  }
  return body.access_token;
}

async function networkAlerts(
  request: APIRequestContext,
  email: string,
  phrase = "new network address",
): Promise<string[]> {
  const search = await request.get(`${mailpit}/api/v1/search`, {
    params: { query: `to:${email}` },
  });
  expect(search.status()).toBe(200);
  const result: unknown = await search.json();
  if (
    !result ||
    typeof result !== "object" ||
    !("messages" in result) ||
    !Array.isArray(result.messages)
  ) {
    throw new Error("Mailpit returned an invalid search result.");
  }
  const alerts: string[] = [];
  for (const item of result.messages) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("Subject" in item) ||
      item.Subject !== "Core account security notification" ||
      !("ID" in item) ||
      typeof item.ID !== "string"
    ) {
      continue;
    }
    const detail = await request.get(
      `${mailpit}/api/v1/message/${encodeURIComponent(item.ID)}`,
    );
    expect(detail.status()).toBe(200);
    const message: unknown = await detail.json();
    if (
      message &&
      typeof message === "object" &&
      "Text" in message &&
      typeof message.Text === "string" &&
      message.Text.includes(phrase)
    ) {
      alerts.push(message.Text);
    }
  }
  return alerts;
}

test("login risk alerts and direct API logout reject old tokens", async ({
  request,
}) => {
  test.setTimeout(120_000);
  const name = `core-network-${randomBytes(7).toString("hex")}`;
  const email = `${name}@example.test`;
  const password = `${randomBytes(18).toString("base64url")}Aa1!`;
  const admin = await adminToken(request);
  const headers = { Authorization: `Bearer ${admin}` };
  const users = `${keycloak}/admin/realms/data-platform/users`;
  const clients = `${keycloak}/admin/realms/data-platform/clients`;
  const created = await request.post(users, {
    headers,
    data: {
      username: name,
      email,
      emailVerified: true,
      enabled: true,
      credentials: [{ type: "password", value: password, temporary: false }],
    },
  });
  expect(created.status()).toBe(201);
  const userUrl = created.headers().location;
  if (!userUrl) throw new Error("Keycloak did not return the test user URL.");
  let clientUrl: string | undefined;

  try {
    const client = await request.post(clients, {
      headers,
      data: {
        clientId: name,
        enabled: true,
        publicClient: true,
        standardFlowEnabled: false,
        directAccessGrantsEnabled: true,
        serviceAccountsEnabled: false,
        protocolMappers: [
          {
            name: "core-api-audience",
            protocol: "openid-connect",
            protocolMapper: "oidc-audience-mapper",
            consentRequired: false,
            config: {
              "included.client.audience": "data-platform-api",
              "id.token.claim": "false",
              "access.token.claim": "true",
              "introspection.token.claim": "true",
            },
          },
        ],
      },
    });
    expect(client.status()).toBe(201);
    clientUrl = client.headers().location;
    if (!clientUrl)
      throw new Error("Keycloak did not return the test client URL.");

    async function signInFrom(
      address: string,
      agent?: string,
      passwordAttempt = password,
    ): Promise<number> {
      const response = await request.post(
        `${keycloak}/realms/data-platform/protocol/openid-connect/token`,
        {
          headers: {
            "X-Forwarded-For": address,
            "X-Forwarded-Proto": "https",
            "X-Forwarded-Host": "localhost:8080",
            ...(agent ? { "User-Agent": agent } : {}),
          },
          form: {
            grant_type: "password",
            client_id: name,
            username: name,
            password: passwordAttempt,
          },
        },
      );
      if (response.status() !== 200 && passwordAttempt !== password) {
        return response.status();
      }
      if (response.status() !== 200) {
        const body: unknown = await response.json();
        const error =
          body && typeof body === "object" && "error" in body
            ? body.error
            : "unknown";
        throw new Error(
          `Disposable sign-in failed (${response.status()}): ${String(error)}`,
        );
      }
      return response.status();
    }

    await signInFrom("198.51.100.10");
    expect(await networkAlerts(request, email)).toHaveLength(0);
    await signInFrom("198.51.100.11");
    await expect
      .poll(() => networkAlerts(request, email), { timeout: 20_000 })
      .toHaveLength(1);
    expect((await networkAlerts(request, email))[0]).toContain("198.51.100.11");
    await signInFrom("198.51.100.11");
    expect(await networkAlerts(request, email)).toHaveLength(1);
    await signInFrom("198.51.100.11", "CoreTestBrowser/1.0");
    await expect
      .poll(() => networkAlerts(request, email, "unfamiliar browser"), {
        timeout: 20_000,
      })
      .toHaveLength(1);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(
        await signInFrom(
          "198.51.100.11",
          "CoreTestBrowser/1.0",
          "incorrect-password",
        ),
      ).toBe(401);
    }
    const userId = userUrl.split("/").pop();
    if (!userId) throw new Error("Keycloak did not return the test user ID.");
    const clearedLock = await request.delete(
      `${keycloak}/admin/realms/data-platform/attack-detection/brute-force/users/${encodeURIComponent(userId)}`,
      { headers },
    );
    expect(clearedLock.status()).toBe(204);
    await signInFrom("198.51.100.11", "CoreTestBrowser/1.0");
    await expect
      .poll(() => networkAlerts(request, email, "failed sign-in attempts"), {
        timeout: 20_000,
      })
      .toHaveLength(1);
    await signInFrom("81.2.69.160", "CoreTestBrowser/1.0");
    await signInFrom("89.160.20.128", "CoreTestBrowser/1.0");
    await expect
      .poll(() => networkAlerts(request, email, "new country"), {
        timeout: 20_000,
      })
      .toHaveLength(1);
    expect((await networkAlerts(request, email, "new country"))[0]).toContain(
      "travel faster than expected",
    );

    const tokenResponse = await request.post(
      `${keycloak}/realms/data-platform/protocol/openid-connect/token`,
      {
        form: {
          grant_type: "password",
          client_id: name,
          username: name,
          password,
        },
      },
    );
    expect(tokenResponse.status()).toBe(200);
    const tokenBody: unknown = await tokenResponse.json();
    if (
      !tokenBody ||
      typeof tokenBody !== "object" ||
      !("access_token" in tokenBody) ||
      typeof tokenBody.access_token !== "string" ||
      !("refresh_token" in tokenBody) ||
      typeof tokenBody.refresh_token !== "string"
    ) {
      throw new Error("Keycloak did not return a token pair for API logout.");
    }
    const bearer = { Authorization: `Bearer ${tokenBody.access_token}` };
    const sessionUrl = "http://127.0.0.1:8000/api/v1/auth/session";
    expect((await request.get(sessionUrl, { headers: bearer })).status()).toBe(
      200,
    );
    const logout = await request.post(
      "http://127.0.0.1:8000/api/v1/auth/logout",
      { headers: bearer },
    );
    expect(logout.status()).toBe(200);
    expect((await request.get(sessionUrl, { headers: bearer })).status()).toBe(
      401,
    );
    const refresh = await request.post(
      `${keycloak}/realms/data-platform/protocol/openid-connect/token`,
      {
        form: {
          grant_type: "refresh_token",
          client_id: name,
          refresh_token: tokenBody.refresh_token,
        },
      },
    );
    expect(refresh.status()).toBe(400);
  } finally {
    if (clientUrl) {
      const removedClient = await request.delete(clientUrl, { headers });
      expect(removedClient.status()).toBe(204);
    }
    const removedUser = await request.delete(userUrl, { headers });
    expect(removedUser.status()).toBe(204);
  }
});
