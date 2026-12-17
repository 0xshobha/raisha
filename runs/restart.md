# Worker restart records

Two local tests used the authored delivery sample. The supervisor interrupted the Node process with SIGKILL while the Omega reviewer was running. The logs below contain the recorded process and checkpoint events. The separate overnight audit is excluded. All timestamps are UTC.

## Shift 17a91afada66b782

Base revision `e3d272d4eda8fb5002294b99feff462f36492782`

Local checks passed. The patch needs a cloud review. For 1800 seconds, the original returned 1800. We expected 30. The proposal returned 30. 7 of 7 contract checks passed. The new test failed on the original and passed on the proposal. The legacy client was left alone because its unit is undocumented. Keep the patch on hold until its SonarQube check passes.

```jsonl
{"at":"2026-12-17T12:50:01.877403+00:00","id":"17a91afada66b782","pid":1358693,"action":"start"}
{"at":"2026-12-17T12:50:01.878357+00:00","id":"17a91afada66b782","step":"scope"}
{"at":"2026-12-17T12:50:01.898879+00:00","id":"17a91afada66b782","step":"start"}
{"at":"2026-12-17T12:50:01.939742+00:00","id":"17a91afada66b782","step":"gate"}
{"at":"2026-12-17T12:50:01.980996+00:00","id":"17a91afada66b782","step":"workflow_inspect"}
{"at":"2026-12-17T12:50:03.307682+00:00","id":"17a91afada66b782","step":"workflow_verify"}
{"at":"2026-12-17T12:50:03.348684+00:00","id":"17a91afada66b782","step":"intent"}
{"at":"2026-12-17T12:50:19.613052+00:00","id":"17a91afada66b782","step":"patch"}
{"at":"2026-12-17T12:50:19.960364+00:00","id":"17a91afada66b782","step":"workflow_verify"}
{"at":"2026-12-17T12:50:19.980944+00:00","id":"17a91afada66b782","step":"workflow_review"}
{"at":"2026-12-17T12:50:20.001185+00:00","id":"17a91afada66b782","action":"SIGKILL","return":-9,"checkpoint":["review"],"hash":"37840751048575a7684181fa95bb78f108e6bf9fc825677e5ff82823758ee159"}
{"at":"2026-12-17T12:50:28.863241+00:00","id":"17a91afada66b782","action":"restart","pid":1359553,"state":"held","hash":"37840751048575a7684181fa95bb78f108e6bf9fc825677e5ff82823758ee159","review":true,"counts":{"patch":1,"intent":1,"resume":1,"baseline":1,"after":1}}
```

## Shift 3410db813bdec369

Base revision `c8b7ce642526d51da7fc4264251220af67637c0a`

Local checks passed. The patch needs a cloud review. For 1800 seconds, the original returned 1800. We expected 30. The proposal returned 30. 7 of 7 contract checks passed. The new test failed on the original and passed on the proposal. The legacy client was left alone because its unit is undocumented. Keep the patch on hold until its SonarQube check passes.

```jsonl
{"at":"2026-12-17T13:00:15.444803+00:00","id":"3410db813bdec369","pid":1371092,"action":"start"}
{"at":"2026-12-17T13:00:15.445679+00:00","id":"3410db813bdec369","step":"scope"}
{"at":"2026-12-17T13:00:15.466284+00:00","id":"3410db813bdec369","step":"start"}
{"at":"2026-12-17T13:00:15.507159+00:00","id":"3410db813bdec369","step":"baseline"}
{"at":"2026-12-17T13:00:15.527660+00:00","id":"3410db813bdec369","step":"gate"}
{"at":"2026-12-17T13:00:15.548095+00:00","id":"3410db813bdec369","step":"workflow_inspect"}
{"at":"2026-12-17T13:00:21.930839+00:00","id":"3410db813bdec369","step":"workflow_verify"}
{"at":"2026-12-17T13:00:21.971975+00:00","id":"3410db813bdec369","step":"assessment"}
{"at":"2026-12-17T13:00:21.992730+00:00","id":"3410db813bdec369","step":"intent"}
{"at":"2026-12-17T13:02:15.259453+00:00","id":"3410db813bdec369","step":"patch"}
{"at":"2026-12-17T13:02:15.586755+00:00","id":"3410db813bdec369","step":"after"}
{"at":"2026-12-17T13:02:15.607367+00:00","id":"3410db813bdec369","step":"workflow_review"}
{"at":"2026-12-17T13:02:15.626728+00:00","id":"3410db813bdec369","action":"SIGKILL","return":-9,"checkpoint":["review"],"hash":"fbc12dd6b15f5508802984aacfd05e9dcda96048cac269cc98178dcbb76c6929"}
{"at":"2026-12-17T13:02:24.503941+00:00","id":"3410db813bdec369","action":"restart","pid":1373218,"state":"held","hash":"fbc12dd6b15f5508802984aacfd05e9dcda96048cac269cc98178dcbb76c6929","review":true,"counts":{"patch":1,"intent":1,"resume":1,"baseline":1,"after":1}}
```
