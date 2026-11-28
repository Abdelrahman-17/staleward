# Staleward

Find runbook steps that point at things that no longer exist.

You give it a runbook (Markdown or text) and an inventory you already have (`terraform show -json`, `kubectl get all -A -o name`, or a plain list of names and IPs). It lists every reference in the runbook that is not in the inventory, with line numbers and a "did you mean" for renames.

It needs no cloud, wiki or Slack credentials. The web app runs in your browser and uploads nothing. There is no server, no LLM and no network call in the checker.

## Use it

Web app: open `index.html` (or the hosted copy), paste a runbook and an inventory, click Check.

CLI (Node 18+, no dependencies):

    node staleward.js runbooks/ --inventory inventory.txt --fail-on-missing
    node staleward.js runbook.md --inventory tfstate.json --json

Exit code is 1 with `--fail-on-missing` when anything is missing. See `examples/staleward-pr-check.yml` for a GitHub Actions pull request check (copy it to `.github/workflows/`).

## What it recognises

IPv4 addresses, AWS IDs (`i-`, `vol-`, `sg-`, `subnet-`, ...), ARNs, hostnames, kubectl resources (`deployment/foo`, `svc foo`, `-n namespace`), Terraform addresses, names passed to common flags (`--db-instance-identifier`, `--cluster-name`, `--function-name`, `--table-name`, `--queue-name`, ...), `s3://bucket` names and `docker restart|logs|exec NAME`.

## Limits (read these)

- It checks that a named thing **exists** in your inventory. It cannot tell whether the step is still **correct**.
- It only knows what you give it. If the inventory is incomplete, real things show as missing. If the inventory has nothing of a kind, those references show as "unchecked", not "missing".
- Name extraction is pattern based. It will miss names in unusual commands and can flag words that only look like names. Treat results as a review list.
- Tested on sample files in `samples/` and the unit tests in `test.js`. It has not been tested on many real-world runbooks yet. Bug reports with redacted examples are welcome.
- Do not paste secrets into any runbook you check. The web app runs locally in your browser, but you should still review what you paste.

## Also in this repo: Pipeline Guard

`pipeline-guard/` checks GitHub Actions workflows for security mistakes and wasteful CI settings. See `pipeline-guard/README.md`.

## Develop

    npm test

MIT licensed. See `LICENSE`.

## Feedback

Open an issue with the "Feedback" template. Redact hostnames and IPs and never paste secrets.
The hosted page counts page views and Check clicks per day, anonymously. No cookies, no IP addresses, no runbook content.
