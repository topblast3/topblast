export type DependencyStatus = "healthy" | "degraded" | "unavailable";

export interface DependencyHealth {
  readonly name: "database" | "indexer" | "keeper" | "rpc";
  readonly status: DependencyStatus;
  readonly message: string;
  readonly checkedAt: Date;
}

export interface HealthProbe {
  check(): Promise<DependencyHealth>;
}

export interface ServiceHealth {
  readonly status: DependencyStatus;
  readonly dependencies: readonly DependencyHealth[];
}

export class HealthService {
  constructor(private readonly probes: readonly HealthProbe[]) {}

  async check(): Promise<ServiceHealth> {
    const dependencies = await Promise.all(this.probes.map(async (probe) => probe.check()));
    return { status: aggregateStatus(dependencies), dependencies };
  }
}

function aggregateStatus(dependencies: readonly DependencyHealth[]): DependencyStatus {
  if (dependencies.some(({ status }) => status === "unavailable")) return "unavailable";
  if (dependencies.some(({ status }) => status === "degraded")) return "degraded";
  return "healthy";
}
