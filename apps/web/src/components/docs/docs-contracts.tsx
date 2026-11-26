import {
  coreContracts,
  type DeployedContract,
  explorerAddressUrl,
  testnetDeployment,
  uniswapV4Contracts,
} from "../../deployments";
import { CopyAddressButton } from "./copy-address-button";
import { DocsFacts, DocsSection } from "./docs-blocks";

export function DocsContracts() {
  return (
    <DocsSection
      id="contracts"
      index="05"
      title="Deployed contracts"
      lead={`Official Topblast contracts on ${testnetDeployment.networkName}. Always confirm an address here before interacting with it.`}
    >
      <DocsFacts
        items={[
          ["Network", testnetDeployment.networkName],
          ["Chain ID", String(testnetDeployment.chainId)],
          ["RPC", testnetDeployment.rpcUrl],
          ["Explorer", testnetDeployment.explorerUrl],
          ["Deployment block", testnetDeployment.deploymentBlock.toLocaleString("en-US")],
          ["Core contracts", String(coreContracts.length)],
        ]}
      />
      <h3 className="docs-subheading">Topblast core</h3>
      <ContractTable contracts={coreContracts} caption="Topblast core contracts" />
      <h3 className="docs-subheading">Uniswap v4 infrastructure</h3>
      <p className="docs-note">
        Third-party Uniswap v4 contracts that Topblast integrates with on this network. They are not
        operated by Topblast.
      </p>
      <ContractTable contracts={uniswapV4Contracts} caption="Third-party Uniswap v4 contracts" />
    </DocsSection>
  );
}

function ContractTable({
  contracts,
  caption,
}: Readonly<{ contracts: readonly DeployedContract[]; caption: string }>) {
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
            <ContractRow key={contract.key} contract={contract} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ContractRow({ contract }: Readonly<{ contract: DeployedContract }>) {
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
            href={explorerAddressUrl(contract.address)}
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
