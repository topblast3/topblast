import {
  type DeployedContract,
  deploymentNetworkNames,
  explorerAddressUrl,
  type SiteDeployment,
  siteDeployments,
} from "../../deployments";
import { CopyAddressButton } from "./copy-address-button";
import { DocsFacts, DocsSection } from "./docs-blocks";

const nttMainnetContracts: Readonly<Record<number, readonly DeployedContract[]>> = {
  4_663: [
    {
      key: "nttFactory",
      name: "Multichain factory (CREATE3)",
      role: "Deploys multichain NTT tokens & curves",
      address: "0xF31655d738705425493020A7C1960FC9139029FE",
    },
    {
      key: "nttTokenDeployer",
      name: "NTT token deployer",
      role: "Deterministic CREATE3 token deployer",
      address: "0x73A1F8d8ad03ee7cf212BA5560aa3ca81D73f519",
    },
    {
      key: "nttHook",
      name: "NTT Uniswap v4 hook",
      role: "Fee accounting for graduated NTT pools",
      address: "0x30F33Ca140324DeC9f0fe61503dEbfa0484760cC",
    },
    {
      key: "nttSwapRouter",
      name: "NTT swap router",
      role: "Curve buy/sell router for NTT tokens",
      address: "0x57006B3A80738aCE6b5860Ea91e4055f79c1f758",
    },
  ],
  99_901: [
    {
      key: "nttFactory",
      name: "Multichain factory (CREATE3)",
      role: "Deploys multichain NTT tokens & curves",
      address: "0xE04bb5B9421254D4636610618cb06fCa4E1B77e1",
    },
    {
      key: "nttTokenDeployer",
      name: "NTT token deployer",
      role: "Deterministic CREATE3 token deployer",
      address: "0x73A1F8d8ad03ee7cf212BA5560aa3ca81D73f519",
    },
    {
      key: "nttHook",
      name: "NTT Uniswap v4 hook",
      role: "Fee accounting for graduated NTT pools",
      address: "0x0BabB04bD5CAF4bbFb9F872E45EfFF607285e0Cc",
    },
    {
      key: "nttSwapRouter",
      name: "NTT swap router",
      role: "Curve buy/sell router for NTT tokens",
      address: "0x32490Cb9f74edB98B4EE2E112cB41d6604F0472F",
    },
  ],
};

export function DocsContracts() {
  return (
    <DocsSection
      id="contracts"
      index="07"
      title="Deployed contracts"
      lead={`Official Topblast contracts on ${deploymentNetworkNames()}. Always confirm an address here before interacting with it.`}
    >
      {siteDeployments().map((deployment) => (
        <NetworkContracts key={deployment.key} deployment={deployment} />
      ))}
    </DocsSection>
  );
}

function NetworkContracts({ deployment }: Readonly<{ deployment: SiteDeployment }>) {
  return (
    <>
      <h3 className="docs-subheading">{deployment.networkName}</h3>
      <DocsFacts
        items={[
          ["Network", deployment.networkName],
          ["Chain ID", String(deployment.chainId)],
          ["RPC", deployment.rpcUrl],
          ["Explorer", deployment.explorerUrl],
          ["Deployment block", deployment.deploymentBlock.toLocaleString("en-US")],
          ["Core contracts", String(deployment.core.length)],
        ]}
      />
      <h3 className="docs-subheading">Topblast core on {deployment.networkName}</h3>
      <ContractTable
        contracts={deployment.core}
        explorerUrl={deployment.explorerUrl}
        caption={`Topblast core contracts on ${deployment.networkName}`}
      />
      <h3 className="docs-subheading">Uniswap v4 infrastructure on {deployment.networkName}</h3>
      <p className="docs-note">
        Third-party Uniswap v4 contracts that Topblast integrates with on this network. They are not
        operated by Topblast.
      </p>
      <ContractTable
        contracts={deployment.v4}
        explorerUrl={deployment.explorerUrl}
        caption={`Third-party Uniswap v4 contracts on ${deployment.networkName}`}
      />
      {nttMainnetContracts[deployment.chainId] ? (
        <>
          <h3 className="docs-subheading">Multichain (Topblast NTT) on {deployment.networkName}</h3>
          <p className="docs-note">
            Each multichain token&apos;s per-token NttManager and WormholeTransceiver addresses are
            displayed on its token page.
          </p>
          <ContractTable
            contracts={nttMainnetContracts[deployment.chainId] ?? []}
            explorerUrl={deployment.explorerUrl}
            caption={`Multichain Topblast NTT contracts on ${deployment.networkName}`}
          />
        </>
      ) : null}
    </>
  );
}

function ContractTable({
  contracts,
  explorerUrl,
  caption,
}: Readonly<{ contracts: readonly DeployedContract[]; explorerUrl: string; caption: string }>) {
  return (
    <div className="contract-table-wrap">
      <table className="contract-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Contract</th>
            <th scope="col">Address</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {contracts.map((contract) => (
            <ContractRow key={contract.key} contract={contract} explorerUrl={explorerUrl} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ContractRow({
  contract,
  explorerUrl,
}: Readonly<{ contract: DeployedContract; explorerUrl: string }>) {
  return (
    <tr>
      <th scope="row">
        <strong>{contract.name}</strong>
        <small>{contract.role}</small>
      </th>
      <td>
        <code>{contract.address}</code>
      </td>
      <td>
        <div className="contract-actions">
          <CopyAddressButton address={contract.address} label={contract.name} />
          <a
            className="explorer-link"
            href={explorerAddressUrl(contract.address, explorerUrl)}
            target="_blank"
            rel="noreferrer"
            aria-label={`View ${contract.name} on the explorer`}
          >
            Explorer <span aria-hidden="true">↗</span>
          </a>
        </div>
      </td>
    </tr>
  );
}
