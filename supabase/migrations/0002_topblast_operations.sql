begin;

create table fee_entries (
    id bigint generated always as identity primary key,
    chain_id integer not null check (chain_id in (4663, 46630)),
    token_address evm_address,
    beneficiary_address evm_address,
    fee_type text not null
        check (fee_type in ('protocol', 'creator', 'protection', 'buyback', 'treasury')),
    direction text not null check (direction in ('accrual', 'claim')),
    amount uint256 not null,
    transaction_hash evm_hash not null,
    log_index integer not null check (log_index >= 0),
    block_number bigint not null check (block_number >= 0),
    block_timestamp timestamptz not null,
    unique (chain_id, transaction_hash, log_index)
);

create table protected_purchases (
    id bigint generated always as identity primary key,
    chain_id integer not null check (chain_id in (4663, 46630)),
    token_address evm_address not null,
    recipient_address evm_address not null,
    token_amount uint256 not null,
    cumulative_token_amount uint256 not null,
    protection_tax uint256 not null default 0,
    transaction_hash evm_hash not null,
    log_index integer not null check (log_index >= 0),
    block_number bigint not null check (block_number >= 0),
    block_timestamp timestamptz not null,
    foreign key (chain_id, token_address) references tokens (chain_id, token_address),
    unique (chain_id, transaction_hash, log_index)
);

create table identities (
    chain_id integer not null check (chain_id in (4663, 46630)),
    account_address evm_address not null,
    attestation_id evm_hash,
    expires_at timestamptz,
    revoked boolean not null default false,
    last_transaction_hash evm_hash not null,
    last_block_number bigint not null check (last_block_number >= 0),
    updated_at timestamptz not null default now(),
    primary key (chain_id, account_address)
);

create table graduation_operations (
    chain_id integer not null check (chain_id in (4663, 46630)),
    token_address evm_address not null,
    curve_address evm_address not null,
    status text not null
        check (status in ('threshold_reached', 'pending', 'submitting', 'confirmed', 'failed')),
    attempt_count integer not null default 0 check (attempt_count >= 0),
    threshold_block bigint check (threshold_block >= 0),
    transaction_hash evm_hash,
    pool_address evm_address,
    failure_code text,
    next_attempt_at timestamptz,
    started_at timestamptz,
    completed_at timestamptz,
    updated_at timestamptz not null default now(),
    primary key (chain_id, token_address),
    foreign key (chain_id, token_address) references tokens (chain_id, token_address)
);

create table lp_dispositions (
    chain_id integer not null check (chain_id in (4663, 46630)),
    token_address evm_address not null,
    pool_address evm_address not null,
    position_id uint256 not null,
    disposition text not null check (disposition = 'burned'),
    destination_address evm_address not null,
    burned_token_amount uint256 not null,
    native_refund_amount uint256 not null,
    transaction_hash evm_hash not null,
    log_index integer not null check (log_index >= 0),
    block_number bigint not null check (block_number >= 0),
    block_timestamp timestamptz not null,
    primary key (chain_id, token_address),
    unique (chain_id, transaction_hash, log_index),
    foreign key (chain_id, token_address) references tokens (chain_id, token_address)
);

create table burns (
    id bigint generated always as identity primary key,
    chain_id integer not null check (chain_id in (4663, 46630)),
    asset_address evm_address not null,
    amount uint256 not null,
    burn_type text not null check (burn_type in ('graduation_residual', 'buyback')),
    transaction_hash evm_hash not null,
    log_index integer not null check (log_index >= 0),
    block_number bigint not null check (block_number >= 0),
    block_timestamp timestamptz not null,
    unique (chain_id, transaction_hash, log_index)
);

create index chain_blocks_canonical_idx
    on chain_blocks (chain_id, block_number desc)
    where canonical;
create index indexed_events_block_idx
    on indexed_events (chain_id, block_number, log_index)
    where canonical;
create index tokens_status_idx
    on tokens (chain_id, lifecycle_status, launch_block desc);
create index trades_token_time_idx
    on trades (chain_id, token_address, block_number desc, log_index desc);
create index holder_balances_rank_idx
    on holder_balances (chain_id, token_address, balance desc);
create index fee_entries_token_time_idx
    on fee_entries (chain_id, token_address, block_number desc, log_index desc);
create index graduation_retry_idx
    on graduation_operations (chain_id, status, next_attempt_at)
    where status in ('pending', 'failed');

alter table chain_blocks enable row level security;
alter table indexed_events enable row level security;
alter table sync_checkpoints enable row level security;
alter table tokens enable row level security;
alter table trades enable row level security;
alter table holder_balances enable row level security;
alter table fee_entries enable row level security;
alter table protected_purchases enable row level security;
alter table identities enable row level security;
alter table graduation_operations enable row level security;
alter table lp_dispositions enable row level security;
alter table burns enable row level security;

commit;
