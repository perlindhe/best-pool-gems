#!/usr/bin/env bun
/**
 * Runs the weekly data check by hand.
 *   bun scripts/weekly-check.mjs --dry-run   test: computes everything, stores nothing
 *   bun scripts/weekly-check.mjs             full run (same as the weekly schedule)
 *   add --no-fetch to skip fetching new reviews from the sources
 */
import fs from "fs";
import { runWeeklyCheck } from "../src/server/weekly-check.server.ts";

const dry = process.argv.includes("--dry-run");
const report = await runWeeklyCheck({ dryRun: dry, skipReviewFetch: process.argv.includes("--no-fetch") });
fs.writeFileSync(`/tmp/weekly-check${dry ? "-test" : ""}.json`, JSON.stringify(report, null, 1));
if (report.details) report.details.flags = report.details.flags.slice(0, 8);
console.log(JSON.stringify(report, null, 1));
