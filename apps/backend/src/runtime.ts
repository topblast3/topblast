import { HealthService, type HealthProbe } from "./health-service.js";
import { IdentityService } from "./identity-service.js";
import { MarketService } from "./market-service.js";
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
}

export function createBackendServices(dependencies: BackendRuntimeDependencies): BackendServices {
  const tokens = new PostgresTokenRepository(dependencies.database);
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
  };
}

export interface RobinhoodBackendRuntimeDependencies
  extends Omit<BackendRuntimeDependencies, "quoteSimulator" | "routeRepository"> {
  readonly contractReader: ContractReadClient;
  readonly routeNetworks: RouteNetworkConfigurations;
}

export function createRobinhoodBackendServices(
  dependencies: RobinhoodBackendRuntimeDependencies,
): BackendServices {
  const routes = new PostgresRouteRepository(dependencies.database, dependencies.routeNetworks);
  return createBackendServices({
    database: dependencies.database,
    healthProbes: dependencies.healthProbes,
    quoteSimulator: new RobinhoodQuoteSimulator(dependencies.contractReader, routes),
    routeRepository: routes,
    ...(dependencies.now ? { now: dependencies.now } : {}),
  });
}
