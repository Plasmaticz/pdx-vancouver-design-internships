import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { fetchWithCurl } from "../scripts/workday-http.mjs";

async function withServer(handler, run) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/jobs`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("curl transport sends the Workday JSON request and reads its response", async () => {
  await withServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({
      method: request.method,
      contentType: request.headers["content-type"],
      body: JSON.parse(body),
    }));
  }, async (url) => {
    const response = await fetchWithCurl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ searchText: "intern", offset: 20 }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      method: "POST",
      contentType: "application/json",
      body: { searchText: "intern", offset: 20 },
    });
  });
});

test("curl retries a temporary 429 and returns only the final response body", async () => {
  let calls = 0;
  await withServer((request, response) => {
    calls += 1;
    response.setHeader("Content-Type", "application/json");
    if (calls === 1) {
      response.writeHead(429, { "Retry-After": "1" });
      response.end('{"error":"rate limited"}');
    } else {
      response.end('{"total":0,"jobPostings":[]}');
    }
  }, async (url) => {
    const response = await fetchWithCurl(url, { method: "POST", body: "{}" });
    assert.equal(calls, 2);
    assert.deepEqual(await response.json(), { total: 0, jobPostings: [] });
  });
});

test("curl preserves failed HTTP statuses for the source failure guard", async () => {
  await withServer((request, response) => {
    response.writeHead(403);
    response.end("forbidden");
  }, async (url) => {
    const response = await fetchWithCurl(url);
    assert.equal(response.ok, false);
    assert.equal(response.status, 403);
  });
});
