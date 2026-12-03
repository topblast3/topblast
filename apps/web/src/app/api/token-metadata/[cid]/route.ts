import { readTokenMetadata } from "../../../../server/token-metadata";
import { ipfsCid } from "../../../../token-logo-state";

/** Public token metadata (description and links) read from the launch metadata on IPFS. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ cid: string }> },
): Promise<Response> {
  const { cid } = await context.params;
  const metadataCid = ipfsCid(`ipfs://${cid}`);
  if (metadataCid === null) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const metadata = await readTokenMetadata(metadataCid);
    if (metadata === null) return Response.json({ error: "Not found" }, { status: 404 });
    const { imageCid: _imageCid, ...publicFields } = metadata;
    return Response.json(publicFields, {
      headers: { "Cache-Control": "public, max-age=31536000, immutable" },
    });
  } catch {
    return Response.json(
      { error: "Metadata unavailable" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
