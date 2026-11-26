// Typed view of deploy/robinhood-testnet-bootstrap.json. The deployment test
// keeps these values in lockstep with the bootstrap record.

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
    "0x28a3A72AfCB3393B80F1842325664136DdDb3610",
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

export function explorerAddressUrl(address: string): string {
  return `${testnetDeployment.explorerUrl}/address/${address}`;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function contract(key: string, name: string, role: string, address: HexAddress): DeployedContract {
  return { key, name, role, address };
}
