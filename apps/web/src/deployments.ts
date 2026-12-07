// Typed view of the deploy/*-bootstrap.json records. The deployment test keeps the
// testnet values in lockstep with deploy/robinhood-testnet-bootstrap.json; the mainnet
// values are copied from deploy/robinhood-mainnet-bootstrap.json and
// deploy/elysium-mainnet-bootstrap.json.

import {
  deploymentStage,
  type NativeSymbol,
  type WebNetworkKey,
  type WebNetworkStage,
  webNetworks,
} from "./network-state";

export type HexAddress = `0x${string}`;

export interface DeployedContract {
  readonly key: string;
  readonly name: string;
  readonly role: string;
  readonly address: HexAddress;
}

export const testnetDeployment = {
  networkName: "Robinhood Chain Testnet",
  chainId: 46_630,
  explorerUrl: "https://explorer.testnet.chain.robinhood.com",
  rpcUrl: "https://rpc.testnet.chain.robinhood.com",
  deploymentBlock: 156_271_712,
  completionBlock: 156_271_914,
  transactionCount: 26,
  successfulTransactionCount: 26,
  graduationThresholdEth: "0.1",
  virtualNativeReserveEth: "0.04",
  virtualTokenReserve: "1,000,000,000",
  lpFee: 0,
  tickSpacing: 60,
} as const;

export const coreContracts: readonly DeployedContract[] = [
  contract(
    "chainConfig",
    "Chain config",
    "Network constants and wiring",
    "0xD68677985356eaA44F7597B5fA6f4066092022D8",
  ),
  contract(
    "quoteRegistry",
    "Quote registry",
    "Approved native quote assets",
    "0x6426D604553868Af771F8A45fCf04b51e0002d6d",
  ),
  contract(
    "protectionPolicyRegistry",
    "Protection policy registry",
    "Launch protection rules",
    "0x0142f18F89f0c1517aB6968dBF013cf5E74A692F",
  ),
  contract(
    "identityRegistry",
    "Identity registry",
    "Creator identity attestations",
    "0x5e24C033F412870492D922d850Fe7070104b5cA4",
  ),
  contract(
    "feeVaultImplementation",
    "Fee vault implementation",
    "Fee vault logic contract",
    "0x75aBe4c8B3612F3144Ddc27Ca33A599CE9bc4637",
  ),
  contract(
    "feeVault",
    "Fee vault",
    "Creator, buyback and treasury accounting",
    "0x090ee2FcaC9883c57cC6494D2b5294E72c20d1a3",
  ),
  contract(
    "curveImplementation",
    "Curve implementation",
    "Bonding curve logic contract",
    "0xf0C5143Ea2046c923DC2b195A438B9055E53BDf1",
  ),
  contract(
    "curveBeacon",
    "Curve beacon",
    "Points every curve at its logic",
    "0x8b53D23692fDE3fe416A4571Bd99C0d9964DfBd3",
  ),
  contract(
    "tokenDeployer",
    "Token deployer",
    "Deploys fixed-supply ERC-20 tokens",
    "0xC414CA5b9604db74BbD279b66A86187412A6b435",
  ),
  contract(
    "curveDeployer",
    "Curve deployer",
    "Deploys one curve per token",
    "0x51A32d1DBaf8991add24f408fE624C68faC5386c",
  ),
  contract(
    "factoryImplementation",
    "Factory implementation",
    "Launch factory logic contract",
    "0xa1155b537BC073c6ac442Da6db4711076fd89Dfc",
  ),
  contract(
    "factory",
    "Launch factory",
    "Single-transaction token launches",
    "0xDcED2F2C1cB310a8E076b9C829660103eDf0F908",
  ),
  contract(
    "hook",
    "Uniswap v4 hook",
    "Fee accounting after graduation",
    "0x83634A610c43151159574d94b00D4b4FB965A0CC",
  ),
  contract(
    "graduationAdapter",
    "Graduation adapter",
    "Migrates reserves and burns the LP",
    "0x294e8D87BE0aE5b8B76460E4CD7a42663a120707",
  ),
  contract(
    "swapRouter",
    "Swap router",
    "Curve buys and sells",
    "0x2E51a77C0359891f44c7302343603EE0354aBd7b",
  ),
];

