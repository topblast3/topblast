# Backend

The backend owns HTTP transport, use-case orchestration, persistence ports, and adapters for RPC, metadata storage, OAuth, and partner APIs.

Route handlers must remain thin: parse, validate, authorize, invoke a use case, and map its result.
