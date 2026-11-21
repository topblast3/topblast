begin;

create domain evm_address as text
    check (value ~ '^0x[0-9a-fA-F]{40}$');

create domain evm_hash as text
    check (value ~ '^0x[0-9a-fA-F]{64}$');

create domain uint256 as numeric(78, 0)
    check (value >= 0 and scale(value) = 0);

create table chain_blocks (
    chain_id integer not null check (chain_id in (4663, 46630)),
    block_number bigint not null check (block_number >= 0),
    block_hash evm_hash not null,
    parent_hash evm_hash not null,
    block_timestamp timestamptz not null,
    canonical boolean not null default true,
    observed_at timestamptz not null default now(),
    primary key (chain_id, block_number, block_hash)
);

create table indexed_events (
    chain_id integer not null check (chain_id in (4663, 46630)),
    transaction_hash evm_hash not null,
    log_index integer not null check (log_index >= 0),
    block_number bigint not null check (block_number >= 0),
    block_hash evm_hash not null,
    contract_address evm_address not null,
    event_name text not null check (length(event_name) between 1 and 80),
    payload jsonb not null,
    canonical boolean not null default true,
    processed_at timestamptz not null default now(),
    primary key (chain_id, transaction_hash, log_index)
);

create table sync_checkpoints (
    chain_id integer primary key check (chain_id in (4663, 46630)),
    deployment_block bigint not null check (deployment_block >= 0),
    finalized_block bigint not null check (finalized_block >= deployment_block),
    finalized_block_hash evm_hash not null,
    updated_at timestamptz not null default now()
);

create table tokens (
    chain_id integer not null check (chain_id in (4663, 46630)),
    token_address evm_address not null,
    curve_address evm_address not null,
    creator_address evm_address not null,
    fee_recipient evm_address not null,
    quote_address evm_address,
    name text not null check (length(name) between 1 and 120),
    symbol text not null check (length(symbol) between 1 and 32),
    metadata_uri text not null check (length(metadata_uri) between 1 and 2048),
    metadata_hash evm_hash not null,
    image_hash evm_hash not null,
    creator_fee_bps integer not null check (creator_fee_bps between 0 and 1000),
    launch_block bigint not null check (launch_block >= 0),
    launch_transaction_hash evm_hash not null,
    launched_at timestamptz not null,
    lifecycle_status text not null default 'active'
        check (lifecycle_status in ('active', 'graduating', 'graduated', 'failed')),
    native_raised uint256 not null default 0,
    graduation_pool evm_address,
    updated_at timestamptz not null default now(),
    primary key (chain_id, token_address),
    unique (chain_id, curve_address)
);

create table trades (
    id bigint generated always as identity primary key,
    chain_id integer not null check (chain_id in (4663, 46630)),
    token_address evm_address not null,
    curve_address evm_address not null,
    trader_address evm_address,
    recipient_address evm_address not null,
    side text not null check (side in ('buy', 'sell')),
    native_amount uint256 not null,
    token_amount uint256 not null,
    native_raised_after uint256 not null,
    transaction_hash evm_hash not null,
    log_index integer not null check (log_index >= 0),
    block_number bigint not null check (block_number >= 0),
    block_timestamp timestamptz not null,
    foreign key (chain_id, token_address) references tokens (chain_id, token_address),
    unique (chain_id, transaction_hash, log_index)
);

create table holder_balances (
    chain_id integer not null check (chain_id in (4663, 46630)),
    token_address evm_address not null,
    holder_address evm_address not null,
    balance uint256 not null default 0,
    last_block_number bigint not null check (last_block_number >= 0),
    updated_at timestamptz not null default now(),
    primary key (chain_id, token_address, holder_address),
    foreign key (chain_id, token_address) references tokens (chain_id, token_address)
);

commit;
