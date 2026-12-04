import type { Address, ChainFamily, NetworkStage } from "./types.js";

export interface LiquiditySecurity {
  readonly type: "burn";
  readonly address: Address;
  readonly positionBurned: boolean;
}

export interface TokenSecurity {
  readonly upgradeable: false;
  readonly hasOwner: false;
  readonly mintable: false;
  readonly pausable: false;
  readonly liquidity: LiquiditySecurity;
}

export interface PartnerLaunchpadManifest {
  readonly schemaVersion: 1;
  readonly name: "Topblast";
  readonly chain: ChainFamily;
  readonly stage: NetworkStage;
  readonly factory: Address;
  readonly website: string;
  readonly documentation: string;
  readonly tokenSecurity: Omit<TokenSecurity, "liquidity">;
}
