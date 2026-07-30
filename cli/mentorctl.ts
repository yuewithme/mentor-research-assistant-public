#!/usr/bin/env -S node --experimental-strip-types

import { runMentorCli } from "../lib/cli/mentorctl.ts";

process.exitCode = await runMentorCli(process.argv.slice(2));
