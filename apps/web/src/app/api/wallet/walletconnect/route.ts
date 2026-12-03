import { walletConnectProjectId } from "../../../../wallet-state";

const headers = {
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
} as const;

/**
 * Hands the WalletConnect project ID to this site's own pages at the moment a visitor
 * chooses WalletConnect. The value lives in the server-only WALLETCONNECT_PROJECT_ID
 * variable, so it is never inlined into HTML or the JavaScript bundle.
 */
export function GET(request: Request): Response {
  // Browsers mark same-site fetches; refuse requests from other sites.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  }

  const projectId = walletConnectProjectId(process.env.WALLETCONNECT_PROJECT_ID);
  if (projectId === null) {
    return Response.json({ error: "WalletConnect is not configured" }, { status: 404, headers });
  }
  return Response.json({ projectId }, { headers });
}
