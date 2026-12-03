import { readTokenImage } from "../../../../server/token-metadata";
import { ipfsCid } from "../../../../token-logo-state";

/**
 * Serves a token logo from its metadata CID (metadata JSON, then its `image`). Both are
 * content-addressed on IPFS, so responses cache for a year.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ cid: string }> },
): Promise<Response> {
  const { cid } = await context.params;
  const metadataCid = ipfsCid(`ipfs://${cid}`);
  if (metadataCid === null) return notFound();
  try {
    const image = await readTokenImage(metadataCid);
    if (image === null) return notFound();
    return new Response(image.bytes, {
      headers: {
        "Content-Type": image.type,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch {
    return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

function notFound(): Response {
  return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
}