export const uniswapV4Contracts: readonly DeployedContract[] = [
  contract(
    "poolManager",
    "Pool manager",
    "Uniswap v4 singleton",
    "0x8366a39cC670B4001a1121B8F6a443A643e40951",
  ),
  contract(
    "positionManager",
    "Position manager",
    "Uniswap v4 LP positions",
    "0x58daec3116aae6D93017bAAea7749052E8a04fA7",
  ),
  contract(
    "permit2",
    "Permit2",
    "Uniswap token approvals",
    "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  ),
  contract(
    "universalRouter",
    "Universal router",
    "Uniswap swap routing",
    "0x8876789976DECBFCbBBe364623c63652db8c0904",
  ),
];

/** One network's deployment, as the site shows it in docs and on the landing page. */
export interface SiteDeployment {
  readonly key: WebNetworkKey;
  readonly networkName: string;
  readonly chainId: number;
  readonly explorerUrl: string;
  readonly rpcUrl: string;
  readonly nativeSymbol: NativeSymbol;
  readonly deploymentBlock: number;
  readonly transactionCount: number;
  readonly successfulTransactionCount: number;
  readonly graduationThreshold: string;
  readonly virtualNativeReserve: string;
  readonly virtualTokenReserve: string;
  readonly lpFee: number;
  readonly tickSpacing: number;
  readonly core: readonly DeployedContract[];
  readonly v4: readonly DeployedContract[];
}

const contractLabels: Readonly<Record<string, readonly [name: string, role: string]>> =
  Object.fromEntries(
    [...coreContracts, ...uniswapV4Contracts].map((item) => [item.key, [item.name, item.role]]),
  );

/** Same keys, names and roles as the testnet lists, with another network's addresses. */
function relabel(addresses: Readonly<Record<string, HexAddress>>): readonly DeployedContract[] {
  return Object.entries(addresses).map(([key, address]) => {
    const [name, role] = contractLabels[key] ?? [key, ""];
    return contract(key, name, role, address);
  });
}

function siteDeployment(
  key: WebNetworkKey,
  record: Omit<SiteDeployment, "key" | "networkName" | "chainId" | "explorerUrl" | "rpcUrl" | "nativeSymbol">,
): SiteDeployment {
  const network = webNetworks[key];
  return {
    key,
    networkName: network.name,
    chainId: network.chainId,
    explorerUrl: network.explorerUrl,
    rpcUrl: network.rpcUrl,
    nativeSymbol: network.nativeCurrency.symbol,
    ...record,
  };
}

const robinhoodTestnetSite = siteDeployment("robinhood-testnet", {
  deploymentBlock: testnetDeployment.deploymentBlock,
  transactionCount: testnetDeployment.transactionCount,
  successfulTransactionCount: testnetDeployment.successfulTransactionCount,
  graduationThreshold: testnetDeployment.graduationThresholdEth,
  virtualNativeReserve: testnetDeployment.virtualNativeReserveEth,
  virtualTokenReserve: testnetDeployment.virtualTokenReserve,
  lpFee: testnetDeployment.lpFee,
  tickSpacing: testnetDeployment.tickSpacing,
  core: coreContracts,
  v4: uniswapV4Contracts,
});

const robinhoodMainnetSite = siteDeployment("robinhood-mainnet", {
  deploymentBlock: 129_872_187,
  transactionCount: 27,
  successfulTransactionCount: 27,
  graduationThreshold: "0.62",
  virtualNativeReserve: "0.248",
  virtualTokenReserve: "1,000,000,000",
  lpFee: 0,
  tickSpacing: 60,
  core: relabel({
    chainConfig: "0x4F1375F36A65AfA221FD6B8bBcc45892e663276f",
    quoteRegistry: "0x5713E4f5326e74444919984acF5c37ae3eD35F19",
    protectionPolicyRegistry: "0xb0625bB8dc781DAf0B0013FC62FED0df7d1f0182",
    identityRegistry: "0xb7207e0606Dd84f97B1055fFa40105B06E6C6bd2",
    feeVaultImplementation: "0xB9745579fa1e20d04FF6204C242b39e2B3B75d5a",
    feeVault: "0x98639f7edf9B7aa555DD58ed355B2F3C2F95c849",
    curveImplementation: "0xe61809de9dcE82a82b63506cF9ce169147C58262",
    curveBeacon: "0x46E1c9e2902A79C86131a4a5B9203D47eDb380d1",
    tokenDeployer: "0x11e2463a928112222d525b69E019763dAe4526EA",
    curveDeployer: "0x386a073aF0629470E49E6F94B0236142C9E2763E",
    factoryImplementation: "0x6Fd39eB7023df0d2905F0B7498356194aD432103",
    factory: "0xE43f97E0BDf8ff40B36e1196838E09eF80d32dE8",
    hook: "0x45bb002CFd57455f630A71Fda7aad78C83c3E0cc",
    graduationAdapter: "0x062B2a83b80BD49743a554d558231f56DFc8a101",
    swapRouter: "0xd6dA9753934c287499b9d9a034dE93412c4955D1",
  }),
  v4: relabel({
    poolManager: "0x8366a39cC670B4001a1121B8F6a443A643e40951",
    positionManager: "0x58daec3116aae6D93017bAAea7749052E8a04fA7",
    permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
    universalRouter: "0x8876789976dEcBfCbBbe364623C63652db8C0904",
  }),
});

const elysiumMainnetSite = siteDeployment("elysium-mainnet", {
  deploymentBlock: 19_174_057,
  transactionCount: 27,
  successfulTransactionCount: 27,
  graduationThreshold: "18",
  virtualNativeReserve: "7.2",
  virtualTokenReserve: "1,000,000,000",
  lpFee: 0,
  tickSpacing: 60,
  core: relabel({
    chainConfig: "0x28d9555119Ad5CF5d12E5D9edDFda4c7087B1acB",
    quoteRegistry: "0x2a4D288A6c92E55A631CB987d7Af79099933b596",
    protectionPolicyRegistry: "0x51045Acc7EC5cE4abe5ECba0a1D56722E130f198",
    identityRegistry: "0x04085EB4c1f597aA3fBD1C809784Baed80Fb6c2B",
    feeVaultImplementation: "0xe1E89984A58cFfCb9584c47aD04be37026A8D389",
    feeVault: "0x4395182AA91E5Afb8Aacb6987c63e77e4Aa9Dd57",
    curveImplementation: "0x3C87569210706b413101ad6a30E9E623e38d8051",
    curveBeacon: "0x99bd43E3c19C5cBbFFf037441aBAaCb4263cABCa",
    tokenDeployer: "0x7154e701B8D496FC6763bF0F4caEAA1c882320f2",
    curveDeployer: "0x766fcaE1BECEA363694F1955E79a5F9AfC1746eC",
    factoryImplementation: "0x26cc247284966D24eF0D9DE03a59AE55Bae0c0f7",
    factory: "0xB699ca9D4125CB35715Ba15199bE17131B09a564",
    hook: "0x2e0afA049ab37cb7fE780Db9DF401532F8f620Cc",
    graduationAdapter: "0xb6be5a7198a9459d393CCEdF7594441C9117D6BA",
    swapRouter: "0xE49b9c6B8aAe69B017550C688310783168D2b48A",
  }),
  v4: relabel({
    poolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1",
    positionManager: "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518",
    permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
    universalRouter: "0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a",
  }),
});

const stageDeployments: Readonly<Record<WebNetworkStage, readonly SiteDeployment[]>> = {
  testnet: [robinhoodTestnetSite],
  mainnet: [robinhoodMainnetSite, elysiumMainnetSite],
};

/** Deployments of the stage this site serves (NEXT_PUBLIC_TOPBLAST_STAGE), Robinhood first. */
export function siteDeployments(stage: WebNetworkStage = deploymentStage()): readonly SiteDeployment[] {
  return stageDeployments[stage];
}

/** The deployment the landing page features: Robinhood Chain of this site's stage. */
export function primaryDeployment(stage: WebNetworkStage = deploymentStage()): SiteDeployment {
  return stageDeployments[stage][0] as SiteDeployment;
}

/** "Robinhood Chain and Elysium" on mainnet; the one network name on testnet. */
export function deploymentNetworkNames(deployments = siteDeployments()): string {
  return deployments.map((deployment) => deployment.networkName).join(" and ");
}

export function explorerAddressUrl(
  address: string,
  explorerUrl: string = primaryDeployment().explorerUrl,
): string {
  return `${explorerUrl}/address/${address}`;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function contract(key: string, name: string, role: string, address: HexAddress): DeployedContract {
  return { key, name, role, address };
}
