begin;

-- NTT Mode (Wormhole Native Token Transfers): one row per multichain token, from launch on its
-- home chain until its bridge to the other chain is open and owned by the multisig.
-- The indexer inserts the row when TopBlastNttTokenDeployer emits NttTokenDeployed on the home
-- chain and sets graduated when the token's curve graduates. The NTT keeper then claims graduated
-- rows and saves every finished step in `progress`, so a crash resumes where it stopped.
-- Mainnet only: Robinhood Chain 4663 <-> Elysium 99901.
create table ntt_expansions (
    token_address evm_address primary key,
    home_chain_id integer not null check (home_chain_id in (4663, 99901)),
    spoke_chain_id integer not null check (spoke_chain_id in (4663, 99901)),
    launch_salt evm_hash not null,
    name text not null check (length(name) between 1 and 120),
    symbol text not null check (length(symbol) between 1 and 32),
    metadata_uri text not null check (length(metadata_uri) between 1 and 2048),
    image_hash evm_hash not null,
    graduated boolean not null default false,
    progress jsonb not null default '{}'::jsonb,
    status text not null default 'pending'
        check (status in ('pending', 'in-progress', 'awaiting-multisig', 'completed', 'failed')),
    attempt_count integer not null default 0 check (attempt_count >= 0),
    last_error text,
    next_attempt_at timestamptz,
    lease_owner uuid,
    lease_expires_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (home_chain_id <> spoke_chain_id)
);

create index ntt_expansions_claimable
    on ntt_expansions (status, next_attempt_at)
    where graduated and status in ('pending', 'in-progress', 'awaiting-multisig');

alter table ntt_expansions enable row level security;

-- Claims graduated rows with an expiring lease, so two keeper instances never run one token.
create or replace function claim_topblast_ntt_expansions(
    worker_id uuid,
    candidate_limit integer,
    claimed_at timestamptz,
    lease_duration interval default interval '10 minutes'
)
returns setof ntt_expansions
language sql
as $$
    update ntt_expansions as target
    set lease_owner = worker_id,
        lease_expires_at = claimed_at + lease_duration,
        updated_at = claimed_at
    where target.token_address in (
        select candidate.token_address
        from ntt_expansions as candidate
        where candidate.graduated
          and candidate.status in ('pending', 'in-progress', 'awaiting-multisig')
          and (candidate.next_attempt_at is null or candidate.next_attempt_at <= claimed_at)
          and (candidate.lease_expires_at is null or candidate.lease_expires_at <= claimed_at)
        order by candidate.created_at
        limit candidate_limit
        for update skip locked
    )
    returning target.*;
$$;

-- Pin the claim function to the schema it lives in, so a mainnet keeper never claims testnet rows.
do $$
begin
    execute format(
        'alter function claim_topblast_ntt_expansions(uuid, integer, timestamptz, interval) set search_path = %I',
        current_schema()
    );
end
$$;

-- NTT tokens launch through the second launch stack; the flag lets the API and UI tell them apart.
alter table tokens add column ntt_mode boolean not null default false;

-- One row per chain side of an open NTT bridge, kept by that chain's indexer from the manager's
-- events: whether the bridge is paused and the token's supply on that chain after the last bridge
-- event. Home supply + spoke supply must never exceed the 1B launch supply.
create table ntt_bridges (
    chain_id integer not null check (chain_id in (4663, 99901)),
    token_address evm_address not null references ntt_expansions (token_address),
    manager_address evm_address not null,
    -- The keeper pauses a manager before linking it (NttMinterSet), so a new bridge starts paused.
    paused boolean not null default true,
    total_supply uint256,
    updated_block bigint not null default 0 check (updated_block >= 0),
    updated_at timestamptz not null default now(),
    primary key (chain_id, token_address),
    unique (chain_id, manager_address)
);

alter table ntt_bridges enable row level security;

-- One row per bridge transfer, keyed by the NTT message digest that both chains emit: the source
-- chain writes the send, the destination chain writes the redeem, in either order.
create table ntt_transfers (
    digest evm_hash primary key,
    token_address evm_address not null references ntt_expansions (token_address),
    source_chain_id integer check (source_chain_id in (4663, 99901)),
    destination_chain_id integer check (destination_chain_id in (4663, 99901)),
    sender_address evm_address,
    recipient evm_hash,
    amount uint256,
    message_sequence bigint check (message_sequence >= 0),
    status text not null default 'sent'
        check (status in ('sent', 'inbound-queued', 'redeemed')),
    sent_transaction_hash evm_hash,
    sent_block bigint check (sent_block >= 0),
    sent_at timestamptz,
    redeemed_transaction_hash evm_hash,
    redeemed_block bigint check (redeemed_block >= 0),
    redeemed_at timestamptz,
    updated_at timestamptz not null default now()
);

create index ntt_transfers_token on ntt_transfers (token_address, sent_at desc nulls last);
create index ntt_transfers_sender on ntt_transfers (sender_address, sent_at desc nulls last);

alter table ntt_transfers enable row level security;

commit;
