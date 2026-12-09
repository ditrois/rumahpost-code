# Security and privacy

Keep credentials, customer/payment records, production exports, screenshots,
private discussions and operational documents outside this public repository.
Report suspected exposure privately to the owner. Internal history and issues
have not been copied into this independent export.

PR CI must stay read-only, SHA-pinned and GitHub-hosted, with synthetic credentials
and a disposable database. Do not add production secrets, private runners, issue
writers or deployment steps. Preserve the full audit and all test gates.

Do not connect this repository to production or execute any production scripts
without separate authorization. A clean dependency audit does not establish that
every production configuration or third-party binary asset has been reviewed.
