import "server-only";
import { tokenFromRequest, type ApiToken } from "./api-tokens";

export { ADVERT_CHECKS } from "../../extension/advert.js";

/**
 * Helpers for the browser extension's endpoints. CORS is allowed only for extension origins, so the
 * extension needs no host permissions. Every call still needs a bearer token, and no cookie is used,
 * so other web pages can neither call these endpoints with your session nor read their responses.
 */
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  if (!origin || !EXTENSION_ORIGIN.test(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...corsHeaders(req) },
  });
}

export const preflight = (req: Request) => new Response(null, { status: 204, headers: corsHeaders(req) });

/** The calling extension's token, or a 401 response. */
export function requireToken(req: Request): ApiToken | Response {
  return tokenFromRequest(req) ?? json(req, { ok: false, error: "This browser isn't connected (or was disconnected). Reconnect it in the extension's settings." }, 401);
}

/** The calling extension's token if it may fill application forms, or a 401/403 response. */
export function requireAutofillToken(req: Request): ApiToken | Response {
  const token = requireToken(req);
  if (token instanceof Response || token.autofill) return token;
  return json(req, { ok: false, code: "autofill_off", error: "Form filling is off for this browser. Turn it on in Jobs → Settings → Browser extension." }, 403);
}
