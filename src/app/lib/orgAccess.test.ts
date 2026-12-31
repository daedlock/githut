import { describe, expect, test } from "bun:test";
import { orgAccessIssue } from "./orgAccess";

const sso =
  "https://github.com/orgs/acme/sso?authorization_request=AZSCKtL4U8yX1H3sCQIVnVgmjmon5fWxks5YrqhJ";

describe("orgAccessIssue", () => {
  test("reads the org and authorize link from the SSO header", () => {
    expect(
      orgAccessIssue({
        status: 403,
        response: { headers: { "x-github-sso": `required; url=${sso}` }, data: {} },
      }),
    ).toEqual({ kind: "sso", org: "acme", url: sso });
  });

  test("never links anywhere but github.com", () => {
    for (const url of ["https://evil.example/orgs/acme/sso", "javascript:alert(1)"])
      expect(
        orgAccessIssue({
          status: 403,
          response: { headers: { "x-github-sso": `required; url=${url}` } },
        }),
      ).toEqual({ kind: "sso", org: null, url: null });
  });

  test("a partial list is not a refusal", () => {
    expect(
      orgAccessIssue({
        response: { headers: { "x-github-sso": "partial-results; organizations=1" } },
      }),
    ).toBeNull();
  });

  test("names the org behind an OAuth restriction, from REST or GraphQL", () => {
    const message =
      "Although you appear to have the correct authorization credentials, the `acme-inc` organization has enabled OAuth App access restrictions, meaning that data access to third-parties is limited.";
    const expected = { kind: "restricted", org: "acme-inc", url: null } as const;
    expect(orgAccessIssue({ status: 403, response: { data: { message } } })).toEqual(expected);
    expect(orgAccessIssue(new Error(message))).toEqual(expected);
  });

  test("ignores other failures", () => {
    expect(
      orgAccessIssue({ status: 404, response: { data: { message: "Not Found" } } }),
    ).toBeNull();
    expect(orgAccessIssue(new TypeError("Failed to fetch"))).toBeNull();
    expect(orgAccessIssue(null)).toBeNull();
  });
});
