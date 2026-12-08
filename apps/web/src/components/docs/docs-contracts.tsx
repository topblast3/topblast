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
      address: "0x0b6CFeFe87CeF1FBd4D524d27B4D43136041DD13",
    },
    {
      key: "nttTokenDeployer",
      name: "NTT token deployer",
      role: "Deterministic CREATE3 token deployer",
      address: "0x3e1E579eccEdD15cB9A3FDEF41AF7c055DF4bd09",
    },
    {
      key: "nttHook",
      name: "NTT Uniswap v4 hook",
      role: "Fee accounting for graduated NTT pools",
      address: "0x9a6A28d6a3E5db04dE848D1A04E2C889ED99A0cc",
    },
    {
      key: "nttSwapRouter",
      name: "NTT swap router",
      role: "Curve buy/sell router for NTT tokens",
      address: "0xdffA2758410eC692cb07aFDC0487567d8a542787",
    },
  ],
  99_901: [
    {
      key: "nttFactory",
      name: "Multichain factory (CREATE3)",
      role: "Deploys multichain NTT tokens & curves",
      address: "0x032dEe404Db05c069b76Ce81f3B87D8e3feF5250",
    },
    {
      key: "nttTokenDeployer",
      name: "NTT token deployer",
      role: "Deterministic CREATE3 token deployer",
      address: "0x3e1E579eccEdD15cB9A3FDEF41AF7c055DF4bd09",
    },
    {
      key: "nttHook",
      name: "NTT Uniswap v4 hook",
      role: "Fee accounting for graduated NTT pools",
      address: "0xE2f8376AA717163bEc3fa4F12FCc7519282c20cC",
    },
    {
      key: "nttSwapRouter",
      name: "NTT swap router",
      role: "Curve buy/sell router for NTT tokens",
      address: "0xA814ACC55d4814c15899667776D99019F62E49A1",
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
