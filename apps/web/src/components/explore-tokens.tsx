"use client";

import { useState } from "react";

import { useNetwork } from "./network-provider";
import {
  TokenDiscovery,
  type TokenDiscoveryFilters,
  type TokenSort,
  type TokenStatusFilter,
} from "./token-discovery";

const statuses: readonly { value: TokenStatusFilter; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Bonding curve" },
  { value: "graduating", label: "Graduating" },
  { value: "graduated", label: "Graduated" },
];

const sorts: readonly { value: TokenSort; label: string }[] = [
  { value: "trending", label: "Trending" },
  { value: "newest", label: "Newest" },
  { value: "graduation", label: "About to graduate" },
];

/** Explore filter bar wired to the token grid: status, sort order and search. */
export function ExploreTokens({ limit }: Readonly<{ limit: number }>) {
  const { network } = useNetwork();
  const [filters, setFilters] = useState<TokenDiscoveryFilters>({
    status: "all",
    sort: "trending",
    query: "",
  });
  return (
    <>
      <div className="filter-bar" aria-label="Token filters">
        <span>Network</span>
        <button className="filter-active" type="button">
          {network.name}
        </button>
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
