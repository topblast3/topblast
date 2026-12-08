import { HealthService, type HealthProbe } from "./health-service.js";
import { IdentityService } from "./identity-service.js";
import { MarketService } from "./market-service.js";
import { NttTransferService, PostgresNttTransferRepository } from "./ntt-transfer-service.js";
import { PostgresIdentityRepository, type QueryClient } from "./postgres-identity-repository.js";
import { PostgresMarketRepository } from "./postgres-market-repository.js";
import {
  PostgresRouteRepository,
  type RouteNetworkConfigurations,
} from "./postgres-route-repository.js";
import { PostgresTokenSecurityRepository } from "./postgres-token-security-repository.js";
import { PostgresTokenRepository } from "./postgres-token-repository.js";
import { QuoteService, type QuoteSimulator } from "./quote-service.js";
import { RouteService, type RouteRepository } from "./route-service.js";
import {
  RobinhoodQuoteSimulator,
  type ContractReadClient,
} from "./robinhood-quote-simulator.js";
import { TokenSecurityService } from "./token-security-service.js";
import { TokenService } from "./token-service.js";
import type { BackendServices } from "./http-handler.js";

export interface BackendRuntimeDependencies {
  readonly database: QueryClient;
  readonly healthProbes: readonly HealthProbe[];
  readonly quoteSimulator: QuoteSimulator;
  readonly routeRepository: RouteRepository;
  readonly now?: () => Date;
  /** TOPBLAST_NTT_MODE_ENABLED: NTT Mode fields and bridge transfers (needs migration 0006). */
  readonly nttModeEnabled?: boolean;
}

export function createBackendServices(dependencies: BackendRuntimeDependencies): BackendServices {
  const nttModeEnabled = dependencies.nttModeEnabled === true;
  const tokens = new PostgresTokenRepository(dependencies.database, nttModeEnabled);
  const identityRepository = new PostgresIdentityRepository(dependencies.database);
  const identities = dependencies.now
    ? new IdentityService(identityRepository, dependencies.now)
    : new IdentityService(identityRepository);
  return {
    health: new HealthService(dependencies.healthProbes),
    identities,
    market: new MarketService(new PostgresMarketRepository(dependencies.database)),
    quotes: new QuoteService(dependencies.quoteSimulator),
    routes: new RouteService(dependencies.routeRepository),
    tokens: new TokenService(tokens),
    tokenSecurity: new TokenSecurityService(
      new PostgresTokenSecurityRepository(dependencies.database),
    ),
    nttTransfers: new NttTransferService(
      nttModeEnabled ? new PostgresNttTransferRepository(dependencies.database) : null,
    ),
  };
}

export interface RobinhoodBackendRuntimeDependencies
  extends Omit<BackendRuntimeDependencies, "quoteSimulator" | "routeRepository"> {
  /** Reader for the primary chain, and for any chain without its own reader. */
  readonly contractReader: ContractReadClient;
  /** Readers for additional chains (for example Elysium next to Robinhood), keyed by chain ID. */
  readonly contractReaders?: Readonly<Record<number, ContractReadClient>>;
  readonly routeNetworks: RouteNetworkConfigurations;
}

/** Sends each quote to the simulator of the chain it names. */
class ChainQuoteSimulator implements QuoteSimulator {
  constructor(
    private readonly fallback: QuoteSimulator,
    private readonly byChain: ReadonlyMap<number, QuoteSimulator>,
  ) {}

  simulate(request: Parameters<QuoteSimulator["simulate"]>[0]) {
    return (this.byChain.get(request.chainId) ?? this.fallback).simulate(request);
  }
}

export function createRobinhoodBackendServices(
  dependencies: RobinhoodBackendRuntimeDependencies,
): BackendServices {
  const routes = new PostgresRouteRepository(
    dependencies.database,
    dependencies.routeNetworks,
    dependencies.nttModeEnabled === true,
  );
  return createBackendServices({
    database: dependencies.database,
    healthProbes: dependencies.healthProbes,
    quoteSimulator: new ChainQuoteSimulator(
      new RobinhoodQuoteSimulator(dependencies.contractReader, routes),
      new Map(
        Object.entries(dependencies.contractReaders ?? {}).map(([chainId, reader]) => [
          Number(chainId),
          new RobinhoodQuoteSimulator(reader, routes),
        ]),
      ),
    ),
    routeRepository: routes,
    ...(dependencies.now ? { now: dependencies.now } : {}),
    ...(dependencies.nttModeEnabled ? { nttModeEnabled: true } : {}),
  });
}
