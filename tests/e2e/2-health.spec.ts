import { once } from "node:events";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, watch } from "./helpers";

test("browser health records sibling tab errors and cancelled fetches once", { tag: "@standalone" }, async ({ browser }) => {
  // Keep deliberate failures separate from the automatic observer on the app context.
  const context = await browser.newContext();
  try {
    await context.newPage();
    const { errors, cancellations } = watch(context);
    await context.route("**/*", route => route.request().url().endsWith("/start")
      ? route.fulfill({ contentType: "text/html", body: "<p>Ready</p>" })
      : route.abort("aborted"));
    await context.route("**/broken", route => route.fulfill({ status: 500, body: "Failed" }));
    const tab = await context.newPage();
    await tab.goto("https://health.test/start");
    await tab.evaluate(async () => { await fetch("/broken"); });
    expect(errors.filter(e => e.startsWith("HTTP "))).toEqual(["HTTP 500: https://health.test/broken"]);
    await tab.evaluate(() => console.error("secondary tab"));
    const uncaught = context.waitForEvent("weberror");
    await tab.evaluate(() => { setTimeout(() => { throw new Error("uncaught in sibling"); }, 0); });
    await uncaught;
    for (const method of ["GET", "POST"]) {
      await tab.evaluate(method => fetch("/cancelled", { method, headers: method === "POST" ? { "next-action": "pending" } : {} }).catch(() => {}), method);
    }
    await expect(tab.goto("https://health.test/navigation")).rejects.toThrow(/ERR_ABORTED/);
    expect(cancellations).toEqual(["navigation or download: requestfailed: GET document https://health.test/navigation net::ERR_ABORTED"]);
    expect(errors.filter(e => e.includes("secondary tab"))).toEqual(["console: secondary tab"]);
    expect(errors.filter(e => e.startsWith("pageerror:"))).toEqual(["pageerror: uncaught in sibling"]);
    expect(errors.filter(e => e.startsWith("requestfailed:"))).toEqual([
      "requestfailed: GET fetch https://health.test/cancelled net::ERR_ABORTED",
      "requestfailed: POST fetch https://health.test/cancelled net::ERR_ABORTED",
    ]);
  } finally {
    await context.close();
  }
});

test("a redirected component stream needs both prefetch headers and a same-origin redirect", { tag: "@standalone" }, async ({ browser }) => {
  const context = await browser.newContext();
  const origin = (server: Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const component = "/login?_rsc=token";
  const stream: RequestListener = (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "rsc, next-router-prefetch");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    res.writeHead(200, { "Content-Type": "text/x-component" }).write("0:1\n");
  };
  const other = createServer(stream);
  const server = createServer((req, res) => {
    if (req.url === "/") return res.writeHead(200, { "Content-Type": "text/html" }).end("<p>Ready</p>");
    if (req.url === "/favicon.ico") return res.writeHead(204).end();
    if (req.url === "/jobs") return res.writeHead(307, { Location: "/login" }).end();
    if (req.url === "/login") return res.writeHead(307, { Location: component }).end();
    if (req.url === "/external") return res.writeHead(307, { Location: origin(other) + component }).end();
    if (req.url !== component) return res.writeHead(404).end();
    stream(req, res);
  });
  try {
    for (const site of [server, other]) await once(site.listen(0, "127.0.0.1"), "listening");
    const page = await context.newPage();
    await page.goto(origin(server));
    const { errors, cancellations } = watch(context);
    const both = { "next-router-prefetch": "1", rsc: "1" };
    const requests: [string, Record<string, string>, boolean][] = [
      ["/jobs", both, true],
      ["/jobs", {}, false],
      ["/jobs", { rsc: "1" }, false],
      ["/jobs", { "next-router-prefetch": "1" }, false],
      ["/external", both, false],
    ];
    for (const [path, headers, expectedPrefetch] of requests) {
      const url = origin(path === "/jobs" ? server : other) + component;
      const failure = context.waitForEvent("requestfailed", r => r.url() === url);
      await page.evaluate(async ({ path, headers }) => {
        const controller = new AbortController();
        const response = await fetch(path, { headers, signal: controller.signal });
        await response.body!.getReader().read();
        controller.abort();
      }, { path, headers });
      await failure;
      const message = `requestfailed: GET fetch ${url} net::ERR_ABORTED`;
      expect(cancellations.splice(0)).toEqual(expectedPrefetch ? [`prefetch: ${message}`] : []);
      expect(errors.splice(0)).toEqual(expectedPrefetch ? [] : [message]);
    }
  } finally {
    for (const site of [server, other]) {
      site.close();
      site.closeAllConnections();
    }
    await context.close();
  }
});

test("browser health reports an unanswered write lost when navigating away", { tag: "@standalone" }, async ({ browser }) => {
  const received = Promise.withResolvers<void>();
  const server = createServer((req, res) => {
    if (req.url === "/save") return received.resolve();
    res.writeHead(200, { "Content-Type": "text/html" }).end("<p>Ready</p>");
  });
  const context = await browser.newContext();
  try {
    await once(server.listen(0, "127.0.0.1"), "listening");
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const { report } = watch(context);
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(() => { void fetch("/save", { method: "POST" }).catch(() => {}); });
    await received.promise;
    await page.goto(origin + "/next");
    const errors = report().errors.filter(message => message.includes("POST fetch"));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(origin + "/save");
  } finally {
    server.close();
    server.closeAllConnections();
    await context.close();
  }
});
