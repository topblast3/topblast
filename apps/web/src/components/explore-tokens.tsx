"use client";

import { useState } from "react";

import { availableNetworks, type WebNetwork } from "../network-state";
import { nttFactoryAddress } from "../ntt-state";
import { ChainIcon } from "./chain-badge";
import {
  TokenDiscovery,
  type TokenChainFilter,
  type TokenDiscoveryFilters,
  type TokenNetworkFilter,
  type TokenSort,
  type TokenStatusFilter,
} from "./token-discovery";

const statuses: readonly { value: TokenStatusFilter; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Bonding curve" },
  { value: "graduating", label: "Graduating" },
  { value: "graduated", label: "Graduated" },
];

const chainFilters: readonly { value: TokenChainFilter; label: string }[] = [
  { value: "all", label: "All types" },
  { value: "multichain", label: "Multichain" },
  { value: "single", label: "Single chain" },
];

const sorts: readonly { value: TokenSort; label: string }[] = [
  { value: "trending", label: "Trending" },
  { value: "newest", label: "Newest" },
  { value: "graduation", label: "About to graduate" },
];

const networkFolders: readonly { value: TokenNetworkFilter; label: string; chain?: WebNetwork["chain"] }[] = [
  { value: "all", label: "All chains" },
  { value: "robinhood", label: "Robinhood", chain: "robinhood" },
  { value: "elysium", label: "Elysium", chain: "elysium" },
];

/** Explore filter bar wired to the token grid: chain folders, status, sort order and search. */
export function ExploreTokens({ limit }: Readonly<{ limit: number }>) {
  const [filters, setFilters] = useState<TokenDiscoveryFilters>({
    network: "all",
    status: "all",
    sort: "trending",
    query: "",
    chains: "all",
  });
  const multichainLive = availableNetworks().some((item) => nttFactoryAddress(item.chainId) !== null);
  const activeNetwork = filters.network ?? "all";

  return (
    <>
      <div className="filter-bar" aria-label="Token filters">
        <div className="filter-folders" role="group" aria-label="Chain folder">
          {networkFolders.map((folder) => {
            const active = activeNetwork === folder.value;
            return (
              <button
                key={folder.value}
                type="button"
                className={active ? "filter-active filter-folder-btn" : "filter-folder-btn"}
                aria-pressed={active}
                onClick={() =>
                  setFilters((current) => ({
                    ...current,
                    network: folder.value,
                  }))
                }
              >
                {folder.chain ? <ChainIcon chain={folder.chain} size={15} /> : null}
                <span>{folder.label}</span>
              </button>
            );
          })}
        </div>
        <label>
          <span className="sr-only">Token status</span>
          <select
            value={filters.status}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                status: event.target.value as TokenStatusFilter,
              }))
            }
          >
            {statuses.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>
        </label>
        {multichainLive ? (
          <label>
            <span className="sr-only">Chains</span>
            <select
              value={filters.chains ?? "all"}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  chains: event.target.value as TokenChainFilter,
                }))
              }
            >
              {chainFilters.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          <span className="sr-only">Sort tokens</span>
          <select
            value={filters.sort}
            onChange={(event) =>
              setFilters((current) => ({ ...current, sort: event.target.value as TokenSort }))
            }
          >
            {sorts.map((sort) => (
              <option key={sort.value} value={sort.value}>
                {sort.label}
              </option>
            ))}
          </select>
        </label>
        <label className="explore-search">
          <span className="sr-only">Search tokens</span>
          <input
            type="search"
            placeholder="Search name, ticker, address"
            value={filters.query}
            onChange={(event) =>
              setFilters((current) => ({ ...current, query: event.target.value }))
            }
          />
        </label>
      </div>
      <div className="explore-results">
        <TokenDiscovery limit={limit} filters={filters} />
      </div>
    </>
  );
}
