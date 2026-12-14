#!/usr/bin/env node
import { ENV_FILE, ensureLocalEnv } from "./lib.mjs";

const created = ensureLocalEnv();
console.log(
  created
    ? `Created ${ENV_FILE} with random local-only secrets (git-ignored).`
    : `${ENV_FILE} already exists; left unchanged.`,
);
