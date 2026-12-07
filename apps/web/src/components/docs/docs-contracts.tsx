import {
  type DeployedContract,
  deploymentNetworkNames,
  explorerAddressUrl,
  type SiteDeployment,
  siteDeployments,
} from "../../deployments";
import { CopyAddressButton } from "./copy-address-button";
import { DocsFacts, DocsSection } from "./docs-blocks";

export function DocsContracts() {
  return (
    <DocsSection
      id="contracts"
      index="05"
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
