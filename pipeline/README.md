# Holdings pipeline

Builds the one file the extension reads: what every US fund with an exchange ticker holds, from
SEC Form N-PORT reports.

```bash
export FOLIOGLASS_SEC_CONTACT=<your contact email>   # the SEC refuses requests without one
node pipeline/build.mjs --out pipeline/out --only VOO,SPY
```

Leave out `--only` for every fund. It writes `funds.json.gz` and `report.json` (what is missing and
why). Open the file in Folioglass under Settings → Fund holdings.

- **Only SEC data goes in the file.** Fund companies' own files forbid redistribution, so they may
  be used to check the result, never to build it.
- **CUSIPs are licensed**, so they are used to find tickers and never written out.
- A refusal (401, 403, 429) stops that site for the run.
- Funds that don't file N-PORT, such as gold and bitcoin trusts, aren't covered yet. Neither are
  fees and sectors.

The pipeline has been tested on made-up reports only; it has not yet run against the SEC.
