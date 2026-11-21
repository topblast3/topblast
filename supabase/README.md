# Database

Topblast database migrations will start from an empty migration history. Every migration must be forward-safe, reviewable, and verified against a new database instance.

No database dump or migration from another product belongs here.

The first-party migration history starts at `migrations/0001_topblast_core.sql`. Direct anonymous access is denied by row-level security; application services must use runtime-injected credentials.

Graduation workers claim bounded candidate batches through `claim_topblast_graduation_candidates`. Claims use expiring worker leases and row-level locking to prevent duplicate submissions across concurrent keeper instances.
