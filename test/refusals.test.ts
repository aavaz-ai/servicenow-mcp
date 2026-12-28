import { afterEach, describe, expect, it, vi } from "vitest";
import { ServiceNowClient } from "../src/client";
import { executeTool, getToolDefinitions } from "../src/tools/index";

const config = {
  instance: "https://example.service-now.com",
  oauthBearer: "test-bearer",
} as any;
const client = new ServiceNowClient(config);

function serviceNowAnswers(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status }))
  );
}

const refused = { error: { message: "Refused", detail: "" } };
const sysId = "0123456789abcdef0123456789abcdef";

const calls: Array<[string, Record<string, unknown>]> = [
  ["query_records", { table: "incident" }],
  ["get_record", { table: "incident", sys_id: sysId }],
  ["create_record", { table: "incident", fields: { a: "1" } }],
  ["update_record", { table: "incident", sys_id: sysId, fields: { a: "1" } }],
  ["delete_record", { table: "incident", sys_id: sysId, confirm: true }],
  ["batch_operation", { table: "incident", query: "a=1", action: "delete" }],
  ["aggregate_records", { table: "incident", type: "COUNT" }],
  ["get_table_schema", { table: "incident" }],
  ["get_instance_health", {}],
  ["manage_attachments", { action: "list", table: "incident", sys_id: sysId }],
  ["traverse_cmdb_relationships", { ci_name: "server" }],
  ["query_system_logs", {}],
  ["search_code", { search_term: "gs.info" }],
  ["discover_tables", { type: "apps" }],
  ["run_atf_tests", { action: "list" }],
];

const nameOf = (title: string) =>
  getToolDefinitions().find((tool) => tool.name === title)?.name;

afterEach(() => vi.unstubAllGlobals());

describe.each([401, 403, 429, 503])("ServiceNow answers %i", (status) => {
  it.each(calls)("%s returns isError with the status", async (name, args) => {
    expect(nameOf(name)).toBe(name);
    serviceNowAnswers(status, refused);

    const result = await executeTool(name, args, client, config);

    expect(result.isError).toBe(true);
    expect((result as any).structuredContent).toEqual({ status });
  });
});

describe("batch where every record is refused", () => {
  it("is an error with the status, not a success with failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) =>
        init.method === "GET"
          ? new Response(JSON.stringify({ result: [{ sys_id: sysId }] }))
          : new Response(JSON.stringify(refused), { status: 403 })
      )
    );

    const result = await executeTool(
      "batch_operation",
      { table: "incident", query: "a=1", action: "delete", confirm: true },
      client,
      config
    );

    expect(result.isError).toBe(true);
    expect((result as any).structuredContent).toEqual({ status: 403 });
  });
});

describe("successful response", () => {
  it("does not set isError", async () => {
    serviceNowAnswers(200, { result: [] });

    const result = await executeTool(
      "query_records",
      { table: "incident" },
      client,
      config
    );

    expect(result.isError).toBeUndefined();
    expect((result as any).structuredContent).toBeUndefined();
  });
});

describe("readOnlyHint", () => {
  const readOnly = [
    "aggregate_records",
    "discover_tables",
    "get_instance_health",
    "get_record",
    "get_table_schema",
    "query_records",
    "traverse_cmdb_relationships",
    "query_system_logs",
    "search_code",
  ];

  it("is true on exactly the read-only tools and false on the rest", () => {
    for (const tool of getToolDefinitions()) {
      expect([tool.name, tool.annotations.readOnlyHint]).toEqual([
        tool.name,
        readOnly.includes(tool.name),
      ]);
    }
  });
});
