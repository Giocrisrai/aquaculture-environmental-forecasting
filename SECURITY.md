# Security policy

## Reporting a vulnerability

Please do not open a public issue. Write to **contact@giocrisrai.com** with the affected version or
commit, the steps to reproduce it and the impact you observed. Use test data only: never include
real credentials or personal data.

This is maintained by one person, so there is no guaranteed response time. You will be credited in
the fix unless you prefer otherwise.

## Supported versions

Only the latest version on `main` receives fixes.

## Scope

In scope: a request to the REST API or the MCP server that writes data, reads files it should not or
exhausts the server, and upstream data that reaches the dashboard as HTML or script.

A wrong forecast is not a vulnerability: please open an issue for those.
