import { createHash, randomBytes } from "node:crypto";

import { keccak256, type Address, type Hex } from "viem";

import { type AttestationChallenge, type Attester, createChallenge } from "./x-attestation.js";

interface XRequest {
  readonly verifier: string;
  readonly returnTo: string;
  readonly expiresAt: number;
}

interface XSession {
  readonly handle: string;
  readonly userId: string;
  readonly expiresAt: number;
  /** Pending wallet-signature challenge; single use. */
  readonly challenge?: AttestationChallenge;
}

export interface LaunchCapabilityConfiguration {
  readonly pinataJwt: string | null;
  readonly xClientId: string | null;
  readonly xClientSecret: string | null;
  readonly xRedirectUri: string | null;
  readonly webBaseUrl: string;
  /** Default chain when a request does not name one (the backend's primary chain). */
  readonly chainId: number;
  /** Null when TOPBLAST_ATTESTER_PRIVATE_KEY or TOPBLAST_IDENTITY_REGISTRY_ADDRESS is not set. */
  readonly attester: Attester | null;
  /** Attesters of additional chains, each writing to that chain's identity registry. */
  readonly attesters?: Readonly<Record<number, Attester>>;
}

/** The attester for a chain: an additional chain's own, or the primary one for the primary chain. */
function attesterFor(configuration: LaunchCapabilityConfiguration, chainId: number): Attester | null {
  const additional = configuration.attesters?.[chainId];
  if (additional) return additional;
  return chainId === configuration.chainId ? configuration.attester : null;
}

function requestedChainId(value: unknown, fallback: number): number | null {
  if (value === undefined || value === null) return fallback;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function createLaunchCapabilityHandler(configuration: LaunchCapabilityConfiguration) {
  const requests = new Map<string, XRequest>();
  const sessions = new Map<string, XSession>();

  return async function handle(request: Request): Promise<Response | null> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/v1/auth/x/start") {
      if (!xConfigured(configuration)) return json(503, apiError("X OAuth is not configured."));
      return startX(request, configuration, requests);
    }
    if (request.method === "GET" && url.pathname === "/v1/auth/x/callback") {
      if (!xConfigured(configuration)) return json(503, apiError("X OAuth is not configured."));
      return finishX(url, configuration, requests, sessions);
    }
    if (request.method === "POST" && url.pathname === "/v1/metadata") {
      return uploadMetadata(request, configuration, sessions);
    }
    if (request.method === "POST" && url.pathname === "/v1/auth/x/attestation/challenge") {
      return attestationChallenge(request, configuration, sessions);
    }
    if (request.method === "POST" && url.pathname === "/v1/auth/x/attestation") {
      return submitAttestation(request, configuration, sessions);
    }
    return null;
  };
}

