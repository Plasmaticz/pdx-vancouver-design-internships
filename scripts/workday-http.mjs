import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Workday currently rejects Node fetch on GitHub-hosted runners with HTTP 429.
export async function fetchWithCurl(url, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), "design-workday-"));
  const bodyPath = join(directory, "response.json");
  const args = [
    "--silent", "--show-error", "--compressed",
    "--max-time", "10", "--retry", "2", "--retry-max-time", "10",
    "--output", bodyPath, "--write-out", "%{http_code}",
    "--request", options.method ?? "GET",
  ];
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    args.push("--header", `${name}: ${value}`);
  }
  if (options.body !== undefined) args.push("--data-binary", "@-");
  args.push(String(url));

  try {
    const status = await new Promise((resolve, reject) => {
      const child = execFile(process.platform === "win32" ? "curl.exe" : "curl", args, {
        windowsHide: true,
        signal: options.signal,
        timeout: 15_000,
      }, (error, stdout) => {
        if (error) reject(new Error(`Workday HTTP request failed (${error.code})`));
        else resolve(Number(stdout.trim()));
      });
      child.stdin.on("error", reject);
      child.stdin.end(options.body);
    });
    const body = await readFile(bodyPath);
    return new Response(body, { status });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function sourceFetch(url, options) {
  if (new URL(url).hostname.endsWith(".myworkdayjobs.com")) {
    return fetchWithCurl(url, options);
  }
  return fetch(url, options);
}
