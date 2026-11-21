import { validateQuoteRequest, type QuoteRequest, type QuoteResponse } from "@topblast/shared";

import { failure, type ApiResult } from "./api-result.js";

export type QuoteSimulation =
  | { readonly ok: true; readonly quote: QuoteResponse }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      readonly retryable: boolean;
    };

export interface QuoteSimulator {
  simulate(request: QuoteRequest): Promise<QuoteSimulation>;
}

export class QuoteService {
  constructor(private readonly simulator: QuoteSimulator) {}

  async quote(request: QuoteRequest): Promise<ApiResult<QuoteResponse>> {
    const validationErrors = validateQuoteRequest(request);
    if (validationErrors.length > 0) {
      return failure("invalid-request", "Quote request is invalid", {
        details: validationErrors,
      });
    }

    const simulation = await this.simulator.simulate(request);
    if (!simulation.ok) {
      return failure("simulation-failed", simulation.message, {
        details: [simulation.code],
        retryable: simulation.retryable,
      });
    }
    return { ok: true, data: simulation.quote };
  }
}