async function startX(
  request: Request,
  configuration: LaunchCapabilityConfiguration,
  requests: Map<string, XRequest>,
) {
  const body = asRecord(await request.json());
  const returnTo = validatedReturnTo(body.returnTo, configuration.webBaseUrl);
  const state = token();
  const verifier = token(48);
  requests.set(state, { verifier, returnTo, expiresAt: Date.now() + 10 * 60_000 });
  const authorizeUrl = new URL("https://x.com/i/oauth2/authorize");
  authorizeUrl.search = new URLSearchParams({
    response_type: "code",
    client_id: configuration.xClientId as string,
    redirect_uri: configuration.xRedirectUri as string,
    scope: "users.read tweet.read",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return json(200, { ok: true, data: { authorizeUrl: authorizeUrl.toString() } });
}

async function finishX(
  url: URL,
  configuration: LaunchCapabilityConfiguration,
  requests: Map<string, XRequest>,
  sessions: Map<string, XSession>,
) {
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const pending = requests.get(state);
  requests.delete(state);
  if (!pending || pending.expiresAt < Date.now() || !code)
    return json(401, apiError("X OAuth state is invalid or expired."));
  const accessToken = await exchangeXCode(code, pending.verifier, configuration);
  const identity = await loadXIdentity(accessToken);
  const session = token(48);
  sessions.set(session, { ...identity, expiresAt: Date.now() + 60 * 60_000 });
  const redirect = new URL(pending.returnTo);
  redirect.hash = new URLSearchParams({
    x_session: session,
    x_handle: identity.handle,
  }).toString();
  return Response.redirect(redirect, 302);
}

async function uploadMetadata(
  request: Request,
  configuration: LaunchCapabilityConfiguration,
  sessions: Map<string, XSession>,
) {
  if (!configuration.pinataJwt) return json(503, apiError("Metadata upload is not configured."));
  const session = bearerSession(request, sessions);
  if (!session) return json(401, apiError("Connect X before uploading token metadata."));
  const form = await request.formData();
  const image = form.get("image");
  if (!(image instanceof File)) return json(400, apiError("Token logo is required."));
  if (!acceptedImageTypes.has(image.type) || image.size > 2_000_000)
    return json(400, apiError("Token logo must be PNG, JPEG, WebP, or GIF and below 2 MB."));
  const fields = metadataFields(form);
  if (xHandle(fields.x) !== session.handle.toLowerCase())
    return json(400, apiError("The X profile must match the connected X account."));
  const bytes = new Uint8Array(await image.arrayBuffer());
  const imageCid = await pinFile(image, configuration.pinataJwt);
  const imageUri = `ipfs://${imageCid}`;
  // Same shape as the Squeez metadata that GMGN, Axiom and similar terminals already
  // pick up: ERC-1046 marker, `twitter` alias next to `x`, icons, and flat links.
  const metadataCid = await pinJson(
    {
      interop: { erc1046: true },
      schema: "topblast.token.v2",
      name: fields.name,
      symbol: fields.symbol,
      decimals: 18,
      description: fields.description,
      image: imageUri,
      icons: [{ uri: imageUri, type: image.type, purpose: "token-icon" }],
      website: fields.website,
      twitter: fields.x,
      x: fields.x,
      ...(fields.telegram ? { telegram: fields.telegram } : {}),
      links: {
        website: fields.website,
        x: fields.x,
        ...(fields.telegram ? { telegram: fields.telegram } : {}),
      },
    },
    configuration.pinataJwt,
  );
  return json(200, {
    ok: true,
    data: { uri: `ipfs://${metadataCid}`, imageHash: keccak256(bytes) },
  });
}

/**
 * Step 1 of the X identity attestation: returns the message the creator's wallet
 * signs. Requires the X OAuth session, so the X account is already proven.
 */
async function attestationChallenge(
  request: Request,
  configuration: LaunchCapabilityConfiguration,
  sessions: Map<string, XSession>,
) {
  const body = asRecord(await request.json().catch(() => null));
  const chainId = requestedChainId(body.chainId, configuration.chainId);
  if (chainId === null) return json(400, apiError("A valid chain ID is required."));
  if (!attesterFor(configuration, chainId))
    return json(503, apiError("Identity attestation is not configured."));
  const key = sessionKey(request);
  const session = bearerSession(request, sessions);
  if (!key || !session) return json(401, apiError("Connect X before verifying your identity."));
  const account = walletAddress(body.account);
  if (!account) return json(400, apiError("A valid wallet address is required."));
  const challenge = createChallenge(session.handle, account, chainId, token(16));
  sessions.set(key, { ...session, challenge });
  return json(200, { ok: true, data: { message: challenge.message } });
}

/**
 * Step 2: checks the wallet signature over the challenge, then the ATTESTER_V2 key
 * writes the attestation to TopBlastIdentityRegistry. The indexer picks it up from
 * the AttestationUpdated event and the creator badge turns verified.
 */
async function submitAttestation(
  request: Request,
  configuration: LaunchCapabilityConfiguration,
  sessions: Map<string, XSession>,
) {
  const key = sessionKey(request);
  const session = bearerSession(request, sessions);
  if (!key || !session) return json(401, apiError("Connect X before verifying your identity."));
  const body = asRecord(await request.json().catch(() => null));
  // The chain is fixed by the challenge the wallet signed, never by this request.
  const attester = attesterFor(configuration, session.challenge?.chainId ?? configuration.chainId);
  if (!attester) return json(503, apiError("Identity attestation is not configured."));
  const account = walletAddress(body.account);
  const signature =
    typeof body.signature === "string" && /^0x[a-fA-F0-9]+$/u.test(body.signature)
      ? (body.signature as Hex)
      : null;
  const challenge = session.challenge;
  // The challenge is single use, whatever the outcome.
  sessions.set(key, { handle: session.handle, userId: session.userId, expiresAt: session.expiresAt });
  if (
    !account ||
    !signature ||
    !challenge ||
    challenge.expiresAt < Date.now() ||
    challenge.account.toLowerCase() !== account.toLowerCase()
  ) {
    return json(400, apiError("The identity request expired. Please try again."));
  }
  if (!(await attester.verifySignature(account, challenge.message, signature))) {
    return json(400, apiError("The wallet signature does not match this wallet."));
  }
  try {
    const outcome = await attester.attest(account, session.userId);
    return json(200, { ok: true, data: { ...outcome, xHandle: session.handle } });
  } catch (error) {
    console.error("Topblast identity attestation failed", {
      account,
      message: error instanceof Error ? error.message : "unknown error",
    });
    return json(502, {
      ok: false,
      error: {
        code: "attestation-failed",
        message: "The identity attestation could not be written onchain. Please try again.",
        retryable: true,
        details: [],
      },
    });
  }
}

function walletAddress(value: unknown): Address | null {
  return typeof value === "string" && /^0x[a-fA-F0-9]{40}$/u.test(value) ? (value as Address) : null;
}

function sessionKey(request: Request) {
  return request.headers.get("authorization")?.match(/^Bearer (.+)$/u)?.[1] ?? null;
}

async function exchangeXCode(
  code: string,
  verifier: string,
  configuration: LaunchCapabilityConfiguration,
) {
  const credentials = Buffer.from(
    `${configuration.xClientId}:${configuration.xClientSecret}`,
  ).toString("base64");
  const response = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: {
      authorization: `Basic ${credentials}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      code,
      grant_type: "authorization_code",
      redirect_uri: configuration.xRedirectUri as string,
      code_verifier: verifier,
    }),
  });
  const payload = asRecord(await response.json());
  if (!response.ok || typeof payload.access_token !== "string")
    throw new Error("X OAuth token exchange failed.");
  return payload.access_token;
}

async function loadXIdentity(accessToken: string) {
  const response = await fetch("https://api.x.com/2/users/me", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const payload = asRecord(await response.json());
  const data = asRecord(payload.data);
  if (!response.ok || typeof data.id !== "string" || typeof data.username !== "string")
    throw new Error("X identity lookup failed.");
  return { userId: data.id, handle: data.username };
}

async function pinFile(file: File, jwt: string) {
  const body = new FormData();
  body.set("file", file);
  body.set("network", "public");
  const response = await fetch("https://uploads.pinata.cloud/v3/files", {
    method: "POST",
    headers: { authorization: `Bearer ${jwt}` },
    body,
  });
  const payload = asRecord(await response.json());
  const data = asRecord(payload.data);
  const cid =
    typeof data.cid === "string"
      ? data.cid
      : typeof payload.IpfsHash === "string"
        ? payload.IpfsHash
        : null;
  if (!response.ok || !cid) throw new Error("Token logo upload failed.");
  return cid;
}

async function pinJson(document: unknown, jwt: string) {
  const response = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
    method: "POST",
    headers: { authorization: `Bearer ${jwt}`, "content-type": "application/json" },
    body: JSON.stringify({ pinataContent: document }),
  });
  const payload = asRecord(await response.json());
  if (!response.ok || typeof payload.IpfsHash !== "string")
    throw new Error("Token metadata upload failed.");
  return payload.IpfsHash;
}

function metadataFields(form: FormData) {
  const text = (name: string, maximum: number) => {
    const value = String(form.get(name) ?? "").trim();
    if (!value || value.length > maximum) throw new Error(`${name} is invalid.`);
    return value;
  };
  const website = httpsUrl(text("website", 300));
  const x = httpsUrl(text("x", 300));
  const telegramValue = String(form.get("telegram") ?? "").trim();
  return {
    name: text("name", 64),
    symbol: text("symbol", 12),
    description: text("description", 1_000),
    website,
    x,
    telegram: telegramValue ? httpsUrl(normalizeTelegram(telegramValue)) : "",
  };
}

function bearerSession(request: Request, sessions: Map<string, XSession>) {
  const key = request.headers.get("authorization")?.match(/^Bearer (.+)$/u)?.[1];
  const session = key ? sessions.get(key) : undefined;
  if (!session || session.expiresAt < Date.now()) return null;
  return session;
}

function xConfigured(configuration: LaunchCapabilityConfiguration) {
  return Boolean(
    configuration.xClientId && configuration.xClientSecret && configuration.xRedirectUri,
  );
}

function validatedReturnTo(value: unknown, webBaseUrl: string) {
  const candidate = new URL(typeof value === "string" ? value : webBaseUrl);
  if (candidate.origin !== new URL(webBaseUrl).origin)
    throw new Error("OAuth return URL is invalid.");
  return candidate.toString();
}

function xHandle(value: string) {
  return new URL(value).pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
}
function normalizeTelegram(value: string) {
  return value.startsWith("@") ? `https://t.me/${value.slice(1)}` : value;
}
function httpsUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("Metadata links must use HTTPS.");
  return url.toString();
}
function token(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}
function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}
function apiError(message: string) {
  return { ok: false, error: { code: "invalid-request", message, retryable: false, details: [] } };
}
function json(status: number, body: unknown) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}
const acceptedImageTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
