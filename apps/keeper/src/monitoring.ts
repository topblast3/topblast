import type { KeeperEvent, KeeperReporter } from "./types.js";

export type KeeperAlertCode =
  "terminal-operation-failure" | "graduation-adapter-unavailable" | "operator-balance-low";

export interface KeeperAlert {
  readonly code: KeeperAlertCode;
  readonly severity: "warning" | "critical";
  readonly chainId: number;
  readonly subject: string;
  readonly message: string;
}

export interface AlertSink {
  emit(alert: KeeperAlert): void;
}

export class AlertingKeeperReporter implements KeeperReporter {
  constructor(
    private readonly reporter: KeeperReporter,
    private readonly alerts: AlertSink,
  ) {}

  emit(event: KeeperEvent): void {
    this.reporter.emit(event);
    if (event.status !== "failed" || event.chainId === null || event.subject === null) return;

    const adapterUnavailable = event.failureCode === "adapter-unavailable";
    this.alerts.emit({
      code: adapterUnavailable ? "graduation-adapter-unavailable" : "terminal-operation-failure",
      severity: "critical",
      chainId: event.chainId,
      subject: event.subject,
      message: adapterUnavailable
        ? "The graduation adapter is unavailable"
        : "A keeper operation reached a terminal failure",
    });
  }
}

export interface BalanceReader {
  getOperatorBalance(chainId: 4_663 | 46_630 | 99_901 | 99_801): Promise<bigint>;
}

export class OperatorBalanceMonitor {
  readonly #alertedChains = new Set<number>();

  constructor(
    private readonly reader: BalanceReader,
    private readonly alerts: AlertSink,
    private readonly minimumBalance: bigint,
  ) {
    if (minimumBalance <= 0n) throw new Error("Minimum operator balance must be positive");
  }

  async check(chainId: 4_663 | 46_630 | 99_901 | 99_801): Promise<bigint> {
    const balance = await this.reader.getOperatorBalance(chainId);
    if (balance >= this.minimumBalance) {
      this.#alertedChains.delete(chainId);
      return balance;
    }
    if (!this.#alertedChains.has(chainId)) {
      this.#alertedChains.add(chainId);
      this.alerts.emit({
        code: "operator-balance-low",
        severity: "warning",
        chainId,
        subject: "keeper-operator",
        message: "The keeper operator balance is below its configured minimum",
      });
    }
    return balance;
  }
}
